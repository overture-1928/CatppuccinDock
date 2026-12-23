import { test } from "node:test";
import assert from "node:assert/strict";
import { bind, splitCost, incident, conflicts, suggested, matchBill } from "../src/features/dock/activity/logic.js";
import { displayWhen, explain } from "../src/features/dock/insights/display.js";

test("only substitutes validated selections in PromQL, preserving the stored definition", () => {
  const q = 'up{vm="$vmid",server="$server",day="$date"}';
  const item = {
    widget_type: "custom.canvas",
    config: {
      blocks: [
        { kind: "prometheus", content: q },
        { kind: "formula", content: "$vmid" },
      ],
    },
  };
  const bound = bind(item, { vmid: "22", server: "srv-1", date: "2026-12-15" });
  assert.equal(bound.config.blocks[0].content, 'up{vm="22",server="srv-1",day="2026-12-15"}');
  assert.equal(bound.config.blocks[1].content, "$vmid");
  assert.equal(item.config.blocks[0].content, q);
  assert.equal(bind(item, { vmid: '";', server: "a/b" }).config.blocks[0].content, q);
  assert.equal(
    bind({ widget_type: "prometheus.query", config: { metrics: [{ query: q }] } }, { vmid: "2" }).config
      .metrics[0].query,
    q.replace("$vmid", "2"),
  );
});
test("bounded repeat, runaway cycles and matching side effects", () => {
  const graph = {
    id: "g",
    name: "A",
    trigger: "probe",
    nodes: [
      { kind: "repeat", id: "start", next: "msg" },
      { id: "msg", kind: "alert", text: "hi", next: "start" },
    ],
  };
  assert.deepEqual(conflicts([graph]), []);
  assert.match(conflicts([graph, { ...graph, name: "B" }])[0], /중복/);
  graph.nodes[0].kind = "if";
  assert.match(conflicts([graph])[0], /순환/);
});
test("incident comparison rejects missing data, constant samples and one-sided windows", () => {
  const rows = [1, 2, 3, 4].map((n) => [n, { cpu: n > 2 ? 90 : 20, mem: 10 }]);
  const [cpu, mem] = incident(rows, 3, 5);
  assert.equal(cpu.r, 1);
  assert.equal(mem.r, null);
  assert.equal(incident(rows, 2, 5)[0].r, null);
  assert.deepEqual(incident([], 0, 60), []);
});
test("even after rounding the amount distributed equals the bill", () => {
  const servers = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const amounts = splitCost(servers, {}, 100);
  assert.equal(
    amounts.reduce((s, v) => s + v.amount, 0),
    100,
  );
  assert.deepEqual(splitCost(servers, { a: 0, b: 0, c: 0 }, 100), []);
  const now = Date.now() / 1000;
  assert.deepEqual(
    suggested([
      { id: "a", rows: [[now, { cpu: 20, memory: 30 }]] },
      { id: "b", rows: [[now, { cpu: 80, memory: 70 }]] },
    ]),
    { a: 25, b: 75 },
  );
});
test("matches receipt merchant, expense and calendar day around month-end", () => {
  const r = { day: "2026-12-31", title: "ABC Music 02", amount: 600, kind: "지출" };
  assert.equal(matchBill({ title: "ABC뮤직", next: "2027-01-02" }, [r]).length, 0);
  assert.deepEqual(
    matchBill({ title: "ABC Music", next: "2027-01-02" }, [
      r,
      { ...r, kind: "수입" },
      { ...r, day: "2026-12-29" },
    ]),
    [r],
  );
});
test("previous weekday is used to explain overnight visibility", () => {
  const h = { date: "2026-12-16", clockTime: "01:00" };
  const rule = { trigger: "time", start: "22:00", end: "05:00", days: [2], scope: "both" };
  assert.equal(displayWhen(rule, h, null, true, "home"), true);
  assert.match(explain({ ...rule, days: [3] }, h, null, true, "home"), /전날/);
});
