import { BrowserWindow, session } from "electron";
import { randomUUID } from "node:crypto";

let active;
export async function openReadingWindow(parent, address) {
  const url = new URL(address);
  if (url.protocol !== "https:" || url.username || url.password)
    throw Error("계정 정보가 없는 HTTPS 주소를 입력해 주세요.");
  if (active && !active.isDestroyed()) {
    active.focus();
    throw Error("열려 있는 격리 창을 닫으면 새 세션을 시작할 수 있어요.");
  }
  const privateSession = session.fromPartition("reading-" + randomUUID(), {
    cache: false,
  });
  function sameSite(address) {
    try {
      const target = new URL(address);
      return (
        target.protocol === "https:" &&
        target.origin === url.origin &&
        !target.username &&
        !target.password
      );
    } catch {
      return false;
    }
  }
  privateSession.webRequest.onBeforeRequest((request, reply) => {
    reply({
      cancel:
        !["GET", "HEAD"].includes(request.method) || !sameSite(request.url),
    });
  });
  privateSession.setPermissionRequestHandler((_wc, _p, reply) => reply(false));
  privateSession.setPermissionCheckHandler(() => false);
  privateSession.on("will-download", (event) => event.preventDefault());
  const win = new BrowserWindow({
    parent,
    width: 900,
    height: 690,
    show: false,
    title: "격리 열람 · " + url.host,
    webPreferences: {
      session: privateSession,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
      webviewTag: false,
      devTools: false,
      navigateOnDragDrop: false,
      webSecurity: true,
    },
  });
  active = win;
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("page-title-updated", (event) => event.preventDefault());
  wc.on("will-navigate", (event, target) => {
    if (!sameSite(target)) event.preventDefault();
  });
  win.once("closed", () => {
    active = undefined;
    void Promise.allSettled([
      privateSession.clearStorageData(),
      privateSession.clearCache(),
      privateSession.closeAllConnections(),
    ]);
  });
  const timeout = setTimeout(() => {
    if (!win.isDestroyed()) win.destroy();
  }, 15000);
  try {
    await wc.loadURL(url.href);
    if (!win.isDestroyed()) win.show();
  } catch {
    if (!win.isDestroyed()) win.destroy();
    throw Error(
      "주소를 열 수 없어요. 같은 사이트의 HTTPS 문서 주소를 확인해 주세요.",
    );
  } finally {
    clearTimeout(timeout);
  }
}
