import { test } from "node:test";
import assert from "node:assert/strict";
import { matching, waiting, parseCommand, lyrics, jelly, suitable } from "../src/features/dock/panels/logic.js";
import {
  anomaly,
  capacity,
  compare,
  summary,
  historyId,
  historyAt,
  appendSample,
  bundles,
} from "../src/features/dock/panels/metrics.js";

test("commands handle calendar boundaries, noon, midnight, Korean durations and reject invalid dates", () => {
  const cmd = (v) => parseCommand(v, "2028-02-28", 1000);
  assert.deepEqual(cmd("내일 오후 3시 05분 서버 점검"), {
    title: "서버 점검",
    day: "2028-02-29",
    minutes: 60,
    time: "15:05",
    repeat: "한 번",
  });
  assert.equal(cmd("모레 오전 12시 백업").time, "00:00");
  assert.equal(cmd("오늘 오후 12시 식사").time, "12:00");
  assert.equal(cmd("내일 3시 서버 점검").time, "03:00");
  assert.equal(cmd("2099-02-29 09:00 회의"), null);
  assert.equal(cmd("내일 25시 회의"), null);
  assert.equal(cmd("할 일 목록"), null);
  assert.equal(cmd("30분 뒤 알림").at, 1801);
  assert.equal(cmd("2시간 후에 물 마시기").label, "물 마시기");
});
test("smart lists combine tags, visits, favorites and cached service states", () => {
  const links = [
    { id: "one", name: "One", url: "https://app", tags: ["work"], favorite: true },
    { id: "two", name: "Two", url: "https://app" },
  ];
  const rule = { favorite: true, term: "app", state: "up", tag: "work", visits: 3 };
  assert.deepEqual(matching(rule, links, { one: [4] }, { one: { state: "auth" } }), [links[0]]);
  assert.equal(matching(rule, links, { one: [2] }, { one: { state: "up" } }).length, 0);
  assert.equal(matching(rule, links, { one: [9] }, {}).length, 0);
  assert.deepEqual(waiting({ plans: { x: { after: ["y", "z"] } } }, { id: "x" }, [{ id: "y", done: true }]), [
    "z",
  ]);
});
test("LRC repeats time tags in order and respects offsets", () => {
  assert.deepEqual(
    lyrics("[offset:+200]\n[00:04.200][00:02.2] 시작\n[01:03.020] 끝").map((l) => Math.round(l.time * 100)),
    [200, 400, 6282],
  );
  assert.equal(jelly("jf:edge:abc123"), true);
  assert.equal(jelly("jf:../:111"), false);
  assert.equal(suitable({ start: "22:00", end: "06:00", tab: "work" }, "work", "00:05"), true);
  assert.equal(suitable({ start: "22:00", end: "06:00", tab: "work" }, "home", "01:30"), false);
});
test("only numerical readings are retained and a change of connection isolates the timeline", () => {
  const w = { id: "p", integration_id: "alpha", config: {} };
  assert.deepEqual(summary({ data: { summary: { cpu: 63, memory: 30, extra: "url" } } }, w), {
    cpu: 63,
    memory: 30,
  });
  assert.deepEqual(summary({ metrics: [{ values: [2, 3] }, { error: "error" }] }, w), { "쿼리 1": 3 });
  assert.deepEqual(summary({ series: [{ values: [0, 7] }] }, w), { "시계열 1": 7 });
  assert.deepEqual(
    summary(
      { 0: { value: 11 }, 1: { value: 7, stale: true } },
      { config: { blocks: [{ label: "load" }, { label: "old" }] } },
    ),
    { "1 · load": 11 },
  );
  assert.notEqual(historyId(w), historyId({ ...w, integration_id: "beta" }));
});
test("rewind excludes future and stale observations and keeps one point per five minutes", () => {
  const h = appendSample(
    [
      [1, {}],
      [700000, {}],
      [700201, {}],
    ],
    700205,
    { value: 9 },
  );
  assert.equal(h.length, 2);
  assert.equal(historyAt(h, 700204)[0], 700000);
  assert.equal(historyAt(h, 699999), undefined);
  assert.equal(historyAt(h, 720000), undefined);
});
test("median baseline, signed daily depletion slope and pre/post selection", () => {
  const series = Array.from({ length: 10 }, (_, i) => [i * 86400, 100 - i * 5]);
  assert.equal(capacity(series, 0).days, 11);
  assert.equal(capacity(series, 100).days, null);
  assert.equal(capacity(series.slice(0, 3), 0), null);
  assert.deepEqual(compare(series, 4 * 86400, 86400), [85, 77.5]);
  assert.equal(anomaly([...series, [864000, 900]]).flag, true);
  assert.equal(anomaly(series.slice(0, 3)), null);
});
test("alarm bundles preserve individual messages, time boundaries and personal reminders", () => {
  const events = [
    { at: 2000, kind: "alarm", message: "home · CPU" },
    { at: 1900, kind: "recovery", message: "home · CPU" },
    { at: 1800, kind: "alarm", message: "알림 · home" },
    { at: 120, kind: "alarm", message: "home · CPU" },
  ];
  assert.deepEqual(
    bundles(events, true, [{ id: "home", name: "home" }]).map((group) => group.length),
    [2, 1, 1],
  );
  assert.equal(bundles(events, false).length, 4);
});

test("status, proxy and footer histories keep true zeroes and skip unrelated private readings", () => {
  assert.deepEqual(
    summary(
      { a: { state: "up" }, b: { state: "down" }, c: { state: "pending" } },
      { widget_type: "monitoring.status" },
    ),
    { 정상: 1, "응답 없음": 1, 대기: 1 },
  );
  assert.deepEqual(summary({ changes: [{ kind: "removed" }] }, { widget_type: "proxy.changes" }), {
    added: 0,
    changed: 0,
    removed: 1,
  });
  assert.deepEqual(
    summary(
      {
        metrics: [
          { id: "a", name: "수신", result: { available: true, value: 0 } },
          { id: "b", name: "기타", result: { available: true, value: 9 } },
        ],
      },
      { source_id: "a", config: {} },
    ),
    { 수신: 0 },
  );
});
