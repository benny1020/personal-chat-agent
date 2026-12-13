import assert from "node:assert/strict";
import test from "node:test";
import {
  HANDOFF_REMINDER_MS,
  HANDOFF_WAIT_MS,
  createHandoffTracker,
  createLoginHandoff,
  handoffStartMessage,
  sanitizeOrigin,
} from "../app/mac/login-handoff.mjs";

const T0 = Date.parse("2026-12-13T11:23:00+09:00");
const start = (over = {}) =>
  createLoginHandoff({ id: "a1", origin: "https://nid.naver.com/login?x=1", now: T0, ...over });

test("start guidance states site, wait limit, security rule and resume", () => {
  assert.equal(
    handoffStartMessage("https://nid.naver.com"),
    "https://nid.naver.com\n" +
      "로그인이 필요해요. 아이폰에서 브라우저를 열거나 맥의 Chrome에서 직접 입력해 주세요. " +
      "아이디와 비밀번호는 채팅에 보내지 마세요. 입력하실 때까지 최대 2시간 기다릴게요. " +
      "입력한 뒤 계속을 누르면 같은 화면에서 이어서 확인할게요.",
  );
  const h = start();
  assert.equal(h.view(T0).status, "waiting");
  assert.equal(h.view(T0).expiresAt, T0 + HANDOFF_WAIT_MS);
  assert.equal(h.view(T0).remainingMs, HANDOFF_WAIT_MS);
});

test("security: only scheme+host survive; no credential-shaped fields", () => {
  assert.equal(sanitizeOrigin("https://user:pw@nid.naver.com/login?token=abc"), "https://nid.naver.com");
  assert.equal(sanitizeOrigin("javascript:alert(1)"), null);
  assert.equal(sanitizeOrigin("not a url"), null);
  const view = start().view(T0);
  assert.equal(view.origin, "https://nid.naver.com");
  assert.deepEqual(
    Object.keys(view).sort(),
    ["expiresAt", "finishedAt", "id", "origin", "remainingMs", "remindedAt", "reminderAt", "startedAt", "status"],
  );
  assert.throws(() => createLoginHandoff({ id: "x", origin: "javascript:x", now: T0 }), /사이트 주소/);
});

test("exactly one reminder, about 12 minutes in, while still waiting", () => {
  const h = start();
  assert.equal(h.dueReminder(T0 + HANDOFF_REMINDER_MS - 1), null);
  assert.match(h.dueReminder(T0 + HANDOFF_REMINDER_MS), /아직 열려 있어요/);
  assert.equal(h.view(T0 + HANDOFF_REMINDER_MS).status, "reminded");
  assert.equal(h.dueReminder(T0 + HANDOFF_REMINDER_MS + 60000), null);
});

test("expiry closes the wait and offers restart; late resume is refused", () => {
  const h = start();
  assert.equal(h.dueExpiry(T0 + HANDOFF_WAIT_MS - 1), null);
  const message = h.dueExpiry(T0 + HANDOFF_WAIT_MS);
  assert.match(message, /만료돼서 입력 화면을 닫았어요/);
  assert.match(message, /\[\[options: 로그인 다시 시작하기 \| 나중에 하기\]\]/);
  assert.equal(h.view(T0 + HANDOFF_WAIT_MS).status, "expired");
  assert.equal(h.resume(T0 + HANDOFF_WAIT_MS + 1), null);
  assert.equal(h.dueReminder(T0 + HANDOFF_WAIT_MS + 1), null);
});

test("resume confirms input and continues in the same session", () => {
  const h = start();
  h.dueReminder(T0 + HANDOFF_REMINDER_MS);
  assert.equal(
    h.resume(T0 + HANDOFF_REMINDER_MS + 1000),
    "https://nid.naver.com 로그인 입력을 확인했어요. 같은 화면에서 이어서 확인할게요.",
  );
  assert.equal(h.status, "resumed");
  assert.equal(h.cancel(T0 + HANDOFF_WAIT_MS), null);
  assert.equal(h.dueExpiry(T0 + HANDOFF_WAIT_MS), null);
});

test("cancel suppresses re-offering the same site for a day", () => {
  const tracker = createHandoffTracker();
  const h = tracker.start("a1", "https://nid.naver.com/login", T0);
  assert.match(h.cancel(T0 + 60000), /다시 제안하지 않을게요/);
  tracker.suppress(h.origin, T0 + 60000);
  assert.equal(tracker.shouldOffer("https://nid.naver.com/other", T0 + 3600000), false);
  assert.equal(tracker.shouldOffer("https://example.com", T0 + 3600000), true);
  assert.equal(tracker.shouldOffer("https://nid.naver.com", T0 + 25 * 3600000), true);
  assert.equal(tracker.view(T0).status, "cancelled");
});
