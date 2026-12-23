import test from "node:test";
import assert from "node:assert/strict";
import { forecast, parseRule, simulate, freeSlots, clusters } from "../src/features/dock/center/analysis.js";
test("capacity handles missing readings and falling utilization", () => {
  assert.equal(
    forecast(
      [
        [1, 5],
        [4, 9],
      ],
      90,
    ),
    null,
  );
  assert.equal(
    forecast(
      [
        [0, 80],
        [86400, 82],
        [172800, 84],
      ],
      90,
    ).days,
    3,
  );
  assert.equal(
    forecast(
      [
        [0, 80],
        [86400, 79],
        [172800, 76],
      ],
      90,
    ).days,
    null,
  );
});
test("dependency cycles form one incident with no false root", () => {
  const list = ["a", "b", "c"].map((id) => ({ id, error: true }));
  const groups = clusters(list, [
    { source: "a", target: "b" },
    { source: "b", target: "a" },
  ]);
  assert.deepEqual(
    groups.map((g) => g.rows.length),
    [2, 1],
  );
  assert.equal(groups[0].roots.length, 0);
});
test("Korean rule preview requires explicit comparator and suppresses repeat alerts", () => {
  const rule = parseRule("서버 메모리가 90% 이상으로 5분 지속되면 알려줘");
  assert.deepEqual(rule, { mode: "above", threshold: 90, interval: 60, minutes: 5 });
  assert.equal(parseRule("90%"), null);
  assert.equal(parseRule("응답 없음 2시간").minutes, 120);
  assert.deepEqual(
    simulate(
      [90, 91, 95, 20, 88, 94, 100].map((n, i) => [i * 600, n, 1, 1]),
      rule,
      600,
    ),
    [600, 3600],
  );
  assert.deepEqual(
    simulate(
      [
        [0, 95, 1, 1],
        [1800, 99, 1, 1],
      ],
      rule,
      600,
    ),
    [],
  );
});
test("calendar suggestions exclude weekly and overnight reservations", () => {
  const rows = [
    { day: "2026-12-14", time: "23:45", minutes: 60, repeat: "한 번" },
    { day: "2026-12-08", time: "00:45", minutes: 30, repeat: "매주" },
  ];
  assert.equal(freeSlots(rows, "2026-12-15", 15, "00:00", "01:45")[0].time, "01:15");
});
