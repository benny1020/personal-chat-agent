import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  eventNeedsPrep,
  googleProactiveSignals,
  mailNeedsReply,
} from "../app/mac/google-tools.mjs";
import { openOrganizer } from "../app/mac/organizer.mjs";
import { pollProactiveOnce } from "../app/mac/proactive-live.mjs";

const HOUR = 60 * 60 * 1000;
const now = new Date(2026, 11, 13, 10, 0).getTime(); // 10:00, outside quiet hours

function organizer(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE entries(id TEXT); CREATE TABLE turns(id TEXT);",
  );
  t.after(() => db.close());
  return { db, organizer: openOrganizer(db) };
}

test("reply/prep heuristics stay conservative", () => {
  assert.equal(
    mailNeedsReply({ from: "김민수", subject: "자료 확인 부탁드려요" }),
    true,
  );
  assert.equal(
    mailNeedsReply({ from: "noreply@shop.example", subject: "확인 부탁" }),
    false,
  );
  assert.equal(mailNeedsReply({ from: "김민수", subject: "공지" }), false);
  assert.equal(eventNeedsPrep({ title: "제품 발표" }), true);
  assert.equal(eventNeedsPrep({ title: "점심", location: "식당" }), true);
  assert.equal(eventNeedsPrep({ title: "점심" }), false);
});

test("google signals map Gmail metadata and Calendar events", async () => {
  const seen = [];
  const fetchSignals = googleProactiveSignals(
    async () => "fixture",
    async (url) => {
      seen.push(url.pathname + url.search);
      const json = (body) =>
        new Response(JSON.stringify(body), {
          headers: { "content-type": "application/json" },
        });
      if (url.pathname.endsWith("/messages"))
        return json({ messages: [{ id: "m1" }, { id: "m2" }] });
      if (url.pathname.endsWith("/messages/m1"))
        return json({
          id: "m1",
          labelIds: ["INBOX", "UNREAD"],
          internalDate: String(now - 26 * HOUR),
          snippet: "확인 부탁드려요",
          payload: {
            headers: [
              { name: "From", value: "김민수 <minsu@example.com>" },
              { name: "Subject", value: "회의 자료" },
            ],
          },
        });
      if (url.pathname.endsWith("/messages/m2"))
        return json({
          id: "m2",
          labelIds: ["INBOX", "UNREAD"],
          internalDate: String(now - HOUR),
          snippet: "영수증입니다",
          payload: {
            headers: [
              { name: "From", value: "no-reply@shop.example" },
              { name: "Subject", value: "주문 확인" },
            ],
          },
        });
      if (url.pathname.endsWith("/events"))
        return json({
          items: [
            {
              id: "e1",
              summary: "제품 발표",
              start: { dateTime: new Date(now + 5 * HOUR).toISOString() },
              location: "회의실 A",
            },
            { id: "e2", summary: "휴일", start: { date: "2026-12-14" } },
          ],
        });
      throw Error("unexpected " + url.pathname);
    },
  );
  const signals = await fetchSignals(now);
  assert.deepEqual(signals.mail, [
    {
      id: "m1",
      from: "김민수",
      subject: "회의 자료",
      receivedAt: now - 26 * HOUR,
      unread: true,
      needsReply: true,
    },
    {
      id: "m2",
      from: "no-reply@shop.example",
      subject: "주문 확인",
      receivedAt: now - HOUR,
      unread: true,
      needsReply: false,
    },
  ]);
  assert.deepEqual(signals.events, [
    {
      id: "e1",
      title: "제품 발표",
      startsAt: now + 5 * HOUR,
      location: "회의실 A",
      prepNeeded: true,
    },
  ]);
  assert.ok(seen.some((s) => s.includes("metadataHeaders=From&metadataHeaders=Subject")));
});

