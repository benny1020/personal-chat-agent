import { batchProgress, fitComposer, followChat } from "./viewport.js";
import { icon } from "./presentation.js";
import { ArrowUp } from "./visual-vendor.js";
import { createChatClient } from "../index.js";
import {
  applyProgress,
  bindEnter,
  koreanLabels,
  makeTurn,
  node,
  renderTranscript,
  settleTranscript,
} from "./transcript.js";

export function mountChat(container, options) {
  const {
    labels: overrides,
    renderApproval,
    refreshIntervalMs = 5000,
  } = options;
  const client = options.client ?? createChatClient(options);
  const doc = container.ownerDocument;
  const labels = { ...koreanLabels, ...overrides };
  const life = new doc.defaultView.AbortController();
  const root = node(doc, "section", "agent-chat");
  root.setAttribute("aria-label", labels.transcript);
  const feed = node(doc, "div", "agent-feed");
  feed.tabIndex = -1;
  feed.setAttribute("role", "log");
  feed.setAttribute("aria-live", "polite");
  feed.setAttribute("aria-label", labels.transcript);
  const notice = node(doc, "div", "agent-notice");
  const errorText = node(doc, "span");
  errorText.setAttribute("role", "alert");
  const retry = node(doc, "button", "", labels.refresh);
  retry.type = "button";
  notice.hidden = true;
  notice.append(errorText, retry);
  const form = node(doc, "form", "agent-composer");
  const input = node(doc, "textarea", "agent-chat-input");
  input.rows = 1;
  input.placeholder = labels.input;
  input.setAttribute("aria-label", labels.input);
  const send = node(doc, "button", "agent-send");
  send.setAttribute("aria-label", labels.send);
  send.title = labels.send;
  send.append(icon(ArrowUp));
  send.type = "submit";
  const jump = node(doc, "button", "agent-jump");
  jump.type = "button";
  jump.hidden = true;
  jump.title = labels.latest;
  jump.setAttribute("aria-label", labels.latest);
  jump.append(icon(ArrowUp));
  form.append(input, send, jump);
  root.append(feed, notice, form);
  container.append(root);

  let state, reading;
  let turn = makeTurn();
  let working = false;
  let needsRefresh = false;
  let uncertain;
  let generation = 0;
  const { signal } = life;
  const scroll = followChat(feed, jump);
  const resizeInput = fitComposer(root, input, signal);
  function error(message = "") {
    notice.hidden = !message;
    errorText.textContent = message;
  }
  function controls() {
    const locked = !state || working || needsRefresh || state.busy;
    send.disabled =
      locked ||
      state.chatAvailable === false ||
      state.approvals.length > 0 ||
      !input.value.trim();
    for (const card of feed.querySelectorAll(".agent-approval"))
      card.disabled = locked;
  }
  function approval(item) {
    const decide = (decision) => run("", item.id, decision);
    const card = node(doc, "fieldset", "agent-approval");
    card.setAttribute("aria-label", item.title || item.tool);
    if (renderApproval) card.append(renderApproval(item, decide));
    else {
      card.append(node(doc, "strong", "", item.title || item.tool));
      if (item.display || item.arguments)
        card.append(node(doc, "p", "", item.display || item.arguments));
      const actions = node(doc, "div", "agent-approval-actions");
      for (const [value, title] of [
        ["approve", labels.approve],
        ["reject", labels.reject],
      ]) {
        const button = node(doc, "button", "agent-" + value, title);
        button.type = "button";
        button.onclick = () => decide(value);
        actions.append(button);
      }
      card.append(actions);
    }
    return card;
  }
  function draw() {
    if (state) {
      renderTranscript(feed, state, turn, approval, labels, feed, (text) => void run(text));
      scroll.observeCards(feed.querySelectorAll(".agent-approval"));
    }
    controls();
  }
  const frames = batchProgress(doc.defaultView, frame => {
    if (signal.aborted) return;
    const follow = scroll.nearEnd();
    if (!applyProgress(feed, turn, frame)) draw();
    if (follow) scroll.latest();
  });
  async function refresh() {
    if (working || signal.aborted) return;
    if (reading) return reading;
    const revision = generation;
    const current = (async () => {
      try {
        const next = await client.state({ signal });
        if (signal.aborted || generation !== revision) return;
        const changed = next !== state;
        const follow = scroll.nearEnd();
        state = next;
        needsRefresh = false;
        error();
        if (changed) draw();
        else controls();
        if (changed && follow) scroll.latest();
      } catch (reason) {
        if (!signal.aborted && generation === revision)
          error(reason?.message || labels.unavailable);
      }
    })();
    reading = current;
    try {
      await current;
    } finally {
      if (reading === current) reading = undefined;
    }
  }
  async function run(text, decisionId, decision) {
    if (working || needsRefresh || signal.aborted || !state || state.busy)
      return;
    if (decisionId && !state.approvals.some((item) => item.id === decisionId))
      return;
    if (!decisionId && (send.disabled || !text)) return;
    generation++;
    reading = undefined;
    working = true;
    turn = makeTurn(text, decisionId);
    if (text) { input.value = ""; resizeInput(); }
    error();
    draw();
    scroll.latest();
    const space = state.organizer?.active;
    const sameAttempt = uncertain && uncertain.space === space && uncertain.text === text &&
      uncertain.decisionId === decisionId && uncertain.decision === decision;
    const id = sameAttempt ? uncertain.id : doc.defaultView.crypto?.randomUUID?.();
    const current = turn;
    const progress = frame => { if (turn === current && !signal.aborted) frames.push(frame); };
    const options = {
      signal,
      id, space,
      onEvent: progress,
      onReceipt: (receipt) => progress({ ...receipt, type: "receipt" }),
      onActivity: (label) => progress({ type: "activity", label }),
    };
    try {
      const next = decisionId
        ? await client.decide(decisionId, decision, options)
        : await client.send(text, options);
      if (signal.aborted) return;
      uncertain = undefined;
      frames.flush();
      settleTranscript(feed, state, next, turn);
      state = next;
    } catch (reason) {
      if (signal.aborted) return;
      // The server may have committed the turn. Reconnect before enabling any write.
      needsRefresh = true;
      uncertain = { id, text, space, decisionId, decision };
      if (text && !input.value) { input.value = text; resizeInput(); }
      error(reason?.message || labels.unavailable);
    } finally {
      frames.clear();
      const follow = !signal.aborted && scroll.nearEnd();
      working = false;
      turn = makeTurn();
      if (!signal.aborted) {
        draw();
        if (follow) scroll.latest();
      }
    }
  }
  input.addEventListener("input", controls);
  bindEnter(input, () => {
    if (!send.disabled) form.requestSubmit();
  });
  form.onsubmit = (event) => {
    event.preventDefault();
    void run(input.value.trim());
  };
  retry.onclick = () => void refresh();
  const onVisible = () => {
    if (!doc.hidden) void refresh();
  };
  doc.addEventListener("visibilitychange", onVisible, { signal });
  const timer =
    refreshIntervalMs > 0 ? setInterval(onVisible, refreshIntervalMs) : null;
  controls();
  return {
    ready: refresh(),
    refresh,
    destroy() {
      life.abort();
      frames.clear();
      scroll.destroy();
      clearInterval(timer);
      root.remove();
    },
  };
}
