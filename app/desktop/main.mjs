import { writeFile, readFile, stat } from "node:fs/promises";
import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  Menu,
  session,
} from "electron";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openNotebook } from "./notebook.mjs";

import { openReadingWindow } from "./browser.mjs";

const page = new URL("ui/index.html", import.meta.url);
const preload = fileURLToPath(new URL("preload.cjs", import.meta.url));
let window;
function showWindow() {
  if (window && !window.isDestroyed()) {
    if (window.isMinimized()) window.restore();
    window.focus();
    return;
  }
  window = new BrowserWindow({
    width: 1040,
    height: 696,
    minWidth: 630,
    minHeight: 530,
    show: false,
    title: "루프리",
    titleBarStyle: "hiddenInset",
    backgroundColor: "#fffcf8",
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.on("will-attach-webview", (event) =>
    event.preventDefault(),
  );
  window.once("ready-to-show", () => window?.show());
  window.on("closed", () => {
    window = undefined;
  });
  window.loadFile(fileURLToPath(page));
}

// The display name changed. Keep the original profile, cookies and instance lock.
if (!app.commandLine.hasSwitch("user-data-dir")) {
  const profile = join(app.getPath("appData"), "쪽지");
  mkdirSync(profile, { recursive: true });
  app.setPath("userData", profile);
  app.setPath("sessionData", profile);
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (app.isReady()) showWindow();
  });
  app.whenReady().then(() => {
    const perform = openNotebook(app.getPath("userData"), (event) => {
      const view = window?.webContents;
      if (view && !view.isDestroyed() && view.getURL() === page.href)
        view.send("chat-progress", event);
    });
    ipcMain.handle("notebook", async (event, action, input) => {
      if (
        event.sender !== window?.webContents ||
        event.senderFrame !== window.webContents.mainFrame ||
        event.senderFrame.url !== page.href
      )
        throw new Error("등록되지 않은 화면입니다.");
      try {
        if (action === "visitRoom") return await perform(action, input);
        if (action === "openMap") {
          const { latitude, longitude, name } = input;
          if (
            !Number.isFinite(latitude) ||
            Math.abs(latitude) > 90 ||
            !Number.isFinite(longitude) ||
            Math.abs(longitude) > 180 ||
            typeof name !== "string" ||
            name.length > 100
          )
            throw Error("지도 위치를 확인해 주세요.");
          const map = new URL("https://maps.apple.com/");
          map.search = new URLSearchParams({
            ll: latitude + "," + longitude,
            q: name,
          });
          await shell.openExternal(map.href);
          return {};
        }
        if (action === "importPDF") {
          const result = await dialog.showOpenDialog(window, {
            properties: ["openFile"],
            filters: [
              { name: "PDF·이미지", extensions: ["pdf", "png", "jpg", "jpeg"] },
            ],
          });
          if (result.canceled) return {};
          const file = result.filePaths[0];
          if ((await stat(file)).size > 8 * 1024 * 1024)
            throw Error("8MB 이하 PDF를 선택해 주세요.");
          return {
            state: await perform("importPDF", {
              space: input.space,
              title: file.split("/").pop().slice(0, 100),
              bytes: await readFile(file),
              mime: {
                pdf: "application/pdf",
                png: "image/png",
                jpg: "image/jpeg",
                jpeg: "image/jpeg",
              }[file.split(".").pop().toLowerCase()],
            }),
          };
        }
        if (action === "previewImage") {
          const bytes = await perform("downloadPDF", { id: input.id });
          return { image: Buffer.from(bytes).toString("base64") };
        }
        if (action === "downloadPDF") {
          const data = await perform("downloadPDF", { id: input.id });
          const ext =
            { "image/png": "png", "image/jpeg": "jpg" }[input.mime] || "pdf";
          const result = await dialog.showSaveDialog(window, {
            defaultPath: "루프리-" + input.id + "." + ext,
            filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
          });
          if (!result.canceled)
            await writeFile(result.filePath, data, { mode: 0o600 });
          return {};
        }
        if (action === "exportText") {
          if (typeof input?.text !== "string" || input.text.length > 12000)
            throw Error("저장할 문서를 확인해 주세요.");
          const name =
            String(input.title ?? "루프리")
              .replace(/[^\p{L}\p{N} _-]/gu, "")
              .slice(0, 80) || "루프리";
          const file = await dialog.showSaveDialog(window, {
            defaultPath: name + ".md",
            filters: [{ name: "Markdown", extensions: ["md"] }],
          });
          if (!file.canceled)
            await writeFile(file.filePath, input.text, { mode: 0o600 });
          return {};
        }
        if (action === "openReading") {
          await openReadingWindow(window, input.address);
          return { opened: true };
        }
        return { state: await perform(action, input) };
      } catch (error) {
        return { error: error.message };
      }
    });
    session.defaultSession.setPermissionRequestHandler(
      (_contents, _permission, callback) => callback(false),
    );
    session.defaultSession.setPermissionCheckHandler(() => false);
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: "appMenu" },
        { role: "editMenu" },
        { role: "windowMenu" },
      ]),
    );
    showWindow();
    app.on("activate", showWindow);
  });
  app.on("window-all-closed", () => app.quit());
}
