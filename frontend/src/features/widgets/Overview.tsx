import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Trend } from "../integrations/readings";
import "./overview.css";

export type Metric = {
  name: string; value: string; unit: string;
  percent?: number; samples?: (number | null)[]; error?: string; warning?:string;
};

// Keep the same order in the editor, compact card and expanded view.
export function Overview({ rows, detailed = false }: { rows: Metric[]; detailed?: boolean }) {
  return <div className={detailed ? "overview-details" : "overview-grid"} data-count={rows.length} data-dense={rows.length > 3}>
    {rows.map(({ name, value, unit, percent, samples, error, warning }, i) =>
      <div className="overview-metric" key={i} title={name + " · " + (error || value + unit)}>
        <span>{name}</span>
        <strong>{error ? "—" : value}{!error && <small>{unit}</small>}</strong>
        {warning && <em title={warning}>{warning}</em>}
        {error ? <em>{error}</em> : samples && samples.filter(v => v !== null).length > 1
          ? <Trend values={samples} label={name + " 추이"}/>
          : percent != null && <div className="overview-track">
              <i style={{ width: Math.max(0, Math.min(100, percent)) + "%" }}/>
            </div>}
      </div>)}
  </div>;
}

export function MetricActions({ name, index, count, move, remove }: {
  name: string; index: number; count: number; move: (to: number) => void; remove: () => void;
}) {
  return <div className="metric-actions">
    <button type="button" disabled={!index} aria-label={name + " 위로"} onClick={() => move(index - 1)}><ArrowUp size={15}/></button>
    <button type="button" disabled={index === count - 1} aria-label={name + " 아래로"} onClick={() => move(index + 1)}><ArrowDown size={15}/></button>
    <button type="button" disabled={count === 1} aria-label={name + " 삭제"} onClick={remove}><Trash2 size={15}/></button>
  </div>;
}

export function moveMetric<T>(rows: T[], from: number, to: number) {
  const next = [...rows];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
