import { test } from "node:test";
import assert from "node:assert/strict";
import { moveToPage, pageOf, clearRemovedPage } from "../src/modules/custom/pages.ts";

const blocks = [
  { label: "A", jump: "서버" },
  { label: "B", page: "서버", jump: "기본" },
  { label: "C", page: "서버", jump: "설정" },
  { label: "D", page: "설정", jump: "서버" },
];
test("moving one block retains the two page destinations until the original page disappears", () => {
  const partial = moveToPage(blocks, 1, "설정", false);
  assert.deepEqual(partial.map(pageOf), ["기본", "설정", "서버", "설정"]);
  assert.equal(partial[0].jump, "서버");
  assert.equal(partial[1].jump, "기본");
  const closed = moveToPage(partial, 2, "기본", false);
  assert.equal(closed[0].jump, "");
  assert.equal(closed[3].jump, "기본");
  assert.equal(closed[2].jump, "설정");
  assert.equal(blocks[1].page, "서버");
});
test("renaming and merging keep cross links and drop obsolete self links", () => {
  const renamed = moveToPage(blocks, 2, "가상화", true);
  assert.deepEqual(renamed.map(pageOf), ["기본", "가상화", "가상화", "설정"]);
  assert.deepEqual(
    renamed.map((b) => b.jump),
    ["가상화", "기본", "설정", "가상화"],
  );
  const merged = moveToPage(renamed, 1, "설정", true);
  assert.deepEqual(
    merged.map((b) => b.jump),
    ["설정", "기본", "", ""],
  );
  assert.deepEqual(
    merged.map((b) => b.label),
    ["A", "B", "C", "D"],
  );
});
test("deletion clears only links to the removed page", () => {
  const kept = clearRemovedPage(blocks, [blocks[0], blocks[2], blocks[3]]);
  assert.equal(kept[0].jump, "서버");
  const smaller = clearRemovedPage(kept, [kept[0], kept[1]]);
  assert.equal(smaller[0].jump, "서버");
  assert.equal(smaller[1].jump, "");
});
