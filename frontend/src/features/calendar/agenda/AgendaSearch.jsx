import {DateField} from "../../../shared/ui/DateField";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, CheckCircle2, ChevronRight, Circle, Search } from "lucide-react";
import { findAgenda } from "../agenda";
import { tr } from "../../../shared/lib/locale";
import { months, shift } from "../../apps/math";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { meetingSearch, placeLabel } from "../meetingPreparation";
import { useCenter } from "../../dock/center/useHub";
import { Meeting } from "../meetings/Meeting";
import { allLinks } from "../../dock/panels/logic";
import { Sheet } from "../../dock/companion/Sheet";

export default function AgendaSearch({rows,tasks,day,open,close}) {
  const first=day.slice(0,7)+"-01";
  const monthEnd=first==="9999-12-01"?"9999-12-31":shift(months(first,1),-1);
  const [from,start]=useState(first),[to,end]=useState(monthEnd);
  const [query,type]=useState(""),[kind,choose]=useState("all");
  const [limit,more]=useState(40);
  const [meeting,inspect]=useState(null);
  const input=useRef(null),list=useRef(null);
  useEffect(()=>{input.current.focus();},[]);
  useLayoutEffect(()=>{list.current.scrollTop=0;more(40);},[from,to,query,kind]);
  const h=useCenter();
  const meetings=!h.shield && !h.forge?.masked && h.desk?.prefs?.meetings;
  const searching=kind==="prepared" && !!meetings;
  const wiki=useQuery({
    queryKey:["workspace",h.owner,"wiki"], queryFn:()=>api("workspace/wiki"),
    enabled:searching && Object.values(meetings).some(meeting=>meeting.documents?.length),
  });
  const prepared=useMemo(()=>searching ? meetingSearch(meetings,{
    links:allLinks(h.page),tasks,documents:wiki.data?.records||[],
  }) : null,[searching,meetings,h.page,tasks,wiki.data]);
  const results=useMemo(()=>findAgenda(rows,tasks,{from,to,query,kind,prepared}),[rows,tasks,from,to,query,kind,prepared]);
  const kinds=[["all","전체"],["events","일정"],["tasks","할 일"]];
  if(meetings && (searching || Object.keys(meetings).length)) kinds.push(["prepared","회의 준비"]);
  const periods=[
    ["선택한 달",first,monthEnd],
    ["지난 30일",day<"0001-01-30"?"0001-01-01":shift(day,-29),day],
    ["7일",day,day>"9999-12-25"?"9999-12-31":shift(day,6)],
    ["90일",day,day>"9999-10-03"?"9999-12-31":shift(day,89)],
  ];
  function follow(item) {
    if(searching) inspect(item);
    else open(item);
  }
  function move(e){
    if(e.nativeEvent.isComposing||!["ArrowDown","ArrowUp","Enter"].includes(e.key))return;
    if(e.key==="Enter"&&e.target!==input.current)return;
    e.preventDefault();e.stopPropagation();
    if(e.key==="Enter"){if(results?.length)follow(results[0]);return;}
    const buttons=[input.current,...list.current.querySelectorAll("button")];
    buttons[buttons.indexOf(e.target)+(e.key==="ArrowDown"?1:-1)]?.focus();
  }
  return <Sheet title={tr("일정 찾기")} close={close}>
    <div className="agenda-find">
      <label className="agenda-query"><Search size={16}/>
        <input type="search" ref={input} value={query} onKeyDown={move} autoComplete="off" maxLength={200}
          aria-label={tr("일정 및 할 일 검색")} placeholder={tr(searching ? "회의 메모, 연결한 자료 이름 또는 초성" : "일정 이름, 장소, 할 일 또는 초성")} onChange={e=>type(e.target.value)}/>
      </label>
      <div className="agenda-period">
        <DateField type="date" aria-label={tr("검색 시작일")} min="0001-01-01" max="9999-12-31" value={from} onChange={e=>start(e.target.value)}/>
        <DateField type="date" aria-label={tr("검색 종료일")} min="0001-01-01" max="9999-12-31" value={to} onChange={e=>end(e.target.value)}/>
      </div>
      <div className="agenda-options">
        {periods.map(([label,a,b])=><button key={label} aria-pressed={from===a&&to===b}
          onClick={()=>{start(a);end(b);}}>{tr(label)}</button>)}
      </div>
      <div className="agenda-options agenda-kind">
        {kinds.map(([id,label])=>
          <button key={id} aria-pressed={kind===id} onClick={()=>choose(id)}>{tr(label)}</button>)}
        {results&&<small role="status">{results.length}{tr("건")}</small>}
      </div>
      {searching && wiki.isFetching && <small role="status">{tr("위키 문서 불러오는 중")}</small>}
      {searching && wiki.isError && <small role="alert">{tr("위키 문서를 불러오지 못했습니다.")}</small>}
      <div className="agenda-matches" ref={list} onKeyDown={move}>
        {!results?<small role="alert">{tr("검색 기간을 1일부터 366일 사이로 지정하세요.")}</small>:
          !results.length?<small>{tr("기간이나 검색어를 바꿔 보세요.")}</small>:
          results.slice(0,limit).map(item=>{
            const {event,task,day,time,title}=item;
            const Icon=event?CalendarDays:task.done?CheckCircle2:Circle;
            return <button key={day+(event?"e"+event.id:"t"+task.id)} onClick={()=>follow(item)} className="agenda-result"
              data-task={!!task} title={title}>
              <Icon size={16}/><span><b>{title}</b>
                <small>{day} · {time||tr(task.done?"완료":"마감")}{event?.place?" · "+placeLabel(event.place):""}</small></span>
              <ChevronRight size={14}/>
            </button>;
          })}
        {results?.length>limit&&<button onClick={()=>more(limit+40)}>{tr("더보기")} · {results.length-limit}</button>}
      </div>
      {meeting && searching && <Meeting event={meeting.event} day={meeting.day} close={()=>inspect(null)}/>}
    </div>
  </Sheet>;
}
