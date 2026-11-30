import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { PDFDocument } from "pdf-lib";
import { openStore } from "../app/mac/store.mjs";
import { documentTools, validatePDF } from "../app/mac/documents.mjs";
import { squareTools } from "../app/mac/square-tools.mjs";
import { googleTools } from "../app/mac/google-tools.mjs";
import { peerDirectory } from "../app/mac/peers.mjs";
import { createService } from "../app/mac/service.mjs";

const registry = (defs) =>
  Object.fromEntries(
    defs.map((d) => [d.name, (args) => d.run(d.parameters.parse(args))]),
  );
const after = (ms) => new Date(Date.now() + ms).toISOString();
const json = (body) => Response.json(body);
test("reservations, price changes, owned orders, stable payment IDs and refunds follow the seller contract", async () => {
  const config = {
    token: "demo",
    location: "here",
    customer: "me",
    merchant: "shop",
    currency: "USD",
    limit: 5000,
    source: "fixture-token",
    signingKey: "test",
    services: [{ name: "cut", staff: "staff", variation: "v" }],
  };
  const cash = (amount) => ({ amount, currency: "USD" });
  const order = {
    id: "order",
    version: 1,
    state: "OPEN",
    customer_id: "me",
    location_id: "here",
    total_money: cash(1000),
    line_items: [{ name: "gift", quantity: "1", total_money: cash(1000) }],
  };
  const start = after(86400000),
    booking = {
      id: "b",
      status: "ACCEPTED",
      start_at: start,
      version: 2,
      location_id: "here",
      customer_id: "me",
    };
  const writes = [];
  const tools = registry(
    squareTools(config, async (url, opts) => {
      assert.ok(url.startsWith("https://connect.squareupsandbox.com/v2/"));
      const path = new URL(url).pathname.slice(4),
        data = opts.body && JSON.parse(opts.body);
      if (data) writes.push({ path, data });
      if (path === "bookings/availability/search")
        return json({
          availabilities: [
            {
              start_at: start,
              appointment_segments: [{ service_variation_version: 1 }],
            },
          ],
        });
      if (path === "bookings" || path === "bookings/b")
        return json({ booking });
      if (path === "bookings/b/cancel")
        return json({
          booking: { ...booking, status: "CANCELLED_BY_CUSTOMER" },
        });
      if (path === "orders/order") return json({ order });
      if (path === "payments" || path === "payments/p")
        return json({
          payment: {
            id: "p",
            order_id: "order",
            customer_id: "me",
            location_id: "here",
            amount_money: cash(1000),
            status: "COMPLETED",
          },
        });
      if (path === "refunds")
        return json({ refund: { id: "r", status: "PENDING" } });
      throw Error("unexpected " + path);
    }),
  );
  assert.equal(
    (
      await tools.booking_slots({
        service: "cut",
        from: start,
        to: after(172800000),
      })
    )[0].start,
    start,
  );
  assert.equal(
    (await tools.booking_create({ service: "cut", start, version: 1 })).id,
    "b",
  );
  assert.equal((await tools.booking_status({ booking: "b" })).version, 2);
  await assert.rejects(
    tools.booking_cancel({ booking: "b", start, version: 1 }),
  );
  assert.match(
    (await tools.booking_cancel({ booking: "b", start, version: 2 })).status,
    /CANCELLED/,
  );
  const q = (await tools.checkout_quote({ order: "order" })).quote;
  order.version++;
  await assert.rejects(tools.checkout_pay({ quote: q }));
  await assert.rejects(tools.checkout_pay({ quote: q + "x" }));
  const fresh = (await tools.checkout_quote({ order: "order" })).quote;
  await tools.checkout_pay({ quote: fresh });
  await tools.checkout_pay({ quote: fresh });
  const charges = writes.filter((x) => x.path === "payments");
  assert.equal(charges.length, 2);
  assert.equal(
    charges[0].data.idempotency_key,
    charges[1].data.idempotency_key,
  );
  assert.equal(charges[0].data.amount_money.amount, 1000);
  await assert.rejects(
    tools.payment_refund({
      payment: "p",
      order: "else",
      amount: 100,
      reason: "return",
    }),
  );
  assert.equal(
    (
      await tools.payment_refund({
        payment: "p",
        order: "order",
        amount: 100,
        reason: "return",
      })
    ).refund,
    "r",
  );
  order.total_money.amount = 5001;
  await assert.rejects(tools.checkout_quote({ order: "order" }));
  order.customer_id = "someone";
  await assert.rejects(tools.order_status({ order: "order" }));
});

