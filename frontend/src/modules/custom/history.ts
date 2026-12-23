import type { Canvas } from "./model";

type Snapshot = { title: string; enabled: boolean; card: Canvas; selected: number };
type History = { past: Snapshot[]; future: Snapshot[]; field?: string; time?: number };

export const initialHistory: History = { past: [], future: [] };

export function recordEdit(history: History, current: Snapshot, field?: string, time = Date.now()): History {
  if (
    field &&
    field === history.field &&
    history.time != null &&
    time >= history.time &&
    time - history.time < 800
  )
    return { ...history, time };
  return { past: [...history.past.slice(-29), current], future: [], field, time };
}

export function historyStep(history: History, current: Snapshot, redo: boolean) {
  const { past, future } = history;
  const snapshot = (redo ? future : past).at(-1);
  if (!snapshot) return null;
  const next: History = redo
    ? { past: [...past, current], future: future.slice(0, -1) }
    : { past: past.slice(0, -1), future: [...future, current] };
  return { snapshot, next };
}
