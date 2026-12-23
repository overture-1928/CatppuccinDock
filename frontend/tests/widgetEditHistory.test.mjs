import assert from "node:assert/strict";
import test from "node:test";
import { initialHistory, recordEdit, historyStep } from "../src/modules/custom/history.ts";

function state(i) {
  return { title: "초안 " + i, enabled: !!(i % 2), selected: i % 4, card: { blocks: [{ amount: i }] } };
}

test("widget history groups rapid input in a field, keeping distinct operations independent", () => {
  let history = initialHistory;
  for (const [i, field, t] of [
    [0, "title", 0],
    [1, "title", 220],
    [2, "title", 500],
    [3, "title", 1300],
    [4, "0.label", 1310],
    [5, "1.label", 1330],
    [6, undefined, 1350],
    [7, undefined, 1350],
  ]) {
    history = recordEdit(history, state(i), field, t);
  }
  assert.deepEqual(history.past, [0, 3, 4, 5, 6, 7].map(state));
  assert.equal(initialHistory.past.length, 0);
});
test("undo and redo exchange complete snapshots and a new edit drops redo only", () => {
  const history = recordEdit(recordEdit(initialHistory, state(0)), state(1));
  const undo = historyStep(history, state(2), false);
  const undo2 = historyStep(undo.next, undo.snapshot, false);
  assert.deepEqual(undo2.snapshot, state(0));
  assert.equal(historyStep(undo2.next, state(0), false), null);
  const redo = historyStep(undo2.next, undo2.snapshot, true);
  assert.deepEqual(redo.snapshot, state(1));
  assert.deepEqual(historyStep(redo.next, redo.snapshot, true).snapshot, state(2));
  const branch = recordEdit(redo.next, redo.snapshot);
  assert.equal(historyStep(branch, state(99), true), null);
  assert.deepEqual(branch.past, [state(0), state(1)]);
});
test("history keeps only the last 30 committed edits", () => {
  let history = initialHistory;
  for (let i = 0; i < 56; i++) history = recordEdit(history, state(i));
  assert.equal(history.past.length, 30);
  assert.deepEqual(history.past[0], state(26));
});
