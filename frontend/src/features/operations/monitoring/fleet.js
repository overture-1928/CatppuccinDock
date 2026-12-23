import { impacted } from "../../dock/center/rules.js";
import { wallTime } from "../../calendar/calendarImport.js";
import { dayAt } from "../../../shared/lib/planner.js";
import { onDay, shift } from "../../apps/math.js";
export const gib = 1024 ** 3;
const capacities = (v) => [v.maxcpu, v.maxmem, v.maxdisk].map((n) => n || 0);
const units = ["CPU", "메모리", "디스크"];
export function evacuate(inventory, exclude, reserve) {
  const guests = inventory.guests.filter((v) => !v.template);
  const free = inventory.nodes
    .filter((n) => n.node !== exclude && n.status === "online")
    .map((n) => {
      const limit = capacities(n),
        allocated = [(n.cpu || 0) * limit[0], n.mem || 0, n.disk || 0];
      const reserved = [0, 0, 0];
      for (const g of guests.filter((g) => g.node === n.node))
        capacities(g).forEach((x, i) => {
          reserved[i] += x;
        });
      return {
        name: n.node,
        remaining: limit.map((v, i) =>
          Math.max(0, v * (1 - reserve / 100) - Math.max(allocated[i], reserved[i])),
        ),
      };
    });
  const rows = guests
    .filter((g) => g.node === exclude)
    .sort((a, b) => b.maxmem - a.maxmem || b.maxcpu - a.maxcpu);
  return rows.map((g) => {
    const need = capacities(g),
      blocked = [];
    if (g.lock) return { g, error: "잠금 · " + g.lock };
    if (need.some((v) => !v))
      return { g, error: units.filter((_, i) => !need[i]).join(", ") + " 예약량 확인 필요" };
    let best,
      score = Infinity;
    for (const n of free) {
      const missing = units.filter((_, i) => n.remaining[i] < need[i]);
      if (missing.length) {
        blocked.push(n.name + " · " + missing.join(", ") + " 부족");
        continue;
      }
      const fit = n.remaining.reduce((s, x, i) => s + (x - need[i]) / x, 0);
      if (fit < score) {
        score = fit;
        best = n;
      }
    }
    if (!best) return { g, error: blocked.join(" / ") || "가용 노드 없음" };
    best.remaining = best.remaining.map((v, i) => v - need[i]);
    return { g, target: best.name };
  });
}
export function allocation(v, stats, now = Date.now()) {
  const days = Object.entries(stats || {}).filter(([k]) => +k > Math.floor(now / 86400000) - 7);
  const [n, c, m, x, y] = days.reduce(
    ([n, c, m, x, y], [, r]) => [n + r[0], c + r[1], m + r[2], Math.max(x, r[3]), Math.max(y, r[4])],
    [0, 0, 0, 0, 0],
  );
  if (!n) return null;
  return {
    n,
    days: days.length,
    values: [
      [v.maxcpu, c / n, x, 1, "vCPU"],
      [v.maxmem / gib, m / n / gib, y / gib, 0.25, "GiB"],
    ].map(([limit, average, peak, step, unit]) => {
      const target = Math.ceil((peak * 1.2) / step) * step;
      const usable = n >= 5 && limit > 0 && target > 0;
      return {
        unit,
        limit,
        average,
        peak,
        target,
        usable,
        save: usable ? Math.max(0, limit - target) : 0,
        warning: usable && target > limit,
      };
    }),
  };
}
export function failurePoints(ids, services, assets, deps, routes) {
  const rows = [...Object.values(routes)];
  for (const service of services)
    rows.push({
      type: "서비스",
      name: service.name,
      services: [service.id],
      evidence: "등록된 서비스 의존 관계",
    });
  for (const a of assets) {
    const children = new Set([a.id]);
    for (const id of children) for (const c of assets) if (c.parent === id) children.add(c.id);
    const affected = assets
      .filter((c) => children.has(c.id))
      .map((c) => c.service)
      .filter(Boolean);
    rows.push({ name: a.name, type: a.kind, services: affected, evidence: "자산의 상위 장비" });
    if (a.power)
      rows.push({
        name: "전력 규칙 " + a.power,
        type: "전원",
        services: assets.filter((v) => v.power === a.power).map((c) => c.service),
      });
  }
  const sets = ids.map((id) => new Set([id, ...impacted(deps, id, true)]));
  return rows
    .map((r) => ({ ...r, match: ids.filter((_, i) => r.services.some((k) => sets[i].has(k))) }))
    .filter((v) => v.match.length >= 2)
    .sort((a, b) => b.match.length - a.match.length);
}
export function windows(start, minutes, root, settings, usage, events, zone) {
  if (!Number.isFinite(start) || minutes <= 0 || minutes > 24 * 60 || !root) return [];
  const affected = impacted(settings.dependencies, root);
  affected.add(root);
  const base = dayAt(start * 1000, zone),
    busy = [];
  for (const r of events) {
    if (!usage[r.id]?.some((s) => affected.has(s))) continue;
    const lookback = Math.min(Math.ceil(Math.max(r.minutes, 1440) / 1440), 696);
    for (let offset = -lookback; offset <= 8; offset++) {
      const day = shift(base, offset),
        item = onDay(r, day);
      if (!item) continue;
      const at = wallTime(Date.parse(day + "T" + item.time + ":00Z"), zone);
      if (at != null) busy.push({ name: item.title, start: at / 1000, end: at / 1000 + item.minutes * 60 });
    }
  }
  for (const v of settings.maintenance)
    if (v.service === "all" || affected.has(v.service)) busy.push({ ...v, name: "기존 점검" });
  return Array.from({ length: 337 }, (_, i) => {
    const from = start + i * 1800,
      to = from + minutes * 60;
    const overlap = busy.filter((v) => v.start < to && v.end > from);
    return {
      from,
      to,
      overlap,
      cost: overlap.reduce((s, v) => s + Math.min(to, v.end) - Math.max(from, v.start), 0),
    };
  });
}
export function backups(copies, now = Date.now() / 1000) {
  return Object.entries(copies).map(([id, v]) => {
    const chain = [],
      seen = new Set();
    for (let at = id; copies[at] && !seen.has(at); at = copies[at].parent) {
      chain.unshift(copies[at]);
      seen.add(at);
    }
    const disks = chain.map((x) => x.disk.trim().toLowerCase());
    const delay = Math.min(...chain.map((c) => c.at));
    return {
      ...v,
      id,
      chain,
      delay,
      stale: chain.filter((c) => now - c.at > c.hours * 3600).map((c) => c.name),
      same: new Set(disks).size < disks.length,
    };
  });
}
