export const simple = (f) => !f.hidden && ["text", "select", "date", "number", "check"].includes(f.type);
export function shown(fields, answers) {
  const ids = new Set();
  for (const f of fields)
    if (
      !f.hidden &&
      (!f.when || (ids.has(f.when) && (answers[f.when] || "").trim() === (f.equals || "").trim()))
    )
      ids.add(f.id);
  return ids;
}
export const invalidValue = (f, value) => {
  const v = (value || "").trim();
  if (!v) return f.required && !["formula", "rollup"].includes(f.type) ? "필수 입력" : "";
  if (v.length > (f.type === "image" ? 180000 : 4000)) return "길이 초과";
  if (
    f.type === "number" &&
    (!Number.isFinite(Number(v)) ||
      Math.abs(Number(v)) > 1e18 ||
      !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v))
  )
    return "숫자 형식";
  if (
    f.type === "date" &&
    (!/^\d{4}-\d\d-\d\d$/.test(v) ||
      v.startsWith("0000") ||
      !Number.isFinite(Date.parse(v)) ||
      new Date(v).toISOString().slice(0, 10) !== v)
  )
    return "날짜 형식";
  if (f.type === "check" && !["1", "0"].includes(v)) return "체크 값";
  if (f.type === "select" && !f.option.split(",").includes(v)) return "선택지 확인";
  return "";
};
export function migrate(original, draft, merge) {
  const changes = new Set(),
    issues = [],
    examples = [],
    affected = [];
  const lookup = new Map(original.fields.map((f) => [f.id, f]));
  const columns = draft.fields;
  for (const [i, f] of columns.entries()) {
    const old = lookup.get(f.id);
    if (old?.type !== f.type || old?.option !== f.option || (merge.to === f.id && merge.from))
      changes.add(f.id);
    if (
      f.type === "formula" &&
      (changes.has(f.id) ||
        columns
          .slice(0, i)
          .some((c, n) => changes.has(c.id) && f.option.includes(String.fromCharCode(65 + n))))
    ) {
      affected.push(f.name + " = " + f.option);
      changes.add(f.id);
    }
  }
  const rows = original.rows.map((r, i) => {
    const v = {};
    for (const f of columns) {
      let raw = r.values[f.id] || "";
      if (["rollup", "formula"].includes(f.type)) continue;
      if (merge.to === f.id && merge.from) raw = [raw, r.values[merge.from]].filter(Boolean).join(merge.sep);
      const old = lookup.get(f.id);
      if (old?.type !== f.type) {
        if (raw && (old?.type === "image" || f.type === "image" || f.type === "link" || old?.type === "link"))
          issues.push({ i, f, reason: "연결·이미지 열 변환 불가" });
        if (f.type === "date")
          raw = raw
            .trim()
            .replace(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/, (_, y, m, d) =>
              [y, m.padStart(2, "0"), d.padStart(2, "0")].join("-"),
            );
        if (f.type === "number" && /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw.trim()))
          raw = raw.replaceAll(",", "");
      }
      if (raw) v[f.id] = raw;
      if (changes.has(f.id) && raw && f.type !== "image" && examples.length < 4)
        examples.push([i + 1, f.name, raw.slice(0, 75)]);
    }
    const visible = shown(columns, v);
    for (const f of columns) {
      const reason = invalidValue({ ...f, required: f.required && visible.has(f.id) }, v[f.id]);
      if (reason) issues.push({ i, f, reason });
    }
    return { ...r, values: v };
  });
  return { rows, issues, examples, affected };
}
