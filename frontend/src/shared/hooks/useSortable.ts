import { useEffectEvent, useLayoutEffect, useRef, type RefObject } from "react";
import Sortable from "sortablejs";

export type Order = { kind: string; parentId?: string | null; disabled: boolean };
export type Reorder = (kind: string, parentId: string | null, ids: string[]) => void;

export function useSortable(root: RefObject<HTMLElement | null>, order: Order, onReorder: Reorder) {
  const sortable = useRef<Sortable | null>(null);
  const commit = useEffectEvent((ids: string[]) => onReorder(order.kind, order.parentId ?? null, ids));
  useLayoutEffect(() => {
    const list = root.current;
    if (!list) return;
    const instance = Sortable.create(list, {
      animation: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 160,
      handle: ".reorder-handle", draggable: "[data-sort-id]",
      // A ghost appended to the document body is behind an open modal.
      forceFallback: true, fallbackOnBody: !list.closest("dialog"), fallbackTolerance: 5,
      delayOnTouchOnly: true, delay: 130, touchStartThreshold: 4,
      ghostClass: "reorder-ghost", chosenClass: "reorder-chosen", fallbackClass: "reorder-floating",
      onStart({ item }) {
        const preview = Sortable.ghost;
        if (!preview) return;
        // Copy theme variables when the preview moves outside its source.
        const styles = getComputedStyle(item);
        for (const name of styles) {
          if (name.startsWith("--")) preview.style.setProperty(name, styles.getPropertyValue(name));
        }
        preview.inert = true;
        preview.setAttribute("aria-hidden", "true");
      },
      onEnd({ item, oldIndex, newIndex }) {
        if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;
        const ids = Array.from(list.children, child => child.getAttribute("data-sort-id"))
          .filter((id): id is string => !!id);
        // Restore the DOM before React reconciles the keyed children.
        const sibling = list.children[oldIndex + (oldIndex > newIndex ? 1 : 0)];
        list.insertBefore(item, sibling ?? null);
        commit(ids);
      },
    });
    sortable.current = instance;
    return () => {
      instance.destroy();
      sortable.current = null;
    };
  }, [root]);
  useLayoutEffect(() => {
    sortable.current?.option("disabled", order.disabled);
  }, [order.disabled]);
}
