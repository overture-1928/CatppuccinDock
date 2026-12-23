export function processRows(fields, items = [], p = {}) {
  const buckets = new Map();
  let result = fields
    .map((f, i) => ({ ...f, value: items[i]?.value }))
    .filter(
      (f) =>
        (!p.match || (f.path + " " + f.name).toLowerCase().includes(p.match.toLowerCase())) &&
        (p.minimum == null || (f.value != null && +f.value >= p.minimum)),
    );
  if (p.operation && p.operation !== "그대로") {
    for (const v of result) {
      const k =
        p.group === "첫 경로"
          ? v.path.split(".")[0]
          : p.group === "상위 경로"
            ? v.path.split(".").slice(0, -1).join(".") || "전체"
            : "전체";
      if (v.value == null || !Number.isFinite(+v.value)) continue;
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(+v.value);
    }
    result = [...buckets].map(([k, ns]) => {
      const sum = ns.reduce((a, b) => a + b, 0);
      return {
        path: k,
        name: k + " " + p.operation,
        value: {
          합계: sum,
          평균: sum / ns.length,
          최대: Math.max(...ns),
          최소: Math.min(...ns),
          개수: ns.length,
        }[p.operation],
      };
    });
  }
  for (const row of result) if (row.value != null) row.value = Number(row.value) * (p.scale ?? 1);
  if (p.order && p.order !== "원본")
    result.sort((a, b) =>
      a.value == null ? 1 : b.value == null ? -1 : (a.value - b.value) * (p.order === "오름차순" ? 1 : -1),
    );
  return result;
}
