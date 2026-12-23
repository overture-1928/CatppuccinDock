import test from "node:test";
import assert from "node:assert/strict";
import {
  months,
  nextDate,
  occurs,
  streak,
  splitExpenses,
  dependencyChain,
  scoreOptions,
  ingredient,
} from "../src/features/apps/math.js";
import { analyzeLog, parseSheet, aggregate, changes } from "../src/features/apps/files.js";

test("calendar and billing stay anchored at the end of the month", () => {
  assert.equal(months("2028-01-31", 1), "2028-02-29");
  assert.equal(nextDate("2025-01-31", "2026-02-28"), "2026-02-28");
  assert.equal(nextDate("2025-01-31", "2026-03-01"), "2026-03-31");
  assert.equal(nextDate("2024-02-29", "2025-01-10", 12), "2025-02-28");
  assert.equal(nextDate("2024-02-29", "2027-03-01", 12), "2028-02-29");
  assert.ok(occurs({ day: "2026-12-01", repeat: "매주" }, "2026-12-15"));
  assert.ok(!occurs({ day: "2026-12-01", repeat: "매주" }, "2026-11-24"));
});
test("a missed day breaks the chain, an incomplete today does not", () => {
  const dates = ["2026-11-28", "2026-11-30", "2026-12-01"];
  assert.equal(streak(dates, "2026-12-01"), 2);
  assert.equal(streak(dates, "2026-12-02"), 2);
  assert.equal(streak(dates, "2026-12-03"), 0);
});
test("split charges distribute whole won, handle an outside payer and net reciprocal debt", () => {
  const entries = [
    { paid: "a", people: "a, b, b", amount: 101 },
    { paid: "b", people: "a,b", amount: 90 },
  ];
  assert.deepEqual(splitExpenses(entries), [{ from: "b", to: "a", amount: 5 }]);
  assert.deepEqual(splitExpenses([{ paid: "A", people: "B,C", amount: 3 }]), [
    { from: "B", to: "A", amount: 2 },
    { from: "C", to: "A", amount: 1 },
  ]);
});
test("service dependency traversal tolerates a deleted parent or corrupt cycle", () => {
  const a = { id: "a", parent: "" },
    b = { id: "b", parent: "a" },
    c = { id: "c", parent: "b" };
  assert.deepEqual(dependencyChain([c, b, a], c), [a, b]);
  assert.deepEqual(dependencyChain([b, c], c), [b]);
  a.parent = "c";
  assert.deepEqual(dependencyChain([a, b, c], c), [a, b]);
});
test("ingredient units and weighted decision scores", () => {
  assert.deepEqual(ingredient("쌀 | 150 | g", 1.5), { title: "쌀", quantity: "225g" });
  const entries = scoreOptions({ criteria: "A | 3\nB | 1", options: "x\ny", scores: { "0_0": 5, "0_1": 1 } });
  assert.equal(entries.options[0].score, 80);
  assert.equal(entries.options[1].score, 60);
});
test("sheet parser handles quotes, CRLF and multiline fields without guessing malformed rows", () => {
  const [, ...rows] = parseSheet('이름,내용,값\r\na,"x, ""quoted""",3\r\na,"x\nz",5\r\nb,,\r\n');
  assert.equal(rows[0][1], 'x, "quoted"');
  assert.equal(rows[1][1], "x\nz");
  assert.deepEqual(aggregate(rows, 0, 2, "합계"), [["a", 8]]);
  assert.deepEqual(aggregate(rows, 0, 2, "평균"), [["a", 4]]);
  assert.deepEqual(aggregate(rows, 0, 2, "건수"), [
    ["a", 2],
    ["b", 1],
  ]);
  assert.throws(() => parseSheet("x,y\nbad"));
  assert.throws(() => parseSheet('x,y\n"test'));
});
test("independent diff hunks reproduce both documents even for an empty side", () => {
  for (const [a, b] of [
    ["a\nb\nc", "a\nx\nc\nd"],
    ["", "a"],
    ["b", ""],
    ["\n\n", "\n"],
    ["one", "one"],
  ]) {
    const blocks = changes(a, b);
    assert.equal(blocks.flatMap((h) => h.left).join("\n"), a);
    assert.equal(blocks.flatMap((h) => h.right).join("\n"), b);
  }
  assert.throws(() => changes("x\n".repeat(1501), ""));
});
test("log analysis groups variable identifiers and preserves line numbers", () => {
  const rows = analyzeLog("ERROR thing 142\n\nERROR thing 182\n[warn] retry");
  assert.equal(rows[0].pattern, rows[1].pattern);
  assert.equal(rows[2].n, 4);
  assert.equal(rows[2].level, "WARN");
});

import { toolStatus } from "../src/features/apps/summary.js";
test("tool widget summaries show live counts without exposing record contents", () => {
  const date = "2026-12-13";
  assert.equal(
    toolStatus(
      "calendar",
      [
        { day: "2026-12-06", repeat: "매주" },
        { day: "2026-12-14", repeat: "한 번" },
      ],
      date,
    ),
    "오늘 일정 1개",
  );
  assert.equal(toolStatus("habits", [{ days: [date] }, { days: [] }], date), "오늘 실천 1 / 2");
  assert.equal(toolStatus("incidents", [{ end: 1 }, { end: 0 }], date), "미해결 1건");
  assert.equal(
    toolStatus("journal", [{ day: date, title: "비공개", body: "비공개" }], date),
    "이번 달 1일 기록",
  );
  assert.equal(toolStatus("runs", [{ due: date }, { due: "2026-12-30" }], date), "점검 필요 1건");
});
