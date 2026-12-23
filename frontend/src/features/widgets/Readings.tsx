export function stat(value: string | number | undefined | null, unit: string) {
  return <>{value == null ? "—" : value.toLocaleString()}<small>{unit}</small></>;
}

export function Reading({ value, unit, label, meter }: {
  value: number | string; unit?: string; label?: string; meter?: boolean;
}) {
  return <div className="widget-reading">
    <strong>{value}<small>{unit}</small></strong>
    {meter && <progress max="100" value={Number(value)} aria-label={label || "사용률"}/>}
    {label && <span>{label}</span>}
  </div>;
}

export function ResourceList({ rows }: { rows: { id: string; name: string; status: string }[] }) {
  if (!rows.length) return <p>표시할 항목이 없어요.</p>;
  return <ul className="widget-resources">{rows.map(row => <li key={row.id}>
    <span>{row.name}</span><span data-state={row.status}>{row.status}</span>
  </li>)}</ul>;
}
