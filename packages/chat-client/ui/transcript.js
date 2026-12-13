import { reveal } from "./presentation.js";
import { renderMarkdown } from "./markdown.js";

export { parseInline, parseMarkdown, renderMarkdown } from "./markdown.js";

export const koreanLabels = Object.freeze({
  sending: "전송 중",
  received: "전송됨",
  read: "읽음",
  typing: "답장 작성 중",
  transcript: "대화",
  input: "메시지",
  send: "보내기",
  approve: "승인하기",
  reject: "거절",
  refresh: "다시 연결",
  latest: "최신 메시지로 이동",
  unavailable: "대화에 연결할 수 없어요.",
});

export function makeTurn(text = "", decision = null) {
  return { text, decision, receipt: "sending", partial: "", activity: "" };
}

export function node(doc, tag, className, text) {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function typing(doc, label) {
  const hint = node(doc, "div", "typing-indicator");
  hint.setAttribute("role", "status");
  hint.setAttribute("aria-label", label);
  for (let i = 0; i < 3; i++) {
    const dot = node(doc, "span", "typing-dot");
    dot.setAttribute("aria-hidden", "true");
    hint.append(dot);
  }
  return hint;
}

// The model ends a reply with [[options: A | B]] to offer bounded choices,
// like Muse's tappable reply options. Tapping sends that exact text.
export function parseOptions(text) {
  const match = /\n?\[\[options:\s*([^\]]+)\]\]\s*$/.exec(text ?? "");
  if (!match) return { text, options: [] };
  const options = match[1].split("|").map((s) => s.trim()).filter(Boolean).slice(0, 4);
  return options.length
    ? { text: text.slice(0, match.index).trimEnd(), options }
    : { text, options: [] };
}

const renderedSource = new WeakMap();

export function renderTranscript(
  feed,
  state,
  turn,
  approval,
  labels = koreanLabels,
  scroller = feed,
  onOption = null,
) {
  const doc = feed.ownerDocument;
  const existing = new Map(
    Array.from(feed.children, (el) => [el.dataset.key, el]),
  );
  const space = state.organizer?.active ?? "";
  const continuing = feed.dataset.space === space;
  // Snapshots from an embedding host can prepend history. Keep the first visible row
  // fixed, including in browsers that do not perform native scroll anchoring.
  const firstMessage = feed.querySelector(".turn[data-key]");
  let anchor, top;
  if (continuing && firstMessage && state.messages.length &&
      firstMessage.dataset.key !== "msg-" + state.messages[0].id &&
      state.messages.some(item => "msg-" + item.id === firstMessage.dataset.key)) {
    const edge = scroller.getBoundingClientRect().top;
    anchor = Array.from(feed.children).find(row => row.getBoundingClientRect().bottom > edge);
    top = anchor?.getBoundingClientRect().top;
  }
  let prepending = Boolean(anchor);
  feed.dataset.space = space;
  let index = 0;
  function row(key, make, text, markdown = false) {
    let el = existing.get(key);
    const mounted = Boolean(el);
    if (el) existing.delete(key);
    else {
      el = make();
      el.dataset.key = key;
    }
    if (markdown && text !== undefined && renderedSource.get(el) !== text) {
      // A settled streaming bubble arrives as plain text with no recorded
      // source, so it is rebuilt once as formatted Markdown here.
      el.replaceChildren();
      renderMarkdown(doc, text, el);
      renderedSource.set(el, text);
    } else if (!markdown && text !== undefined && el.textContent !== text) {
      el.textContent = text;
      renderedSource.delete(el);
      if (mounted && el.classList.contains("delivery")) reveal(el, { fadeOnly: true });
    }
    if (feed.children[index] !== el)
      feed.insertBefore(el, feed.children[index] ?? null);
    if (key === firstMessage?.dataset.key) prepending = false;
    if (!mounted && !prepending && (continuing || key === "pending")) reveal(el);
    index++;
  }
  function message(key, role, text) {
    // Only settled assistant replies are Markdown; the user's own text and
    // the still-streaming partial stay literal, as in Muse.
    row(key, () => node(doc, "div", "turn " + role), text,
      role === "assistant" && key.startsWith("msg-"));
  }
  function receipt(key, status) {
    row(
      key,
      () => {
        const el = node(doc, "span", "delivery");
        el.setAttribute("role", "status");
        return el;
      },
      labels[status],
    );
  }
  const lastUser = state.messages.findLast((item) => item.role === "user");
  const lastAssistant = state.messages.findLast((item) => item.role === "assistant");
  for (const item of state.messages) {
    const parsed = item.role === "assistant" ? parseOptions(item.text) : { text: item.text, options: [] };
    message("msg-" + item.id, item.role, parsed.text);
    if (!turn.text && item === lastUser && item.readAt)
      receipt("receipt-" + item.id, "read");
    if (onOption && item === lastAssistant && parsed.options.length && !turn.text)
      row("options-" + item.id, () => {
        const group = node(doc, "div", "agent-options");
        for (const option of parsed.options) {
          const button = node(doc, "button", "agent-option", option);
          button.type = "button";
          button.onclick = () => onOption(option);
          group.append(button);
        }
        return group;
      });
  }
  if (turn.text) {
    message("pending", "user", turn.text);
    receipt("receipt-pending", turn.receipt);
  }
  for (const item of state.approvals) {
    if (item.id !== turn.decision)
      row("approval-" + item.id, () => approval(item));
  }
  if (turn.partial) message("partial", "assistant", turn.partial);
  if (turn.activity)
    row("activity", () => node(doc, "span", "waiting"), turn.activity);
  else if (
    !turn.partial &&
    (turn.receipt === "read" || turn.decision || state.replying)
  )
    row("typing", () => typing(doc, labels.typing));
  for (const el of existing.values()) el.remove();
  if (anchor?.isConnected) scroller.scrollTop += anchor.getBoundingClientRect().top - top;
}

