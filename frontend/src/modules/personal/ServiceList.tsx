import { useListSearch } from "./useListSearch";
import { useEffect, useRef, useState, type ReactNode } from "react";
import ThemeSelect from "../../shared/ui/ThemeSelect";
import { ChevronLeft, ChevronRight, Copy, ExternalLink, LocateFixed, RefreshCw, Search, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { request } from "../../shared/core/api";
import { tr, region } from "../../shared/lib/locale.js";
import { recordBookmarkVisit } from "../../features/bookmarks/bookmarkActivity.js";
import { downloadText } from "../../features/bookmarks/collections.js";
import { countServices, healthLabels, healthOrder, responseTime, serviceClock, serviceReport, serviceState, serviceView, serviceWhen } from "../../shared/lib/serviceHealth.js";
import type { TodayState } from "./useToday";
import "./serviceList.css";

type Service = TodayState["services"][number];
const labels = {all:"전체", ...healthLabels};
type Filter = keyof typeof labels;

export function ServiceList({today, privateMode, children}:{today:TodayState; privateMode:boolean; children:ReactNode}) {
  const {services,checks,clock} = today;
  const [query,search] = useState("");
  const [scope,filter] = useState<Filter>("all");
  const [order,sort] = useState("attention");
  const [message,note] = useState("");
  const input = useListSearch();
  useEffect(()=>{
    if (!message) return;
    const timer = window.setTimeout(()=>note(""),4000);
    return ()=>window.clearTimeout(timer);
  },[message]);
  const list = useRef<HTMLDivElement>(null);
  const {rows,totals} = serviceView(services,query,scope,order,region());
  const counts = {all:services.length,...countServices(services)};
  const filtered = !!query || scope!=="all";
  useEffect(()=>{
    const section = list.current?.closest("section");
    if (section) section.scrollTop=0;
  },[order,scope,query]);

  function reset() {
    search(""); filter("all"); note(""); input.current?.focus();
  }
  function focus(index:number) {
    const rows = list.current?.querySelectorAll<HTMLButtonElement>(".entry");
    rows?.[Math.max(0,Math.min(index,rows.length-1))]?.focus();
  }
  async function copy() {
    const text = serviceReport(rows,clock);
    try {
      await navigator.clipboard.writeText(text);
      note(tr("상태 요약을 복사했습니다."));
    } catch {
      downloadText(text,"text/plain;charset=utf-8","service-status.txt");
      note(tr("상태 요약을 파일로 저장했습니다."));
    }
  }
  async function refresh() {
    note("");
    const result = await checks.refetch();
    if (!result.isError) note(tr("저장된 상태를 불러왔습니다."));
  }
  return <section className="service-list" aria-label={tr("모니터링 중인 북마크")}>
    {services.length>0 && <div className="health-tools">
      <div className="health-bar">
        <div className="health-search">
          <Search/>
          <input type="search" ref={input} aria-label={tr("서비스 검색")} value={query}
            placeholder={tr("이름, 호스트, 탭, 카테고리, 태그")}
            onChange={e=>{search(e.target.value);note("");}}
            onKeyDown={e=>{
              if(e.nativeEvent.isComposing) return;
              if(e.key==="ArrowDown" && rows.length) {e.preventDefault();focus(0);}
              if(e.key==="Escape" && query) {e.preventDefault();e.stopPropagation();search("");note("");}
            }}/>
          {query && <button aria-label={tr("검색어 지우기")} onClick={()=>{search("");note("");input.current?.focus();}}><X/></button>}
        </div>
        <ThemeSelect label={tr("서비스 정렬")} value={order} onValueChange={value=>{sort(value);note("");}}
          options={[["attention","점검 우선"],["latency","느린 순"],["recent","최근 확인순"],["name","이름순"]]
            .map(([value,label])=>({value,label:tr(label)}))}/>
        <button aria-label={tr("저장된 상태 새로고침")} title={tr("저장된 상태 새로고침")} disabled={checks.isFetching}
          onClick={refresh}><RefreshCw/></button>
        {!privateMode && <button aria-label={tr("결과 요약 복사")} title={tr("결과 요약 복사")} disabled={!rows.length}
          onClick={copy}><Copy/></button>}
      </div>
      <div role="group" aria-label={tr("서비스 필터")} className="health-filters">
        {(["all",...healthOrder] as Filter[]).map(key=>(counts[key]>0 || key===scope || key==="all") &&
          <button key={key} data-health={key} aria-pressed={key===scope} onClick={()=>{filter(key);note("");}}>
            {tr(labels[key])} <b>{totals[key]}</b>
          </button>)}
      </div>
    </div>}
    {checks.isError && <button className="add" onClick={refresh}>{tr("조회 실패 · 다시 시도")}</button>}
    {message && <div className="health-feedback" role="status">{message}</div>}
    {!services.length && !checks.isError && <p>{tr(checks.isPending ? "상태를 확인하고 있어요." : "설정에서 북마크에 서비스 모니터링을 연결하세요.")}</p>}
    {!rows.length && filtered && <div className="health-empty">
      <span role="status">{tr("조건에 맞는 서비스가 없어요.")}</span>
      <button onClick={reset}>{tr("필터 초기화")}</button>
    </div>}
    <div ref={list} className="health-rows">
      {rows.map((s:Service,i:number)=>{
        const state = serviceState(s);
        return <button key={s.link.id} className="entry" data-bookmark-id={s.link.id} data-health={state}
          onKeyDown={e=>{
            const index = {ArrowUp:i-1, ArrowDown:i+1, Home:0, End:rows.length-1}[e.key];
            if (index===undefined || e.altKey || e.metaKey || e.ctrlKey) return;
            e.preventDefault(); e.stopPropagation();
            if(index<0) input.current?.focus(); else focus(index);
          }}
          onClick={()=>today.setModal({type:"service",id:s.link.id})}>
          <span className="health-name"><b title={s.link.name}>{s.link.name}</b><span>{s.location}</span></span>
          <span className="health-badge">{tr(healthLabels[state])}</span>
          <span className="health-stats">
            {responseTime(s.elapsed_ms)}
            <time title={serviceClock(s.checked_at,clock,true)}>{s.refreshing ? tr("확인 중") : serviceWhen(s.checked_at,clock)}</time>
          </span>
          <ChevronRight/>
        </button>;
      })}
    </div>
    {children}
  </section>;
}

const schema = z.object({
  interval:z.number(),
  samples:z.array(z.object({at:z.number(),state:z.enum(["up","down"]),code:z.number().nullish(),ms:z.number().nullish()})),
});

function CheckHistory({service,today}:{service:Service; today:TodayState}) {
  const {clock,owner} = today;
  const id = service.link.id;
  const history = useQuery({
    queryKey:["reading",owner,"monitoring","history",id,service.checked_at],
    queryFn:({signal})=>request("bookmark-status/"+encodeURIComponent(id)+"/history",schema,{signal}),
    retry:false, gcTime:0, refetchOnWindowFocus:false,
  });
  const [at,setAt] = useState<number>();
  const data = history.data;
  if (!data) return <div className="health-history" role="status">
    {history.isError ? <button className="secondary-button" onClick={()=>history.refetch()}>{tr("검사 기록 다시 불러오기")}</button> : tr("조회 중")}
  </div>;
  const {samples} = data;
  if (!samples.length) return <div className="health-history">{tr("아직 검사 기록이 없습니다.")}</div>;
  const selected = samples.find(s=>s.at===at) ?? samples[samples.length-1];
  const position = samples.indexOf(selected);
  const describe = (s:typeof selected) => [serviceClock(s.at,clock,true),tr(s.state==="up" ? "성공" : "실패"),responseTime(s.ms),s.code && "HTTP "+s.code].filter(Boolean).join(" · ");
  return <div className="health-history">
    <div className="health-history-title"><strong>{tr("최근 검사")}</strong>
      <span>{tr("성공")} {samples.filter(s=>s.state==="up").length} / {samples.length}</span>
    </div>
    <div className="health-plot" role="group" aria-label={tr("검사 기록")}>
      {samples.map((s,i)=><button type="button" key={s.at} data-health={s.state}
        tabIndex={s===selected ? 0 : -1} aria-pressed={s===selected} aria-label={describe(s)}
        onPointerEnter={e=>{if(e.pointerType==="mouse") setAt(s.at);}}
        onClick={()=>setAt(s.at)} onFocus={()=>setAt(s.at)}
        onKeyDown={e=>{
          const index = {ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:samples.length-1}[e.key];
          if (index===undefined) return;
          e.preventDefault(); e.stopPropagation();
          const buttons = e.currentTarget.parentElement!.querySelectorAll("button");
          buttons[Math.max(0,Math.min(index,samples.length-1))].focus();
        }}/>)}
    </div>
    <div className="health-inspect">
      <button aria-label={tr("이전 검사")} disabled={!position} onClick={()=>setAt(samples[position-1].at)}><ChevronLeft size={16}/></button>
      <div className="health-observation" aria-live="polite">
        <time>{serviceClock(selected.at,clock,true)}</time>
        <span>{[tr(selected.state==="up" ? "성공" : "실패"),responseTime(selected.ms),selected.code && "HTTP "+selected.code].filter(Boolean).join(" · ")}</span>
      </div>
      <button aria-label={tr("다음 검사")} disabled={position===samples.length-1} onClick={()=>setAt(samples[position+1].at)}><ChevronRight size={16}/></button>
    </div>
    <div className="health-period">{tr("검사 간격")} {data.interval%60 ? data.interval+tr("초") : data.interval/60+tr("분")} · {String(clock.timezone || "Asia/Seoul")}</div>
  </div>;
}

export function ServiceDetail({service,today,onLocate}:{service:Service;today:TodayState;onLocate:(id:string)=>void}) {
  const {link,location} = service;
  const state = serviceState(service);
  const taskName = (link.name+" "+tr("연결 확인하기")).slice(0,160);
  const names = [link.name+" 연결 확인하기",link.name+" Check connection"].map(name=>name.slice(0,160));
  const task = today.tasks.find(t=>!t.done && names.includes(t.name));
  const latest = serviceClock(service.checked_at,today.clock,true);
  const latency = responseTime(service.elapsed_ms);
  return <div className="health-detail" data-health={state}>
    <div className="health-heading"><h3>{link.name}</h3><span className="health-badge">{tr(healthLabels[state])}</span></div>
    <button className="health-locate" title={tr("북마크 위치 보기")} aria-label={tr("북마크 위치 보기")}
      onClick={()=>{today.setModal(undefined);onLocate(link.id);}}><LocateFixed size={15}/>{location}</button>
    {latest && <p className="health-last"><span>{tr("최근 확인")} {latest}</span>
      {latency && <span>{latency}{state==="slow" && service.median_ms!=null && " · "+tr("평소")+" "+responseTime(service.median_ms)}</span>}
    </p>}
    {(service.detail || service.http_status) && <p>{[service.detail && tr(service.detail),
      service.http_status && !service.detail?.includes("HTTP") && "HTTP "+service.http_status].filter(Boolean).join(" · ")}</p>}
    <CheckHistory service={service} today={today}/>
    <div className="inline-actions">
      <a className="secondary-button" href={link.url} rel="noopener noreferrer" target="_blank" onClick={e=>recordBookmarkVisit(link.id,e)}>
        {tr("서비스 열기")} <ExternalLink size={14}/>
      </a>
      <button className="primary-button" disabled={today.pending} onClick={()=>{
        if(!task) return today.add(taskName);
        today.open("tasks");
        today.setTaskOptions(old=>({...old,query:task.name}));
      }}>{tr(task ? "할 일에서 보기" : "점검할 일에 추가")}</button>
    </div>
  </div>;
}
