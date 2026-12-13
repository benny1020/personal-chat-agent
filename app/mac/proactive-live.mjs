import {
  collectProactiveCandidates,
  decideProactive,
} from "./proactive.mjs";

// Live wiring for the proactive pipeline: poll mail / calendar signals
// (when a Google account is connected) plus the local job queue, let the
// candidates compete in one decideProactive() run, and deliver at most
// one suggestion as an idea the user can accept or dismiss. Accepting or
// dismissing that idea records feedback through organizer.manage
// ("ideaFeedback"), which feeds the ignored-count gate on later runs.

export const PROACTIVE_POLL_MS = 15 * 60 * 1000;

const stripOptions = (message) =>
  (message ?? "").replace(/\n?\[\[options:[^\]]*\]\]\s*$/, "").trim();

/**
 * One polling round. fetchSignals() may be absent (no Google account) or
 * fail; either way the local unfinished-request source still runs and a
 * failed source never blocks the others. Returns a summary for tests and
 * logging: { sent: dedupeKey|null, held: [{dedupeKey, reason}] }.
 */
export async function pollProactiveOnce({
  organizer,
  fetchSignals,
  changed,
  notify,
  now = Date.now(),
}) {
  const space = organizer.active();
  let mail = [];
  let events = [];
  if (fetchSignals) {
    try {
      const signals = await fetchSignals(now);
      mail = signals?.mail ?? [];
      events = signals?.events ?? [];
    } catch {
      // A disconnected or failing account stays quiet this round; the
      // next poll retries. Local sources below are unaffected.
    }
  }
  const candidates = collectProactiveCandidates(
    { mail, events, unfinished: organizer.unfinishedRequests(space, now) },
    now,
  );
  const decision = decideProactive(candidates, {
    now,
    history: organizer.proactiveHistory(space),
  });
  const held = decision.held.map(({ candidate, reason }) => ({
    dedupeKey: candidate.dedupeKey,
    reason,
  }));
  const winner = decision.send[0];
  if (!winner) return { sent: null, held };
  if (!organizer.saveProactiveIdea(space, winner)) {
    // The same suggestion is already sitting open in the library.
    return {
      sent: null,
      held: [...held, { dedupeKey: winner.dedupeKey, reason: "already open" }],
    };
  }
  organizer.recordProactiveDelivery(space, winner.dedupeKey, now);
  changed?.();
  await notify?.(winner.title, stripOptions(winner.message).slice(0, 90));
  return { sent: winner.dedupeKey, held };
}

/**
 * Start polling. The first round runs after one interval, not at boot, so
 * starting the host never interrupts the user. Rounds never overlap.
 * Returns an async stop function.
 */
export function startProactiveLive({
  organizer,
  fetchSignals,
  changed,
  notify,
  intervalMs = PROACTIVE_POLL_MS,
}) {
  let stopped = false;
  let running;
  const tick = () => {
    if (stopped || running) return;
    running = pollProactiveOnce({ organizer, fetchSignals, changed, notify })
      .catch(() => {})
      .finally(() => {
        running = undefined;
      });
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return async () => {
    stopped = true;
    clearInterval(timer);
    await running;
  };
}
