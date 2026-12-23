import {
  useState, useCallback, useLayoutEffect, useRef, useSyncExternalStore, useImperativeHandle,
  type ComponentPropsWithRef, type HTMLAttributes,
} from "react";
import { proxy, subscribe, getVersion } from "valtio/vanilla";
import { useDialogDrag } from "../hooks/useDialogDrag";
import { useSortable, type Order, type Reorder } from "../hooks/useSortable";

// Editable nested fields and pending requests share a component-local draft.
// Reading the version also covers edits made by async upload and import handlers.
export function useFormState<T extends object>(initialize: () => T): T {
  const [state] = useState(() => proxy(initialize()));
  // React restores a controlled input after onChange. Waiting for Valtio's
  // default microtask would restore stale text and cancel the IME composition.
  const listen = useCallback((notify: () => void) => subscribe(state, notify, true), [state]);
  useSyncExternalStore(listen, () => getVersion(state));
  return state;
}

export function useChange<T extends unknown[]>(values: [...T], onChange: (...next: NoInfer<T>) => void) {
  const previous = useRef<T>(values);
  useLayoutEffect(() => {
    const changed = values.some((value, i) => !Object.is(value, previous.current[i]));
    previous.current = values;
    if (changed) onChange(...values);
  });
}

export function afterRender(callback?: () => void) {
  return new Promise<void>(resolve => requestAnimationFrame(() => {
    resolve();
    callback?.();
  }));
}

export function classes(...values: (string | null | undefined | false | Record<string, unknown>)[]) {
  return values.flatMap(item => typeof item === "string" ? item :
    item ? Object.keys(item).filter(key => item[key]) : []).join(" ");
}

export function Dialog({ blocked, ref, onCancel, ...attrs }: ComponentPropsWithRef<"dialog"> & { blocked: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useDialogDrag(dialog);
  const pointer = useRef<number | null>(null);
  useImperativeHandle(ref, () => dialog.current!, []);
  function outside(event: { currentTarget: HTMLDialogElement; target: EventTarget; clientX: number; clientY: number }) {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.target === event.currentTarget && (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom);
  }
  return <dialog {...attrs} ref={dialog} onCancel={event => {
    // React propagates cancel through portals. Only the dialog that received it should close.
    if (event.target !== event.currentTarget) return;
    if (blocked) event.preventDefault();
    else onCancel?.(event);
  }} onPointerCancel={() => { pointer.current = null; }}
    onPointerDown={event => {
      pointer.current = event.isPrimary && event.button === 0 && outside(event) ? event.pointerId : null;
    }}
    onClick={event => {
      const id = pointer.current;
      pointer.current = null;
      const button = event.nativeEvent as PointerEvent;
      if (blocked || id === null || (button.pointerId !== undefined && id !== button.pointerId) ||
          event.button !== 0 || !outside(event)) return;
      const element = event.currentTarget;
      if (element.requestClose) element.requestClose();
      else if (element.dispatchEvent(new Event("cancel", { cancelable: true }))) element.close();
    }}/>;
}

type SortProps = HTMLAttributes<HTMLDivElement> & { order: Order; onReorder: Reorder };

export function SortableList({ order, onReorder, ...props }: SortProps) {
  const root = useRef<HTMLDivElement>(null);
  useSortable(root, order, onReorder);
  return <div {...props} ref={root}/>;
}
