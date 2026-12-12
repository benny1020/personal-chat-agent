import assert from "node:assert/strict";
import test from "node:test";
import {
  candidateFromFeed,
  decideProactive,
  loginGuidance,
  scoreCandidate,
} from "../app/mac/proactive.mjs";

const at = (hour, minute = 0) => new Date(2026, 11, 12, hour, minute).getTime();
const due = {
  space: "main",
  preference: "자기 전 핸드폰 습관을 끊고 싶어요",
  clock: null,
  goals: [{ id: "g1", title: "자기 전 핸드폰 끊기" }],
};

test("login guidance matches the expected wording exactly", () => {
  assert.equal(
    loginGuidance("https://github.com"),
    "https://github.com\n로그인이 필요해요. 아이폰에서 브라우저를 열거나 맥의 Chrome에서 직접 입력해 주세요. 비밀번호는 채팅에 보내지 마세요. 입력한 뒤 계속을 누르면 같은 화면에서 이어서 확인할게요.",
  );
});

test("a goal-backed candidate is sent in the evening", () => {
  const candidate = candidateFromFeed(due, at(19, 38));
  const decision = decideProactive([candidate], { now: at(19, 38) });
  assert.equal(decision.send.length, 1);
  assert.equal(decision.send[0].evidence, "자기 전 핸드폰 끊기");
});

test("quiet hours hold unscheduled candidates, but not user-scheduled ones", () => {
  const held = decideProactive([candidateFromFeed(due, at(22))], { now: at(22) });
  assert.equal(held.send.length, 0);
  assert.equal(held.held[0].reason, "quiet hours");

  const scheduled = candidateFromFeed({ ...due, clock: "22:00" }, at(22));
  assert.equal(decideProactive([scheduled], { now: at(22) }).send.length, 1);
});

test("no evidence, expiry, blocking and same-day dedupe all hold", () => {
  const candidate = candidateFromFeed(due, at(19));
  const cases = [
    [{ ...candidate, evidence: "" }, {}],
    [{ ...candidate, expiresAt: at(18) }, {}],
    [candidate, { blocked: new Set([candidate.dedupeKey]) }],
    [candidate, { history: { sent: new Map([[candidate.dedupeKey, at(18)]]), ignored: new Map() } }],
  ];
  for (const [c, extra] of cases)
    assert.equal(decideProactive([c], { now: at(19), ...extra }).send.length, 0);
});

test("ignored feedback lowers the score until it is held", () => {
  const candidate = candidateFromFeed(due, at(19));
  assert.ok(scoreCandidate(candidate, 3) < scoreCandidate(candidate, 0));
  const decision = decideProactive([candidate], {
    now: at(19),
    history: { sent: new Map(), ignored: new Map([[candidate.dedupeKey, 3]]) },
  });
  assert.equal(decision.send.length, 0);
});

test("at most one proactive message per run", () => {
  const a = candidateFromFeed(due, at(19));
  const b = { ...a, dedupeKey: "feed:main:g2", urgency: 0.1 };
  const decision = decideProactive([b, a], { now: at(19) });
  assert.equal(decision.send.length, 1);
  assert.equal(decision.send[0].dedupeKey, a.dedupeKey);
});

test("no preference or no open goal means no candidate", () => {
  assert.equal(candidateFromFeed({ ...due, preference: "" }), null);
  assert.equal(candidateFromFeed({ ...due, goals: [] }), null);
});
