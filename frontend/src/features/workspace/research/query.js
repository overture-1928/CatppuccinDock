import { normalize } from "../../bookmarks/sites/sites.js";
export function preferred(map, key) {
  const k = normalize(key);
  return map && Object.hasOwn(map, k) ? map[k] : null;
}
export function ranked(found, all, key, utility = {}, recent = []) {
  if (!key.trim()) return found;
  const first = preferred(utility.ranking, key),
    called = preferred(utility.keywords, key);
  const filtered = [...found],
    seen = new Set(found.map((r) => r.id));
  if (called && !seen.has(called)) {
    const link = all().find((r) => r.id === called);
    if (link) filtered.push(link);
  }
  const order = new Map(recent.map((id, i) => [id, i]));
  const reason = ["위치 일치", "분류·태그 일치", "주소 일치", "이름 포함", "이름 앞부분", "이름 일치"];
  return filtered
    .map((r) => {
      const rank = r.id === first ? 7 : r.id === called ? 6 : r.score || 0;
      const i = order.get(r.id);
      return {
        ...r,
        priority: rank * 2 + (i != null ? 1 / (1 + i) : 0),
        because:
          (rank === 7 ? "검색어 고정" : rank === 6 ? "개인 호출명" : reason[rank]) +
          (i != null ? " · 최근 사용" : ""),
      };
    })
    .sort((a, b) => b.priority - a.priority);
}
export function intersect(matches, source, subtract, enabled) {
  if (!source) return matches;
  const base = new Set(source.map((v) => v.id));
  if (!enabled) return source;
  if (!subtract) return matches.filter((v) => base.has(v.id));
  const remove = new Set(matches.map((v) => v.id));
  return source.filter((v) => !remove.has(v.id));
}
export function readGrid(text) {
  if (!/[\r\n]/.test(text.trim()) || text.length > 250000) return null;
  const first = text.split(/\r?\n/, 1)[0],
    delimiter = first.includes("\t") ? "\t" : first.includes(",") ? "," : ";";
  if (!first.includes(delimiter)) return null;
  let row = [],
    value = "",
    quote = false;
  const rows = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && (quote || !value)) {
      if (quote && text[i + 1] === '"') {
        value += '"';
        i++;
      } else quote = !quote;
    } else if (!quote && ch === delimiter) {
      row.push(value);
      value = "";
    } else if (!quote && (ch === "\r" || ch === "\n")) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(value);
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
      value = "";
    } else value += ch;
  }
  if (quote) return null;
  row.push(value);
  if (row.some((v) => v.trim())) rows.push(row);
  if (rows.length < 2 || rows[0].length < 2 || rows.length > 2001) return null;
  const width = Math.max(...rows.map((r) => r.length));
  if (width > 40) return null;
  const names = rows.shift();
  const cols = Array.from({ length: width }, (_, i) => {
    const values = rows.map((r) => (r[i] ?? "").trim()),
      present = values.filter(Boolean);
    const numbers = values.map((v) =>
      v && /^[+-]?(?:\d*\.)?\d+$/.test(v) && Number.isFinite(Number(v)) ? Number(v) : null,
    );
    const count = numbers.filter((v) => v != null).length;
    const numeric = count && count === present.length;
    return {
      name: names[i] || "열 " + (i + 1),
      missing: values.length - present.length,
      values,
      numbers: numeric ? numbers : null,
      total: numeric ? numbers.reduce((s, v) => s + (v ?? 0), 0) : null,
    };
  });
  return { cols, rows };
}
