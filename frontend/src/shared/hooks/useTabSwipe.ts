import { useRef, type HTMLAttributes } from "react";

type Gesture = {
  pointer: number;
  x: number;
  y: number;
  offset: number;
  t: number;
  velocity: number;
  dragging: boolean;
};

export function useTabSwipe(
  enabled: boolean,
  preview: (direction: number) => void,
  finishPan: (direction: number, offset: number, commit: boolean) => void,
): HTMLAttributes<HTMLDivElement> {
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);

  function finish(root: HTMLDivElement, id: number, commit: boolean) {
    const current = gesture.current;
    if (!current || current.pointer !== id) return;
    gesture.current = null;
    root.removeAttribute("data-swiping");
    root.style.removeProperty("--swipe");
    if (root.hasPointerCapture(id)) root.releasePointerCapture(id);
    if (!current.dragging) return;
    suppressClick.current = true;
    const threshold = Math.min(88, root.clientWidth * 0.13);
    const speed = performance.now() - current.t < 110 ? current.velocity : 0;
    const distance = Math.abs(current.offset);
    const flick = distance >= 42 && Math.sign(current.offset) * speed > 0.55;
    finishPan(
      current.offset < 0 ? 1 : -1,
      current.offset,
      commit && enabled && (distance >= threshold || flick),
    );
  }

  return {
    onPointerDownCapture(event) {
      suppressClick.current = false;
      const target = event.target as Element;
      // On mobile the widget's details trigger can cover most of the visible
      // dock. Allow panning from passive summary content, keeping the controls,
      // horizontal scrollers and expanded cards independent.
      const widget =
        event.pointerType === "touch" &&
        target.closest(".home-tile:not([data-full=true]) :is(.widget-trigger,.widget-compact)") &&
        !target.closest(
          "a,button:not(.widget-trigger),[role=button],[role=slider],.canvas-tabs,.canvas-sheet,[data-scrollable=true]",
        );
      // Category controls span the row. A horizontal drag there should still
      // switch tabs. The click handler below suppresses the tap after a drag.
      if (
        !enabled ||
        (event.pointerType === "mouse" && !!target.closest("a[data-usage]")) ||
        !event.isPrimary ||
        event.button !== 0 ||
        (!widget && target.closest("button:not(.category-toggle, .category-more), .tile-content")) ||
        target.closest(
          "input, textarea, select, dialog, [contenteditable], .shelf-strip[data-scrollable='true'], .background-credit, .dashboard-slot",
        )
      )
        return;
      gesture.current = {
        pointer: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        offset: 0,
        t: performance.now(),
        velocity: 0,
        dragging: false,
      };
    },
    onPointerMove(event) {
      const current = gesture.current;
      if (!current || current.pointer !== event.pointerId) return;
      const root = event.currentTarget;
      const dx = event.clientX - current.x;
      const dy = event.clientY - current.y;
      if (!current.dragging) {
        if (Math.hypot(dx, dy) < (Number(document.documentElement.dataset.inputDrag) || 9)) return;
        if (!enabled || Math.abs(dx) < Math.abs(dy) * 1.3) {
          gesture.current = null;
          return;
        }
        current.dragging = true;
        root.setPointerCapture(event.pointerId);
      }
      const time = performance.now();
      const direction = dx < 0 ? "next" : "previous";
      if (root.dataset.swiping !== direction) preview(dx < 0 ? 1 : -1);
      current.velocity = (dx - current.offset) / Math.max(1, time - current.t);
      current.t = time;
      current.offset = Math.max(-root.clientWidth, Math.min(root.clientWidth, dx));
      root.dataset.swiping = direction;
      root.style.setProperty("--swipe", current.offset + "px");
    },
    onPointerUp: (e) => finish(e.currentTarget, e.pointerId, true),
    onPointerCancel: (e) => finish(e.currentTarget, e.pointerId, false),
    onLostPointerCapture: (e) => {
      if (e.target === e.currentTarget) finish(e.currentTarget, e.pointerId, false);
    },
    onPointerLeave(e) {
      if (!gesture.current?.dragging) finish(e.currentTarget, e.pointerId, false);
    },
    onDragStart(e) {
      if (gesture.current) e.preventDefault();
    },
    onClickCapture(e) {
      if (suppressClick.current && e.detail) {
        e.preventDefault();
        e.stopPropagation();
        suppressClick.current = false;
      }
    },
  };
}
