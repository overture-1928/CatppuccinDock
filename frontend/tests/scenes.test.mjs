import test from "node:test";
import assert from "node:assert/strict";
import { arrange, activeRule } from "../src/features/dock/appearance/arrange.js";

test("night shift belongs to the start day, with weather and season constraints", () => {
  const rule = { days: [1], start: "22:00", end: "03:00", weather: "snow", season: "winter" };
  assert.equal(activeRule([rule], "2026-12-15", "02:59", 73), rule);
  assert.equal(activeRule([rule], "2026-12-15", "03:00", 73), undefined);
  assert.equal(activeRule([rule], "2026-12-14", "23:00", null), undefined);
  assert.equal(activeRule([rule], "2026-12-14", "23:00", 61), undefined);
  assert.equal(activeRule([rule], "2026-12-14", "23:00", 85), rule);
  assert.equal(
    activeRule(
      [{ ...rule, start: "00:00", end: "00:00", weather: "", season: "spring" }],
      "2026-12-14",
      "15:00",
    ),
    undefined,
  );
});
test("batch alignment avoids locked tiles and is immutable", () => {
  const tiles = [
    { i: "a", x: 0, y: 0, w: 3, h: 3, footer: true },
    { i: "b", x: 4, y: 5, w: 4, h: 4 },
    { i: "c", x: 8, y: 6, w: 3, h: 5, locked: true },
  ];
  const all = tiles.map((t) => t.i);
  const row = arrange(tiles, all, "row", 2);
  assert.equal(row[1].x, 7);
  assert.equal(row[0].w, 5);
  assert.equal(row[0].footer, true);
  assert.deepEqual(row[2], tiles[2]);
  assert.equal(tiles[0].w, 3);
  assert.equal(arrange(tiles, all, "column", 3)[1].y, 6);
  assert.throws(() => arrange(tiles, all, "move", 0, 1, 0), /겹칩니다/);
  assert.throws(() => arrange(tiles, all, "move", 0, -1, 0), /밖/);
});
