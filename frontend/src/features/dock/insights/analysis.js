import { compare } from "../panels/metrics.js";
export const fields = (rows) => [
  ...new Set(rows.flatMap(([, v]) => Object.keys(v).filter((k) => Number.isFinite(v[k])))),
];
export const pairs = (rows, field) =>
  rows
    .filter(([, v]) => Number.isFinite(v[field]))
    .map(([t, v]) => [t, v[field]])
    .sort((a, b) => a[0] - b[0]);
export function changes(rows, at, hours, previous) {
  // The boundary hour can contain two distinct aggregates, one from each revision.
  const series = previous
    ? [
        ...previous.map(([t, v]) => [Math.min(t, at - 0.001), v]),
        ...rows.map(([t, v]) => [Math.max(t, at), v]),
      ]
    : rows;
  return fields(series)
    .map((name) => {
      const points = pairs(series, name);
      const [before, after] = compare(points, at, hours * 3600);
      const delta = before == null || after == null ? null : after - before;
      return {
        name,
        before,
        after,
        delta,
        percent: delta != null && before ? (100 * delta) / Math.abs(before) : null,
      };
    })
    .sort((a, b) => (Math.abs(b.percent) || 0) - (Math.abs(a.percent) || 0));
}
export function measureEnergy(points, unit, maxGap = 7200) {
  let total = 0,
    seconds = 0,
    gaps = 0,
    resets = 0,
    intervals = [];
  const power = ["W", "kW"].includes(unit);
  for (let i = 1; i < points.length; i++) {
    const [start, a] = points[i - 1],
      [end, b] = points[i],
      dt = end - start;
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0 || dt <= 0 || (power && dt > maxGap)) {
      gaps++;
      continue;
    }
    if (!power && b < a) {
      resets++;
      continue;
    }
    const kwh = (power ? ((a + b) * dt) / 7200 : b - a) / (unit.startsWith("k") ? 1 : 1000);
    total += kwh;
    seconds += dt;
    intervals.push([end, kwh]);
  }
  return { total, seconds, gaps, resets, intervals };
}
export const average = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
export function stats(delays) {
  const valid = delays.filter(Number.isFinite);
  return {
    latency: average(valid),
    jitter: average(valid.slice(1).map((x, i) => Math.abs(x - valid[i]))),
    failed: delays.length - valid.length,
  };
}
export function impact(h, list) {
  const visits = new Map();
  for (const id of h.desk.opened) visits.set(id, (visits.get(id) || 0) + 1);
  return list
    .map((s) => {
      const widgets = h.widgets.filter(
        (w) => w.integration_id === s.id || w.config.blocks?.some((b) => b.server === s.id),
      );
      const links = h.links.filter(
        (l) =>
          h.studio.data?.bindings?.[l.id]?.server === s.id ||
          h.extra.bindings?.[l.id]?.includes(s.id) ||
          widgets.some((w) => h.settings.smart?.[l.id] === w.id),
      );
      const count = links.reduce((n, l) => n + (visits.get(l.id) || 0), 0);
      const recent = s.rows.filter(([t]) => t >= Date.now() / 1000 - 604800);
      const usage = fields(recent)
        .filter((k) => /cpu|memory|mem|ram|power|watt|메모리|전력/i.test(k))
        .map((k) => [k, average(pairs(recent, k).map((v) => v[1]))]);
      return { ...s, links, count, usage };
    })
    .sort((a, b) => b.count - a.count);
}

export function connectionBaseline(rows) {
  const [last, ...history] = rows;
  if (!last) return null;
  const same = history
    .filter((r) => r.label === last.label && last.at >= r.at && last.at - r.at <= 30 * 86400)
    .slice(0, 10);
  const result = { samples: same.length, flags: [], medians: {} };
  for (const field of ["latency", "down", "up"]) {
    const values = same
      .map((x) => x[field])
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    if (values.length < 3 || !Number.isFinite(last[field])) continue;
    const mid = Math.floor(values.length / 2);
    const median = values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
    result.medians[field] = median;
    if (
      field === "latency"
        ? last.latency > median * 1.5 && last.latency - median >= 20
        : last[field] < median * 0.7
    ) {
      result.flags.push({ latency: "지연 증가", down: "다운로드 저하", up: "업로드 저하" }[field]);
    }
  }
  return result;
}
export function sensorLoss(sensor, unit, now = Date.now() / 1000) {
  if (!sensor || !Number.isFinite(sensor.at) || sensor.at > now + 30 || now - sensor.at > 900) return null;
  const value = sensor.value;
  if (!Number.isFinite(value) || value < 0 || value > (unit === "fraction" ? 1 : 100)) return null;
  return unit === "fraction" ? value * 100 : value;
}
