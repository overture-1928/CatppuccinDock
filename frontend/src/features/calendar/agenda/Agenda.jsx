import { ChevronLeft, ChevronRight, Layers, Search } from "lucide-react";
import { useCenter } from "../../dock/center/useHub";
import { useHistory } from "../../operations/services/readings";
import { dayKey } from "../../operations/monitoring/insights";
import { useMemo, useState } from "react";
import { onDay, shift, months } from "../../apps/math";
import { waiting } from "../../dock/panels/logic";
import { language, tr } from "../../../shared/lib/locale";
import { Timeline } from "./AgendaTimeline";
import AgendaSearch from "./AgendaSearch";
import "./agenda.css";

const weekday=d=>new Date(d+"T12:00:00Z").getUTCDay();
function entries(rows,day){
  return rows.map(r=>onDay(r,day)).filter(Boolean).sort((a,b)=>a.time.localeCompare(b.time));
}
function nextDate(rows,day){
  if(!rows.length)return;
  const future=rows.filter(r=>r.day>day).map(r=>r.day).sort();
  const repeats=rows.filter(r=>r.repeat!=="한 번");
  for(let i=1;i<=366&&repeats.length;i++){
    const d=shift(day,i);
    if(future[0]&&d>=future[0])break;
    const [event]=entries(repeats,d);
    if(event)return {day:d,event};
  }
  for(const date of future){
    const [event]=entries(rows,date);
    if(event)return {day:date,event};
  }
}

export default function Agenda({day,rows,items,schedule,view,setView,today,jump,...rest}){
  const h=useCenter();
  const [finding,find]=useState(false);
  const [included,include]=useState(false);
  const history=useHistory(included&&!h.shield&&!h.forge.masked);
  const zone=h.page.clock.timezone||"Asia/Seoul";
  const changes=included&&!h.shield&&!h.forge.masked?[...h.events.filter(e=>["alarm","recovery","backup","deploy"].includes(e.kind)||/배포|백업|변경|deploy|backup/i.test(e.message)),
    ...h.services.flatMap(s=>{const r=history.data?.comparisons?.[s.id];return r?.at?[{at:r.at,message:s.name+" 연결 변경"}]:[]})].sort((a,b)=>a.at-b.at):[];
  const select=schedule.selectDate;
  const tasks=(schedule.tasks||[]).filter(task=>!task.done&&!waiting(h.desk?.prefs,task,schedule.tasks).length);
  const layers=tr("서비스 변경 · 배포 · 장애 · 백업 함께 보기");
  const month=day.slice(0,7)+"-01",start=view==="월간"?shift(month,-weekday(month)):view==="주간"?shift(day,-weekday(day)):day;
  const dates=Array.from({length:view==="월간"?42:view==="주간"?7:1},(_,i)=>shift(start,i));
  const future=useMemo(()=>items.length?null:nextDate(rows,day),[day,rows,items.length]);
  const move=n=>select(view==="월간"?months(day,n):shift(day,n*dates.length));
  return <div className="ds-stack ds-agenda">
    <nav className="ag-nav" aria-label={tr("일정 보기")}>
      <div className="ag-views">
        {["목록","일간","주간","월간"].map(v=><button key={v} onClick={()=>setView(v)} aria-pressed={view===v}>{tr(v)}</button>)}
      </div>
      <button className="ag-open" title={tr("일정 찾기")} aria-label={tr("일정 찾기")} onClick={()=>find(true)}><Search size={15}/></button>
      <div className="ag-period">
        <button className="ds-period" aria-label={tr("이전 기간")} onClick={()=>move(-1)}><ChevronLeft size={15}/></button>
        <button className="ds-period" onClick={()=>select(today)}>{tr("오늘로")}</button>
        <button className="ds-period" aria-label={tr("다음 기간")} onClick={()=>move(1)}><ChevronRight size={15}/></button>
      </div>
      <button aria-label={layers} title={layers} aria-pressed={included} onClick={()=>include(!included)}><Layers size={15}/></button>
    </nav>
    {finding&&<AgendaSearch rows={rows} tasks={schedule.tasks||[]} day={day} close={()=>find(false)}
      open={result=>{find(false);jump(result);}}/>}
    {included&&<div className="cc-events">{changes.filter(e=>dayKey(e.at,zone)===day||view==="주간"&&dates.includes(dayKey(e.at,zone))).map((e,i)=><small key={i}>{new Date(e.at*1000).toLocaleString("ko-KR",{timeZone:zone})} · {e.message}</small>)}</div>}
    {view==="월간"?<div className="ds-days">
      {(language()==="en"?["Su","Mo","Tu","We","Th","Fr","Sa"]:[..."일월화수목금토"]).map(k=><small key={k}>{k}</small>)}
      {dates.map(d=>{
        const events=[...entries(rows,d),...changes.filter(e=>dayKey(e.at,zone)===d).map(e=>({title:e.message,time:"·"}))];
        return <button key={d} data-service={events.some(e=>e.time==="·")} data-muted={d.slice(0,7)!==month.slice(0,7)} aria-pressed={d===day} title={events.map(r=>r.time+" "+r.title).join("\n")||d}
          onClick={()=>{select(d);setView("일간")}}>{Number(d.slice(-2))}<small>{events.length?events.length+tr("건"):"·"}</small></button>
      })}
    </div>:view!=="목록"&&<Timeline {...{rows,dates,day,select,today,tasks,now:h.clockTime,...rest}}/>}
    {view==="목록"&&future&&<button onClick={()=>select(future.day)}>{tr("다음 일정")} · {future.day} {future.event.time} · {future.event.title}</button>}
  </div>;
}

