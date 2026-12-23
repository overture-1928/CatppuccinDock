import { useLayoutEffect, type RefObject } from "react";

type Drag = { id: number; x: number; y: number; left: number; top: number };

export function useDialogDrag(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!dialog?.matches(".editor-dialog")) return;
    let drag: Drag | undefined;
    let dx = 0, dy = 0;

    // A software keyboard can shrink the visual viewport without a window resize.
    const viewport = dialog.matches(".ws-entry,.occurrence-dialog,.quick-add-dialog,.roster-dialog,.icon-browser,.widget-editor") ? window.visualViewport : null;
    let upper = 0, lower = 0;
    function place(left: number, top: number, box: DOMRect) {
      const x = Math.max(8, Math.min(left, window.innerWidth - box.width - 8));
      const y = Math.max(upper + 8, Math.min(top, window.innerHeight - lower - box.height - 8));
      dx += x - box.left;
      dy += y - box.top;
      dialog.style.translate = dx + "px " + dy + "px";
    }
    function clamp() {
      if (dialog.hidden || (dialog instanceof HTMLDialogElement && !dialog.open) || (!dx && !dy)) return;
      const box = dialog.getBoundingClientRect();
      place(box.left, box.top, box);
    }
    function start(event: PointerEvent) {
      const target = event.target;
      if (!event.isPrimary || event.button !== 0 || !(target instanceof Element) ||
          !target.closest(".card-heading,.player-grip") || target.closest("button, a, input, textarea, select, [contenteditable]")) return;
      const box = dialog.getBoundingClientRect();
      drag = {id: event.pointerId, x: event.clientX, y: event.clientY, left: box.left, top: box.top};
      dialog.setPointerCapture(event.pointerId);
      dialog.dataset.dragging = "true";
      event.preventDefault();
    }
    function move(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId) return;
      place(drag.left + event.clientX - drag.x, drag.top + event.clientY - drag.y, dialog.getBoundingClientRect());
    }
    function stop() {
      drag = undefined;
      delete dialog.dataset.dragging;
    }
    function reset() {
      stop();
      dx = dy = 0;
      dialog.style.removeProperty("translate");
    }
    function recenter(event: MouseEvent) {
      if (!dx && !dy) return;
      // A captured pointer may deliver the double-click to the dialog itself.
      const target = document.elementFromPoint(event.clientX, event.clientY);
      if (!target || !dialog.contains(target) || !target.closest(".card-heading,.player-grip") ||
          target.closest("button, a, input, textarea, select, [contenteditable]")) return;
      reset();
    }
    const events = new AbortController();
    const options = {signal: events.signal};
    dialog.addEventListener("pointerdown", start, options);
    dialog.addEventListener("pointermove", move, options);
    dialog.addEventListener("lostpointercapture", stop, options);
    dialog.addEventListener("close", reset, options);
    dialog.addEventListener("dblclick", recenter, options);
    if (viewport) {
      const adjust = () => {
        const keyboard = viewport.scale === 1 && viewport.height < window.innerHeight - 1;
        upper = keyboard ? viewport.offsetTop : 0;
        lower = keyboard ? Math.max(0,window.innerHeight - viewport.height - upper) : 0;
        dialog.style.setProperty("--view-top",upper+"px");
        dialog.style.setProperty("--view-bottom",lower+"px");
        clamp();
      };
      adjust();
      viewport.addEventListener("resize",adjust,options);
      viewport.addEventListener("scroll",adjust,options);
    }
    window.addEventListener("resize", clamp, options);
    const observer = new ResizeObserver(clamp);
    observer.observe(dialog);
    return () => {
      observer.disconnect();
      events.abort();
    };
  }, [ref]);
}
