export const toggle = (a, k) => (a.includes(k) ? a.filter((v) => v !== k) : [...a, k]);
export const groups = (h) => h.page.tabs.flatMap((t) => t.categories);
export const links = (h) => groups(h).flatMap((g) => g.links);
export const widgets = (h) => h.board?.dashboard?.data?.widgets || [];
export const supported = (h, ...args) => h.services.filter((s) => args.includes(s.provider));
export const runtime = (h) => supported(h, "docker", "portainer", "proxmox");
export function order(nodes) {
  const ready = [],
    seen = new Set();
  while (ready.length < nodes.length) {
    const batch = nodes.filter((n) => !seen.has(n.id) && n.needs.every((k) => seen.has(k)));
    if (!batch.length) return [];
    for (const n of batch) {
      ready.push(n);
      seen.add(n.id);
    }
  }
  return ready;
}
export function fallout(nodes, id) {
  const affected = new Set([id]);
  for (const v of order(nodes)) if (v.needs.some((k) => affected.has(k))) affected.add(v.id);
  return nodes.filter((v) => affected.has(v.id));
}
export function frequency(h, hours, days, now = Date.now() / 3600000) {
  const sums = new Map();
  for (const [t, data] of Object.entries(hours || {})) {
    if (now - Number(t) >= days * 24) continue;
    for (const [k, v] of Object.entries(data)) {
      const [kind, id] = k.split(":");
      const prev = sums.get(k) || { count: 0, last: 0 };
      sums.set(k, { count: prev.count + v, last: Math.max(prev.last, +t) });
      if (kind === "bookmark")
        for (const m of h.monitors.filter((m) => m.links.includes(id))) {
          const name = "service:" + m.id,
            prev = sums.get(name) || { count: 0, last: 0 };
          sums.set(name, { count: prev.count + v, last: Math.max(prev.last, +t) });
        }
    }
  }
  return [
    ...links(h).map((r) => [r, "bookmark", "북마크"]),
    ...h.services.map((r) => [r, "service", "연결 선택"]),
    ...h.monitors.map((r) => [r, "service", "감시 링크"]),
  ]
    .map(([r, k, type]) => ({ name: r.name, id: r.id, type, count: 0, ...sums.get(k + ":" + r.id) }))
    .sort((a, b) => b.count - a.count);
}
export function changes(before, after) {
  const a = before.split("\n"),
    b = after.split("\n"),
    out = [];
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    const del = j < b.length ? a.slice(i, i + 24).indexOf(b[j]) : -1,
      add = i < a.length ? b.slice(j, j + 24).indexOf(a[i]) : -1;
    if (i < a.length && (add < 0 || (del > 0 && del <= add))) out.push(["−", i + 1, a[i++]]);
    else out.push(["+", j + 1, b[j++]]);
  }
  return out;
}
export function phase(n, warn, error, last) {
  return !Number.isFinite(n) || n >= error
    ? "오류"
    : n >= warn
      ? "주의"
      : ["주의", "오류", "복구"].includes(last)
        ? "복구"
        : "정상";
}
