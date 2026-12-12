// Habit-nudge flow, modelled on observable Muse behaviour: ask what the
// habit is, when/where it triggers, and what to do instead, then nudge
// *before* the trigger time with a tappable check-in. Pure and testable;
// delivery goes through the proactive pipeline (proactive.mjs), whose
// feedback gate lowers the score when nudges are ignored.

const QUESTIONS = [
  ["habit", "어떤 습관을 끊고 싶으세요?"],
  ["trigger", "보통 언제, 어디서, 어떤 기분일 때 그 습관이 나오나요?"],
  ["replacement", "그 순간 대신 할 행동은 뭐가 좋을까요?"],
  ["triggerTime", "트리거가 시작되는 시각을 알려주시면 그 전에 먼저 알려드릴게요. 예: 23:00"],
];

/** Next unanswered question in the intake flow, or null when complete. */
export function nextHabitQuestion(partial = {}) {
  for (const [field, question] of QUESTIONS)
    if (!partial[field]) return { field, question };
  return null;
}

function parseClock(clock) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(clock ?? "");
  if (!match) throw new Error(`시각 형식이 올바르지 않습니다: ${clock}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

function formatClock(minutes) {
  const wrapped = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
}

/**
 * Build the nudge plan once intake is complete. The nudge fires
 * leadMinutes before the trigger; because the user set the time
 * themselves, quiet hours do not suppress it (same rule as the feed).
 */
export function planHabitNudge({ habit, trigger, replacement, triggerTime, leadMinutes = 30 }) {
  const missing = nextHabitQuestion({ habit, trigger, replacement, triggerTime });
  if (missing) throw new Error(`습관 넛지 정보가 부족합니다: ${missing.field}`);
  const nudgeTime = formatClock(parseClock(triggerTime) - leadMinutes);
  const message =
    `${triggerTime}쯤 ${trigger} 때 ${habit} 습관이 나오기 쉬운 시간이에요. ` +
    `오늘은 대신 ${replacement} 해보는 건 어때요?\n` +
    `[[options: 해볼게요 | 오늘은 어려워요 | 넛지 그만 보내주세요]]`;
  return { habit, trigger, replacement, triggerTime, nudgeTime, message };
}

/** Proactive-pipeline candidate for tonight's nudge. */
export function candidateFromHabit(plan, now = Date.now()) {
  return {
    title: "습관 넛지",
    evidence: `${plan.habit} / ${plan.trigger} / 대신: ${plan.replacement}`,
    dedupeKey: `habit:${plan.habit}:${plan.triggerTime}`,
    relevance: 0.9,
    urgency: 0.8,
    actionability: 0.9,
    interruptionCost: 0.2,
    expiresAt: now + 2 * 60 * 60 * 1000,
    userScheduled: true,
    message: plan.message,
  };
}