test("PDF fields, files and feed revisions stay inside their space", async (t) => {
  const db = openStore();
  t.after(() => db.close());
  const lib = db.organizer;
  const pdf = await PDFDocument.create(),
    page = pdf.addPage(),
    field = pdf.getForm().createTextField("name");
  field.addToPage(page);
  const input = Buffer.from(await pdf.save());
  await validatePDF(input);
  await assert.rejects(validatePDF(Buffer.from("invalid")));
  const original = lib.saveFile("신청", input);
  const tools = registry(documentTools(lib));
  assert.equal((await tools.pdf_fields({ file: original.id }))[0].name, "name");
  const text = process.platform === "darwin" ? "홍길동" : "Test Name";
  const copy = await tools.pdf_fill({
    file: original.id,
    title: "Completed",
    fields: [{ name: "name", value: text }],
  });
  assert.equal(
    (await PDFDocument.load(lib.file(copy.id).bytes))
      .getForm()
      .getTextField("name")
      .getText(),
    text,
  );
  assert.equal(
    (await PDFDocument.load(lib.file(original.id).bytes))
      .getForm()
      .getTextField("name")
      .getText(),
    undefined,
  );
  lib.addItem({ kind: "goal", title: "주말", body: "산책" });
  lib.configureFeed("주말 준비");
  const work = lib.nextFeed(Date.now());
  assert.equal(work.goals.length, 1);
  lib.configureFeed("");
  assert.equal(lib.saveIdea(work, "old suggestion"), false);
  lib.manage({ action: "spaceCreate", title: "새 공간" });
  assert.throws(() => lib.file(copy.id));
  assert.deepEqual(lib.find({ query: "" }), []);
  assert.equal(lib.nextFeed(Date.now()), undefined);
});

test("timed external writes survive shutdown without a double execution", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "jjokji-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "test.sqlite");
  let db = openStore(path);
  db.organizer.scheduleAction({
    tool: "mail_send",
    at: after(5000),
    expires: after(30000),
    args: { to: "fixture@example.com" },
    title: "편지",
  });
  const claimed = db.organizer.due(Date.now() + 7000);
  assert.equal(claimed.tool, "mail_send");
  db.close();
  db = openStore(path);
  t.after(() => db.close());
  assert.equal(db.organizer.list().jobs[0].status, "uncertain");
  assert.equal(db.organizer.due(Date.now() + 9000), undefined);
});

