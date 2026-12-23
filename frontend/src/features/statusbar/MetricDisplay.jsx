import "./measurement.css";
import { region, tr } from "../../shared/lib/locale";
import { metricSeries } from "./footerLayout";
export const services={kuma:"Uptime Kuma", grafana:"Grafana", prometheus:"Prometheus"};
const states={up:"정상",down:"장애",maintenance:"점검",pending:"대기"};
export function metricText(item, value=item.result?.value) {
  if (item.display==="status") return tr(states[item.result?.state] || "대기");
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString(region(),{maximumFractionDigits:1})+(item.unit||"");
}
export function Sparkline({series,large=false}) {
  if(!series.count) return null;
  return <svg viewBox="0 0 64 24" className={large ? "metric-history" : "metric-sparkline"}
    aria-hidden={!large} role={large ? "img" : undefined} aria-label={large ? tr("최근 측정 추이") : undefined}>
    {series.segments.map((line,i)=>line.length===1 ?
      <circle key={i} cx={line[0][0]} cy={line[0][1]} r="1" fill="currentColor"/> :
      <polyline key={i} points={line.join(" ")}/>)}
  </svg>;
}
export function Measurement({item, example=false}) {
  const sample=example ? {...item, result:{state:"up",value:42,points:[10,14,12,16,21,15,17,26,20,32,41,36,34,42]}} : item;
  return <span className="metric-reading">
    {item.display==="status" && <i data-state={sample.result?.state} className="metric-dot"/>}
    {item.display==="sparkline" && <Sparkline series={metricSeries(sample.result?.points)}/>}
    <strong>{metricText(sample)}</strong>
  </span>;
}
