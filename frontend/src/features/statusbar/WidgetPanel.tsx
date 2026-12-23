import { useCallback, useEffect, useRef } from "react";
import { usePanelPresence } from "../../shared/hooks/disclosureMotion";
import { useFormState, afterRender, classes } from "../../shared/core/forms";
import { activateWidgetPanel, releaseWidgetPanel } from "../widgets/widgetPanels.js";

type PanelProps = {
  label: string;
  className?: string;
  inert?: boolean;
  clickOnly?: boolean;
  children: React.ReactNode | ((dismiss: () => void) => React.ReactNode);
  trigger: (controls: { open: boolean; pinned: boolean; reveal: () => Promise<void>; togglePin: () => void }) => React.ReactNode;
};

export default function WidgetPanel(props: PanelProps) {
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const ui = useFormState(() => ({
    open: false,
    pinned: false,
    short: false,
    position: {},
  }));
  const present = usePanelPresence(ui.open, panel, root);
  const runtime = useRef({
    restoringFocus: false,
    mouseDismissed: false,
    revealVersion: 0,
  }).current;
  function place() {
    if (!ui.open || !root.current || !panel.current) return;
    const anchor = root.current.getBoundingClientRect(),
      box = panel.current.getBoundingClientRect();
    const view = window.visualViewport;
    const x = view?.offsetLeft ?? 0, y = view?.offsetTop ?? 0;
    const right = x + (view?.width ?? innerWidth), bottom = y + (view?.height ?? innerHeight);
    const width = Math.max(0, Math.min(304, right - x - 24));
    const topEdge = Math.min(bottom, Math.max(y, anchor.top));
    const bottomEdge = Math.max(y, Math.min(bottom, anchor.bottom));
    const above = Math.max(0, topEdge - y - 12),
      below = Math.max(0, bottom - bottomEdge - 12);
    const showAbove = above >= Math.min(box.height, below);
    // Touch the anchor so moving into the panel needs no delayed dismissal.
    ui.short = (showAbove ? above : below) < 190;
    ui.position = {
      width: `${width}px`,
      left: `${Math.max(x + 12, Math.min(anchor.right - width, right - width - 12))}px`,
      top: showAbove ? "auto" : `${bottomEdge}px`,
      bottom: showAbove ? `${innerHeight - topEdge}px` : "auto",
      maxHeight: `${showAbove ? above : below}px`,
    };
  }
  async function reveal() {
    if (ui.open || props.inert) return;
    activateWidgetPanel(close);
    const version = ++runtime.revealVersion;
    ui.open = true;
    await afterRender();
    if (!ui.open || version !== runtime.revealVersion) return;
    panel.current?.showPopover?.();
    place();
  }
  const close = useCallback(() => {
    runtime.revealVersion++;
    ui.open = false;
    ui.pinned = false;
    releaseWidgetPanel(close);
  }, [runtime, ui]);
  useEffect(() => {
    if (!present) panel.current?.hidePopover?.();
  }, [present]);
  function togglePin() {
    if (ui.pinned) {
      runtime.mouseDismissed = true;
      close();
      return;
    }
    ui.pinned = true;
    reveal();
  }
  function leave(event: React.MouseEvent) {
    if (!ui.pinned && !root.current?.contains(event.relatedTarget instanceof Node ? event.relatedTarget : null))
      close();
  }
  function focusin(event: React.FocusEvent) {
    if (
      !props.clickOnly && !runtime.restoringFocus &&
      !root.current?.contains(event.relatedTarget instanceof Node ? event.relatedTarget : null)
    )
      reveal();
  }
  function focusout(event: React.FocusEvent) {
    if (!root.current?.contains(event.relatedTarget instanceof Node ? event.relatedTarget : null)) close();
  }
  function outside(event: PointerEvent) {
    if (!root.current?.contains(event.target as Node | null)) close();
  }
  function keydown(event: React.KeyboardEvent) {
    if (!ui.open || event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  }
  function dismiss() {
    runtime.mouseDismissed = true;
    close();
    runtime.restoringFocus = true;
    root.current?.querySelector("button")?.focus({
      preventScroll: true,
    });
    runtime.restoringFocus = false;
  }
  useEffect(() => {
    if (!ui.open) return;
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [ui.open]);
  useEffect(() => () => { releaseWidgetPanel(close); }, [close]);
  return (
    <div
      ref={root}
      inert={props.inert}
      className={classes("widget-anchor", props.className)}
      // Reflow after editing can move a widget under a stationary cursor.
      onPointerMove={event=>{if (!props.clickOnly && !runtime.mouseDismissed && event.pointerType === "mouse" && !event.buttons) void reveal();}}
      onMouseEnter={() => {runtime.mouseDismissed = false;}}
      onMouseLeave={leave}
      onFocus={focusin}
      onBlur={focusout}
      onKeyDown={keydown}
    >
      {props.trigger({
        open: ui.open,
        pinned: ui.pinned,
        reveal,
        togglePin,
      })}
      <section
        ref={panel}
        popover="manual"
        data-open={present}
        data-short={ui.short || undefined}
        inert={!ui.open}
        style={ui.position}
        role="dialog"
        aria-label={props.label}
        className="widget-panel"
        onMouseLeave={leave}
        onKeyDown={(event) => {
          event.stopPropagation();
          keydown(event);
        }}
      >
        {present ? typeof props.children === "function" ? props.children(dismiss) : props.children : null}
      </section>
    </div>
  );
}
