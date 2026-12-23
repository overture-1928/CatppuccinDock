import test from "node:test";
import assert from "node:assert/strict";
import { evaluate, exhaustion, agenda } from "../src/features/operations/monitoring/readiness.js";
test("replacement bypass leaves port demand intact and protects downstream nodes", () => {
  const rows = [
    { id: "a", parent: "root" },
    { id: "b", parent: "a" },
    { id: "c", parent: "b" },
  ];
  const p = { node: "a", demand: 512, capacity: 1024, ports: 2, spare: 1, price: 420, extras: 5, bypass: [] };
  const info = evaluate(rows, p);
  assert.deepEqual([info.cost, info.required, info.space, info.free], [425, 3, 512, -1]);
  assert.equal(info.missing.length, 2);
  assert.equal(evaluate(rows, { ...p, bypass: ["b"] }).missing.length, 0);
});
test("departure windows use local days, flag stale predictions, and catch overlapping work", () => {
  const now = Date.parse("2027-01-01T21:00Z") / 1000;
  const d = {
    id: "d",
    name: "disk",
    points: [0, 1, 2, 3].map((n) => [now - 86400 * (3 - n), 60 + 10 * n]),
    limit: 100,
  };
  assert.equal(exhaustion(d, now).at, now + 86400);
  assert.ok(exhaustion(d, now + 86401).error);
  const result = agenda({
    now,
    zone: "Asia/Seoul",
    start: "2027-01-03",
    end: "2027-01-03",
    disks: [d],
    runs: [{ id: "t", title: "r", interval: 7, due: "2026-12-27" }],
    dates: [],
    services: [{ id: "web", name: "도메인" }],
    certs: { web: { expires: now + 90000 } },
    jobs: [],
    windows: [{ start: now, end: now + 86500, service: "web" }],
  });
  assert.equal(result.length, 4);
  assert.equal(result.find((r) => r.id === "tlsweb").day, "2027-01-03");
});
