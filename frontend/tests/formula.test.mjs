import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangeBlocks, calculate, derive, exceeded } from "../src/modules/custom/formula.ts";

test("formulas use precedence, parentheses, decimals and prior slots", () => {
  assert.equal(calculate("A + B * C", [2, 3, 4]), 14);
  assert.equal(calculate("-(A + 2.5) * B / 2", [3.5, 4]), -12);
  assert.equal(calculate("A-A", [0]), 0);
  for (const bad of [
    "Z",
    "A / 0",
    "B + 1",
    "A ** 2",
    "A()",
    "min(A)",
    ")",
    "3.5.1",
    "--",
    "1+".repeat(40) + "1",
  ]) {
    assert.equal(calculate(bad, [2]), undefined);
  }
});

test("formulas combine independent readings and do not keep stale values", () => {
  const card = {
    blocks: [
      { kind: "jsonapi" },
      { kind: "homeassistant" },
      { kind: "number", amount: 5 },
      { kind: "formula", content: "A + B" },
      { kind: "formula", content: "D / C" },
    ],
  };
  const inputs = { 0: { value: 30 }, 1: { value: 20 } };
  const computed = derive(card, inputs);
  assert.ok(derive(card, { ...inputs, 1: { value: 20, stale: true } })[3].error);
  assert.equal(computed[3].value, 50);
  assert.equal(computed[4].value, 10);
  assert.equal(inputs[3], undefined);
  const unavailable = derive(card, { ...computed, 1: { error: "no data" } });
  assert.ok(unavailable[3].error);
  assert.ok(unavailable[4].error);
  assert.equal(unavailable[4].value, undefined);
});

test("inclusive threshold colors require a usable value", () => {
  const base = { kind: "formula", conditional: true, threshold: 0 };
  assert.equal(exceeded(base, { value: 0 }), true);
  assert.equal(exceeded(base, { value: -1 }), false);
  assert.equal(exceeded(base, { value: 22, stale: true }), false);
  assert.equal(exceeded({ ...base, comparison: "below" }, { value: -1 }), true);
  assert.equal(exceeded(base, { error: "no data" }), false);
  assert.equal(exceeded({ ...base, kind: "number", amount: 0 }), true);
  assert.equal(exceeded({ ...base, conditional: false }, { value: 5 }), false);
});

test("reordering retargets references by original slot, including repeats and formula chains", () => {
  const blocks = [
    { kind: "number", amount: 30, label: "같은 이름" },
    { kind: "number", amount: 120, label: "같은 이름" },
    { kind: "formula", content: "(A+A)/B", label: "비율" },
    { kind: "number", amount: 10, label: "배율" },
    { kind: "formula", content: "D*C", label: "적용" },
  ];
  const result = arrangeBlocks(blocks, [1, 0, 3, 2, 4]);
  assert.equal(result.changed, 2);
  assert.equal(result.blocks[3].content, "(B+B)/A");
  assert.equal(result.blocks[4].content, "C*D");
  assert.equal(derive(result, {})[4].value, 5);
  assert.equal(blocks[2].content, "(A+A)/B");
  assert.deepEqual(arrangeBlocks(result.blocks, [1, 0, 3, 2, 4]).blocks, blocks);
});
test("deletion remaps unrelated positions and prevents dependencies from vanishing or following their formula", () => {
  const blocks = [
    { kind: "text", label: "메모" },
    { kind: "number", amount: 10, label: "원본" },
    { kind: "formula", content: "B+1", label: "합계" },
    { kind: "formula", content: "C*2", label: "결과" },
  ];
  const shortened = arrangeBlocks(blocks, [1, 2, 3]);
  assert.deepEqual(
    shortened.blocks.slice(1).map((b) => b.content),
    ["A+1", "B*2"],
  );
  assert.equal(derive(shortened, {})[2].value, 22);
  assert.match(arrangeBlocks(blocks, [0, 2, 3]).error, /합계/);
  assert.equal(arrangeBlocks(blocks, [0, 1, 3]).index, 3);
  assert.match(arrangeBlocks(blocks, [0, 2, 1, 3]).error, /원본/);
  assert.equal(arrangeBlocks(blocks, [0, 1, 2]).changed, 0);
});