const partialNodes = new WeakMap();

// Append subsequent tokens to the existing text node, even in a long conversation.
export function applyProgress(feed, turn, frame) {
  const previousActivity = turn.activity;
  switch (frame.type) {
    case "receipt":
      turn.receipt = frame.status;
      if (frame.messageId) turn.messageId = frame.messageId;
      break;
    case "activity":
      turn.activity = frame.label;
      break;
    case "reset":
      turn.activity = turn.partial = "";
      break;
    case "text": {
      turn.activity = "";
      turn.partial += frame.delta;
      let text = partialNodes.get(turn);
      if (!feed || text?.parentNode?.parentNode !== feed) {
        text = feed?.querySelector('[data-key="partial"]')?.firstChild;
        if (text) partialNodes.set(turn, text);
      }
      if (text && !previousActivity) {
        text.appendData(frame.delta);
        return true;
      }
      break;
    }
  }
  return false;
}

// Reuse optimistic nodes when their server IDs arrive to preserve selection and animation.
export function settleTranscript(feed, previous, next, turn) {
  if (!feed || (!turn.text && !turn.partial)) return;
  const seen = new Set(previous.messages.map((item) => item.id));
  const added = next.messages.filter((item) => !seen.has(item.id));
  const outgoing = added.find(item => item.role === "user" &&
    (turn.messageId ? item.id === turn.messageId : item.text === turn.text));
  const reply = added.findLast((item) => item.role === "assistant");
  for (const [key, text, item] of [
    ["pending", turn.text, outgoing],
    ["partial", turn.partial, reply],
  ]) {
    const bubble = feed.querySelector('[data-key="' + key + '"]');
    if (!bubble || !item || text !== item.text) continue;
    bubble.dataset.key = "msg-" + item.id;
    if (key === "pending") {
      const receipt = feed.querySelector('[data-key="receipt-pending"]');
      if (receipt) receipt.dataset.key = "receipt-" + item.id;
    }
  }
}

export function bindEnter(input, submit) {
  let composing = false;
  input.addEventListener("compositionstart", () => {
    composing = true;
  });
  input.addEventListener("compositionend", () => {
    composing = false;
  });
  input.addEventListener("keydown", (event) => {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.isComposing ||
      composing ||
      event.keyCode === 229
    )
      return;
    event.preventDefault();
    submit();
  });
}