test("two assistants exchange only explicitly shared times and reject a different peer or replay", async (t) => {
  const receiver = openStore(),
    sender = openStore();
  t.after(() => {
    receiver.close();
    sender.close();
  });
  const key = "test-peer-key".repeat(4),
    owner = "main-owner-token".repeat(3);
  const server = createService({
    store: receiver,
    token: owner,
    peers: [
      { id: "friend", name: "친구", key, url: "https://example.com/peer/self" },
    ],
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = "http://127.0.0.1:" + server.address().port + "/peer/friend";
  const peer = peerDirectory(
    [{ id: "other", name: "상대", key, url }],
    sender,
    owner,
  );
  const time = after(86400000);
  receiver.organizer.shareTimes("friend", [time]);
  const args = {
    id: randomUUID(),
    title: "산책",
    contact: "other",
    slots: [time],
  };
  assert.deepEqual(await peer.tool.run(args), { id: args.id, selected: time });
  assert.equal((await peer.tool.run(args)).selected, time);
  await assert.rejects(peer.tool.run({ ...args, title: "다른 약속" }));
  assert.deepEqual(receiver.organizer.share("friend"), []);
  assert.equal(receiver.organizer.list().items.length, 1);
  assert.equal(
    (
      await fetch(url.replace("/peer/friend", "/state"), {
        headers: { authorization: "Bearer " + key },
      })
    ).status,
    401,
  );
  receiver.policy("peer_meet", "off");
  await assert.rejects(peer.tool.run({ ...args, id: randomUUID() }));
});

test("Gmail PDF → editable copy → approved outbound attachment, with version checks for Drive", async (t) => {
  const db = openStore();
  t.after(() => db.close());
  const draft = await PDFDocument.create();
  draft.addPage();
  const bytes = Buffer.from(await draft.save());
  const context = { files: db.organizer, space: "main" };
  let rawSent,
    version = "1";
  const api = googleTools(
    async () => "fixture-credential",
    async (url, opts) => {
      assert.equal(url.origin, "https://www.googleapis.com");
      const p = url.pathname;
      if (p.endsWith("/messages/msg"))
        return json({
          id: "msg",
          payload: {
            headers: [{ name: "Subject", value: "신청" }],
            parts: [
              {
                filename: "신청.pdf",
                mimeType: "application/pdf",
                body: { size: bytes.length, attachmentId: "att" },
              },
            ],
          },
        });
      if (p.endsWith("/attachments/att"))
        return json({ size: bytes.length, data: bytes.toString("base64url") });
      if (p.endsWith("/messages/send")) {
        rawSent = Buffer.from(
          JSON.parse(opts.body).raw,
          "base64url",
        ).toString();
        return json({ id: "sent" });
      }
      if (
        p.endsWith("/drive/v3/files/file") &&
        url.searchParams.get("alt") === "media"
      )
        return new Response(bytes);
      if (p.endsWith("/drive/v3/files/file"))
        return json({
          id: "file",
          version,
          name: "신청.pdf",
          mimeType: "application/pdf",
        });
      throw Error("unexpected API");
    },
  );
  const use = (name, a) => {
    const d = api.find((t) => t.name === name);
    return d.run(d.parameters.parse(a), false, context);
  };
  assert.equal(
    (await use("mail_read", { id: "msg" })).attachments[0].id,
    "att",
  );
  const saved = await use("mail_import_pdf", {
    message: "msg",
    attachment: "att",
    name: "신청.pdf",
  });
  const msg = {
    to: "reader@example.com",
    subject: "신청",
    text: "첨부합니다.",
  };
  assert.equal(
    (
      await use("mail_send", {
        ...msg,
        attachment: { source: "library", id: saved.id, name: saved.title },
      })
    ).messageId,
    "sent",
  );
  assert.ok(
    rawSent.includes("filename*=UTF-8''" + encodeURIComponent("신청.pdf")),
  );
  const ref = { source: "drive", id: "file", name: "신청.pdf", version };
  await use("mail_send", { ...msg, attachment: ref });
  version = "2";
  rawSent = null;
  await assert.rejects(use("mail_send", { ...msg, attachment: ref }));
  assert.equal(rawSent, null);
});
test("removing connected memories removes dependent history and suggestions, preserving owner notes", (t) => {
  const db = openStore();
  t.after(() => db.close());
  db.save("주인 입력");
  db.save("메일 요약", "google");
  db.finish("메일", "본문", true);
  db.entry("assistant", "본문", "main", true);
  const g = db.organizer.addItem({
    kind: "goal",
    title: "메일에서 확인",
    body: "내용",
  });
  db.tagGoogle(g.id);
  db.organizer.configureFeed("제안");
  const feed = db.organizer.nextFeed(Date.now());
  db.organizer.saveIdea(feed, "제안 내용");
  assert.equal(db.historyUsesGoogle(), true);
  db.transaction(() => db.forgetGoogle());
  assert.equal(db.historyUsesGoogle(), false);
  assert.equal(db.messages().length, 0);
  assert.deepEqual(
    db.list().map((n) => n.text),
    ["주인 입력"],
  );
  assert.deepEqual(db.organizer.list().items, []);
});

test("ChatGPT subscription transport requests client tools, waits for stream completion and preserves the approval round-trip", async () => {
  const { personalPlanModel } = await import("../app/mac/chatgpt-model.mjs");
  const { createChat, tool } = await import("@personal-assistant/chat-agent");
  const { z } = await import("zod");
  let steps = 0,
    calls = 0;
  const model = personalPlanModel(
    "test-plan",
    async () => "sample",
    async (url, init) => {
      const request = JSON.parse(init.body);
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer sample",
      );
      assert.equal(request.store, false);
      assert.equal(request.stream, true);
      assert.equal(request.tools, undefined);
      assert.equal(request.previous_response_id, undefined);
      assert.equal(request.input[0].type, "additional_tools");
      const output =
        steps++ === 0
          ? [
              {
                type: "function_call",
                id: "fc_1",
                call_id: "call_one",
                name: "remember",
                arguments: '{"text":"주말"}',
                status: "completed",
              },
            ]
          : [
              {
                type: "message",
                id: "msg_ok",
                role: "assistant",
                status: "completed",
                content: [
                  { type: "output_text", text: "기억했어요.", annotations: [] },
                ],
              },
            ];
      if (steps === 2)
        assert.ok(
          request.input.some(
            (i) =>
              i.type === "function_call_output" && i.call_id === "call_one",
          ),
        );
      const response = {
        id: "resp_" + steps,
        object: "response",
        status: "completed",
        created_at: 0,
        model: "test-plan",
        output,
        usage: {
          input_tokens: 2,
          output_tokens: 2,
          total_tokens: 4,
          input_tokens_details: {},
          output_tokens_details: {},
        },
      };
      const event = {
        type: "response.completed",
        sequence_number: 0,
        response,
      };
      return new Response("data: " + JSON.stringify(event) + "\n\n", {
        headers: { "content-type": "text/event-stream" },
      });
    },
  );
  const agent = createChat({
    model,
    tools: [
      {
        access: "confirm",
        tool: tool({
          name: "remember",
          description: "기억",
          parameters: z.object({ text: z.string() }),
          execute: async () => {
            calls++;
            return "saved";
          },
        }),
      },
    ],
  });
  const pending = await agent.send("기억해");
  assert.equal(pending.status, "approval_required");
  assert.equal(calls, 0);
  assert.equal(
    (await agent.decide(pending.requests[0].id, "approve")).text,
    "기억했어요.",
  );
  assert.equal(calls, 1);
  assert.equal(steps, 2);
});

test(
  "merchant checkout binds the Korean total and refuses a second submission across browser sessions",
  { skip: !process.env.JJOKJI_TEST_BROWSER },
  async (t) => {
    const { createServer } = await import("node:http");
    const { createBrowserSandbox } =
      await import("../app/mac/browser-sandbox.mjs");
    const db = openStore();
    t.after(() => db.close());
    let submits = 0,
      price = "₩12,000";
    const site = createServer((req, res) => {
      res.setHeader("content-type", "text/html; charset=utf-8");
      if (req.url === "/charged") {
        submits++;
        res.end("<p>완료 T-1830</p>");
        return;
      }
      res.end(
        '<main><h1>주문 검토</h1><p id="items">산책 지도 한 장</p><span id="reference">ORDER-08</span><p id="total">' +
          price +
          '</p><form method="post" action="/charged"><button type="submit">결제</button></form></main>',
      );
    }).listen(0, "127.0.0.1");
    await once(site, "listening");
    t.after(() => new Promise((r) => site.close(r)));
    const url = "http://127.0.0.1:" + site.address().port + "/";
    const sites = [
      {
        url,
        checkout: {
          path: "/",
          merchant: "지도 연습장",
          currency: "KRW",
          locale: "ko-KR",
          limit: 15000,
          total: "#total",
          items: "#items",
          reference: "#reference",
          submit: "button",
        },
      },
    ];
    const open = () =>
      createBrowserSandbox({
        headless: true,
        sites,
        claimCheckout: (d) => db.claimCheckout(d),
      });
    let browser = open();
    t.after(() => browser.close());
    const snapshot = await browser.open(url);
    const q = await browser.quote();
    assert.equal(q.total, "₩12,000");
    assert.match(browser.checkoutDetail(q.quote), /ORDER-08/);
    await assert.rejects(
      browser.act({
        ref: snapshot.controls.find((c) => c.label === "결제").ref,
        stamp: snapshot.stamp,
        operation: "click",
        value: null,
      }),
    );
    assert.equal(submits, 0);
    assert.equal((await browser.checkout(q.quote)).status, "submitted");
    const result = await browser.read("완료");
    assert.match(result.page, /T-1830/);
    assert.equal(submits, 1);
    await browser.close();
    browser = open();
    await browser.open(url);
    const again = await browser.quote();
    await assert.rejects(browser.checkout(again.quote), /이미 제출/);
    price = "₩16,000";
    await browser.close();
    browser = open();
    await browser.open(url);
    await assert.rejects(browser.quote(), /한도/);
    assert.equal(submits, 1);
  },
);

test("a standing budget is granted only by the owner and counts an uncertain payment until reconciliation", (t) => {
  const db = openStore();
  t.after(() => db.close());
  const o = db.organizer;
  const merchant = { location: "seller", currency: "KRW", limit: 30000 };
  const spend = (ref, n) =>
    db.transaction(() => o.spend(merchant, { order: ref, amount: n }));
  assert.throws(() => spend("A", 5000));
  o.spending(merchant, 10000, 15000, Date.now() + 60000);
  spend("A", 7000);
  assert.equal(o.allowance("seller").remaining, 8000);
  assert.throws(() => spend("A", 7000));
  assert.equal(o.allowance("seller").remaining, 8000);
  assert.throws(() => spend("B", 8001));
  assert.throws(() => spend("C", 12000));
  o.revokeBudget("seller");
  assert.throws(() => spend("B", 1));
});

test("remembered site logins persist only encrypted secure exact-host cookies", async (t) => {
  const { DatabaseSync } = await import("node:sqlite");
  const { siteSessions } = await import("../app/mac/site-sessions.mjs");
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const cookies = siteSessions(db, async () => Buffer.alloc(32, 7));
  const row = {
    name: "session",
    value: "test-session-value",
    domain: "merchant.example",
    path: "/",
    expires: -1,
    secure: true,
    httpOnly: true,
    sameSite: "Lax",
  };
  await cookies.save("https://merchant.example", [
    row,
    { ...row, name: "other", domain: "external.example" },
    { ...row, secure: false },
  ]);
  assert.deepEqual(await cookies.read("https://merchant.example"), [row]);
  assert.deepEqual(await cookies.read("https://other.example"), []);
  assert.ok(
    !Buffer.from(
      db.prepare("SELECT cipher FROM site_sessions").get().cipher,
    ).includes(row.value),
  );
  cookies.remove("https://merchant.example");
  assert.deepEqual(cookies.origins(), []);
});

test("images travel through the public client and stay private to the active space", async (t) => {
  const { readFile } = await import("node:fs/promises");
  const { createChatClient } = await import("../packages/chat-client/index.js");
  const owner = "files-owner".repeat(4),
    server = createService({ token: owner }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((r) => server.close(r)));
  const baseURL = "http://127.0.0.1:" + server.address().port;
  const api = createChatClient({ baseURL, token: owner });
  const bytes = await readFile(
    new URL("../app/desktop/ui/avatar.png", import.meta.url),
  );
  const item = await api.importFile("비서.png", bytes, "main", "image/png");
  assert.deepEqual(Buffer.from(await api.downloadFile(item.id)), bytes);
  const response = await fetch(baseURL + "/files/" + item.id, {
    headers: { authorization: "Bearer " + owner },
  });
  assert.equal(response.headers.get("content-type"), "image/png");
  await response.arrayBuffer();
  assert.equal((await api.state()).organizer.items[0].kind, "image");
  await assert.rejects(
    api.importFile("bad.png", Buffer.from("<svg/>"), "main", "image/png"),
  );
  await api.manage({ action: "spaceCreate", title: "다른 대화" });
  await assert.rejects(api.downloadFile(item.id));
  await assert.rejects(
    api.importFile("다른 공간.png", bytes, "main", "image/png"),
  );
});

test("a private host keeps the same pairing key after restarting", async (t) => {
  const { pairingKey } = await import("../app/mac/pairing.mjs");
  const { stat } = await import("node:fs/promises");
  const dir = await mkdtemp(join(tmpdir(), "jjokji-key-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const first = pairingKey(dir, "");
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(pairingKey(dir, ""), first);
  assert.equal((await stat(join(dir, "connection-key"))).mode & 0o777, 0o600);
});

test("a scheduled tool carries its approved arguments to the worker exactly once", async (t) => {
  const { createChatHost } = await import("../app/mac/host.mjs");
  const { createChatClient } = await import("../packages/chat-client/index.js");
  const { streamModel, textReply } = await import("./stream-model.mjs");
  const { z } = await import("zod");
  const calls = [];
  let first = true;
  const scheduled = {
    tool: "mail_send",
    at: after(2200),
    expires: after(12000),
    arguments: JSON.stringify({ to: "test@example.com" }),
  };
  const model = streamModel(() => {
    if (first) {
      first = false;
      return {
        output: [
          {
            type: "function_call",
            callId: "schedule",
            name: "schedule_action",
            arguments: JSON.stringify(scheduled),
          },
        ],
      };
    }
    return { output: textReply("예약했어요.") };
  });
  const token = "fixture-owner".repeat(3);
  const server = createChatHost({
    token,
    model,
    tools: [
      {
        name: "mail_send",
        title: "메일",
        description: "메일",
        scope: "테스트",
        mustConfirm: true,
        parameters: z.object({ to: z.email() }),
        summary: (a) => a.to,
        run: (a) => {
          calls.push(a.to);
          return { id: "mail-receipt" };
        },
      },
    ],
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await server.resourcesClosed;
  });
  const api = createChatClient({
    token,
    baseURL: "http://127.0.0.1:" + server.address().port,
  });
  const request = await api.send("이 메일을 예약해 줘");
  assert.equal(request.approvals[0].tool, "schedule_action");
  assert.match(request.approvals[0].display, /test@example.com/);
  assert.deepEqual(calls, []);
  const posted = await api.decide(request.approvals[0].id, "approve");
  assert.equal(posted.organizer.jobs[0].status, "waiting");
  const deadline = Date.now() + 8000;
  let state;
  do {
    await new Promise((r) => setTimeout(r, 150));
    state = await api.state();
  } while (
    state.organizer.jobs[0].status === "waiting" &&
    Date.now() < deadline
  );
  assert.deepEqual(calls, ["test@example.com"]);
  assert.equal(state.organizer.jobs[0].status, "done");
  assert.match(state.organizer.jobs[0].result, /mail-receipt/);
});

test("a private room discloses its avatar only while a paired contact has permission", (t) => {
  return import("../app/mac/room.mjs").then(async ({ roomDirectory }) => {
    const db = openStore();
    t.after(() => db.close());
    const peers = new Map([
      ["friend", { key: "separate", url: "https://peer.example/peer/me" }],
    ]);
    const host = roomDirectory(peers, db);
    const incoming = {
      kind: "visit",
      avatar: { name: "손님", color: "sky", shape: "hare" },
    };
    assert.throws(() => host.receive("friend", incoming));
    db.organizer.set("room:friend", "on");
    assert.throws(() =>
      db.organizer.updateProfile({ name: "루프리", color: "leaf", shape: "fox" }),
    );
    db.organizer.collect("fox");
    db.organizer.updateProfile({ name: "여우", color: "berry", shape: "fox" });
    const guest = roomDirectory(peers, db, async (url, opts) =>
      Response.json(host.receive("friend", JSON.parse(opts.body))),
    );
    assert.deepEqual((await guest.visit("friend")).avatar, {
      name: "여우",
      color: "berry",
      shape: "fox",
    });
    assert.equal(host.guests().length, 1);
    db.organizer.set("room:friend", "off");
    assert.deepEqual(host.guests(), []);
    await assert.rejects(guest.visit("friend"));
  });
});

test("a Gmail reply binds the approved address and subject to the original thread", async () => {
  let sent;
  const defs = googleTools(
    async () => "test",
    async (url, opts) => {
      if (url.pathname.endsWith("/messages/original"))
        return Response.json({
          threadId: "thread",
          payload: {
            headers: [
              { name: "Subject", value: "문의" },
              { name: "From", value: "담당자 <reply@example.com>" },
              { name: "Message-ID", value: "<original@service.example>" },
            ],
          },
        });
      sent = JSON.parse(opts.body);
      return Response.json({ id: "sent", threadId: "thread" });
    },
  );
  const reply = defs.find((x) => x.name === "mail_reply"),
    args = {
      original: "original",
      to: "reply@example.com",
      subject: "Re: 문의",
      text: "확인했어요.",
      attachment: null,
    };
  await assert.rejects(reply.run({ ...args, to: "someone@example.com" }));
  assert.equal(sent, undefined);
  const result = await reply.run(reply.parameters.parse(args));
  assert.equal(result.thread, "thread");
  assert.equal(sent.threadId, "thread");
  assert.match(
    Buffer.from(sent.raw, "base64url").toString(),
    /In-Reply-To: <original@service.example>/,
  );
});

test("revoking a queued action stops it before the provider receives a request", async (t) => {
  const { startWatches } = await import("../app/mac/watches.mjs");
  const db = openStore(":memory:", [
    { id: "mail_send", title: "메일", scope: "테스트", initial: "ask" },
  ]);
  t.after(() => db.close());
  db.organizer.scheduleAction({
    title: "메일",
    tool: "mail_send",
    args: {},
    at: new Date().toISOString(),
    expires: after(10000),
  });
  db.policy("mail_send", "off");
  let calls = 0;
  const updated = Promise.withResolvers();
  const stop = startWatches(
    db,
    {},
    () => updated.resolve(),
    undefined,
    async () => {
      calls++;
    },
  );
  const time = setTimeout(
    () => updated.reject(Error("worker timed out")),
    7000,
  );
  try {
    await updated.promise;
    assert.equal(calls, 0);
    assert.equal(db.organizer.list().jobs[0].status, "blocked");
  } finally {
    clearTimeout(time);
    await stop();
  }
});
