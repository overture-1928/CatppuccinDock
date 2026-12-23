import { useState } from "react";
import { updateSelection } from "../../features/bookmarks/collections.js";
import { unchangedSaves } from "../../features/bookmarks/readingQueue.js";
import { selectRange } from "../../features/search/searchSelection.js";

type Row = { id: string };
type Selection = { savedAt?: Record<string,number>; revision?: string; ids: string[]; anchor?: string; review?: boolean; skipped?: number };

// Both the picker and the reading list can select across several different
// searches. "Select results" only changes the current match set.
export function useReadingSelection<T extends Row>(rows: T[], matches: T[], limit: number, revision?: string, savedAt?: Record<string,number>) {
  const [draft, store] = useState<Selection>();
  function set(next?:Selection) {
    store(next && {...next, savedAt});
  }
  const valid = draft?.revision === revision ? draft : undefined;
  const recoverable = draft && !valid ? unchangedSaves(draft.ids,draft.savedAt,savedAt) : [];
  const chosen: T[] = [];
  if (valid?.ids.length) {
    const available = new Map(rows.map(row => [row.id,row]));
    for (const id of valid.ids) {
      const row = available.get(id);
      if (row) chosen.push(row);
    }
  }
  const ids = chosen.map(row => row.id);
  const active = new Set(ids);
  const visible = active.size ? matches.filter(row => active.has(row.id)) : [];
  const outside = ids.length - visible.length;
  const all = !!visible.length && (matches.length === visible.length || ids.length === limit);
  const review = !!valid?.review && !!ids.length;
  const list = review ? chosen : matches;
  return {
    choosing: !!draft, review, list, ids, active, outside, all, skipped: valid?.skipped,
    interrupted: !!draft?.ids.length && !valid,
    recoverable:recoverable.length,
    recover() { set({revision, ids:recoverable, review:true}); },
    toggle() { set(draft ? undefined : { revision, ids: [] }); },
    preview() { set({ revision, ids, review: !review }); },
    clearOutside() { set({ revision, ids: visible.map(row => row.id) }); },
    selectResults() {
      set({ revision, ...updateSelection(ids, matches.map(row => row.id), !all, limit) });
    },
    check(id: string, shift: boolean) {
      const next = selectRange(ids, list, valid?.anchor, id, shift, limit);
      set({ revision, ...next, anchor:id, review: review && !!next.ids.length });
    },
  };
}
