import { createChat } from "@personal-assistant/chat-agent";
import { candidateFromFeed, decideProactive } from "./proactive.mjs";

// Each digest is built from the goals in one opted-in space.
export function startFeed(store, model, changed, notify) {
  let stopped = false,
    running;
  const shutdown = new AbortController();
  async function generate() {
    if (!model || running || stopped) return;
    const due = store.organizer.nextFeed(Date.now());
    if (!due) return;
    // Decision gate before spending a model call or interrupting the user:
    // quiet hours, same-day dedupe, expiry and ignored feedback can hold it.
    const candidate = candidateFromFeed(due);
    if (candidate) due.dedupeKey = candidate.dedupeKey;
    const decision = decideProactive([candidate], {
      history: store.organizer.proactiveHistory(due.space),
    });
    if (decision.send.length === 0) {
      store.organizer.delayFeed(due);
      return;
    }
    running = (async () => {
      try {
        const chat = createChat({
          model,
          tools: [],
          instructions:
            "한국어로 사용자가 실제로 할 수 있는 다음 행동 한 가지와 그 근거를 3문장 이내로 제안한다. 제공된 목표와 선호만 사용하고 외부에서 확인했다고 말하지 않는다.",
        });
        const result = await chat.send(
          JSON.stringify({ preference: due.preference, goals: due.goals }),
          AbortSignal.any([shutdown.signal, AbortSignal.timeout(45000)]),
        );
        if (!stopped && result.status === "answered") {
          const saved = store.organizer.saveIdea(due, result.text);
          if (saved) {
            store.organizer.recordProactiveDelivery(due.space, candidate.dedupeKey);
            changed();
            await notify?.("오늘의 제안", result.text.slice(0, 90));
          }
        }
      } catch {
        if (!stopped) store.organizer.delayFeed(due);
      }
    })();
    try {
      await running;
    } finally {
      running = undefined;
    }
  }
  const timer = setInterval(() => void generate().catch(() => {}), 5000);
  timer.unref();
  return async () => {
    stopped = true;
    clearInterval(timer);
    shutdown.abort();
    await running;
  };
}
