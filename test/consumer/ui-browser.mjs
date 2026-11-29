// This module runs inside an external project with only the installed client tarball.
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
const {
  default: { chromium, webkit },
} = await import(pathToFileURL(process.argv[2]));
const ui = import.meta.resolve("@personal-assistant/chat-client/ui");
const sources = new Map([
  ["/index.js", import.meta.resolve("@personal-assistant/chat-client")],
  ["/ui/index.js", ui],
  ["/ui/presentation.js", new URL("presentation.js", ui)],
  ["/ui/visual-vendor.js", new URL("visual-vendor.js", ui)],
  ["/ui/viewport.js", new URL("viewport.js", ui)],
  ["/ui/transcript.js", new URL("transcript.js", ui)],
  ["/ui.css", import.meta.resolve("@personal-assistant/chat-client/ui.css")],
]);
const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ui.css">
<style>#app{height:24rem;--chat-font-size:18px}</style><main id="app"></main><aside></aside>
<script type="module">
import { mountChat } from '/ui/index.js';
const options={baseURL:location.origin+'/api',refreshIntervalMs:0};
window.chat=mountChat(document.querySelector('main'),options);
window.second=mountChat(document.querySelector('aside'),options);
</script></html>`;
const question = "이번 주 예약해 줘";
const gate = Promise.withResolvers(),
  finish = Promise.withResolvers();
let state = { messages: [], approvals: [], busy: false };
const sendIds = [];
let sends = 0,
  decisions = 0;
const server = createServer(async (req, res) => {
  if (sources.has(req.url)) {
    res.setHeader(
      "Content-Type",
      req.url.endsWith(".css") ? "text/css" : "text/javascript",
    );
    res.end(await readFile(new URL(sources.get(req.url))));
  } else if (req.url === "/api/state") {
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify(state));
  } else if (req.url === "/api/messages") {
    sends++;
    let body = "";
    for await (const chunk of req) body += chunk;
    sendIds.push(JSON.parse(body).id);
    if (sends === 3) {
      state = {...state, messages: [...state.messages, {id: "retry", role: "assistant", text: "재연결됨"}]};
      res.writeHead(200, {"Content-Type": "application/json"}).end(JSON.stringify(state));
      return;
    }
    if (sends === 2) {
      res.writeHead(503).end();
      return;
    }
    res.setHeader("Content-Type", "application/x-ndjson");
    res.write(
      JSON.stringify({ type: "receipt", messageId: "one", status: "read" }) +
        "\n",
    );
    await gate.promise;
    res.write(JSON.stringify({ type: "text", delta: "확인 중" }) + "\n");
    await finish.promise;
    state = {
      ...state,
      messages: [
        { id: "one", role: "user", text: question, readAt: "now" },
        { id: "two", role: "assistant", text: "확인 중" },
      ],
      approvals: [
        {
          id: "request",
          tool: "booking",
          title: "예약 확인",
          arguments: '{"people":1}',
        },
      ],
    };
    res.end(JSON.stringify({ type: "state", state }) + "\n");
  } else if (req.url === "/api/decisions") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { approvalId, decision } = JSON.parse(body);
    if (approvalId !== "request" || decision !== "approve") {
      res.writeHead(400).end();
      return;
    }
    decisions++;
    state = {
      ...state,
      approvals: [],
      messages: [
        ...state.messages,
        { id: "three", role: "assistant", text: "완료" },
      ],
    };
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify(state));
  } else if (req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html;charset=utf-8" }).end(html);
  } else res.writeHead(404).end();
});
let browser;
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const mobile = process.argv[3] === "webkit";
  browser = mobile ? await webkit.launch() : await chromium.launch({
    executablePath: process.env.JJOKJI_TEST_CHROME, headless: true,
  });
  const page = await browser.newPage({ reducedMotion: "reduce", isMobile: mobile, hasTouch: mobile });
  await page.setViewportSize({ width: 320, height: 680 });
  await page.addInitScript(() => {
    window.animatedRows = [];
    const original = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      if (this.closest(".agent-feed")) window.animatedRows.push(this.dataset.key);
      return original.apply(this, args);
    };
  });
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.evaluate(() => Promise.all([chat.ready, second.ready]));
  const app = page.locator("main"),
    input = app.getByRole("textbox");
  await input.fill(question);
  await input.dispatchEvent("compositionstart");
  await input.press("Enter");
  assert.equal(sends, 0);
  await input.dispatchEvent("compositionend");
  await input.fill(question);
  await input.press("Enter");
  const dots = app.getByRole("status", { name: "답장 작성 중" });
  await dots.waitFor();
  assert.equal(await app.getByText("읽음").count(), 1);
  assert.equal(await page.locator("aside .turn").count(), 0);
  gate.resolve();
  const partial = app.getByText("확인 중", { exact: true });
  await partial.waitFor();
  const bubble = await partial.elementHandle();
  assert.equal(
    await partial.evaluate((el) => getComputedStyle(el).fontSize),
    "18px",
  );
  assert.equal(await dots.count(), 0);
  finish.resolve();
  const approve = app.getByRole("button", { name: "승인하기" });
  await approve.waitFor();
  const card = await app.locator(".agent-approval").boundingBox();
  assert.ok(card.width < 304 && card.x >= 0 && card.x + card.width <= 320);
  assert.ok((await approve.boundingBox()).height >= 44);
  assert.ok(await app.getByRole("button", { name: "보내기" }).locator("svg[aria-hidden=true]").count());
  assert.deepEqual(await page.evaluate(() => animatedRows), []);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await approve.click();
  await app.getByText("완료", { exact: true }).waitFor();
  assert.ok(await bubble.evaluate((el) => el.isConnected));
  await input.fill("연결 오류 확인");
  await input.press("Enter");
  const reconnect = app.getByRole("button", { name: "다시 연결" });
  await reconnect.waitFor();
  assert.equal(await app.getByText("완료", { exact: true }).count(), 1);
  assert.equal(await input.inputValue(), "연결 오류 확인");
  await input.fill("새 메시지");
  assert.ok(await app.getByRole("button", { name: "보내기" }).isDisabled());
  await reconnect.click();
  await reconnect.waitFor({state: "hidden"});
  assert.equal(sends, 2);
  assert.equal(decisions, 1);
  assert.equal(await input.inputValue(), "새 메시지");
  await input.fill("연결 오류 확인");
  await input.press("Enter");
  await app.getByText("재연결됨", {exact: true}).waitFor();
  assert.ok(sendIds[1] && sendIds[1] === sendIds[2], "an explicit retry reuses the request ID");
  await page.waitForFunction(() => animatedRows.includes("msg-three"));
  await page.evaluate(() => chat.destroy());
  assert.equal(await app.locator(".agent-chat").count(), 0);
  await page.evaluate(async () => {
    await second.refresh();
  });
  await page.locator("aside").getByText("완료", { exact: true }).waitFor();
  await page.evaluate(() => second.destroy());
  // A fresh mount restores history immediately, including when motion is enabled.
  await page.reload();
  await page.evaluate(() => Promise.all([chat.ready, second.ready]));
  await page.locator("main").getByText("완료", { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => animatedRows), []);
  await page.evaluate(() => { chat.destroy(); second.destroy(); });
  // A custom client uses the same public mount API as a host application.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(async () => {
    const { mountChat } = await import("/ui/index.js");
    const messages = Array.from({ length: 180 }, (_, i) => ({
      id: "history-" + i, role: "assistant", text: "이전 대화 " + i,
    }));
    window.fixture = { state: { messages, approvals: [], busy: false } };
    const client = {
      state: async () => fixture.state,
      send(text, options) {
        fixture.emit = options.onEvent;
        fixture.options = options;
        return new Promise(resolve => { fixture.finish = resolve; });
      },
    };
    window.chat = mountChat(document.querySelector("main"), {client, refreshIntervalMs: 0});
    await chat.ready;
  });
  const feed = app.locator(".agent-feed");
  const atEnd = () => feed.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop < 4);
  assert.ok(await atEnd());
  await input.fill("길게 답해 줘");
  await input.press("Enter");
  await page.waitForFunction(() => Boolean(fixture.emit));
  const measured = await page.evaluate(async () => {
    const feed = document.querySelector("main .agent-feed");
    const row = feed.querySelector('[data-key="msg-history-75"]');
    fixture.row = row;
    fixture.emit({type:"text", delta:"임시 문장"});
    fixture.emit({type:"text", delta:"버릴 조각"});
    fixture.emit({type:"reset"});
    fixture.emit({type:"text", delta:"첫 줄\n"});
    const reply = feed.querySelector('[data-key="partial"]');
    const history = new Set(feed.querySelectorAll('[data-key^="msg-history-"]'));
    function touchesHistory({target, addedNodes, removedNodes}) {
      if (target === feed) return [...addedNodes, ...removedNodes].some(node => history.has(node));
      const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
      return history.has(element?.closest("[data-key]"));
    }
    const mutations = [];
    const observer = new MutationObserver(records => mutations.push(...records));
    observer.observe(feed, {subtree:true, characterData:true, childList:true});
    fixture.expected = "첫 줄\n";
    for (let i = 0; i < 120; i++) {
      const delta = "응답 " + i + "\n";
      fixture.expected += delta;
      fixture.emit({type:"text", delta});
    }
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    observer.disconnect();
    return {text:reply.textContent, edits:mutations.filter(r => reply.contains(r.target)).length,
      historyCount:history.size, historyEdits:mutations.filter(touchesHistory).length};
  });
  assert.ok(measured.text.startsWith("첫 줄\n응답 0\n") && measured.text.endsWith("응답 119\n"));
  assert.ok(!measured.text.includes("버릴 조각"));
  console.log("120 same-task deltas:", measured.edits, "reply mutations,", measured.historyEdits, "historical mutations");
  assert.equal(measured.historyCount, 180);
  assert.ok(measured.edits <= 2);
  assert.equal(measured.historyEdits, 0);
  assert.ok(await atEnd());
  await feed.evaluate(() => {
    fixture.row.scrollIntoView({block:"center"});
    const range = document.createRange();
    range.selectNodeContents(fixture.row);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  const jump = app.getByRole("button", {name:"최신 메시지로 이동"});
  await jump.waitFor();
  const rowY = () => page.evaluate(() => fixture.row.getBoundingClientRect().top);
  const before = await rowY();
  await page.evaluate(() => {
    fixture.emit({type:"text", delta:"마지막 줄"});
    fixture.state = {...fixture.state,messages:[...fixture.state.messages,
      {id:"author",role:"user",text:"길게 답해 줘", readAt:"now"},
      {id:"reply",role:"assistant",text:fixture.expected + "마지막 줄"}]};
    fixture.finish(fixture.state);
  });
  await app.locator('[data-key="msg-reply"]').waitFor({state:"attached"});
  assert.ok(Math.abs(await rowY() - before) < 2);
  assert.equal(await app.locator('.turn.user').count(), 1);
  await page.evaluate(async () => {
    fixture.state = {...fixture.state, messages:[
      ...Array.from({length:15}, (_,i) => ({id:"older-"+i,role:"assistant",text:"과거 기록 "+i})),
      ...fixture.state.messages]};
    await chat.refresh();
  });
  assert.ok(Math.abs(await rowY() - before) < 2, "prepending history keeps the visible row fixed");
  assert.equal(await page.evaluate(() => getSelection().toString()), "이전 대화 75");
  await jump.focus();
  await jump.press("Enter");
  assert.ok(await atEnd());
  assert.ok(await feed.evaluate(el => el.matches(":focus")), "focus stays in the conversation");
  await input.fill("하나\n둘\n셋\n넷");
  await page.waitForFunction(() => {
    const feed = document.querySelector("main .agent-feed");
    return feed.scrollHeight - feed.clientHeight - feed.scrollTop < 4;
  });
  assert.ok((await input.boundingBox()).height > 44);
  await page.evaluate(async () => {
    fixture.state = {...fixture.state, approvals: [{ id: "sizing", title: "미리보기", tool: "preview", arguments: "" }]};
    await chat.refresh();
    document.querySelector("main .agent-approval").style.minHeight = "260px";
  });
  await page.waitForFunction(() => {
    const el = document.querySelector("main .agent-feed");
    return el.scrollHeight - el.clientHeight - el.scrollTop < 4;
  });
  await page.evaluate(() => chat.destroy());
  // Playwright's mobile viewport has no OS keyboard. Exercise the visual-only
  // resize (unchanged layout viewport) and the older textarea sizing fallback.
  const keyboardLayout = await page.evaluate(async () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, "visualViewport");
    const viewport = Object.assign(new EventTarget(), {height: innerHeight, offsetTop: 0, scale: 1});
    const supports = CSS.supports.bind(CSS);
    Object.defineProperty(window, "visualViewport", {configurable: true, value: viewport});
    CSS.supports = (...args) => args[0] === "field-sizing" ? false : supports(...args);
    const {mountChat} = await import("/ui/index.js");
    const target = document.querySelector("main");
    const chat = mountChat(target, {client: {state: async () => fixture.state}, refreshIntervalMs: 0});
    try {
      await chat.ready;
      const root = target.querySelector(".agent-chat");
      const input = root.querySelector("textarea");
      input.style.fieldSizing = "fixed";
      input.focus({preventScroll: true});
      const single = input.offsetHeight;
      input.value = "첫 줄\n둘째 줄\n셋째 줄\n넷째 줄";
      input.dispatchEvent(new Event("input"));
      viewport.height = 240;
      viewport.dispatchEvent(new Event("resize"));
      const result = {single, multiline: input.offsetHeight, bottom: input.getBoundingClientRect().bottom};
      viewport.height = innerHeight;
      viewport.dispatchEvent(new Event("resize"));
      return {...result, restored: root.style.maxHeight === ""};
    } finally {
      chat.destroy();
      CSS.supports = supports;
      Object.defineProperty(window, "visualViewport", descriptor);
    }
  });
  assert.ok(keyboardLayout.multiline > keyboardLayout.single);
  assert.ok(keyboardLayout.bottom <= 241 && keyboardLayout.restored);
  console.log("Verified installed chat UI in", mobile ? "mobile WebKit" : "Chromium");
} finally {
  gate.resolve();
  finish.resolve();
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
