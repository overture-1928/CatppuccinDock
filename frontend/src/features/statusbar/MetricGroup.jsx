import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Activity, Search, X } from "lucide-react";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { tr } from "../../shared/lib/locale";
import { metricStatus } from "./footerLayout";
import { stored, remember } from "../../shared/core/storage";
import { Measurement, services } from "./MetricDisplay";
import { MetricDetails } from "./MetricWidget";
import WidgetPanel from "./WidgetPanel";

export const metricModes=["자동","모아 보기","개별 표시"];
export function useMetricMode(owner, count) {
  const key="dock:footer-metrics:"+owner;
  const [mode,select]=useState(()=>metricModes.find(name=>name===stored(key)) || "자동");
  const [small,resize]=useState(()=>matchMedia("(max-width:760px)").matches);
  useEffect(()=>{
    const screen=matchMedia("(max-width:760px)");
    const refresh=()=>resize(screen.matches);
    screen.addEventListener("change",refresh);
    return ()=>screen.removeEventListener("change",refresh);
  },[]);
  return {
    mode, change:value=>{select(value);remember(key,value);},
    grouped:mode==="자동" ? count>(small?2:4) : mode==="모아 보기" && count>1,
  };
}

function MetricList({rows,alerts,dismiss}) {
  const [query,search]=useState("");
  const [only,filter]=useState(false);
  const [current,select]=useState("");
  const toolbar=useRef(null);
  useLayoutEffect(()=>{
    const panel=toolbar.current?.closest(".widget-panel");
    if(panel) panel.scrollTop=0;
  },[query,only]);
  useLayoutEffect(()=>{
    if(!current)return;
    const panel=toolbar.current?.closest(".widget-panel");
    const open=panel?.querySelector(".footer-metric-row > [aria-expanded=true]")?.parentElement;
    if(!open)return;
    const inset=panel.hasAttribute("data-short") ? 0 : toolbar.current.offsetHeight;
    if(open.offsetTop+open.offsetHeight>panel.scrollTop+panel.clientHeight || open.offsetTop<panel.scrollTop+inset)
      panel.scrollTop=Math.max(0,open.offsetTop-inset);
  },[current]);
  const matches=textMatcher(query);
  const visible=rows.filter(({metric,alert})=>(!only || alert) &&
    matches([metric.name,services[metric.provider],metric.unit].join(" ")));
  return <>
    <div ref={toolbar} className="footer-metric-tools">
    <div className="widget-panel-heading">
      <strong>{tr("모니터링")} · {rows.length}</strong>
      <button type="button" aria-pressed={only} onClick={()=>filter(!only)}>
        {tr("점검 필요")} · {alerts}
      </button>
      <button type="button" aria-label={tr("닫기")} onClick={dismiss}><X size={15}/></button>
    </div>
    {rows.length>4 && <div className="footer-metric-search">
      <Search size={14}/>
      <input type="search" value={query} aria-label={tr("모니터링 위젯 검색")}
        placeholder={tr("이름, 서비스 또는 단위 검색")} autoComplete="off" onChange={event=>search(event.target.value)}
        onKeyDown={event=>{
          if(event.nativeEvent.isComposing || event.keyCode===229) {event.stopPropagation();return;}
          if(event.key==="Escape" && query) {event.preventDefault();event.stopPropagation();search("");}
        }}/>
      {query && <button type="button" aria-label={tr("검색어 지우기")} onClick={()=>search("")}><X size={14}/></button>}
    </div>}
    </div>
    {visible.map(({metric,alert,status})=>
      <div key={metric.id} className="footer-metric-row">
        <button type="button" aria-expanded={current===metric.id} data-alert={alert}
          onClick={()=>select(current===metric.id ? "" : metric.id)}>
          <span title={metric.name}>{metric.name}</span>
          {status==="ready" || status==="down" ? <Measurement item={metric}/> :
            tr(status==="stale"?"갱신 지연":status==="error"?"수신 오류":"수신 대기")}
        </button>
        {current===metric.id && <MetricDetails metric={metric}/>}
      </div>)}
    {!visible.length && <p className="widget-detail">{tr("조건에 맞는 항목이 없습니다.")}</p>}
  </>;
}

export function MetricGroup({metrics}) {
  const now=Date.now()/1000;
  const rows=metrics.map(metric=>{
    const status=metricStatus({...metric,enabled:true},now);
    return {metric,status,alert:["down","error","stale"].includes(status)};
  });
  const alerts=rows.filter(row=>row.alert).length;
  return <WidgetPanel label={tr("모니터링 지표 모아 보기")} className="footer-metrics"
    trigger={({open,togglePin})=><button type="button" aria-haspopup="dialog" aria-expanded={open}
      className="statusbar-widget metric-group-open" onClick={togglePin}>
      <Activity size={15}/>{tr("지표")} {rows.length}
      {!!alerts && <strong aria-label={tr("점검 필요")+" "+alerts}>{alerts}</strong>}
    </button>}>
    {dismiss=><MetricList rows={rows} alerts={alerts} dismiss={dismiss}/>}
  </WidgetPanel>;
}
