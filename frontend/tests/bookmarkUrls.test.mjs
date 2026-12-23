import assert from "node:assert/strict";
import test from "node:test";
import { analyzeBookmarkUrl as analyze, bookmarkMatches, bookmarkUrlIndex } from "../src/features/bookmarks/bookmarkUrls.js";

test("opt-in cleanup preserves fragments, repeated keys, separators, key order, percent encoding and plus", () => {
  const info = analyze(
    "example.test/a?UTM_source=news&doc=a+b&doc=x%2Fy&&b=%20&%67clid=c&fbclid=a&fbclid=b#?x&gclid=1",
  );
  assert.equal(info.cleaned, "example.test/a?doc=a+b&doc=x%2Fy&&b=%20#?x&gclid=1");
  assert.deepEqual(info.removed, ["utm_source", "gclid", "fbclid", "fbclid"]);
  assert.equal(
    analyze("https://example.test?utm_content=foo#section").cleaned,
    "https://example.test#section",
  );
  for (const key of ["ref", "gclide", "utm_internal", "source", "fbclid_other"]) {
    assert.equal(analyze("example.test?" + key + "=value").removed.length, 0);
  }
});
test("authentication and signed addresses stay intact", () => {
  for (const value of [
    "?sig=x",
    "?X-Amz-Signature=x",
    "?x-goog-date=d",
    "?access_token=t",
    "?AccessToken=t",
    "?%63ode=x",
    "?session_id=1",
    "?apiKey=x",
    "?Key-Pair-Id=1",
    "?auth=x",
    "?jwt=x",
    "?#/login?id_token=x",
  ]) {
    const raw = "https://test.invalid/?utm_id=12&" + value.slice(1);
    assert.equal(analyze(raw).restricted, true, value);
    assert.equal(analyze(raw).cleaned, raw);
  }
  assert.ok(analyze("https://user:pass@example.test/").restricted);
});
test("only supported URL forms generate matches", () => {
  for (const bad of [
    "",
    "javascript:alert(1)",
    "data:text/plain,foo",
    "mailto:me@test.invalid",
    "ftp://example.test",
    "https://",
  ]) {
    assert.equal(analyze(bad), null);
  }
  assert.equal(analyze("nas:9000/folder").href, "https://nas:9000/folder");
});
test("match across tabs prioritizes exact addresses and excludes the current bookmark", () => {
  const links = [
    "https://test.invalid?utm_source=a",
    "https://test.invalid",
    "https://test.invalid/#section",
    "http://test.invalid/",
    "https://test.invalid:443/",
    "https://test.invalid/?id=a",
  ].map((url, id) => ({ id, url }));
  const index = bookmarkUrlIndex(
    links.map((link) => ({ name: String(link.id), categories: [{ name: "links", links: [link] }] })),
  );
  const result = bookmarkMatches(index, analyze("TEST.invalid"), 1);
  assert.deepEqual(
    result.map((r) => [r.link.id, r.exact, r.tab]),
    [
      [4, true, "4"],
      [0, false, "0"],
    ],
  );
});
