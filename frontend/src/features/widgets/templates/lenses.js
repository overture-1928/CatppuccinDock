const scale = {
  원: ["money", 1],
  천원: ["money", 1e3],
  만원: ["money", 1e4],
  억원: ["money", 1e8],
  b: ["bytes", 1],
  kb: ["bytes", 1e3],
  mb: ["bytes", 1e6],
  gb: ["bytes", 1e9],
  kib: ["bytes", 1024],
  mib: ["bytes", 1048576],
  gib: ["bytes", 1073741824],
  ms: ["ms", 1],
  초: ["ms", 1e3],
  s: ["ms", 1e3],
  "%": ["metric", 1],
};
const day = (d) => d.toISOString().slice(0, 10);
export function parseLens(text, today, zone = "UTC") {
  if (!text || text.length > 120 || /^!(?!조건)/.test(text.trim()) || /https?:|www\./i.test(text))
    return null;
  const explicit = /^!조건/.test(text.trim());
  const out = { state: "", kind: "", low: null, high: null, after: null, before: null, zone };
  let words = text.trim().replace(/^!조건/, "");
  const now = new Date(today + "T00:00:00Z");
  if (!Number.isFinite(now.getTime())) return null;
  const ago = (n) => day(new Date(now.getTime() - n * 86400000));
  words = words.replace(/(\d{4}-\d\d-\d\d)\s*(?:~|부터)\s*(\d{4}-\d\d-\d\d)(?:까지)?/, (_, start, end) => {
    out.after = start;
    out.before = end;
    return " ";
  });
  words = words.replace(/지난\s*달|이번\s*달|어제|오늘|(?:최근|지난)\s*(\d{1,3})\s*일(?:간)?/, (token, n) => {
    out.before = today;
    if (n) out.after = ago(Math.max(0, Number(n) - 1));
    else if (token === "어제") out.before = out.after = ago(1);
    else if (token === "오늘") out.after = today;
    else {
      const current = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
      out.after = day(new Date(current));
      if (token.startsWith("지난")) {
        out.before = day(new Date(current - 86400000));
        out.after = out.before.slice(0, 8) + "01";
      }
    }
    return " ";
  });
  words = words.replace(/실패(?:한|했던)?|장애(?:가 난)?|오류|성공(?:한)?|정상(?:인)?|복구(?:된)?/, (v) => {
    out.state = /성공|정상|복구/.test(v) ? "ok" : "failed";
    return " ";
  });
  const units = "천\\s*원|만\\s*원|억\\s*원|원|[kmg]i?b|b|ms|초|s|%";
  const expr = new RegExp(
    "(>=|<=|≥|≤)?\\s*(-?[0-9][0-9,]*(?:\\.[0-9]+)?)\\s*(" +
      units +
      ")?\\s*(?:(~|부터)\\s*(-?[0-9][0-9,]*(?:\\.[0-9]+)?)\\s*(" +
      units +
      ")?(?:까지)?|(이상|이하))?",
    "gi",
  );
  const metric = /지표|수치/.test(words);
  const unit = (v) => scale[v?.replaceAll(" ", "").toLowerCase()];
  words = words.replace(expr, (whole, op, n, a, range, m, b, side) => {
    if (!a && !b && !metric && !(explicit && (op || range || side))) return whole;
    if (!op && !range && !side && !a && !b) return whole;
    const [kind, x] = unit(a || b) || ["metric", 1];
    const [next, y] = unit(b || a) || [kind, 1];
    if (next !== kind || (out.kind && out.kind !== kind)) return whole;
    out.kind = kind;
    const amount = Number(n.replaceAll(",", "")) * x;
    if (!Number.isFinite(amount)) return whole;
    if (op === "<=" || op === "≤" || side === "이하") out.high = amount;
    else out.low = amount;
    if (range) out.high = Number(m.replaceAll(",", "")) * y;
    return " ";
  });
  if (!explicit && !out.after && !out.state && !out.kind) return null;
  if (out.kind === "ms") words = words.replace(/지연\s*시간|응답\s*시간|지연/g, " ");
  if (out.kind === "bytes") words = words.replace(/파일\s*크기|용량/g, "파일");
  if (out.kind === "metric") words = words.replace(/지표|수치/g, " ");
  if (out.kind === "money") words = words.replace(/금액/g, " ");
  out.phrase = words
    .replace(/에서(?=\s|$)|찾아(?:줘|주세요)?|보여(?:줘|주세요)?|(?:했던|발생한)(?=\s|$)/g, " ")
    .trim()
    .split(/\s+/)
    .join(" ");
  return out;
}
export function differences(rows, old) {
  const current = new Map(rows.map((v) => [v.ref, v]));
  return {
    added: rows.filter((v) => !Object.hasOwn(old, v.ref)),
    removed: Object.entries(old)
      .filter(([ref]) => !current.has(ref))
      .map(([ref, title]) => ({ ref, title })),
  };
}
