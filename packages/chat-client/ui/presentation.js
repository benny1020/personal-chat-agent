import { animate, createElement } from "./visual-vendor.js";

export function icon(shape) {
  return createElement(shape, {
    class: "agent-icon", width: 20, height: 20, "stroke-width": 1.8,
    "aria-hidden": "true", focusable: "false",
  });
}

export function reveal(element, { fadeOnly = false } = {}) {
  const view = element.ownerDocument.defaultView;
  if (!view?.matchMedia("(prefers-reduced-motion: no-preference)").matches || !element.animate) return;
  const frames = { opacity: [0.45, 1] };
  if (!fadeOnly) frames.transform = ["translateY(6px) scale(0.99)", "none"];
  return animate(element, frames, { duration: fadeOnly ? 0.14 : 0.24, ease: [0.2, 0.75, 0.3, 1] });
}
