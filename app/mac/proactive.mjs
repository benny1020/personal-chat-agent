// Proactive-suggestion pipeline, modelled on observable Muse behaviour:
// signals -> candidates -> scoring/filtering -> delivery decision -> feedback.
// The model only drafts a candidate; this code decides whether to stay quiet.

export const QUIET_START = 21 * 60 + 30; // 21:30
export const QUIET_END = 6 * 60 + 30; // 06:30

export function loginGuidance(origin) {
  const site = origin || "이 사이트";
  return (
    `${site}\n` +
    "로그인이 필요해요. 아이폰에서 브라우저를 열거나 맥의 Chrome에서 직접 입력해 주세요. " +
    "비밀번호는 채팅에 보내지 마세요. 입력한 뒤 계속을 누르면 같은 화면에서 이어서 확인할게요."
  );
}

export function candidateFromFeed(due, now = Date.now()) {
  const goals = due.goals ?? [];
  if (!due.preference || goals.length === 0) return null;
  return {
    title: "오늘의 제안",
    evidence: goals.map((g) => g.title).join(", "),
    dedupeKey: `feed:${due.space}:${goals.map((g) => g.id).sort().join(",")}`,
    relevance: 0.9,
    urgency: 0.5,
    actionability: 0.8,
    interruptionCost: 0.2,
    expiresAt: now + 12 * 60 * 60 * 1000,
    // A feed time the user picked themselves is explicit consent to that
    // time, so quiet hours do not override it.
    userScheduled: Boolean(due.clock),
  };
}

export function scoreCandidate(candidate, ignoredCount = 0) {
  return (
    candidate.relevance * 3 +
    candidate.urgency * 2 +
    candidate.actionability * 2 -
    candidate.interruptionCost -
    0.8 * ignoredCount // silence lowers the next score; it is not consent
  );
}

function inQuietHours(now) {
  const d = new Date(now);
  const minutes = d.getHours() * 60 + d.getMinutes();
  return minutes >= QUIET_START || minutes < QUIET_END;
}

/**
 * history: { sent: Map<dedupeKey, sentAtMs>, ignored: Map<dedupeKey, count> }
 * Returns { send: [candidate?], held: [{candidate, reason}] }.
 * At most one proactive message per run.
 */
export function decideProactive(candidates, { now = Date.now(), history, blocked = new Set(), threshold = 3 } = {}) {
  const sent = history?.sent ?? new Map();
  const ignored = history?.ignored ?? new Map();
  const send = [];
  const held = [];
  for (const candidate of candidates.filter(Boolean)) {
    const score = scoreCandidate(candidate, ignored.get(candidate.dedupeKey) ?? 0);
    if (!candidate.evidence) held.push({ candidate, reason: "no evidence" });
    else if (candidate.expiresAt < now) held.push({ candidate, reason: "expired" });
    else if (!candidate.userScheduled && inQuietHours(now))
      held.push({ candidate, reason: "quiet hours" });
    else if (blocked.has(candidate.dedupeKey))
      held.push({ candidate, reason: "user blocked this topic" });
    else if (sent.has(candidate.dedupeKey) && now - sent.get(candidate.dedupeKey) < 86400000)
      held.push({ candidate, reason: "already suggested in the last day" });
    else if (score <= threshold)
      held.push({ candidate, reason: `score ${score.toFixed(2)} <= ${threshold}` });
    else send.push(candidate);
  }
  send.sort(
    (a, b) =>
      scoreCandidate(b, ignored.get(b.dedupeKey) ?? 0) -
      scoreCandidate(a, ignored.get(a.dedupeKey) ?? 0),
  );
  held.push(...send.slice(1).map((candidate) => ({ candidate, reason: "another candidate won this run" })));
  return { send: send.slice(0, 1), held };
}
