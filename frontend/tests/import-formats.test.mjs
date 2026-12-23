import test from "node:test";
import assert from "node:assert/strict";
import { extract } from "../src/features/dock/editor/layout.js";
import { subtitles } from "../src/features/workspace/media/playlist.js";

test("XML imports retain attribute, CDATA, empty and repeated leaf values without a DOM", () => {
  const data = extract('<data id="a&amp;b"><cpu>60</cpu><cpu>3<![CDATA[2]]></cpu><blank/></data>', "XML");
  assert.deepEqual([...data], [["/data/@id", ["a&b"]], ["/data/cpu", ["60", "32"]], ["/data/blank", [""]]]);
});

test("XML imports reject declarations, malformed data and excessive depth", () => {
  for (const xml of ['<!DOCTYPE data><data/>', "<r>&missing;</r>", "<r><a></r>",
    "<r/> <x/>", "<r>".repeat(20) + "</r>".repeat(20)]) {
    assert.throws(() => extract(xml, "XML"), /XML/);
  }
});

test("subtitle markup is removed in one pass, including nested markers", () => {
  const cues = subtitles("00:01.000 --> 00:03.000\n<i>안녕</i> <<b>world</b>");
  assert.deepEqual(cues, [{start: 1, end: 3, text: "안녕 world"}]);
});
