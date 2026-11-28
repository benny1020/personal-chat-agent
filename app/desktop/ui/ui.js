const $ = (selector) => document.querySelector(selector);
const labels = {
  chat: "대화",
  discover: "둘러보기",
  archive: "보관함",
  settings: "내 비서",
};
const prompts = {
  remember: "기차는 창가 좌석을 좋아해. 기억해 줘",
  recall: "저장한 메모를 보여 줘",
};
let state = {
  mode: "demo",
  messages: [],
  approvals: [],
  notes: [],
  busy: false,
};
let tab = "chat",
  working = false,
  pending = "",
  scrollToLatest = false;
const content = $("#content"),
  draft = $("#draft"),
  scroller = $("#scroll");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function button(text, className, action) {
  const node = element("button", text, className);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}
function notice(text = "") {
  $("#notice").textContent = text;
  $("#notice").hidden = !text;
}
function controls() {
  $("#send").disabled =
    !draft.value.trim() || working || state.busy || state.approvals.length > 0;
  $("#refresh").disabled = working;
  document
    .querySelectorAll(".approval button, #connect-form button, #disconnect")
    .forEach((el) => {
      el.disabled = working;
    });
}
function fill(which) {
  navigate("chat");
  if (!state.approvals.length) {
    draft.value = prompts[which];
    draft.focus();
  } else $(".approval button")?.focus();
  controls();
}
function turn(message) {
  const node = element("div", "", "turn " + message.role);
  node.append(document.createTextNode(message.text));
  return node;
}
function approval(item) {
  const card = element("article", "", "panel approval");
  let detail = item.arguments;
  if (item.tool === "save_note") {
    try {
      detail = JSON.parse(detail).text;
    } catch {
      /* Keep exact arguments visible. */
    }
  }
  const heading = element("h3");
  heading.append(
    element("i", "", "glyph computer"),
    document.createTextNode(
      item.tool === "save_note"
        ? "보관함에 메모를 저장하도록 허용할까요?"
        : item.tool,
    ),
  );
  const summary = element("details");
  summary.open = true;
  summary.append(element("summary", "작업 요약"), element("p", detail));
  card.append(heading, summary);
  const actions = element("div", "", "actions");
  actions.append(
    button("승인하기", "primary", () => perform("decide", item.id, "approve")),
    button("거절", "secondary", () => perform("decide", item.id, "reject")),
  );
  card.append(actions);
  return card;
}
function showChat() {
  if (!state.messages.length && !state.approvals.length && !pending) {
    if (!content.querySelector(".welcome"))
      content.replaceChildren($("#welcome").content.cloneNode(true));
    return;
  }
  let feed = content.querySelector(".feed");
  if (!feed) {
    feed = element("div", "", "feed");
    content.replaceChildren(feed);
  }
  const nodes = new Map(
    Array.from(feed.children, (node) => [node.dataset.key, node]),
  );
  const rows = state.messages.map((m) => [m.id, () => turn(m)]);
  if (pending)
    rows.push(["pending", () => turn({ role: "user", text: pending })]);
  for (const item of state.approvals)
    rows.push([item.id, () => approval(item)]);
  if (working || state.busy)
    rows.push([
      "working",
      () => element("span", "쪽지가 확인 중이에요…", "waiting"),
    ]);
  const wanted = new Set(rows.map(([key]) => key));
  for (const [key, node] of nodes) if (!wanted.has(key)) node.remove();
  rows.forEach(([key, make], index) => {
    const existing = nodes.get(key);
    if (existing) return;
    const node = make();
    node.dataset.key = key;
    node.classList.add("fresh");
    feed.insertBefore(node, feed.children[index] ?? null);
  });
  if (scrollToLatest) {
    scroller.scrollTo({
      top: scroller.scrollHeight,
      behavior: reduced.matches ? "instant" : "smooth",
    });
    scrollToLatest = false;
  }
}
function section(title, subtitle) {
  content.replaceChildren(element("h2", title), element("p", subtitle));
}
function showOther() {
  if (tab === "discover") {
    section("둘러보기", "골라서 내 말로 바꿔 보세요.");
    for (const [key, title, description] of [
      ["remember", "내 취향 기억하기", "다음에도 기억해 뒀으면 하는 것"],
      ["recall", "저장한 메모 꺼내기", "쪽지에게 맡겼던 메모 한눈에 보기"],
    ]) {
      const card = button("", "panel recipe", () => fill(key));
      card.append(element("strong", title), element("span", description));
      content.append(card);
    }
  } else if (tab === "archive") {
    section("보관함", "승인해서 저장한 메모 " + state.notes.length + "개");
    if (!state.notes.length)
      content.append(
        button("첫 메모 작성", "panel secondary", () => fill("remember")),
      );
    for (const note of state.notes) {
      const card = element("article", "", "panel note");
      card.append(element("p", note.text));
      content.append(card);
    }
  } else if (tab === "settings") {
    section(
      "내 비서",
      state.mode === "demo"
        ? "쪽지는 이 기기에서 체험 중이에요."
        : "쪽지는 내 맥에서 실행 중이에요.",
    );
    if (state.mode === "live") {
      const box = element("div", "", "panel");
      box.append(
        element("h3", "맥 연결됨"),
        element("p", "127.0.0.1 · 포트 " + state.port),
      );
      const disconnect = button("연결 해제", "secondary", () =>
        perform("disconnect"),
      );
      disconnect.id = "disconnect";
      box.append(disconnect);
      content.append(box);
    } else {
      content.append($("#connection").content.cloneNode(true));
      $("#connect-form").addEventListener("submit", (event) => {
        event.preventDefault();
        const token = $("#token").value.trim();
        $("#token").value = "";
        perform("connect", Number($("#port").value), token);
      });
    }
  }
}
function navigate(next) {
  if (!(next in labels)) return;
  const changed = next !== tab;
  tab = next;
  document.body.dataset.view = tab;
  for (const item of document.querySelectorAll("[data-tab]")) {
    if (item.dataset.tab === next) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
  $("#title").textContent = labels[tab];
  $("#composer").hidden = tab !== "chat";
  if (changed) {
    content.replaceChildren();
    scroller.scrollTop = 0;
    scrollToLatest = tab === "chat";
  }
  if (tab === "chat") showChat();
  else showOther();
  if (changed)
    content.getAnimations().forEach((animation) => animation.cancel());
  if (changed && !reduced.matches)
    content.animate(
      [
        { opacity: 0.45, transform: "translateY(3px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 185, easing: "ease-out" },
    );
  controls();
}
async function perform(action, ...args) {
  if (working) return;
  const nearBottom =
    scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 65;
  const old = state;
  working = true;
  if (action === "send") {
    pending = args[0];
    draft.value = "";
  }
  if (action !== "state") {
    notice();
    scrollToLatest = true;
  }
  if (tab === "chat" && action !== "state") showChat();
  controls();
  try {
    const result = await window.notebook[action](...args);
    if (result.error) throw new Error(result.error);
    state = result.state;
    notice();
  } catch (error) {
    notice(error.message || "연결 상태를 확인해 주세요.");
    if (action === "send" && !draft.value) draft.value = args[0];
  } finally {
    pending = "";
    working = false;
    $("#mode-name").textContent =
      state.mode === "live" ? "맥에 연결됨" : "기기에서 체험 중";
    const modeChanged = old.mode !== state.mode;
    if (tab === "chat") {
      scrollToLatest =
        action === "send" ||
        action === "decide" ||
        (nearBottom && old.messages.length !== state.messages.length);
      showChat();
    } else if (
      modeChanged ||
      (tab === "archive" &&
        JSON.stringify(old.notes) !== JSON.stringify(state.notes))
    )
      showOther();
    controls();
  }
}
document.querySelector("nav").addEventListener("click", (e) => {
  const target = e.target.closest("[data-tab]");
  if (target) navigate(target.dataset.tab);
});
document.addEventListener("click", (e) => {
  const prompt = e.target.closest("[data-prompt]");
  const jump = e.target.closest("[data-jump]");
  const menu = e.target.closest("[popover]");
  if (menu && e.target.closest("button")) menu.hidePopover();
  if (prompt) fill(prompt.dataset.prompt);
  if (jump) navigate(jump.dataset.jump);
});
$("#profile").addEventListener("click", () => navigate("settings"));
$("#mode").addEventListener("click", () => navigate("settings"));
$("#refresh").addEventListener("click", () => perform("state"));
draft.addEventListener("input", controls);
let composing = false;
draft.addEventListener("compositionstart", () => {
  composing = true;
});
draft.addEventListener("compositionend", () => {
  composing = false;
});
draft.addEventListener("keydown", (e) => {
  if (
    e.key === "Enter" &&
    !e.shiftKey &&
    !e.isComposing &&
    !composing &&
    e.keyCode !== 229
  ) {
    e.preventDefault();
    if (!$("#send").disabled) $("#message-form").requestSubmit();
  }
});
$("#message-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!$("#send").disabled) perform("send", draft.value.trim());
});
document.addEventListener("keydown", (e) => {
  const next = Object.keys(labels)[Number(e.key) - 1];
  if (next && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    navigate(next);
  }
});
window.addEventListener("focus", () => {
  if (state.mode === "live") perform("state");
});
setInterval(() => {
  if (state.mode === "live" && !document.hidden && !working) perform("state");
}, 5000);
navigate("chat");
perform("state");
