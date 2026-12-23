export function bind(item, context) {
  if (!context || !item?.config) return item;
  const safe = {
    vmid: /^\d{1,12}$/.test(context.vmid),
    server: /^[a-zA-Z0-9_-]{1,64}$/.test(context.server || ""),
    date: /^\d{4}-\d{2}-\d{2}$/.test(context.date),
  };
  let changed = false;
  const expand = (q) =>
    q?.replace(/\$(vmid|server|date)\b/g, (s, k) => {
      if (!safe[k]) return s;
      changed = true;
      return context[k];
    });
  const config = { ...item.config };
  if (item.widget_type.startsWith("prometheus.")) {
    if (config.query) config.query = expand(config.query);
    if (config.metrics) config.metrics = config.metrics.map((m) => ({ ...m, query: expand(m.query) }));
  }
  if (config.blocks)
    config.blocks = config.blocks.map((b) =>
      b.kind === "prometheus" ? { ...b, content: expand(b.content) } : b,
    );
  if (!changed) return item;
  if (item.widget_type.startsWith("prometheus.")) config._bound = true;
  return { ...item, config };
}

export function conflicts(graphs, flows = []) {
  const reports = [],
    actions = new Map(),
    signatures = new Map();
  for (const g of graphs) {
    const map = new Map(g.nodes.map((n) => [n.id, n])),
      reached = new Set(),
      path = new Set(),
      done = new Set();
    function walk(id) {
      if (!id || reached.has(id)) return;
      reached.add(id);
      const n = map.get(id);
      if (!n) {
        reports.push(g.name + " · 끊어진 단계");
        return;
      }
      walk(n.next);
      if (["if", "repeat"].includes(n.kind)) walk(n.no);
    }
    walk(g.nodes[0]?.id);
    function cycle(id) {
      if (!id || done.has(id) || !map.has(id)) return false;
      if (path.has(id)) return true;
      path.add(id);
      const n = map.get(id);
      const yes =
        (n.kind !== "repeat" && cycle(n.next)) || (["repeat", "if"].includes(n.kind) && cycle(n.no));
      path.delete(id);
      done.add(id);
      return yes;
    }
    if ([...reached].some(cycle)) reports.push(g.name + " · 반복 횟수 제한을 거치지 않는 순환 경로");
    if (g.nodes.some((n) => !reached.has(n.id))) reports.push(g.name + " · 시작점에서 닿지 않는 단계");
    for (const n of g.nodes) {
      if (
        !reached.has(n.id) ||
        !["task", "alert", "incident", "discord", "telegram", "ntfy", "show"].includes(n.kind)
      )
        continue;
      const key = JSON.stringify([
        g.app ? [g.app, g.change] : g.trigger || g.id,
        n.kind,
        n.text || g.name,
        n.kind === "show" ? n.key : "",
      ]);
      if (actions.has(key))
        reports.push(
          [actions.get(key), g.name].join(" · ") + " — 같은 조건에서 " + n.kind + " 중복 실행 가능",
        );
      actions.set(key, g.name);
    }
  }
  for (const f of flows) {
    const key = JSON.stringify([
      f.logic,
      [...f.probes].sort(),
      f.service,
      f.minutes,
      f.task,
      f.webhook,
      f.incident,
      f.widget,
      f.preset,
      [...f.channels].sort(),
    ]);
    if (signatures.has(key)) reports.push(signatures.get(key) + " · " + f.name + " — 같은 감시 조건과 동작");
    signatures.set(key, f.name);
  }
  return [...new Set(reports)];
}
export function correlation(points) {
  if (points.length < 4) return null;
  const x = points.reduce((s, r) => s + r[0], 0) / points.length,
    y = points.reduce((s, r) => s + r[1], 0) / points.length;
  let a = 0,
    b = 0,
    c = 0;
  for (const [v, w] of points) {
    a += (v - x) ** 2;
    b += (w - y) ** 2;
    c += (v - x) * (w - y);
  }
  return a && b ? c / Math.sqrt(a * b) : null;
}
export function incident(rows, at, span) {
  const points = rows.filter(([t]) => Math.abs(t - at) <= span);
  const result = [];
  for (const name of new Set(points.flatMap(([, r]) => Object.keys(r)))) {
    const data = points.flatMap(([t, r]) => (Number.isFinite(r[name]) ? [[r[name], Number(t >= at)]] : []));
    const mean = (flag) => {
      const list = data.filter((p) => p[1] === flag);
      return list.length ? list.reduce((s, v) => s + v[0], 0) / list.length : null;
    };
    if (!data.length) continue;
    const enough = data.filter((v) => v[1]).length >= 2 && data.filter((v) => !v[1]).length >= 2;
    result.push({
      name,
      before: mean(0),
      after: mean(1),
      count: data.length,
      r: enough ? correlation(data) : null,
    });
  }
  return result.sort((a, b) => Math.abs(b.r || 0) - Math.abs(a.r || 0));
}
export function splitCost(servers, pool, budget) {
  const weights = servers.map((s) => ({ ...s, weight: pool[s.id] ?? 1 }));
  const total = weights.reduce((n, s) => n + s.weight, 0);
  if (!total) return [];
  let prev = 0,
    part = 0;
  return weights.map((s) => {
    part += s.weight;
    const sum = Math.round(budget * (part / total)),
      amount = sum - prev;
    prev = sum;
    return { ...s, percent: (s.weight * 100) / total, amount };
  });
}
export function suggested(servers) {
  const groups = servers.map((s) => {
    const rows = s.rows.filter(([t]) => Date.now() / 1000 - t <= 30 * 86400);
    const avg = (regex) => {
      const values = rows.flatMap(([, v]) =>
        Object.entries(v)
          .filter(([k, n]) => regex.test(k) && Number.isFinite(n) && n >= 0)
          .map(([, n]) => n),
      );
      return values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
    };
    return [s.id, avg(/^(cpu|cpu_percent|cpu_usage)$/i), avg(/^(memory|memory_percent|ram|mem)$/i)];
  });
  const share = (v, k) => v[k] / (groups.reduce((s, r) => s + r[k], 0) || 1);
  return Object.fromEntries(groups.map((v) => [v[0], Math.round((share(v, 1) + share(v, 2)) * 5000) / 100]));
}
export function matchBill(bill, ledger) {
  const key = (t) => t.toLowerCase().replace(/[^\p{Letter}\p{Number}]/gu, "");
  const vendor = key(bill.title);
  return ledger.filter(
    (r) =>
      r.kind === "지출" &&
      Math.abs(Date.parse(r.day) - Date.parse(bill.next)) <= 3 * 86400000 &&
      key(r.title) &&
      vendor &&
      (key(r.title).includes(vendor) || vendor.includes(key(r.title))),
  );
}
