import { createBrowserSandbox } from "./browser-sandbox.mjs";

// Watches only read the owner's selected site. External writes never run during a retry.
export function startWatches(store, options, changed, notify, runAction, catalog = {}) {
  let running,
    stopped = false,
    activeBrowser;
  async function tick() {
    if (running || stopped) return;
    const job = store.organizer.due(Date.now());
    if (!job) return;
    async function execute() {
      let status = "done",
        message = job.title;
      let next;
      try {
        if (job.tool) {
          if (Date.now() > job.until_at) {
            status = "expired";
            message = "실행 기한이 지났어요.";
          } else if (
            store.mode("schedule_action") === "off" ||
            store.mode(job.tool) === "off" ||
            catalog.hasTool?.(job.tool) === false
          ) {
            status = "blocked";
            message = "예약한 작업의 권한이 꺼져 있어요.";
          } else {
            const result = await runAction(job);
            const detail = JSON.stringify(result);
            if (detail) message += " · " + detail.slice(0, 1300);
          }
        } else if (store.mode("schedule_task") === "off") {
          status = "blocked";
          message = "예약 작업 권한이 꺼져 있어요.";
        } else if (job.url) {
          if (Date.now() >= job.until_at) {
            status = "expired";
            message = "감시 기간이 끝났어요.";
          } else if (
            store.mode("browser_open") === "off" ||
            store.mode("browser_read") === "off"
          ) {
            status = "blocked";
            message = "사이트 열람 권한이 꺼져 있어요.";
          } else {
            activeBrowser = createBrowserSandbox({
              ...options,
              headless: true,
            });
            const snapshot = await activeBrowser.open(job.url, [job.url]);
            if (snapshot.needsOwner) {
              status = "blocked";
              message = "로그인이 필요해 감시를 멈췄어요.";
            } else if (snapshot.page.includes(job.phrase)) {
              message = job.title + " · " + job.phrase;
            } else {
              status = "waiting";
              next = Math.min(job.until_at, Date.now() + 300000);
              message = "아직 조건에 맞지 않아요.";
            }
          }
        }
      } catch {
        if (job.tool) {
          status = "uncertain";
          message =
            "예약 작업의 결과를 확인해 주세요. 자동으로 반복하지 않아요.";
        } else {
          status = "waiting";
          next = Math.min(job.until_at, Date.now() + 300000);
          message = "사이트를 읽지 못해 다음 확인을 기다려요.";
        }
      } finally {
        await activeBrowser?.close();
        activeBrowser = undefined;
      }
      if (stopped) return;
      const settled = store.transaction(() => {
        if (!store.organizer.settle(job, status, message, next)) return false;
        if (status !== "waiting")
          store.entry(
            "status",
            message,
            job.space,
            store.googleItem(job.id) || Boolean(job.tool && catalog.isGoogleTool?.(job.tool)),
          );
        return true;
      });
      if (settled) {
        changed();
        if (status !== "waiting") await notify?.(job.title, message);
      }
    }
    running = execute();
    try {
      await running;
    } finally {
      running = undefined;
    }
  }
  const timer = setInterval(() => void tick().catch(() => {}), 2000);
  timer.unref();
  return async () => {
    stopped = true;
    clearInterval(timer);
    await activeBrowser?.close();
    await running?.catch(() => {});
  };
}
