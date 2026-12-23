import { capacity } from "../../dock/panels/metrics.js";
import { dayAt } from "../../../shared/lib/planner.js";
import { pairs, fields } from "../../dock/insights/analysis.js";

export function evaluate(nodes, p) {
  const node = nodes.find((v) => v.id === p.node);
  if (!node) return null;
  const children = new Map();
  for (const v of nodes) {
    if (!children.has(v.parent)) children.set(v.parent, []);
    children.get(v.parent).push(v);
  }
  const direct = children.get(node.id) || [],
    missing = [],
    seen = new Set([node.id]);
  const queue = direct.filter((v) => !p.bypass.includes(v.id));
  for (let n = 0; n < queue.length; n++) {
    const v = queue[n];
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    missing.push(v);
    queue.push(...(children.get(v.id) || []));
  }
  const required = direct.length + Number(!!node.parent) + Number(p.spare);
  return {
    node,
    direct,
    missing,
    required,
    free: p.ports - required,
    space: p.capacity - p.demand,
    cost: Number(p.price) + Number(p.extras),
  };
}

export function storageMetrics(list) {
  return list.flatMap((s) =>
    fields(s.rows).map((field) => {
      const free = /free|available|남은|잔여|여유/i.test(field);
      const automatic =
        /disk|storage|스토리지|디스크|저장소|volume|filesystem/i.test(field) &&
        (free || /%|percent|pct|사용률/i.test(field));
      return {
        id: JSON.stringify([s.id, field]),
        name: s.name + " · " + field,
        points: pairs(s.rows, field),
        automatic,
        limit: free ? 0 : 100,
        free,
      };
    }),
  );
}
export function exhaustion({ points, limit, free }, now) {
  if (!points.length || now - points.at(-1)[0] > 86400 || limit === "" || !Number.isFinite(+limit))
    return { error: "최근 24시간 관측과 한도가 필요합니다." };
  const [at, last] = points.at(-1);
  if (free ? last <= limit : last >= limit) return { at };
  const estimate = capacity(points.slice(-168), Number(limit));
  if (!estimate) return { error: "1시간 이상에 걸친 표본 4개가 필요합니다." };
  const end = at + estimate.days * 86400;
  return { at: estimate.days === null || end > 253402214399 ? null : end };
}

export function agenda({ zone, start, end, dates, windows, services, jobs, runs, certs, disks, now }) {
  const items = [];
  const date = (t) => dayAt(t * 1000, zone);
  function put(id, day, label, until = day, early = false) {
    if (day <= end && (early || until >= start)) items.push({ id, day, label, early: day < start });
  }
  for (const d of dates) if (!d.done) put("task" + d.id, d.date, d.name);
  for (const j of jobs) if (j.status === "예약") put("job" + j.id, date(j.due), j.confirm + " · " + j.action);
  for (const w of windows)
    put(
      "window" + w.service + w.start,
      date(w.start),
      (services.find((v) => v.id === w.service)?.name || "전체") + " 점검 시간",
      date(w.end - 1),
    );
  for (const r of runs) {
    const shift = Math.max(0, Math.ceil((Date.parse(start) - Date.parse(r.due)) / (86400000 * r.interval)));
    const at = Date.parse(r.due) + shift * r.interval * 86400000;
    if (at <= Date.parse(end))
      put("run" + r.id, new Date(at).toISOString().slice(0, 10), r.title + " · 정기 점검");
  }
  for (const v of services) {
    const t = certs[v.id]?.expires;
    if (t) put("tls" + v.id, date(t), v.name + " 인증서 만료", undefined, true);
  }
  for (const d of disks) {
    const r = exhaustion(d, now);
    if (r.at) put("disk" + d.id, date(r.at), d.name + " 한도 도달 예상", undefined, true);
  }
  return [...new Map(items.map((v) => [v.id, v])).values()].sort((a, b) => a.day.localeCompare(b.day));
}
