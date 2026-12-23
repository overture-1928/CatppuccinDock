import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { ArrowLeft, ChevronRight, SearchX } from "lucide-react";
import { tr } from "../../shared/lib/locale";
import { quickSettings } from "./quickSettings";
import { PageSelector } from "../../shared/core/PageSelector";
import { connectionLabels, useConnections } from "./useConnections";
import type { Section } from "./sections";
import "./results.css";

const labels = {all:"전체", settings:"설정 기능", service:"서비스 연동", connection:"저장한 연결"};
type Filter = keyof typeof labels;
type Row = ReturnType<typeof quickSettings>[number];
type ReturnPoint = {query:string; filter:Filter; page:number; key:string; from:string};
type Input = RefObject<HTMLInputElement | null>;
const size=10;

export function useSettingsSearch(owner:string, sections:Section[], input:Input, open:(row:Row)=>void) {
  const [query,change]=useState("");
  const [filter,setFilter]=useState<Filter>("all");
  const [page,changePage]=useState(0);
  const [returnTo,remember]=useState<ReturnPoint>();
  const list=useRef<HTMLElement>(null);
  const focus=useRef<number | null>(null);
  const servers=useConnections(owner, !!query.trim());
  const matches=useMemo(()=>query.trim()?quickSettings(sections,servers.data??[],query):[],[sections,servers.data,query]);
  const rows=filter==="all"?matches:matches.filter(row=>row.kind===filter);
  const current=Math.min(page,Math.max(0,Math.ceil(rows.length/size)-1));
  const start=current*size;
  const visible=rows.slice(start,start+size);
  useLayoutEffect(()=>{
    if(focus.current===null || !list.current) return;
    const button=list.current.querySelectorAll<HTMLButtonElement>(".settings-search-result")[focus.current];
    focus.current=null;
    if (button) {
      button.focus({preventScroll:true});
      button.scrollIntoView({block:"nearest"});
    } else input.current?.focus();
  });
  function edit(value:string) {
    change(value);
    changePage(0);
    setFilter("all");
    remember(undefined);
  }
  function select(row:Row) {
    remember({query,filter,page:current,key:row.key,from:location.href});
    change("");
    open(row);
  }
  function restore(){
    if(!returnTo)return;
    const {query,filter,page,key}=returnTo;
    const found=quickSettings(sections,servers.data??[],query)
      .filter(row=>filter==="all"||row.kind===filter).findIndex(row=>row.key===key);
    change(query);
    setFilter(filter);
    changePage(found<0?page:Math.floor(found/size));
    focus.current=found<0?0:found%size;
    remember(undefined);
  }
  function move(index:number) {
    if (index<0 || index>=rows.length) {
      input.current?.focus();
      return;
    }
    const next=Math.floor(index/size);
    if(next===current)list.current?.querySelectorAll<HTMLButtonElement>(".settings-search-result")[index-start]?.focus();
    else {
      focus.current=index%size;
      changePage(next);
    }
  }
  function keys(event:KeyboardEvent,index=-1){
    if(event.nativeEvent.isComposing || event.keyCode===229 || event.altKey || event.ctrlKey || event.metaKey) return;
    const {key}=event;
    if (key==="Escape") { edit("");input.current?.focus(); }
    else if(index===-1 && key==="Enter" && visible[0])select(visible[0]);
    else if(rows.length && (key==="ArrowDown" || key==="ArrowUp")){
      const step=key==="ArrowDown"?1:-1;
      move(index===-1 ? (step>0 ? start : rows.length-1) : start+index+step);
    } else if(rows.length && (key==="PageDown" || key==="PageUp")){
      move(Math.min(rows.length-1,Math.max(0,start+Math.max(0,index)+(key==="PageUp"?-size:size))));
    } else if(index>=0 && (key==="Home" || key==="End"))move(key==="Home"?0:rows.length-1);
    else return;
    event.preventDefault();
  }

  const result=<section ref={list} className="settings-search-results" aria-label={tr("설정 검색 결과")}>
    <div className="settings-result-toolbar">
      <div role="group" aria-label={tr("결과 유형")}>
        {(Object.keys(labels) as Filter[]).map(key=>{
          const count=key==="all"?matches.length:matches.filter(row=>row.kind===key).length;
          if(!count && key!==filter && key!=="all")return null;
          return <button type="button" key={key} aria-pressed={key===filter} aria-label={tr(labels[key])}
            onClick={()=>{setFilter(key);changePage(0);}}>{tr(labels[key])}<small>{count}</small></button>;
        })}
      </div>
      <span role="status">{rows.length>0 ? (start+1)+"–"+(start+visible.length)+" / "+rows.length : tr(servers.isFetching?"검색 중…":"결과 없음")}</span>
    </div>
    {servers.isError && <div className="launch-warning" role="alert">{tr("저장한 연결을 불러오지 못했습니다.")}
      <button type="button" onClick={()=>void servers.refetch()}>{tr("다시 시도")}</button></div>}
    <div className="settings-hit-list">
      {visible.map((row,i)=>{
        const state=row.state as keyof typeof connectionLabels | undefined;
        const label=state?tr("연결 설정 열기"):row.kind==="service"?tr("서비스 연동"):row.hint;
        return <button type="button" key={row.key} className="settings-search-result" onClick={()=>select(row)}
          onKeyDown={event=>keys(event,i)} title={row.description}>
          <span className="hit-icon"><row.icon size={17}/></span>
          <span className="hit-label">
            <strong>{row.name}</strong>
            <small>{label}{(state || row.kind==="service") && " · "+row.hint}</small>
            {row.description && row.description!==tr("설정을 엽니다.") && <span>{row.description}</span>}
          </span>
          {state && <small className="hit-state" data-state={state}>{tr(connectionLabels[state])}</small>}
          <ChevronRight size={16}/>
        </button>;
      })}
    </div>
    {!rows.length && !servers.isFetching && <div className="settings-hit-empty">
      <SearchX size={23}/>{tr("일치하는 기능이 없습니다. 다른 이름이나 관련 키워드로 검색해 보세요.")}
      <button type="button" className="secondary-button" onClick={()=>{
        if(filter==="all"){edit("");input.current?.focus();}
        else {setFilter("all");changePage(0);}
      }}><ArrowLeft size={14}/>{tr(filter==="all"?"검색어 지우기":"전체에서 찾기")}</button>
    </div>}
    <PageSelector context="검색 결과" name={tr("설정 검색 결과 페이지")}
      page={current} total={Math.ceil(rows.length/size)} jump={page=>move(page*size)}
      preview={p=>({start:p*size,count:rows.length,labels:rows.slice(p*size,p*size+size).map(row=>row.name)})}/>
  </section>;
  return { query, edit, keys, result, returnTo, restore };
}
