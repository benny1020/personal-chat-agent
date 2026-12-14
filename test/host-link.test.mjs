import assert from "node:assert/strict";
import test from "node:test";
import {
  BACKOFF_CAP_MS,
  EVENT_TYPES,
  HEARTBEAT_MS,
  createHostLink,
  heartbeatDue,
  makeEvent,
  nextBackoffMs,
} from "../app/mac/host-link.mjs";

const T0 = Date.parse("2026-12-14T09:06:00+09:00");
const flush = () => new Promise((resolve) => setImmediate(resolve));

function harness(execute = async () => "done") {
  let clock = T0;
  const sent = [];
  const link = createHostLink({
    deviceId: "mac-1",
    send: (message) => sent.push(message),
    execute,
    now: () => clock,
  });
  return { link, sent, setClock: (value) => (clock = value) };
}

test("event vocabulary is fixed at the nine contract types", () => {
  assert.deepEqual([...EVENT_TYPES], [
    "message.delta",
    "message.done",
    "approval.request",
    "approval.decided",
    "browser.handoff",
    "browser.resumed",
    "task.progress",
    "task.done",
    "proactive.offer",
  ]);
  assert.throws(() => makeEvent("run.started"), /알 수 없는 이벤트 타입/);
});

test("approval cards must carry summary, risk grade and expiry", () => {
  const card = makeEvent("approval.request", {
    runId: "r1",
    summary: "메일 발송",
    risk: "high",
    expiresAt: T0 + 60000,
  });
  assert.equal(card.risk, "high");
  assert.throws(() => makeEvent("approval.request", { summary: "x", expiresAt: T0 }), /위험 등급/);
  assert.throws(() => makeEvent("approval.request", { summary: "x", risk: "low" }), /만료 시각/);
  assert.throws(() => makeEvent("proactive.offer", { text: "x" }), /근거/);
});

test("handoff events keep only the origin", () => {
  const event = makeEvent("browser.handoff", { origin: "https://user:pw@nid.naver.com/login?token=x" });
  assert.equal(event.origin, "https://nid.naver.com");
});

test("registration carries identity only, no credential field", () => {
  const { link, sent } = harness();
  link.connect();
  assert.deepEqual(sent[0], { type: "host.register", deviceId: "mac-1" });
});

test("dispatch is accepted asynchronously and streams progress then done", async () => {
  const { link, sent } = harness(async (request) => `결과: ${request.instruction}`);
  link.connect();
  const receipt = link.receive({
    type: "run.dispatch",
    request: { runId: "r1", jobId: "cron-1", instruction: "브리핑", deliveryChatId: "main" },
  });
  assert.deepEqual(receipt, { status: 202, runId: "r1", duplicate: false, state: "running" });
  await flush();
  assert.equal(link.view("r1").status, "completed");
  assert.equal(link.view("r1").result, "결과: 브리핑");
  assert.deepEqual(
    sent.slice(1).map((m) => [m.type, m.state]),
    [
      ["task.progress", "started"],
      ["task.done", "completed"],
    ],
  );
});

test("run_id is the idempotency key: a re-sent dispatch never executes twice", async () => {
  let executions = 0;
  const { link } = harness(async () => ++executions);
  link.connect();
  const request = { runId: "r1", instruction: "작업" };
  link.receive({ type: "run.dispatch", request });
  const again = link.receive({ type: "run.dispatch", request });
  await flush();
  assert.equal(again.duplicate, true);
  assert.equal(executions, 1);
});

test("offline dispatches queue as 대기 중, flush in order on connect, then 놓쳤음 past deadline", async () => {
  const order = [];
  const { link, setClock } = harness(async (request) => order.push(request.runId));
  link.receive({ type: "run.dispatch", request: { runId: "a", instruction: "1", timeoutMs: 60000 } });
  link.receive({ type: "run.dispatch", request: { runId: "b", instruction: "2", timeoutMs: 60000 } });
  assert.equal(link.view("a").label, "대기 중");
  setClock(T0 + 61000);
  assert.equal(link.view("a").label, "놓쳤음");
  link.tick();
  assert.equal(link.view("a").status, "missed");
  link.connect();
  await flush();
  assert.deepEqual(order, []); // both missed their deadline while offline
  link.receive({ type: "run.dispatch", request: { runId: "c", instruction: "3" } });
  await flush();
  assert.deepEqual(order, ["c"]);
});

test("approval pauses the run and a resume decision continues it exactly once", async () => {
  const { link, sent } = harness(async (request, ctx) => {
    const decision = await ctx.requestApproval({
      summary: "결제",
      risk: "high",
      expiresAt: T0 + 60000,
    });
    return decision;
  });
  link.connect();
  link.receive({ type: "run.dispatch", request: { runId: "r1", instruction: "결제해" } });
  await flush();
  assert.equal(link.view("r1").label, "승인 대기");
  const card = sent.find((m) => m.type === "approval.request");
  assert.deepEqual([card.summary, card.risk, card.expiresAt], ["결제", "high", T0 + 60000]);
  assert.deepEqual(link.receive({ type: "run.resume", runId: "r1", decision: "approved" }), {
    runId: "r1",
    decision: "approved",
  });
  assert.equal(link.receive({ type: "run.resume", runId: "r1", decision: "rejected" }), null);
  await flush();
  assert.equal(link.view("r1").result, "approved");
});

test("an approval that expires while disconnected resolves as expired; late decisions are inert", async () => {
  const { link, setClock } = harness(async (request, ctx) =>
    ctx.requestApproval({ summary: "발송", risk: "high", expiresAt: T0 + 60000 }),
  );
  link.connect();
  link.receive({ type: "run.dispatch", request: { runId: "r1", instruction: "보내" } });
  await flush();
  link.disconnect();
  setClock(T0 + 61000);
  link.tick();
  await flush();
  assert.equal(link.view("r1").result, "expired");
  assert.equal(link.receive({ type: "run.resume", runId: "r1", decision: "approved" }), null);
});

test("reconnect backoff doubles to a cap and resets after a connection", () => {
  assert.equal(nextBackoffMs(0), 1000);
  assert.equal(nextBackoffMs(1), 2000);
  assert.equal(nextBackoffMs(3), 8000);
  assert.equal(nextBackoffMs(20), BACKOFF_CAP_MS);
  const { link } = harness();
  assert.equal(link.disconnect(), 1000);
  assert.equal(link.disconnect(), 2000);
  link.connect();
  assert.equal(link.disconnect(), 1000);
});

test("heartbeat proves liveness only; ping refreshes it", () => {
  const { link, setClock } = harness();
  link.connect();
  assert.equal(heartbeatDue(link.lastBeatAt, T0 + HEARTBEAT_MS - 1), false);
  assert.equal(heartbeatDue(link.lastBeatAt, T0 + HEARTBEAT_MS), true);
  setClock(T0 + HEARTBEAT_MS);
  assert.deepEqual(link.receive({ type: "ping" }), { type: "pong" });
  assert.equal(link.lastBeatAt, T0 + HEARTBEAT_MS);
});

test("executor failure is reported as a failed run, not swallowed", async () => {
  const { link, sent } = harness(async () => {
    throw new Error("도구 실패");
  });
  link.connect();
  link.receive({ type: "run.dispatch", request: { runId: "r1", instruction: "x" } });
  await flush();
  assert.equal(link.view("r1").status, "failed");
  assert.equal(link.view("r1").error, "도구 실패");
  assert.equal(sent.at(-1).state, "failed");
});
