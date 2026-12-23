import test from "node:test";
import assert from "node:assert/strict";
import { differences, previewChanges } from "../src/features/widgets/recovery.js";

const a = { i: "music", x: 0, y: 0, w: 6, h: 4 },
  b = { ...a, i: "notes", x: 6 };
test("partial recovery leaves unselected tiles and their lock in place", () => {
  const other = { ...b, locked: true };
  const diff = differences([other], [{ ...a, x: 6 }, b]);
  assert.equal(diff.length, 2);
  const { tiles, shifted } = previewChanges([other], diff, ["music"]);
  assert.deepEqual(tiles, [other, { ...a, x: 6, y: 4 }]);
  assert.deepEqual(shifted, ["music"]);
  assert.equal(other.y, 0);
});
test("reconcile independent geometry, footer and lock edits but surface competing moves", () => {
  const remote = [
    { ...a, footer: true, locked: true },
    { ...b, y: 8 },
  ];
  const local = [
    { ...a, h: 5 },
    { ...b, y: 4 },
  ];
  const changes = differences(remote, local, [a, b]);
  assert.deepEqual(
    changes.map((x) => x.conflict),
    [false, true],
  );
  assert.deepEqual(previewChanges(remote, changes, ["music"]).tiles, [{ ...remote[0], h: 5 }, remote[1]]);
  assert.deepEqual(previewChanges(remote, changes, []).tiles, remote);
});
test("same change is idempotent and a deleted card stays deleted unless explicitly chosen", () => {
  assert.deepEqual(differences([b], [a, b], [a, b]), []);
  assert.deepEqual(
    differences([b], [{ ...a, h: 5 }, b], [a, b]).map((x) => x.conflict),
    [true],
  );
  assert.deepEqual(
    differences([{ ...b, h: 5 }], [], [b]).map((x) => x.conflict),
    [true],
  );
  assert.deepEqual(differences([b], [b], [a, b]), []);
});
test("swapping cards does not introduce an extra row", () => {
  const changes = differences(
    [a, b],
    [
      { ...a, x: 6 },
      { ...b, x: 0 },
    ],
  );
  assert.deepEqual(previewChanges([a, b], changes, ["music", "notes"]).tiles, [
    { ...b, x: 0 },
    { ...a, x: 6 },
  ]);
});
