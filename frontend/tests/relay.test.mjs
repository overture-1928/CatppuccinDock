import { test } from "node:test";
import assert from "node:assert/strict";
import { processRows } from "../src/features/operations/control/pipeline.js";

test("chart fields use a pure filter, aggregate, scale and sort pipeline", () => {
  const fields = ["cpu.a", "cpu.b", "cpu.none", "ram.x", "other"].map((path) => ({ path, name: path }));
  const rows = [3, 5, null, 9, 2].map((value) => ({ value }));
  assert.deepEqual(
    processRows(fields, rows, {
      group: "첫 경로",
      operation: "평균",
      minimum: 3,
      scale: 2,
      order: "내림차순",
    }).map((v) => v.value),
    [18, 8],
  );
  assert.equal(processRows(fields, rows, { match: "cpu", operation: "개수" })[0].value, 2);
  assert.equal(rows[0].value, 3);
});
