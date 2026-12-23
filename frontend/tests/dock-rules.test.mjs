import test from "node:test";
import assert from "node:assert/strict";
import { scheduled, routeLink, impacted, paused, widgetPages } from "../src/features/dock/center/rules.js";

test("schedule spans midnight, skips missing presets and stops on the exact boundary", () => {
  const settings = {
    presets: [{ name: "night" }, { name: "day" }],
    schedules: [
      { start: "00:00", end: "08:00", preset: "removed" },
      { start: "22:30", end: "07:15", preset: "night" },
      { start: "07:15", end: "12:00", preset: "day" },
    ],
  };
  assert.equal(scheduled(settings, "22:30"), "night");
  assert.equal(scheduled(settings, "00:00"), "night");
  assert.equal(scheduled(settings, "07:15"), "day");
  assert.equal(scheduled(settings, "12:00"), undefined);
});
test("internal route requires exact host, ignores managed bookmarks and preserves saved URL", () => {
  const b = { id: "a", url: "https://public.test" };
  const rule = { internal: "http://nas.lan", host: "dock.lan", mode: "auto" };
  const config = { routes: { a: rule } };
  assert.equal(routeLink(b, config, "DOCK.LAN").url, rule.internal);
  assert.equal(routeLink(b, config, "dock.lan.invalid"), b);
  rule.mode = "internal";
  assert.equal(routeLink({ ...b, managed: true }, config, "dock.lan").url, b.url);
  assert.equal(b.url, "https://public.test");
});
test("impact traversal follows dependencies in both directions without cycles", () => {
  const edges = [
    ["a", "b"],
    ["b", "c"],
    ["c", "b"],
    ["d", "c"],
  ].map(([source, target]) => ({ source, target }));
  assert.deepEqual([...impacted(edges, "a")], ["b", "c"]);
  assert.deepEqual([...impacted(edges, "c", true)], ["b", "d", "a"]);
  const s = { maintenance: [{ service: "a", start: 1, end: 5 }] };
  assert.equal(paused(s, "a", 1), true);
  assert.equal(paused(s, "b", 1), false);
  assert.equal(paused(s, "a", 5), false);
});
test("fixed mode pages never mutate saved sizes or lose widgets", () => {
  const rows = [
    ["one", 6],
    ["two", 6],
    ["music", 6],
    ["three", 12],
  ].map(([i, w], y) => ({ i, w, y, x: 0, h: 4 + y }));
  const before = structuredClone(rows);
  assert.deepEqual(
    widgetPages(rows, false).map((p) => p.length),
    [2, 1, 1],
  );
  assert.equal(widgetPages(rows, true).length, 4);
  assert.deepEqual(rows, before);
});
