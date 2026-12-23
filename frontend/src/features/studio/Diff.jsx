export function Diff({ a, b }) {
  const lines = (data, path = "") =>
    data && typeof data === "object"
      ? Object.entries(data).flatMap(([k, v]) => lines(v, path + "/" + k))
      : [[path, JSON.stringify(data)]];
  const x = new Map(lines(a)),
    y = new Map(lines(b));
  const keys = [...new Set([...x.keys(), ...y.keys()])].filter((k) => x.get(k) !== y.get(k));
  return (
    <div className="lab-diff">
      {keys.slice(0, 120).map((k) => (
        <div key={k}>
          <small>{k}</small>
          <del>{x.get(k) ?? "없음"}</del>
          <ins>{y.get(k) ?? "없음"}</ins>
        </div>
      ))}
      <small>변경 {keys.length}줄 · 최대 120줄 표시</small>
    </div>
  );
}
