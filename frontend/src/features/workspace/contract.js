export const compatible = (source, target) =>
  !!source && !!target && source.type === target.type && source.unit === target.unit;
export function drift({ baseline, shape, scope }) {
  const paths = scope ? scope.split("|").slice(scope.includes("|") ? 1 : 0) : Object.keys(baseline);
  return paths.flatMap((path) => {
    const a = Object.hasOwn(baseline, path) ? baseline[path] : null;
    const b = Object.hasOwn(shape, path) ? shape[path] : null;
    if (compatible(a, b) || (!a && b)) return [];
    const options = Object.keys(shape).filter((k) => (a ? compatible(a, shape[k]) : true));
    return [
      {
        path,
        a,
        b,
        options: options.sort(
          (x, y) =>
            Number(x.split(".").slice(0, -1).join(".") !== path.split(".").slice(0, -1).join(".")) -
            Number(y.split(".").slice(0, -1).join(".") !== path.split(".").slice(0, -1).join(".")),
        ),
      },
    ];
  });
}
export function verifyExample(sample, field) {
  if (!sample.trim()) return;
  try {
    let v = JSON.parse(sample),
      unit = "";
    for (const k of field.path.split(".")) {
      if (!v || typeof v !== "object" || !Object.hasOwn(v, k)) return "이전 경로 없음";
      unit = typeof v.unit === "string" ? v.unit : "";
      v = v[k];
    }
    if (
      field.a &&
      (field.a.type !== (typeof v === "string" ? "text" : typeof v) || (unit && field.a.unit !== unit))
    )
      return "이전 예시의 자료형 또는 단위가 다릅니다.";
    return ["number", "boolean", "string"].includes(typeof v) ? "검증 통과" : "단일 값이 아닙니다.";
  } catch {
    return "JSON 형식을 확인하세요.";
  }
}
export function repair(scope, old, next) {
  return scope
    .split("|")
    .map((v, i) => (v === old && (i > 0 || !scope.includes("|")) ? next : v))
    .join("|");
}
