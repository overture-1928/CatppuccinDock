import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUpAZ, Check, RotateCw, Search, SearchX, X } from "lucide-react";
import { PageSelector } from "../../../shared/core/PageSelector";
import { language, region, tr } from "../../../shared/lib/locale";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import { selectionDiff } from "./sharing";
import "./directory-list.css";

export const countLabel = (ko, en) => language()==="en" ? en : ko;
export const userTitle = u => u.username;
export const rowTitle = row => row.name;
export const userStatus = user => [user.role==="admin" && tr("관리자"), !user.active && tr("비활성")].filter(Boolean).join(" · ");

export function FindField({label, value, change, placeholder, disabled}) {
  const input=useRef(null);
  const clear=()=>{change(""); input.current.focus();};
  return <div className="roster-search">
    <Search size={16} aria-hidden/>
    <input ref={input} type="search" aria-label={tr(label)} value={value} disabled={disabled}
      placeholder={tr(placeholder||label)} maxLength={120} autoComplete="off"
      onChange={event=>change(event.target.value)}
      onKeyDown={event=>{
        if(event.nativeEvent.isComposing || event.keyCode===229)return;
        if(event.key==="Enter")event.preventDefault();
        if(event.key==="Escape" && value){
          event.preventDefault();
          event.stopPropagation();
          clear();
        }
      }}/>
    {value && <button type="button" aria-label={tr("검색어 지우기")} onClick={clear} disabled={disabled}><X size={15}/></button>}
  </div>;
}

export function Reload({busy, onClick}) {
  return <button type="button" className="icon-button" title={tr("새로고침")}
    aria-label={tr("새로고침")} disabled={busy} onClick={onClick}><RotateCw size={15}/></button>;
}

export function Directory({rows, label, placeholder, filterLabel, filters, name=rowTitle, context=name,
  actions, empty, disabled, children}) {
  const [query,search]=useState("");
  const [scope,choose]=useState("");
  const [sorted,sort]=useState(false);
  const [page,jump]=useState(0);
  const top=useRef(null);
  const selected=filters.find(option=>option[0]===scope) ?? filters[0];
  const matches=textMatcher(query);
  const all=rows.filter(row=>!query.trim() || matches(context(row)));
  const results=selected[2] ? all.filter(selected[2]) : all;
  if(sorted) {
    const collator = new Intl.Collator(region(), {numeric:true, sensitivity:"base"});
    results.sort((a,b)=>collator.compare(name(a), name(b)));
  }
  const reset=()=>{search("");choose("");jump(0);top.current.querySelector("input")?.focus();};
  const heading=tr(sorted?"기본 순서로":"이름순");
  return <div className="roster" ref={top}>
    <div className="roster-tools">
      <FindField label={label} value={query} placeholder={placeholder} disabled={disabled} change={v=>{search(v);jump(0);}}/>
      <ThemeSelect label={tr(filterLabel)} disabled={disabled} value={selected[0]} onValueChange={key=>{choose(key);jump(0);}}
        options={filters.map(([value,title,test])=>({value,label:tr(title)+" · "+(test?all.filter(test):all).length}))}/>
      <button type="button" className="icon-button" aria-label={heading} title={heading} aria-pressed={sorted}
        onClick={()=>{sort(!sorted);jump(0);}}><ArrowUpAZ size={17}/></button>
    </div>
    <PagedRows results={results} label={label} name={name} actions={actions} page={page} jump={jump} top={top}
      empty={<div className="roster-empty">
        <SearchX size={19} aria-hidden/>
        {!rows.length ? empty : <>{tr("조건에 맞는 항목이 없습니다.")}
          <button type="button" className="secondary-button" onClick={reset}>{tr("필터 초기화")}</button></>}
      </div>}>
      {children}
    </PagedRows>
  </div>;
}

