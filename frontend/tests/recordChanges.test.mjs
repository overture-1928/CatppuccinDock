import assert from "node:assert/strict";
import test from "node:test";
import { applyChoices, compareEdit } from "../src/features/apps/records/recordChanges.js";
const fields = [
  ["title", "제목"],
  ["body", "본문"],
  ["section", "분류"],
  ["score", "평점"],
];
const base = { id: "doc", title: "처음", body: "원문", section: "일반", score: 1 };
const local = { ...base, title: "수정", body: "새 글", score: "1" };
const remote = { ...base, section: "업무", versions: ["보존"], score: 0 };
test("different editor fields merge without touching version data or other records", () => {
  const latest = { records: [remote, { id: "other" }], revision: 7 };
  const review = compareEdit(fields, base, local, latest);
  assert.deepEqual(
    review.adopted.map((f) => f.id),
    ["section", "score"],
  );
  assert.deepEqual(review.conflicts, []);
  assert.deepEqual(applyChoices(review, {}), { title: "수정", body: "새 글", section: "업무", score: 0 });
  assert.equal(review.current, remote);
  assert.equal(review.latest, latest);
  assert.equal(identical().conflicts.length, 0);
  function identical() {
    return compareEdit(fields, base, local, {
      records: [{ ...remote, title: local.title, body: local.body }],
    });
  }
});
test("simultaneous field edits require an explicit choice for each difference", () => {
  const other = { ...remote, body: "", title: "변경" };
  const review = compareEdit(fields, base, local, { records: [other] });
  assert.equal(review.conflicts.length, 2);
  assert.equal(applyChoices(review, { title: "mine" }), null);
  assert.deepEqual(applyChoices(review, { title: "mine", body: "theirs" }), {
    title: "수정",
    body: "",
    section: "업무",
    score: 0,
  });
  assert.equal(local.body, "새 글");
  assert.equal(other.title, "변경");
});
test("deleted records stay deleted, drafts only retain editable data on explicit copy", () => {
  const review = compareEdit(fields, base, { ...local, versions: ["private"] }, { records: [] });
  assert.ok(review.deleted);
  assert.equal(review.current, undefined);
  assert.deepEqual(applyChoices(review, {}), { title: "수정", body: "새 글", section: "일반", score: "1" });
  assert.equal(compareEdit(fields, undefined, local, { records: [] }).deleted, false);
});
