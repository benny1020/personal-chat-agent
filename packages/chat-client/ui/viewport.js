// The first text delta paints immediately. Later deltas share one layout pass per frame.
export function batchProgress(view, paint) {
  let frame = null;
  let queued = "";
  function clear() {
    if (frame !== null) view.cancelAnimationFrame(frame);
    frame = null;
    queued = "";
  }
  function flush() {
    const delta = queued;
    clear();
    if (delta) paint({ type: "text", delta });
  }
  function tick() {
    frame = null;
    if (!queued) return;
    const delta = queued;
    queued = "";
    paint({ type: "text", delta });
    frame = view.requestAnimationFrame(tick);
  }
  return {
    push(event) {
      if (event.type !== "text") {
        if (event.type === "reset") clear();
        else flush();
        paint(event);
      } else if (frame !== null) {
        queued += event.delta;
      } else if (event.delta) {
        paint(event);
        frame = view.requestAnimationFrame(tick);
      }
    },
    flush,
    clear,
  };
}

export function followChat(scroller, jump, active = () => true) {
  const view = scroller.ownerDocument.defaultView;
  let following = true;
  let lastTop = scroller.scrollTop;
  const nearEnd = () => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 48;
  function mark(value) {
    following = value;
    if (value && jump.matches(":focus")) scroller.focus({ preventScroll: true });
    jump.hidden = value;
  }
  function latest() {
    if (!active()) return;
    scroller.scrollTop = scroller.scrollHeight;
    lastTop = scroller.scrollTop;
    mark(true);
  }
  function onScroll() {
    if (!active()) return;
    const top = scroller.scrollTop;
    if (nearEnd()) mark(true);
    else if (top < lastTop || !following) mark(false);
    lastTop = top;
  }
  function onResize() {
    if (!active()) return;
    if (following) latest();
    else onScroll();
  }
  const observer = new view.ResizeObserver(onResize);
  observer.observe(scroller);
  let cards = new Set();
  scroller.addEventListener("scroll", onScroll, { passive: true });
  scroller.addEventListener("load", onResize, true);
  jump.addEventListener("click", latest);
  return {
    nearEnd,
    latest,
    observeCards(nodes) {
      const next = new Set(nodes);
      for (const card of cards) if (!next.has(card)) observer.unobserve(card);
      for (const card of next) if (!cards.has(card)) observer.observe(card);
      cards = next;
    },
    destroy() {
      observer.disconnect();
      cards.clear();
      scroller.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("load", onResize, true);
      jump.removeEventListener("click", latest);
    },
  };
}

// Bound only this widget when a mobile keyboard shrinks the visual viewport.
export function fitComposer(root, input, signal) {
  const win = root.ownerDocument.defaultView;
  const viewport = win.visualViewport;
  const intrinsicHeight = win.CSS.supports("field-sizing", "content");
  function resizeInput() {
    if (intrinsicHeight) return;
    input.style.height = "auto";
    input.style.height = input.scrollHeight + "px";
  }
  function fit() {
    const rect = root.getBoundingClientRect();
    const bottom = viewport ? viewport.offsetTop + viewport.height : win.innerHeight;
    const keyboard = viewport?.scale === 1 && input.matches(":focus") &&
      viewport.height < win.document.documentElement.clientHeight - 1;
    root.toggleAttribute("data-safe-bottom", !keyboard && Math.abs(rect.bottom - bottom) <= 2);
    if (keyboard) {
      const top = Math.max(viewport.offsetTop, rect.top);
      root.style.maxHeight = Math.max(0, bottom - top) + "px";
    } else {
      root.style.removeProperty("max-height");
    }
  }
  const bounds = new win.ResizeObserver(fit);
  bounds.observe(root);
  signal.addEventListener("abort", () => bounds.disconnect(), { once: true });
  input.addEventListener("focus", fit, { signal });
  input.addEventListener("blur", fit, { signal });
  if (!intrinsicHeight) {
    input.addEventListener("input", resizeInput, { signal });
    let width;
    const observer = new win.ResizeObserver(([entry]) => {
      if (width === entry.contentRect.width) return;
      width = entry.contentRect.width;
      resizeInput();
    });
    observer.observe(input);
    signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  }
  viewport?.addEventListener("resize", fit, { signal });
  viewport?.addEventListener("scroll", fit, { signal });
  return resizeInput;
}