export function PagedRows({results, label, name=rowTitle, actions, page, jump, top, children, empty}) {
  const size=10;
  const pages=Math.ceil(results.length/size);
  const current=Math.max(0,Math.min(page,pages-1));
  const part=n=>results.slice(n*size,(n+1)*size);
  const pager=bottom=><PageSelector name={tr(label)+" · "+tr(bottom?"목록 하단":"목록 상단")} page={current} total={pages}
    jump={n=>{
      jump(n);
      if(bottom)requestAnimationFrame(()=>{
        const start=top.current;
        start?.scrollIntoView({block:"start"});
        start?.querySelector(".roster-meta .page-jump")?.focus({preventScroll:true});
      });
    }} preview={n=>({start:n*size,count:results.length,labels:part(n).map(name)})}/>;
  return <>
    <div className="roster-meta">
      <span role="status">{results.length ? current*size+1+"–"+Math.min((current+1)*size,results.length) : "0"} / {results.length}</span>
      {pager(false)}
    </div>
    {actions?.(results,false)}
    {results.length ? <div className="roster-list">{part(current).map(row=>children(row))}</div> :
      empty}
    {pages>1 && <div className="roster-bottom">{actions?.(results,true)}{pager(true)}</div>}
  </>;
}

export function SelectionDiff({before, after}) {
  const {added,removed}=selectionDiff(before,after);
  return added.length || removed.length ? <span className="roster-diff">
    {added.length>0 && <span data-gain>+{added.length}</span>}
    {removed.length>0 && <span>−{removed.length}</span>}
  </span> : null;
}

export function MemberPicker({rows, name, hint, value, change, limit, label, disabled, empty}) {
  const [query,search]=useState("");
  const [only,showSelected]=useState(false);
  const [size,extend]=useState(30);
  const list=useRef(null);
  const toggle=useRef(null);
  const nextFocus=useRef(null);
  useLayoutEffect(()=>{
    if(nextFocus.current===null)return;
    const boxes=list.current.querySelectorAll("input");
    const control=boxes[Math.min(nextFocus.current,boxes.length-1)] ?? toggle.current;
    control.focus();
    nextFocus.current=null;
  });
  const picked=new Set(value);
  const match=textMatcher(query);
  const filtered=rows.filter(row=>match(name(row)));
  const visible=only ? filtered.filter(row=>picked.has(row.id)) : filtered;
  const hidden=picked.size-filtered.filter(row=>picked.has(row.id)).length;
  function reset(){extend(30);list.current.scrollTop=0;}
  return <div className="member-picker">
    <FindField value={query} change={v=>{search(v);reset();}} label={label} disabled={disabled}/>
    <div className="member-filter">
      <span role="status">{countLabel("결과 "+visible.length,visible.length+" results")}
        {hidden>0 && countLabel(" · 숨은 선택 "+hidden," · "+hidden+" hidden picks")}</span>
      <button type="button" ref={toggle} disabled={disabled} aria-pressed={only}
        onClick={()=>{showSelected(!only);reset();}}>{only && <Check size={13}/>}{tr("선택만 보기")} · {picked.size}</button>
    </div>
    <div className="member-list" ref={list}>
      {visible.slice(0,size).map((row,index)=>{
        const checked=picked.has(row.id);
        const extra=hint(row);
        return <label key={row.id} className="member-row" data-chosen={checked}>
          <input type="checkbox" checked={checked} aria-label={name(row)}
            disabled={disabled || (!checked && picked.size>=limit)}
            onChange={()=>{
              if(only && checked)nextFocus.current=index;
              change(checked ? value.filter(id=>id!==row.id) : [...value,row.id]);
            }}/>
          <span>{name(row)}</span>{extra && <small>{extra}</small>}
        </label>;
      })}
      {visible.length>size && <button type="button" className="secondary-button" onClick={()=>{nextFocus.current=size;extend(size+30);}}>{tr("더 보기")}</button>}
      {!visible.length && <p className="settings-description">{!rows.length ? empty :
        only && !value.length ? tr("선택한 항목이 없습니다.") : tr("조건에 맞는 항목이 없습니다.")}</p>}
    </div>
    {picked.size>=limit && <small role="status">{countLabel("최대 "+limit+"개까지 선택할 수 있습니다.","Select up to "+limit+" items.")}</small>}
  </div>;
}
