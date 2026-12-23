import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { Activity, ArrowDownUp, Download, RotateCcw, TriangleAlert } from "lucide-react";
import { downloadText } from "../../bookmarks/collections.js";
import { monitorState, monitorSignal, states, checkStats, monitorCsv } from "../monitorReport.js";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import { FindField, countLabel } from "./Directory";
import "./monitor-report.css";

const signals = { repeated:"연속 실패", slow:"응답 지연", recovered:"최근 복구" };
const orders = { state:"장애 먼저", slow:"응답이 느린 순", recent:"최근 확인순", name:"이름순" };

export function MonitorReport({ui, rows}) {
  const counts = {all:ui.items.length, up:0, down:0, pending:0, paused:0};
  const trends = {repeated:0, slow:0, recovered:0};
  for (const item of ui.items) {
    counts[monitorState(item)]++;
    const { change } = monitorSignal(item);
    if (change) trends[change]++;
  }
  const choose = values=>Object.assign(ui, {page:0}, values);
  return <div className="monitor-report" data-settings-anchor="report">
    <div className="report-summary" role="group" aria-label={tr("상태별 보기")}>
      {Object.entries(states).map(([key,label]) => <button key={key} data-state={key}
        aria-pressed={!ui.signal && ui.filter===key} onClick={()=>choose({filter:key,signal:""})}>
        {tr(label)}<b>{counts[key]}</b></button>)}
    </div>
    <div className="monitor-trends" role="group" aria-label={tr("최근 상태 변화")}>
      {Object.entries(signals).map(([key,label])=>{
        const Icon = key==="slow" ? Activity : key==="repeated" ? TriangleAlert : ArrowDownUp;
        return <button type="button" data-signal={key} key={key} aria-pressed={ui.signal===key}
          onClick={()=>choose({filter:"all",signal:ui.signal===key ? "" : key})}>
          <Icon size={15}/>{tr(label)} · {trends[key]}
        </button>;
      })}
    </div>
    <div className="monitor-filters">
      <FindField label="대상 검색" placeholder="이름, 주소, 오류 또는 HTTP 코드" value={ui.query}
        change={query=>choose({query})}/>
      <ThemeSelect label={tr("표시 순서")} value={ui.sort} onValueChange={sort=>choose({sort})}
        options={Object.entries(orders).map(([value,name])=>({value,label:tr(name)}))}/>
      <label><input type="checkbox" checked={ui.auto} onChange={e=>{ui.auto=e.target.checked;}}/>{tr("30초마다 목록 갱신")}</label>
      <button disabled={!rows.length} className="secondary-button"
        onClick={()=>downloadText(monitorCsv(rows),"text/csv;charset=utf-8","monitors.csv")}><Download size={14}/>{tr("CSV 저장 (")}{rows.length})</button>
    </div>
    {ui.auto && <small>{tr("저장된 결과만 갱신합니다. 마지막 갱신")} {ui.updated}</small>}
  </div>;
}

export function MonitorLabel({item}) {
  const trend=monitorSignal(item);
  return <div className="monitor-label">
    <strong>{item.name}</strong>
    {trend.change && <small data-signal={trend.change}>
      {trend.change==="repeated" ? countLabel(`${trend.streak}회 연속 실패`,`${trend.streak} consecutive failures`)
        : trend.change==="slow" ? tr("응답 지연")+" · "+trend.median_ms+" → "+trend.elapsed_ms+" ms"
        : tr("최근 복구")}
    </small>}
  </div>;
}

export function ClearReport({ui}) {
  return <button type="button" className="secondary-button"
    onClick={()=>Object.assign(ui,{page:0,query:"",filter:"all",signal:""})}>
    <RotateCcw size={14}/>{tr("필터 초기화")}
  </button>;
}

export function CheckHistory({item}) {
  const [failures,setFailures] = useState(false);
  const history = item.history || [];
  const stats=checkStats(history);
  if (!stats) return null;
  const maximum = Math.max(1,...history.map(row=>row.ms));
  const rows = history.filter(row=>!failures || row.state==="down").reverse();
  return <details className="check-history">
    <summary>
      {tr("최근")} {history.length}{tr("회 · 성공")} {stats.success}% · {history.at(-1).ms} ms
      <span className="monitor-spark" aria-hidden="true">{history.map(row=>
        <i key={row.at} data-state={row.state} style={{height:Math.max(16,100*row.ms/maximum)+"%"}}/>
      )}</span>
    </summary>
    <div className="history-chart" aria-label={tr("최근 응답 시간과 상태")}>
      {history.map(row=><span key={row.at} data-state={row.state}
        style={{height:Math.max(8,100*row.ms/maximum)+"%"}}
        title={[new Date(row.at*1000).toLocaleString(displayLocale()),row.ms+" ms",row.detail].join(" · ")}/>)}
    </div>
    <div className="inline-actions">
      <small>{tr("평균")} {stats.mean} ms · P95 {stats.p95} ms</small>
      <button aria-pressed={failures} className="secondary-button" onClick={()=>setFailures(!failures)}>
        {failures ? tr("모든 검사") : countLabel("실패만 보기 ("+stats.failures+")","Failures only ("+stats.failures+")")}
      </button>
    </div>
    <ol>{rows.map(row=><li key={row.at}>
      <time>{new Date(row.at*1000).toLocaleString(displayLocale())}</time>
      <span data-state={row.state}>{row.code || tr(states[row.state])} · {row.ms} ms</span>
      <span>{row.detail}</span>
    </li>)}</ol>
    {!rows.length && <small>{tr("이 구간에 실패한 검사가 없습니다.")}</small>}
  </details>;
}
