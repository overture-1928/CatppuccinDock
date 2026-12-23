import { test } from "node:test";
import assert from "node:assert/strict";
import { matches, filtered } from "../src/features/integrations/builder/rules.js";
import { optimize, materialize } from "../src/features/integrations/builder/layout.js";
test("automatic desktop wraps at midnight, matching app and location together", () => {
  const d = { automatic: true, start: "22:00", end: "05:00", place: "2,3", app: "music" };
  assert.equal(matches(d, "04:59", "2,3", "music"), true);
  assert.equal(matches(d, "05:00", "2,3", "music"), false);
  assert.equal(matches(d, "22:00", "2,3", "other"), false);
  assert.equal(matches(d, "22:00", "", "music"), false);
});
test("shared dashboard filters match native, mapped and explicitly grouped widgets", () => {
  const p = [{ id: "svc", cluster: "lab", servers: ["s"], widgets: ["w"] }];
  for (const w of [
    { id: "w" },
    { config: { server: "s" } },
    { integration_id: "s" },
    { config: { blocks: [{ server: "s" }] } },
  ])
    assert.ok(filtered(w, { cluster: "lab", server: "s" }, p));
  assert.ok(!filtered({ integration_id: "z" }, { cluster: "lab" }, p));
  assert.ok(!filtered({ integration_id: "s" }, { profile: "svc" }, p));
});
test("layout preserves pinned coordinates and avoids collisions for each density", () => {
  const t = Array.from({ length: 22 }, (_, i) => ({
    i: "tile" + i,
    x: 4,
    y: i * 6,
    w: 6,
    h: 5,
    locked: i === 0,
    footer: i === 1,
  }));
  for (const columns of [1, 2, 3, 4]) {
    const rows = optimize(t, [], columns);
    assert.deepEqual(rows[0], t[0]);
    assert.equal(rows[1].footer, true);
    for (const v of rows) {
      assert.ok(v.x >= 0 && v.x + v.w <= 12);
      assert.ok(
        !rows.some(
          (r) => r !== v && r.x < v.x + v.w && v.x < r.x + r.w && r.y < v.y + v.h && v.y < r.y + r.h,
        ),
      );
    }
  }
});
test("reusable component links and group ids stay internal", () => {
  const a = { x: 0, y: 0, w: 40, h: 40, id: "a" };
  let n = 0;
  const parts = materialize(
    { parts: [a, { ...a, id: "b", dest: "a" }], width: 400, height: 200 },
    { width: 200, height: 100 },
    1,
    () => String(++n),
  );
  assert.equal(parts[1].dest, parts[0].id);
  assert.equal(parts[1].group, parts[0].group);
  assert.equal(parts[1].w, 20);
  assert.equal(parts[1].page, 1);
});
