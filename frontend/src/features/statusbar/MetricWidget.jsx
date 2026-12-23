import {metricSeries} from "./footerLayout";
import {Sparkline, metricText, services} from "./MetricDisplay";
import {tr,region as displayLocale} from "../../shared/lib/locale.js";
import {useCenter} from "../dock/center/useHub"
import {recorded,useRecord,fmt} from "../bookmarks/tools/History"
import {historyAt} from "../dock/panels/metrics"
import {stamp} from "../dock/panels/logic"
import { Activity } from "lucide-react";
import WidgetPanel from "./WidgetPanel";
export default function MetricWidget(props) {
  const {metric}=props;
  const stale=!metric.checked_at || Date.now()/1000-metric.checked_at>Math.max(180,metric.interval*3);
  const available=metric.result?.available && !stale;
  const text=available ? metricText(metric) : "—";
  const h=useCenter(),m=props.metric
  const item={id:"footer-"+m.id,widget_type:"monitoring.metric",config:{},source_id:m.id}
  useRecord(h,item,{metrics:[m]},Math.floor(m.checked_at),!available)
  if(props.recordOnly)return null;
  if(h?.desk?.rewind&&!props.inert){
    const sample=historyAt(recorded(h,item),h.desk.rewind)
    const v=sample?.[1]?.[m.name]
    return <span className="statusbar-widget metric-widget" title={sample?stamp(sample[0]):"기록 없음"}>{m.name} · {v==null?"—":m.display==="status"?(v?"정상":"장애"):fmt(v)+m.unit}</span>
  }
  return (
    <WidgetPanel
      label={`${props.metric.name} 모니터링`}
      inert={props.inert}
      trigger={({ open, togglePin }) => (
        <button
          aria-label={`${props.metric.name} · ${text}`}
          aria-expanded={open}
          aria-haspopup="dialog"
          className="statusbar-widget metric-widget"
          onClick={togglePin}
        >
          {props.metric.display === "status" ? (
            <i data-state={available ? props.metric.result.state : "pending"} className="metric-dot" />
          ) : (
            <Activity size={13} />
          )}
          <span>{props.metric.name}</span>
          {props.metric.display === "sparkline" && available && <Sparkline series={metricSeries(metric.result.points)}/>}
          <strong>{text}</strong>
        </button>
      )}
    >
      <MetricDetails metric={metric}/>
    </WidgetPanel>
  );
}

export function MetricDetails({metric}) {
  const stale=!metric.checked_at || Date.now()/1000-metric.checked_at>Math.max(180,metric.interval*3);
  const available=metric.result?.available && !stale;
  const text=available ? metricText(metric) : "—";
  const series=metricSeries(metric.result?.points);
  const stateSeries=metric.provider==="kuma" && metric.metric==="status";
  return <>
      <div className="widget-panel-heading">
        <strong>{metric.name}</strong>
        <small>
          {services[metric.provider]}
        </small>
      </div>
      <p className="weather-temperature">{text}</p>
      {available && series.count>0 && <>
        <Sparkline series={series} large/>
        {!stateSeries && <dl className="metric-stats">
          {[["최소",series.min],["평균",series.average],["최대",series.max]].map(([name,value])=>
            <div key={name}><dt>{tr(name)}</dt><dd>{metricText(metric,value)}</dd></div>)}
        </dl>}
        <p className="widget-detail">{tr("측정값")} {series.count}
          {series.missing>0 && <> · {tr("누락")} {series.missing}</>}</p>
      </>}
      {!available ? (
        <p className="widget-detail">
          {metric.result?.detail || tr(stale ? "최신 데이터 수신 대기 중" : "데이터 수신 대기 중")}
        </p>
      ) : null}
      <p className="widget-detail">
        {"최근 확인 · "}
        {metric.checked_at ? new Date(metric.checked_at * 1000).toLocaleString(displayLocale()) : "기록 없음"}
      </p>
  </>;
}
