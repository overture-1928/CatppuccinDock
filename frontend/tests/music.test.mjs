import test from "node:test";
import assert from "node:assert/strict";
import { videoId, nextTrack, mergeTracks, tracks } from "../src/features/music/music.js";

test("accept individual YouTube and Music links without passing through extra URL parameters", () => {
  const id = "abc123_-456";
  for (const url of [
    "https://www.youtube.com/watch?v=" + id + "&list=abc",
    "https://music.youtube.com/watch?list=abc&v=" + id,
    "https://m.youtube.com/watch?v=" + id,
    "https://youtube.com/shorts/" + id,
    "https://youtube.com/live/" + id,
    "https://youtu.be/" + id + "?si=abc",
  ]) assert.equal(videoId(url), id);
  for (const url of [
    "검색어", "javascript:alert(1)", "https://youtube.com.example.org/watch?v=" + id,
    "https://youtube.com/watch?v=abc", "https://youtu.be/" + id + "a", "https://example.com/watch?v=" + id,
  ]) assert.equal(videoId(url), undefined);
});

test("music queue wraps, skips the current item during shuffle and handles local files", () => {
  const file = { id: "local-123" };
  const list = mergeTracks([tracks[0], file, tracks[0], tracks[1]]);
  assert.deepEqual(list, [tracks[0], file, tracks[1]]);
  assert.equal(nextTrack(list, file, false), tracks[1]);
  assert.equal(nextTrack(list, tracks[1], false), tracks[0]);
  assert.equal(nextTrack(list, tracks[0], false, -1), tracks[1]);
  assert.equal(nextTrack([file], file, true), file);
  assert.notEqual(nextTrack(list, file, true), file);
});
