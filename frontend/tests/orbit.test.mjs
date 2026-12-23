import { test } from "node:test";
import assert from "node:assert/strict";
import { matchFeature, recommend } from "../src/features/dock/insights/features.js";
import { displayWhen, sceneColor } from "../src/features/dock/insights/display.js";
import { changes, measureEnergy, stats } from "../src/features/dock/insights/analysis.js";
import { plan, receipt, renewals, delivery } from "../src/features/dock/insights/planning.js";

test("features handle initials and spaces, recommendations skip unavailable links", () => {
  assert.ok(matchFeature({ section: "배치", label: "위젯 표시 조건" }, "ㅇㅈㅍㅅ"));
  assert.ok(matchFeature({ section: "자료", label: "영수증 인식" }, "영수증인식"));
  const links = [{ id: "a" }, { id: "b" }, { id: "c" }],
    desk = { opened: ["a", "b", "b"], visits: { a: [1, 1000], b: [8, 1000], c: [100, 2000] } };
  assert.deepEqual(
    recommend(links, desk, { c: { state: "down" } }, 2000).map((r) => r.id),
    ["b", "a"],
  );
});
test("daily windows, metric thresholds, scene priorities", () => {
  const h = { clockTime: "01:30", date: "2026-12-15" };
  const r = { days: [1], start: "22:00", end: "03:00", scope: "both", trigger: "time" };
  assert.equal(displayWhen(r, h, {}, true, "home"), true);
  assert.equal(displayWhen(r, { ...h, clockTime: "03:00" }, {}, true, "widgets"), false);
  assert.equal(
    displayWhen(
      { scope: "both", trigger: "metric", field: "cpu", server: "a", threshold: 5, above: true },
      h,
      { services: { a: { metrics: { cpu: 5 } } } },
      true,
      "home",
    ),
    true,
  );
  assert.equal(sceneColor("auto", "21:00", { available: true, scale: "F", temperature: 32 }, false), "blue");
  assert.equal(sceneColor("auto", "21:00", null, true), "red");
});
test("meter resets, missing instantaneous points and missing comparison windows", () => {
  const meter = measureEnergy(
    [
      [0, 50],
      [3600, 52],
      [7200, 0],
      [10800, 3],
    ],
    "kWh",
  );
  assert.equal(meter.total, 5);
  assert.equal(meter.resets, 1);
  const power = measureEnergy(
    [
      [0, 500],
      [3600, 1500],
      [16000, 999],
    ],
    "W",
  );
  assert.equal(power.total, 1);
  assert.equal(power.gaps, 1);
  assert.equal(stats([1, 2, null, 4]).failed, 1);
  assert.equal(
    changes(
      [
        [1, { cpu: 10 }],
        [2, { cpu: 15 }],
      ],
      2,
      1,
    )[0].percent,
    50,
  );
  assert.equal(changes([[1, { cpu: 10 }]], 2, 1)[0].delta, null);
});
test("planning skips dependencies, active events and repeating events", () => {
  const prefs = { plans: { b: { after: ["a"] } } },
    tasks = [
      { id: "a", name: "설치" },
      { id: "b", name: "검증" },
      { id: "c", name: "공유", important: true },
    ];
  const result = plan(tasks, [{ day: "2026-12-07", repeat: "매주", time: "09:00", minutes: 120 }], prefs, {
    day: "2026-12-14",
    now: "10:00",
    days: 2,
    start: "09:00",
    end: "12:00",
    minutes: 60,
    weekdays: true,
  });
  assert.deepEqual(
    result.selected.map((v) => [v.event.day, v.event.time, v.event.title]),
    [
      ["2026-12-14", "11:00", "공유"],
      ["2026-12-15", "09:00", "설치"],
    ],
  );
  assert.equal(result.skipped[0][0].id, "b");
});
test("receipt total and billing dates, offline shipment fallback", () => {
  const value = receipt("상호명: 카페\n2026년 12월 1일\n결 제 금 액 9,700원\n부가세 770원", "2026-12-10");
  assert.equal(value.amount, 9700);
  assert.equal(value.day, "2026-12-01");
  assert.equal(value.category, "식비");
  const rows = renewals(
    [{ title: "A", first: "2024-02-29", cycle: "연간", amount: 12000 }, { paused: true }],
    "2025-02-20",
  );
  assert.equal(rows[0].next, "2025-02-28");
  assert.equal(rows[0].monthly, 1000);
  const p = { server: "a", metric: "value", status: "접수" };
  assert.equal(delivery(p, { services: { a: { metrics: { value: "배송 완료" } } } }).done, true);
  assert.equal(
    delivery(p, { services: { a: { metrics: { value: "배송 완료" }, error: "down" } } }).status,
    "접수",
  );
});

