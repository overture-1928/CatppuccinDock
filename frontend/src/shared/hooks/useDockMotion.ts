import { useLayoutEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import { motionEnabled } from "./disclosureMotion";

const views = ["bookmarks", "today", "widgets", "tools"];

// Only snapshot the dock. The real menu, its indicator and the footer stay interactive.
export function useDockMotion(
  root: RefObject<HTMLElement | null>,
  view: string,
  target: string | null,
  motion: string,
  hidden: boolean,
  personal: boolean,
  tabId: string,
  effect = "slide",
  speed = 100,
) {
  const position = views.indexOf(view);
  useLayoutEffect(() => {
    const host = document.documentElement;
    host.dataset.dockEffect = effect;
    host.style.setProperty("--dock-rate", String(100 / speed));
    return () => {
      delete host.dataset.dockEffect;
      host.style.removeProperty("--dock-rate");
    };
  }, [speed, effect]);
  const previous = useRef({ position, target });
  const transition = useRef<ViewTransition | null>(null);

  const fallback = useRef<Animation | null>(null);
  function cancelTransition() {
    const old = transition.current;
    transition.current = null;
    old?.skipTransition();
    fallback.current?.cancel();
    fallback.current = null;
    delete document.documentElement.dataset.dockShift;
  }
  useLayoutEffect(() => () => cancelTransition(), []);

  // React deliberately reuses the incoming bookmark panel so the player stays mounted.
  // Rewind both animations together even when successive moves have the same direction.
  useLayoutEffect(() => {
    if (view !== "bookmarks") return;
    const panels = root.current?.querySelectorAll(".startpage-content[data-slide]");
    if (!panels?.length) return;
    const slides: CSSAnimation[] = [];
    for (const panel of panels) {
      for (const a of panel.getAnimations()) {
        if (
          a instanceof CSSAnimation &&
          /^panel-(enter|leave|fade-in|fade-out|zoom-in|zoom-out)$/.test(a.animationName)
        ) {
          // Hold frame zero through layout, including expensive widget renders.
          a.pause();
          a.currentTime = 0;
          slides.push(a);
        }
      }
    }
    if (!slides.length) return;
    const frame = requestAnimationFrame(() => {
      for (const slide of slides) {
        if (slide.playState === "paused") slide.play();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [root, tabId, view]);
  function switchView(next: string, change: () => void) {
    cancelTransition();
    const direction = views.indexOf(next) - position;
    if (!direction || !motionEnabled(motion) || !document.startViewTransition) {
      change();
      return;
    }
    for (const panel of root.current?.querySelectorAll(".startpage-content[data-slide]") ?? []) {
      for (const a of panel.getAnimations())
        if (a instanceof CSSAnimation && a.animationName.startsWith("panel-")) a.finish();
    }
    const host = document.documentElement;
    host.dataset.dockShift = direction > 0 ? "next" : "previous";
    // A skipped view transition can still run its update callback. Commit the latest
    // navigation before the snapshot and before another click reads the router.
    const current = document.startViewTransition(() => {
      if (transition.current === current) flushSync(change);
    });
    transition.current = current;
    void current.ready.catch(() => {}); // superseded before the browser could capture
    void current.finished
      .catch(() => {})
      .then(() => {
        if (transition.current !== current) return;
        transition.current = null;
        delete host.dataset.dockShift;
      });
  }
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { position, target };
    const host = root.current;
    if (!host) return;
    const changed = before.position !== position;
    const toolChanged = view === "tools" && before.target !== target;
    if (!transition.current && motionEnabled(motion) && (changed || toolChanged)) {
      // Browsers without View Transitions and navigation via the keyboard or history.
      const sign = changed ? Math.sign(position - before.position) : target === "all" ? -1 : 1;
      const panel = host.querySelector(".startpage-content:not([inert])");
      const element = changed ? panel : panel?.querySelector(".startpage-main");
      fallback.current?.cancel();
      fallback.current =
        element?.animate(
          [
            {
              transform:
                effect === "zoom"
                  ? "scale(.94)"
                  : effect === "fade"
                    ? "none"
                    : "translateX(" + sign * (changed ? 100 : 12) + "%)",
              opacity: effect === "slide" ? 0.65 : 0,
            },
            { transform: "translateX(0)", opacity: 1 },
          ],
          { duration: ((changed ? 385 : 230) * 100) / speed, easing: "cubic-bezier(.22,.7,.23,1)" },
        ) ?? null;
    }
    const tabs = host.querySelector<HTMLElement>(".dock-topbar .dock-views");
    if (!tabs) return;
    function place() {
      const active = tabs?.querySelector<HTMLElement>('button[aria-pressed="true"]');
      if (!active || !tabs) return;
      tabs.style.setProperty("--cursor-x", active.offsetLeft + 4 + "px");
      tabs.style.setProperty("--cursor-w", Math.max(0, active.offsetWidth - 8) + "px");
    }
    place();
    const observer = new ResizeObserver(place);
    // A breakpoint can change only the gap or button padding.
    observer.observe(tabs, { box: "border-box" });
    for (const el of tabs.children) observer.observe(el, { box: "border-box" });
    return () => observer.disconnect();
  }, [root, position, view, target, motion, hidden, personal, effect, speed]);
  return { switchView, cancelTransition };
}
