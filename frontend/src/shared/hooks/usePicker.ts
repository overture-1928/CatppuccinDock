import { useCallback, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";

export function usePicker() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useCallback((restore: boolean) => {
    setOpen(false);
    if (restore) button.current?.focus({preventScroll: true});
  }, []);
  return {open, setOpen, button, id, close};
}

export type Picker = ReturnType<typeof usePicker>;

// A top-layer panel stays inside its parent dialog's focus scope, even
// when the trigger sits in an overflow-clipped or transformed container.
export function usePickerPanel<T extends HTMLElement = HTMLDivElement>({button, close}: Picker, target: RefObject<HTMLElement | null> = button, minRoom = 0) {
  const menu = useRef<T>(null);
  useLayoutEffect(() => {
    const panel = menu.current!;
    const anchor = target.current!;
    function place() {
      const rect = anchor.getBoundingClientRect();
      if (!rect.width || rect.bottom < 0 || rect.top > innerHeight) return close(false);
      panel.style.setProperty("--picker-width", rect.width + "px");
      const viewport = window.visualViewport;
      const height = viewport?.scale === 1 ? viewport.height : innerHeight;
      const offset = viewport?.scale === 1 ? viewport.offsetTop : 0;
      const above = rect.top - offset - 18, below = offset + height - rect.bottom - 18;
      const top = above >= Math.min(panel.scrollHeight, below);
      const left = rect.left + (rect.width - panel.offsetWidth) / 2;
      panel.style.left = Math.max(10, Math.min(left, innerWidth - panel.offsetWidth - 10)) + "px";
      if (minRoom && Math.max(above, below) < minRoom) {
        // In a short viewport, give the calendar the whole visible height.
        panel.style.maxHeight = Math.max(0, height - 20) + "px";
        panel.style.top = offset + Math.max(10, (height - panel.offsetHeight) / 2) + "px";
        panel.style.bottom = "auto";
        return;
      }
      panel.style.maxHeight = "min(" + Math.max(0, top ? above : below) + "px, var(--picker-limit, 100dvh))";
      panel.style.bottom = top ? innerHeight - rect.top + 8 + "px" : "auto";
      panel.style.top = top ? "auto" : rect.bottom + 8 + "px";
    }
    function outside(event: Event) {
      const target = event.target as Node;
      if (!anchor.contains(target) && !panel.contains(target)) close(false);
    }
    panel.showPopover?.();
    place();
    const resize = new ResizeObserver(place);
    resize.observe(panel);
    resize.observe(anchor);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    window.visualViewport?.addEventListener("resize",place);
    window.visualViewport?.addEventListener("scroll",place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      resize.disconnect();
      panel.hidePopover?.();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      window.visualViewport?.removeEventListener("resize",place);
      window.visualViewport?.removeEventListener("scroll",place);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [target, close, minRoom]);

  return menu;
}