import { measurementsCsv } from "../src/features/dock/insights/series.js";
test("CSV export escapes formula-like sensor names and skips non-numbers", () => {
  const text = measurementsCsv([[0, { " \t=1+2": 5, '부하,"A"': -13, none: null }]]);
  assert.equal(
    text,
    '\ufeff시각 (UTC),지표,값\r\n1970-01-01T00:00:00.000Z,"\'  =1+2",5\r\n1970-01-01T00:00:00.000Z,"부하,""A""",-13\r\n',
  );
});

import { connectionBaseline, sensorLoss } from "../src/features/dock/insights/analysis.js";
test("network baseline isolates locations, old readings, extreme samples and missing probes", () => {
  const current = { at: 4000000, label: "집", latency: 55, down: 19 };
  const previous = [20, 21, 180, 23].map((down) => ({ ...current, at: 3900000, latency: 20, down }));
  const result = connectionBaseline([
    current,
    { ...current, at: 100 },
    { ...current, label: "회사" },
    ...previous,
  ]);
  assert.equal(result.samples, 4);
  assert.deepEqual(result.medians, { latency: 20, down: 22 });
  assert.deepEqual(result.flags, ["지연 증가"]);
  assert.deepEqual(connectionBaseline([current, ...previous.slice(0, 2)]).flags, []);
  assert.equal(sensorLoss({ at: 1, value: 0.04 }, "fraction", 100), 4);
  assert.equal(sensorLoss({ at: 1, value: 0.04 }, "fraction", 902), null);
  assert.equal(sensorLoss({ at: 1, value: 5 }, "fraction", 900), null);
});

test("same-hour samples stay on their own side of the configuration change", () => {
  const [change] = changes([[3600, { cpu: 30 }]], 3700, 1, [[3600, { cpu: 20 }]]);
  assert.equal(change.percent, 50);
  assert.equal(changes([], 3700, 1, [[3600, { cpu: 20 }]])[0].after, null);
});

import { knowledgeIndex } from "../src/features/dock/insights/connections.js";
import { impact } from "../src/features/dock/insights/analysis.js";

test("knowledge paths follow full mentions, exact URLs and optional tags, skipping stale keys", () => {
  const index = knowledgeIndex(
    [
      { key: "w1", title: "설치", snippet: "[[ 장비 ]] #infra" },
      { key: "m1", title: "장비", snippet: "메모".repeat(200) + " https://dock.test/site2." },
      { key: "b1", title: "관리", url: "https://dock.test/site" },
      { key: "b2", title: "운영", url: "https://dock.test/site2" },
      { key: "n1", title: "지표", snippet: "#infra" },
    ],
    {
      manual: { left: "b2", right: "n1", label: "기준 자료" },
      stale: { left: "w1", right: "w2", label: "deleted" },
    },
  );
  assert.deepEqual(
    index.path("w1", "n1").map((n) => n.label),
    [undefined, "#infra"],
  );
  assert.deepEqual(
    index.path("w1", "n1", false).map((n) => n.item.key),
    ["w1", "m1", "b2", "n1"],
  );
  assert.deepEqual(
    index.path("b2", "w1", false).map((n) => n.label),
    [undefined, "역링크", "역링크"],
  );
  assert.equal(index.adjacent("n1").get("b2").id, "manual");
  assert.deepEqual(index.path("w1", "b1"), []);
  assert.deepEqual(index.path("w1", "w2"), []);
});
test("popular tags, cycles and duplicate titles do not create phantom citations", () => {
  const nodes = Array.from({ length: 3000 }, (_, i) => ({
    key: String(i),
    title: "같은 제목",
    tags: ["공통"],
  }));
  const index = knowledgeIndex(nodes, {});
  assert.equal(index.path("1", "2999").length, 2);
  assert.deepEqual(index.path("1", "2", false), []);
  assert.equal(index.adjacent("1").size, 2999);
});
test("service usage deduplicates linked bookmarks and excludes samples older than one week", () => {
  const h = {
    links: [{ id: "link" }, { id: "other" }],
    widgets: [{ id: "widget", config: { blocks: [{ server: "s" }] } }],
    desk: { opened: ["link", "link", "other"] },
    studio: { data: { bindings: { link: { server: "s" } } } },
    extra: { bindings: { link: ["s"] } },
    settings: { smart: { link: "widget" } },
  };
  const rows = [
    [1, { cpu: 888 }],
    [Date.now() / 1000 - 10, { cpu: 25, memory: 70, unrelated: 1 }],
  ];
  const [a, b] = impact(h, [
    { id: "t", rows: [] },
    { id: "s", rows },
  ]);
  assert.equal(a.count, 2);
  assert.equal(a.links.length, 1);
  assert.deepEqual(a.usage, [
    ["cpu", 25],
    ["memory", 70],
  ]);
  assert.equal(b.count, 0);
});
