import assert from "node:assert/strict";
import test from "node:test";
import { candidateFromHabit, nextHabitQuestion, planHabitNudge } from "../app/mac/habit-nudge.mjs";
import { decideProactive } from "../app/mac/proactive.mjs";

const plan = () =>
  planHabitNudge({
    habit: "자기 전 핸드폰 보기",
    trigger: "침대에 누웠을",
    replacement: "핸드폰을 거실에 두고 책 읽기",
    triggerTime: "23:00",
  });

test("intake asks habit, trigger, replacement, then trigger time", () => {
  assert.equal(nextHabitQuestion({}).field, "habit");
  assert.equal(nextHabitQuestion({ habit: "x" }).field, "trigger");
  assert.equal(nextHabitQuestion({ habit: "x", trigger: "y" }).field, "replacement");
  assert.equal(nextHabitQuestion({ habit: "x", trigger: "y", replacement: "z" }).field, "triggerTime");
  assert.equal(nextHabitQuestion({ habit: "x", trigger: "y", replacement: "z", triggerTime: "23:00" }), null);
});

test("nudge fires 30 minutes before the trigger with golden wording", () => {
  const p = plan();
  assert.equal(p.nudgeTime, "22:30");
  assert.equal(
    p.message,
    "23:00쯤 침대에 누웠을 때 자기 전 핸드폰 보기 습관이 나오기 쉬운 시간이에요. " +
      "오늘은 대신 핸드폰을 거실에 두고 책 읽기 해보는 건 어때요?\n" +
      "[[options: 해볼게요 | 오늘은 어려워요 | 넛지 그만 보내주세요]]",
  );
});

test("nudge time wraps past midnight and rejects bad input", () => {
  assert.equal(planHabitNudge({ habit: "a", trigger: "b", replacement: "c", triggerTime: "00:15" }).nudgeTime, "23:45");
  assert.throws(() => planHabitNudge({ habit: "a" }), /부족합니다: trigger/);
  assert.throws(
    () => planHabitNudge({ habit: "a", trigger: "b", replacement: "c", triggerTime: "밤" }),
    /시각 형식/,
  );
});

test("candidate passes the proactive gate even in quiet hours, once a day", () => {
  const now = new Date("2026-12-12T22:30:00").getTime(); // quiet hours
  const candidate = candidateFromHabit(plan(), now);
  const first = decideProactive([candidate], { now, history: { sent: new Map(), ignored: new Map() } });
  assert.equal(first.send.length, 1);
  const again = decideProactive([candidate], {
    now: now + 60000,
    history: { sent: new Map([[candidate.dedupeKey, now]]), ignored: new Map() },
  });
  assert.equal(again.send.length, 0);
  assert.equal(again.held[0].reason, "already suggested in the last day");
});
