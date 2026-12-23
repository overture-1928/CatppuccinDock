import assert from "node:assert/strict";
import { frequency, changes, order, fallout, phase, toggle } from "../src/features/integrations/bindings/logic.js";
const db = { id: "db", needs: [] },
  app = { id: "app", needs: ["db"] },
  web = { id: "web", needs: ["db", "app"] },
  list = [web, app, db];
assert.deepEqual(order(list), [db, app, web]);
assert.deepEqual(order([{ ...db, needs: ["web"] }, web, app]), []);
assert.deepEqual(fallout(list, "app"), [web, app]);
assert.deepEqual(fallout(list, "db"), list);
assert.deepEqual(changes("a\nb", "a\nb\nx"), [["+", 3, "x"]]);
assert.deepEqual(changes("x\nb", "a\nb"), [
  ["−", 1, "x"],
  ["+", 1, "a"],
]);
assert.deepEqual(changes("one\ntwo", "two"), [["−", 1, "one"]]);
assert.deepEqual(changes("a", "a"), []);
assert.equal(phase(80, 70, 90), "주의");
assert.equal(phase(100, 70, 90), "오류");
assert.equal(phase(42, 70, 90, "오류"), "복구");
assert.equal(phase(42, 70, 90, "정상"), "정상");
assert.equal(phase(undefined, 70, 90), "오류");
assert.deepEqual(toggle(["a", "b"], "a"), ["b"]);
const stats = frequency(
  {
    page: {
      tabs: [
        {
          categories: [
            {
              links: [
                { id: "a", name: "a" },
                { id: "b", name: "b" },
              ],
            },
          ],
        },
      ],
    },
    services: [{ id: "s", name: "s" }],
    monitors: [{ id: "m", links: ["a"] }],
  },
  { 1: { "bookmark:a": 2 }, 49: { "bookmark:a": 3, "service:s": 7 } },
  1,
  52,
);
assert.deepEqual(
  stats.map((v) => v.count),
  [7, 3, 3, 0],
);
