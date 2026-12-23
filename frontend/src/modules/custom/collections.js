function own(row, key) {
  return row && Object.hasOwn(row, key) ? row[key] : undefined;
}
export function tableRows(payload, path) {
  const rows = path ? path.split(".").reduce(own, payload) : payload;
  if (!Array.isArray(rows)) return;
  return rows
    .slice(0, 500)
    .filter((r) => r && typeof r === "object" && !Array.isArray(r))
    .map((r) =>
      Object.fromEntries(
        Object.entries(r)
          .filter(([, v]) => ["number", "string", "boolean"].includes(typeof v))
          .slice(0, 80),
      ),
    );
}
export function mergeTables(left, right) {
  const count = (rows) => {
    const m = new Map();
    for (const v of rows) if (v) m.set(v, (m.get(v) || 0) + 1);
    return m;
  };
  const keys = (side) => side.rows.map((r) => String(own(r, side.key) ?? "").trim());
  const ls = keys(left),
    rs = right ? keys(right) : [],
    lc = count(ls),
    rc = count(rs);
  const issues = [],
    used = new Set();
  const unit = left.unit && right?.unit && left.unit !== right.unit;
  if (unit) issues.push("단위 차이 · " + left.unit + " / " + right.unit);
  const rows = left.rows.map((row, i) => {
    const key = ls[i];
    if (!key || lc.get(key) > 1 || rc.get(key) > 1) {
      issues.push(!key ? "기준 키 없음 · " + (i + 1) + "행" : "중복 키 · " + key);
      return row;
    }
    if (!right) return row;
    const other = rs.indexOf(key);
    if (other < 0) {
      issues.push("기준에만 있음 · " + key);
      return row;
    }
    used.add(other);
    const extra = Object.entries(right.rows[other]).map(([k, v]) => [
      Object.hasOwn(row, k) ? "right." + k : k,
      v,
    ]);
    return { ...row, ...Object.fromEntries(extra) };
  });
  if (right)
    rs.forEach((k, i) => {
      if (!used.has(i))
        issues.push(
          !k ? "결합 키 없음 · " + (i + 1) + "행" : rc.get(k) > 1 ? "중복 키 · " + k : "결합되지 않음 · " + k,
        );
    });
  return { rows, issues: [...new Set(issues)], matched: used.size };
}
export function collection(card, values) {
  const c = card.collection;
  if (!c) return null;
  function input(side) {
    const i = card.blocks.findIndex((b) => b.extract?.side === side);
    return i < 0
      ? null
      : {
          ...card.blocks[i].extract,
          rows: values[i]?.rows || [],
          error: values[i]?.error,
          ready: !!values[i]?.rows,
        };
  }
  const left = input("left"),
    right = input("right");
  if (!left?.ready || (right && !right.ready))
    return {
      rows: [],
      issues: [left?.error || right?.error || "원본의 목록 경로와 미리보기 데이터를 확인하세요."],
      matched: 0,
      fields: [],
    };
  const result = mergeTables(left, right);
  const fields = [...new Set(result.rows.flatMap((r) => Object.keys(r)))];
  return {
    ...result,
    fields,
    rows: result.rows.filter((row) => !c.where || String(own(row, c.where) ?? "") === c.equals),
  };
}
export const fieldValue = (r, k) => own(r, k) ?? "—";
export const columnsOf = (text) =>
  [
    ...new Set(
      text
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 12);
