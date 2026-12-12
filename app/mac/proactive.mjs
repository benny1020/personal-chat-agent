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

// --- Candidate sources beyond the goal feed -------------------------------
// Mail, calendar and unfinished requests become candidates only when there
// is concrete evidence and something the user can act on now; everything
// else stays quiet. These are pure converters: live polling of Gmail /
// Calendar / the job queue feeds them, decideProactive() gates delivery.

const HOUR = 60 * 60 * 1000;

/** Unread mail that needs a reply. Read mail or FYI mail never nudges. */
export function candidateFromMail(mail, now = Date.now()) {
  if (!mail?.id || !mail.from || !mail.subject) return null;
  if (!mail.unread || !mail.needsReply) return null;
  const ageHours = Math.max(0, (now - mail.receivedAt) / HOUR);
  return {
    title: "답장할 메일",
    evidence: `${mail.from} — ${mail.subject}`,
    dedupeKey: `mail:${mail.id}`,
    relevance: 0.85,
    // A reply owed for a day is more urgent than one from an hour ago.
    urgency: Math.min(0.95, 0.5 + ageHours / 48),
    actionability: 0.9,
    interruptionCost: 0.3,
    expiresAt: now + 24 * HOUR,
    userScheduled: false,
    message:
      `${mail.from}님 메일에 아직 답장이 없어요: "${mail.subject}"\n` +
      "[[options: 답장 초안 써줘 | 나중에 다시 알려줘 | 이 메일은 무시해줘]]",
  };
}

/**
 * Upcoming event. Preparation-worthy events surface up to a day ahead;
 * anything else only inside the last two hours, so the calendar does not
 * turn into a second reminder app.
 */
export function candidateFromCalendar(event, now = Date.now()) {
  if (!event?.id || !event.title || !Number.isFinite(event.startsAt)) return null;
  const untilMs = event.startsAt - now;
  if (untilMs <= 0) return null;
  if (untilMs > (event.prepNeeded ? 24 : 2) * HOUR) return null;
  const when =
    untilMs < HOUR
      ? `${Math.max(1, Math.round(untilMs / 60000))}분 뒤`
      : `${Math.round(untilMs / HOUR)}시간 뒤`;
  const place = event.location ? ` (${event.location})` : "";
  return {
    title: "다가오는 일정",
    evidence: `${event.title}${place}`,
    dedupeKey: `calendar:${event.id}`,
    relevance: event.prepNeeded ? 0.9 : 0.75,
    urgency: untilMs <= 2 * HOUR ? 0.9 : 0.6,
    actionability: event.prepNeeded ? 0.9 : 0.6,
    interruptionCost: 0.2,
    expiresAt: event.startsAt,
    userScheduled: false,
    message:
      `${when} "${event.title}" 일정이 있어요${place}.` +
      (event.prepNeeded ? " 미리 준비할 게 있을까요?" : "") +
      "\n[[options: 준비 도와줘 | 괜찮아요 | 이런 알림 그만 보내줘]]",
  };
}

/** A request the user made that is still unfinished a day later. */
export function candidateFromUnfinished(request, now = Date.now()) {
  if (!request?.id || !request.title) return null;
  if (!["waiting", "pending", "blocked"].includes(request.status)) return null;
  const ageMs = now - request.requestedAt;
  if (!(ageMs >= 24 * HOUR)) return null; // fresh work is not nagged about
  const days = Math.floor(ageMs / (24 * HOUR));
  return {
    title: "미완료 요청",
    evidence: request.title,
    dedupeKey: `unfinished:${request.id}`,
    relevance: 0.85,
    urgency: Math.min(0.9, 0.5 + days / 10),
    actionability: 0.85,
    interruptionCost: 0.25,
    expiresAt: now + 24 * HOUR,
    userScheduled: false,
    message:
      `${days}일 전에 부탁하신 "${request.title}"이 아직 끝나지 않았어요. 이어서 할까요?\n` +
      "[[options: 이어서 해줘 | 취소해줘 | 나중에 다시 알려줘]]",
  };
}

/**
 * Gather candidates from every source so they compete in one
 * decideProactive() run (at most one message). Duplicate dedupeKeys keep
 * the higher-scored candidate; the result is sorted by score, best first.
 */
export function collectProactiveCandidates(
  { mail = [], events = [], unfinished = [], extra = [] } = {},
  now = Date.now(),
) {
  const byKey = new Map();
  const all = [
    ...mail.map((m) => candidateFromMail(m, now)),
    ...events.map((e) => candidateFromCalendar(e, now)),
    ...unfinished.map((r) => candidateFromUnfinished(r, now)),
    ...extra,
  ];
  for (const candidate of all.filter(Boolean)) {
    const kept = byKey.get(candidate.dedupeKey);
    if (!kept || scoreCandidate(candidate) > scoreCandidate(kept))
      byKey.set(candidate.dedupeKey, candidate);
  }
  return [...byKey.values()].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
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
