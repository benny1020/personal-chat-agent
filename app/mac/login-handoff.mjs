// Login-handoff state flow, modelled on the observable Muse contract
// (checklist 2026-12-13): start with guidance and a stated wait limit,
// one reminder while waiting, expiry with a restart offer, resume in the
// same browser session after input, cancel with re-offer suppression, and
// a hard security rule — credentials are typed by the owner directly into
// the browser, never pass through chat, and are never stored here. This
// module only ever holds an origin (scheme + host), timestamps and state.

export const HANDOFF_WAIT_MS = 2 * 60 * 60 * 1000; // observed ~2h wait
export const HANDOFF_REMINDER_MS = 12 * 60 * 1000; // observed one reminder ~12m in
export const HANDOFF_SUPPRESS_MS = 24 * 60 * 60 * 1000; // no re-offer after cancel

/** Keep only scheme + host; paths, queries and userinfo never survive. */
export function sanitizeOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

function waitLabel(waitMs) {
  const minutes = Math.round(waitMs / 60000);
  if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60}시간`;
  return `${minutes}분`;
}

/** Start guidance: site, why, where to type, wait limit, how to resume. */
export function handoffStartMessage(origin, waitMs = HANDOFF_WAIT_MS) {
  const site = sanitizeOrigin(origin) || "이 사이트";
  return (
    `${site}\n` +
    "로그인이 필요해요. 아이폰에서 브라우저를 열거나 맥의 Chrome에서 직접 입력해 주세요. " +
    "아이디와 비밀번호는 채팅에 보내지 마세요. " +
    `입력하실 때까지 최대 ${waitLabel(waitMs)} 기다릴게요. ` +
    "입력한 뒤 계속을 누르면 같은 화면에서 이어서 확인할게요."
  );
}

export function handoffReminderMessage(origin, remainingMs) {
  const site = sanitizeOrigin(origin) || "이 사이트";
  return (
    `${site} 로그인 입력 화면이 아직 열려 있어요. ` +
    `약 ${waitLabel(Math.max(0, remainingMs))} 안에 입력하고 계속을 눌러 주세요. ` +
    "비밀번호는 채팅에 보내지 마세요."
  );
}

export function handoffExpiredMessage(origin) {
  const site = sanitizeOrigin(origin) || "이 사이트";
  return (
    `${site} 로그인 대기가 만료돼서 입력 화면을 닫았어요. ` +
    "입력하신 내용은 저장하지 않았어요.\n" +
    "[[options: 로그인 다시 시작하기 | 나중에 하기]]"
  );
}

export function handoffResumedMessage(origin) {
  const site = sanitizeOrigin(origin) || "이 사이트";
  return `${site} 로그인 입력을 확인했어요. 같은 화면에서 이어서 확인할게요.`;
}

export function handoffCancelledMessage(origin) {
  const site = sanitizeOrigin(origin) || "이 사이트";
  return (
    `${site} 로그인 인계를 취소했어요. 입력하신 내용은 저장하지 않았고, ` +
    "오늘은 이 사이트 로그인을 다시 제안하지 않을게요."
  );
}

/**
 * One handoff lifecycle: waiting -> reminded -> resumed | cancelled | expired.
 * Pure transitions with an injected clock; the caller owns timers and I/O.
 */
export function createLoginHandoff({
  id,
  origin,
  now = Date.now(),
  waitMs = HANDOFF_WAIT_MS,
  reminderMs = HANDOFF_REMINDER_MS,
} = {}) {
  const site = sanitizeOrigin(origin);
  if (!id || !site) throw new Error("로그인 인계에는 승인과 사이트 주소가 필요해요.");
  let status = "waiting";
  let remindedAt = null;
  let finishedAt = null;
  const expiresAt = now + waitMs;
  const reminderAt = now + reminderMs;

  const view = (at = Date.now()) => ({
    id,
    origin: site,
    status,
    startedAt: now,
    expiresAt,
    reminderAt,
    remindedAt,
    finishedAt,
    remainingMs: status === "waiting" || status === "reminded"
      ? Math.max(0, expiresAt - at)
      : 0,
  });

  return {
    view,
    get status() { return status; },
    get origin() { return site; },
    /** True exactly once, when the reminder moment passes while waiting. */
    dueReminder(at = Date.now()) {
      if (status !== "waiting" || at < reminderAt || at >= expiresAt) return null;
      status = "reminded";
      remindedAt = at;
      return handoffReminderMessage(site, expiresAt - at);
    },
    dueExpiry(at = Date.now()) {
      if ((status !== "waiting" && status !== "reminded") || at < expiresAt) return null;
      status = "expired";
      finishedAt = at;
      return handoffExpiredMessage(site);
    },
    resume(at = Date.now()) {
      if (status !== "waiting" && status !== "reminded") return null;
      status = "resumed";
      finishedAt = at;
      return handoffResumedMessage(site);
    },
    cancel(at = Date.now()) {
      if (status !== "waiting" && status !== "reminded") return null;
      status = "cancelled";
      finishedAt = at;
      return handoffCancelledMessage(site);
    },
  };
}

/**
 * Tracks the active handoff plus cancel suppression per origin, so moving
 * on to another topic does not immediately re-offer the same login.
 */
export function createHandoffTracker({
  waitMs = HANDOFF_WAIT_MS,
  reminderMs = HANDOFF_REMINDER_MS,
  suppressMs = HANDOFF_SUPPRESS_MS,
} = {}) {
  let active = null;
  const suppressedUntil = new Map();
  return {
    start(id, origin, now = Date.now()) {
      active = createLoginHandoff({ id, origin, now, waitMs, reminderMs });
      return active;
    },
    current: () => active,
    view: (now = Date.now()) => active?.view(now) ?? null,
    clear() { active = null; },
    shouldOffer(origin, now = Date.now()) {
      const site = sanitizeOrigin(origin);
      if (!site) return false;
      return (suppressedUntil.get(site) ?? 0) <= now;
    },
    suppress(origin, now = Date.now()) {
      const site = sanitizeOrigin(origin);
      if (site) suppressedUntil.set(site, now + suppressMs);
    },
  };
}
