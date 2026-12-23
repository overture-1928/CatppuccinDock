import { useLayoutEffect, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

export function motionEnabled(mode?: string) {
  return mode === "on" || (mode !== "off" && !matchMedia("(prefers-reduced-motion: reduce)").matches);
}

const easing = "cubic-bezier(.22,.7,.23,1)";

function enabled(element: HTMLElement) {
  return motionEnabled(element.closest<HTMLElement>(".startpage")?.dataset.motion);
}

export function revealContent(element: HTMLElement | null, direction = 1) {
  if (!element || !enabled(element)) return;
  element.animate(
    [
      { opacity: 0.4, translate: "0 " + direction * 9 + "px" },
      { opacity: 1, translate: "0 0" },
    ],
    { duration: 220, easing },
  );
}

// The widget grid and the favorites strip both have intrinsic, variable heights.
// Read the current interpolated size first so rapidly reversing a fold is smooth.
const folds = new WeakMap<HTMLElement, Animation>();
export function toggleSection(element: HTMLElement, change: () => void) {
  if (!enabled(element)) return change();
  const frame = () => {
    const style = getComputedStyle(element);
    return {
      height: style.height,
      marginBottom: style.marginBottom,
      opacity: style.visibility === "hidden" ? 0 : Number(style.opacity),
      visibility: "visible",
      overflow: "clip",
    };
  };
  const from = frame();
  folds.get(element)?.cancel();
  flushSync(change);
  const animation = element.animate([from, frame()], { duration: 260, easing });
  folds.set(element, animation);
}

// Keep only the outgoing pixels until the short fade ends. The panel is inert
// from the moment it closes and can immediately be opened again.
export function usePanelPresence(
  open: boolean,
  panel: RefObject<HTMLElement | null>,
  anchor: RefObject<HTMLElement | null>,
) {
  const [present, setPresent] = useState(false);
  useLayoutEffect(() => {
    const node = panel.current;
    if (!open && !present) return;
    if (!node || !anchor.current || !enabled(anchor.current)) {
      setPresent(false);
      return;
    }
    if (open) setPresent(true);
    const animation = node.animate(
      [
        { opacity: 0, translate: "0 5px", scale: 0.98 },
        { opacity: 1, translate: "0 0", scale: 1 },
      ],
      { duration: open ? 180 : 125, easing, direction: open ? "normal" : "reverse" },
    );
    if (!open) animation.onfinish = () => setPresent(false);
    return () => animation.cancel();
  }, [open, panel, anchor]);
  return open || present;
}
