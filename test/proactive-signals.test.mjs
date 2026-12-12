import assert from "node:assert/strict";
import test from "node:test";
import {
  candidateFromCalendar,
  candidateFromFeed,
  candidateFromMail,
  candidateFromUnfinished,
  collectProactiveCandidates,
  decideProactive,
} from "../app/mac/proactive.mjs";

const HOUR = 60 * 60 * 1000;
const now = new Date(2026, 11, 12, 19, 0).getTime(); // 19:00, outside quiet hours

const mail = {
  id: "m1",
  from: "김민수",
  subject: "내일 회의 자료 확인 부탁드려요",
  receivedAt: now - 26 * HOUR,
  unread: true,
  needsReply: true,
};

test("unread mail needing a reply becomes a candidate with exact wording", () => {
  const candidate = candidateFromMail(mail, now);
  assert.equal(candidate.dedupeKey, "mail:m1");
  assert.equal(candidate.evidence, "김민수 — 내일 회의 자료 확인 부탁드려요");
  assert.equal(
    candidate.message,
    '김민수님 메일에 아직 답장이 없어요: "내일 회의 자료 확인 부탁드려요"\n' +
      "[[options: 답장 초안 써줘 | 나중에 다시 알려줘 | 이 메일은 무시해줘]]",
  );
  assert.equal(decideProactive([candidate], { now }).send.length, 1);
});

test("read mail, FYI mail and evidence-less mail stay quiet", () => {
  assert.equal(candidateFromMail({ ...mail, unread: false }, now), null);
  assert.equal(candidateFromMail({ ...mail, needsReply: false }, now), null);
  assert.equal(candidateFromMail({ ...mail, subject: "" }, now), null);
  assert.equal(candidateFromMail(null, now), null);
});

test("mail urgency grows with age and caps", () => {
  const fresh = candidateFromMail({ ...mail, receivedAt: now }, now);
  const stale = candidateFromMail({ ...mail, receivedAt: now - 72 * HOUR }, now);
  assert.equal(fresh.urgency, 0.5);
  assert.equal(stale.urgency, 0.95);
});

test("prep-worthy events surface a day ahead, plain events only near start", () => {
  const prep = candidateFromCalendar(
    { id: "e1", title: "제품 리뷰", startsAt: now + 20 * HOUR, location: "회의실 A", prepNeeded: true },
    now,
  );
  assert.equal(prep.dedupeKey, "calendar:e1");
  assert.equal(
    prep.message,
    '20시간 뒤 "제품 리뷰" 일정이 있어요 (회의실 A). 미리 준비할 게 있을까요?\n' +
      "[[options: 준비 도와줘 | 괜찮아요 | 이런 알림 그만 보내줘]]",
  );
  assert.equal(prep.expiresAt, now + 20 * HOUR);

  const plainFar = { id: "e2", title: "점심", startsAt: now + 5 * HOUR };
  assert.equal(candidateFromCalendar(plainFar, now), null);
  const plainNear = candidateFromCalendar({ ...plainFar, startsAt: now + 30 * 60000 }, now);
  assert.match(plainNear.message, /^30분 뒤 "점심" 일정이 있어요\./);
  assert.equal(candidateFromCalendar({ ...plainFar, startsAt: now - HOUR }, now), null);
});

test("unfinished requests nudge only after a day, with exact wording", () => {
  const request = {
    id: "r1",
    title: "항공권 가격 비교",
    requestedAt: now - 3 * 24 * HOUR,
    status: "waiting",
  };
  const candidate = candidateFromUnfinished(request, now);
  assert.equal(candidate.dedupeKey, "unfinished:r1");
  assert.equal(
    candidate.message,
    '3일 전에 부탁하신 "항공권 가격 비교"이 아직 끝나지 않았어요. 이어서 할까요?\n' +
      "[[options: 이어서 해줘 | 취소해줘 | 나중에 다시 알려줘]]",
  );
  assert.equal(candidateFromUnfinished({ ...request, requestedAt: now - 2 * HOUR }, now), null);
  assert.equal(candidateFromUnfinished({ ...request, status: "done" }, now), null);
});

test("collector dedupes by key and sorts best first across sources", () => {
  const feed = candidateFromFeed(
    {
      space: "main",
      preference: "습관 끊기",
      clock: null,
      goals: [{ id: "g1", title: "자기 전 핸드폰 끊기" }],
    },
    now,
  );
  const candidates = collectProactiveCandidates(
    {
      mail: [mail, mail], // same mail twice -> one candidate
      events: [{ id: "e1", title: "제품 리뷰", startsAt: now + HOUR, prepNeeded: true }],
      unfinished: [
        { id: "r1", title: "항공권 가격 비교", requestedAt: now - 48 * HOUR, status: "blocked" },
      ],
      extra: [feed],
    },
    now,
  );
  assert.deepEqual(
    candidates.map((c) => c.dedupeKey),
    ["calendar:e1", "mail:m1", "unfinished:r1", "feed:main:g1"],
  );
  // All sources compete in one gate run: exactly one message goes out.
  const decision = decideProactive(candidates, { now });
  assert.equal(decision.send.length, 1);
  assert.equal(decision.send[0].dedupeKey, "calendar:e1");
  assert.equal(decision.held.length, 3);
});

test("quiet hours hold mail candidates like any unscheduled suggestion", () => {
  const late = new Date(2026, 11, 12, 23, 0).getTime();
  const decision = decideProactive([candidateFromMail(mail, late)], { now: late });
  assert.equal(decision.send.length, 0);
  assert.equal(decision.held[0].reason, "quiet hours");
});
