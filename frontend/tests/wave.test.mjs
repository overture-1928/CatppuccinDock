import test from "node:test";
import assert from "node:assert/strict";
import { extract, reduceSeries, press, drag, changePage, starter, part } from "../src/features/dock/editor/layout.js";
import { removeBranch, embeddedUrl } from "../src/features/dock/editor/tree.js";
test("tree removal lifts children and preserves links", () => {
  const nodes = [
    { id: "root", links: ["a"] },
    { id: "f", parent: "root", links: ["b"] },
    { id: "g", parent: "f", links: [] },
  ];
  const next = removeBranch(nodes, "f");
  assert.equal(next[1].parent, "root");
  assert.deepEqual(next[0].links, ["a", "b"]);
  for (const u of ["javascript:alert(0)", "https://a:b@foo.test", "https://abc.test/"])
    assert.equal(embeddedUrl(u, "https://abc.test"), "");
});
test("bounded extraction and aggregation of nested arrays and escaped CSV", () => {
  const q = extract('item,n\r\n"a,b",34\r\n"c""d",40', "CSV");
  assert.deepEqual(q.get("$[].item"), ["a,b", 'c"d']);
  assert.equal(reduceSeries(q.get("$[].n"), "mean", 2).value, 74);
  const rows = extract('{"foo":[{"x":-8},{"x":2}]}', "JSON");
  assert.equal(reduceSeries(rows.get("$.foo[].x"), "max", 3).value, 6);
  assert.throws(() => extract("a,a\n1,1", "CSV"));
});
test("layer closure, movement, button page and data actions", () => {
  const d = starter();
  d.pages.push("second");
  const [p, q] = d.parts;
  p.group = q.group = "g";
  const moved = drag(d, p, 999, 999, false);
  assert.equal(moved.parts[1].x - moved.parts[0].x, q.x - p.x);
  assert.equal(moved.parts[1].x + q.w, d.width);
  q.locked = true;
  assert.equal(drag(d, p, 10, 10, false), d);
  const b = part("button", 0, 0, { action: "toggle", dest: p.id, page: 1 });
  d.parts.push(b);
  let s = press(d, { hidden: {}, page: 0 }, b);
  assert.ok(s.hidden[p.id]);
  s = press(d, s, { ...b, action: "data", to: 2 });
  assert.equal(s.indices[p.id], 2);
  assert.equal(press(d, s, { ...b, action: "next" }).page, 1);
  assert.equal(changePage(d, 1).parts.length, 5);
});

import { addresses, moveReport, manual, paths } from "../src/features/apps/collections/atlas.js";
import { onAir, songs, week, project, similar } from "../src/features/apps/collections/lifeTools.js";
test("IP reservations, duplicate counts, point-to-point addressing and migration capacity", () => {
  const n = { id: "n", cidr: "203.0.113.0/30" };
  const r = addresses(
    n,
    ["a", "b"].map((id) => ({ id, net: "n", ip: "203.0.113.1" })),
  );
  assert.deepEqual(r.free, ["203.0.113.2"]);
  assert.equal(r.conflicts.length, 1);
  assert.equal(addresses({ ...n, cidr: "255.255.255.254/31" }, []).size, 2);
  const d = {
    machines: [],
    instances: [{ id: "a", name: "web", host: "m", cpu: 2, ram: 16, vlan: 4 }],
    volumes: [
      { id: "d", name: "disk" },
      { id: "p", name: "pool", parent: "d" },
    ],
    nets: [],
    ips: [],
    observers: [],
    releases: [],
    wires: [],
  };
  assert.equal(moveReport(d, { id: "n", cpu: 4, ram: 8, vlans: "2" }, ["a"]).issues.length, 2);
  assert.equal(moveReport(d, { id: "n", cpu: 4, ram: 20, vlans: "2,4" }, ["a"]).issues.length, 0);
  assert.deepEqual(paths(d, d.volumes[1]), ["disk → pool"]);
  assert.ok(manual(d).includes("disk → pool"));
});
test("the radio crosses midnight and a dynamic mix reflects the latest library", () => {
  const slots = [
    { start: "22:00", id: 2 },
    { start: "08:00", id: 1 },
  ];
  assert.equal(onAir(slots, "00:30").id, 2);
  assert.equal(onAir(slots, "08:00").id, 1);
  const a = { id: "x", genre: "Jazz" },
    b = { id: "y", genre: "Rock" };
  assert.deepEqual(songs({ source: "숨은 곡", genre: "Jazz", limit: 4 }, [a, b], [], [b]), [a]);
  assert.deepEqual(songs({ source: "좋아요", limit: 4 }, [a, b], [b], []), [b]);
  assert.equal(week("2026-12-20"), "2026-12-14");
  assert.ok(similar({ signature: "0".repeat(64) }, { signature: "0".repeat(60) + "1111" }));
  const [first, last] = project([
    { lat: 5, lon: -5 },
    { lat: -5, lon: 15 },
  ]);
  assert.ok(first.x < last.x && first.y < last.y);
});