test("one failing google source does not sink the other", async () => {
  const fetchSignals = googleProactiveSignals(
    async () => "fixture",
    async (url) => {
      if (url.pathname.includes("/messages"))
        return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ items: [] }), {
        headers: { "content-type": "application/json" },
      });
    },
  );
  assert.deepEqual(await fetchSignals(now), { mail: [], events: [] });
});

test("poll delivers at most one idea, records delivery, dedupes re-polls", async (t) => {
  const { organizer: org } = organizer(t);
  const notices = [];
  const fetchSignals = async () => ({
    mail: [
      {
        id: "m1",
        from: "김민수",
        subject: "회의 자료 확인 부탁드려요",
        receivedAt: now - 26 * HOUR,
        unread: true,
        needsReply: true,
      },
    ],
    events: [],
  });
  const first = await pollProactiveOnce({
    organizer: org,
    fetchSignals,
    notify: async (title, body) => notices.push([title, body]),
    now,
  });
  assert.equal(first.sent, "mail:m1");
  assert.deepEqual(notices, [
    ["답장할 메일", '김민수님 메일에 아직 답장이 없어요: "회의 자료 확인 부탁드려요"'],
  ]);
  const ideas = org.list().items.filter((i) => i.kind === "idea");
  assert.equal(ideas.length, 1);
  assert.equal(ideas[0].dedupeKey, "mail:m1");
  assert.ok(!ideas[0].body.includes("[[options:"));

  // Same signal an hour later: held by the same-day delivery gate.
  const second = await pollProactiveOnce({
    organizer: org,
    fetchSignals,
    now: now + HOUR,
  });
  assert.equal(second.sent, null);
  assert.deepEqual(second.held, [
    { dedupeKey: "mail:m1", reason: "already suggested in the last day" },
  ]);
  assert.equal(org.list().items.filter((i) => i.kind === "idea").length, 1);
});

test("dismissing the idea feeds the ignored gate on later polls", async (t) => {
  const { organizer: org } = organizer(t);
  const fetchSignals = async () => ({
    mail: [
      {
        id: "m9",
        from: "김민수",
        subject: "검토 부탁드려요",
        receivedAt: now - 30 * HOUR,
        unread: true,
        needsReply: true,
      },
    ],
    events: [],
  });
  await pollProactiveOnce({ organizer: org, fetchSignals, now });
  const idea = org.list().items.find((i) => i.kind === "idea");
  org.manage({ action: "ideaFeedback", item: idea.id, feedback: "dismissed" });
  assert.equal(org.proactiveHistory("main").ignored.get("mail:m9"), 1);
});

test("unfinished local jobs poll even without a google account", async (t) => {
  const { db, organizer: org } = organizer(t);
  db.prepare(
    "INSERT INTO jobs(id,space,title,at,status) VALUES('j1','main','항공권 가격 비교',?,'waiting')",
  ).run(now - 3 * 24 * HOUR);
  db.prepare(
    "INSERT INTO jobs(id,space,title,at,status) VALUES('j2','main','내일 알림',?,'waiting')",
  ).run(now + 24 * HOUR);
  assert.deepEqual(org.unfinishedRequests("main", now), [
    {
      id: "j1",
      title: "항공권 가격 비교",
      requestedAt: now - 3 * 24 * HOUR,
      status: "waiting",
    },
  ]);
  const result = await pollProactiveOnce({ organizer: org, now });
  assert.equal(result.sent, "unfinished:j1");
});

test("a failing signal fetch still polls local sources", async (t) => {
  const { db, organizer: org } = organizer(t);
  db.prepare(
    "INSERT INTO jobs(id,space,title,at,status) VALUES('j1','main','자료 정리',?,'uncertain')",
  ).run(now - 2 * 24 * HOUR);
  const result = await pollProactiveOnce({
    organizer: org,
    fetchSignals: async () => {
      throw Error("disconnected");
    },
    now,
  });
  assert.equal(result.sent, "unfinished:j1");
});
