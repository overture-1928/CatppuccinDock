import test from "node:test";
import assert from "node:assert/strict";
import { arrangeWidgets, moveWidget } from "../src/features/widgets/widgetOrder.js";

test("widget moves keep the original intact, handle invalid destinations and preserve siblings", () => {
  const original = Object.freeze(["c", "d", "a", "b"]);
  assert.deepEqual(moveWidget(original, 3, 0), ["b", "c", "d", "a"]);
  assert.deepEqual(moveWidget(original, 0, 2), ["d", "a", "c", "b"]);
  assert.equal(moveWidget(original, 2, 2), original);
  assert.equal(moveWidget(original, 1, 4), original);
  assert.equal(moveWidget(original, -1, 0), original);
});

test("mixed widget sizes fit 12 columns without gaps below a floating tile, collisions or order changes", () => {
  let seed = 123;
  const dimension = () => 3 + ((seed = (seed * 48271) % 2147483647) % 10);
  for (let i = 0; i < 100; i++) {
    const rows = Array.from({length:48}, (_, n) => ({
      id: String(n), layout: {x:0,y:0,w:dimension(),h:dimension()},
    }));
    const arranged = arrangeWidgets(rows);
    const floor = Array(12).fill(0);
    let prev = -1;
    arranged.forEach(({id, layout: {x,y,w,h}}, index) => {
      assert.equal(id, rows[index].id);
      assert.equal(w, rows[index].layout.w);
      assert.equal(h, rows[index].layout.h);
      assert.ok(x >= 0 && x+w <= 12);
      assert.ok(y*12+x > prev);
      prev = y*12+x;
      assert.equal(y, Math.max(...floor.slice(x, x+w)));
      floor.fill(y+h,x,x+w);
    });
    assert.deepEqual(arrangeWidgets(arranged), arranged);
  }
});
