import assert from "node:assert/strict";
import test from "node:test";
import { typedTags, tagOptions, reconcileAnnotation } from "../src/features/bookmarks/bookmarkAnnotations.js";

test("suggest popular and matching tags, preserve spaces in a tag", () => {
  assert.deepEqual(typedTags("#개발 문서, 홈 서버,개발 문서"), ["개발 문서", "홈 서버"]);
  assert.deepEqual(tagOptions({ a: ["API", "개발"], b: ["API", "리눅스"] }, ["리눅스"], ""), ["API", "개발"]);
  assert.deepEqual(tagOptions({ a: ["API", "개발"] }, [], "ap"), ["API"]);
});
test("decide only on conflicting fields while keeping one-sided changes", () => {
  const base = { tags: ["core"], note: "v1" };
  const mine = { tags: ["core", "work"], note: "draft" };
  const current = { tags: ["core", "mobile"], note: "v1" };
  assert.deepEqual(reconcileAnnotation(base, mine, current, "current"), { ...mine, tags: current.tags });
  assert.deepEqual(reconcileAnnotation(base, mine, current, "mine"), mine);
  assert.deepEqual(reconcileAnnotation(base, mine, { ...current, note: "remote" }, "merge"), {
    tags: ["core", "mobile", "work"],
    note: "remote\n\ndraft",
  });
  assert.deepEqual(reconcileAnnotation(base, base, current, "mine"), current);
  assert.deepEqual(reconcileAnnotation(base, mine, mine, "merge"), mine);
});
