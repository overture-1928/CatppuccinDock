export function summary(data, item) {
  const values = {},
    put = (k, v) => {
      if (Number.isFinite(v) && Object.keys(values).length < 18) values[String(k).slice(0, 60)] = v;
    };
  const body = data?.data || data || {};
  if (item.widget_type === "monitoring.status") {
    const list = Object.values(body);
    if (list.length) {
      put("정상", list.filter((r) => ["up", "auth"].includes(r.state)).length);
      put("응답 없음", list.filter((r) => r.state === "down").length);
      put("대기", list.length - values["정상"] - values["응답 없음"]);
    }
    return values;
  }
  if (Array.isArray(body.changes)) {
    for (const kind of ["added", "changed", "removed"])
      put(kind, body.changes.filter((c) => c.kind === kind).length);
    return values;
  }
  for (const [k, v] of Object.entries(body.metrics || body.summary || body)) {
    if (!["checked_at", "at", "_last_good", "measured", "_retry_in"].includes(k)) put(k, v);
  }
  for (const key of ["nodes", "guests", "items", "monitors", "services", "resources"]) {
    const rows = body[key];
    if (!Array.isArray(rows)) continue;
    put(key, rows.length);
    put(
      key + " · 가동",
      rows.filter((r) => ["online", "running", "up", "ok"].includes(r?.status ?? r?.state)).length,
    );
  }
  for (const [i, m] of (body.series || []).entries?.() || []) put("시계열 " + (i + 1), m?.values?.at?.(-1));
  if (Array.isArray(body.metrics))
    body.metrics.forEach((m, i) => {
      if (m?.result) {
        if (m.id !== item.source_id || !m.result.available) return;
        put(m.name || "측정값", m.result.value ?? { up: 1, down: 0 }[m.result.state]);
      } else put(item.config.metrics?.[i]?.name || "쿼리 " + (i + 1), m?.values?.at?.(-1) ?? m?.value);
    });
  item.config.blocks?.forEach?.((b, i) => {
    const v = body[i];
    if (!v?.error && !v?.stale) put(i + 1 + " · " + (b.label || b.field || b.kind), v?.value);
  });
  return values;
}
export function historyId(item) {
  let hash = 2166136261;
  const config = { ...item.config };
  delete config._range;
  delete config.window;
  for (const c of JSON.stringify([item.widget_type, item.integration_id, item.source_id, config]))
    hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return item.id + "-" + (hash >>> 0);
}
export function appendSample(series, at, metrics) {
  const keep = series.filter(([t]) => t >= at - 604800 && Math.floor(t / 300) !== Math.floor(at / 300));
  return [...keep, [at, metrics]].sort((a, b) => a[0] - b[0]).slice(-2016);
}
export function historyAt(series, at) {
  return series.findLast(([t]) => t <= at && at - t <= 7200);
}
const median = (rows) => {
  const s = rows.slice().sort((a, b) => a - b);
  return (s[Math.floor((s.length - 1) / 2)] + s[Math.floor(s.length / 2)]) / 2;
};
export function anomaly(points) {
  if (points.length < 7) return null;
  const prev = points.slice(-169, -1).map((v) => v[1]),
    center = median(prev),
    mad = median(prev.map((v) => Math.abs(v - center))),
    last = points.at(-1)[1];
  const threshold = Math.max(4.5 * mad, Math.abs(center) * 0.2, 0.001);
  return { center, last, flag: Math.abs(last - center) > threshold, threshold };
}
export function capacity(points, target) {
  if (points.length < 4 || !Number.isFinite(target)) return null;
  const last = points.at(-1),
    xs = points.map((p) => (p[0] - last[0]) / 86400);
  if (xs[0] > -1 / 24) return null;
  const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const x = mean(xs),
    y = mean(points.map((p) => p[1]));
  const slope = mean(points.map((p, i) => (xs[i] - x) * (p[1] - y))) / mean(xs.map((v) => (v - x) ** 2));
  if (!Number.isFinite(slope)) return null;
  const days = (target - last[1]) / slope;
  return { slope, days: target === last[1] ? 0 : Math.abs(slope) > 1e-8 && days > 0 ? days : null };
}
export function compare(points, at, window) {
  const before = points.filter(([t]) => t >= at - window && t < at),
    after = points.filter(([t]) => t >= at && t <= at + window);
  const avg = (rows) => (rows.length ? rows.reduce((sum, p) => sum + p[1], 0) / rows.length : null);
  return [avg(before), avg(after)];
}
export function bundles(events, enabled, services = []) {
  const groups = [],
    last = new Map();
  for (const e of events) {
    let key = "";
    if (enabled && ["alarm", "warning", "recovery"].includes(e.kind) && !e.message.startsWith("알림 · ")) {
      const server = services.find((s) => s.name && e.message.includes(s.name));
      key = server?.id || e.url || e.message.split(/\s+·\s+|[:：]/)[0].trim();
    }
    const prior = last.get(key);
    if (key && prior && Math.abs(prior[0].at - e.at) <= 900) prior.push(e);
    else {
      const g = [e];
      groups.push(g);
      last.set(key, g);
    }
  }
  return groups;
}
