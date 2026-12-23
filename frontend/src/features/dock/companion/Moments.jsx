import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Clock3, Crosshair, Pencil, Trash2, Undo2, X } from "lucide-react";
import { tr } from "../../../shared/lib/locale";
import { stored } from "../../../shared/core/storage";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import { lyrics } from "../panels/logic";
import { uid } from "../../apps/kit";
import { useCompanion } from "./context";
import { useCenter } from "../center/useHub";

const stamp=n=>Math.floor(n/60)+":"+String(Math.floor(n%60)).padStart(2,"0");
const seconds=n=>Number.isFinite(n)?Math.max(0,Math.min(604800,Math.floor(n))):0;

function Lyrics({owner,track,now,jump}) {
  const lines=useMemo(()=>lyrics(stored("dock:lrc:"+owner+":"+track.id)||""),[owner,track.id]);
  const [follow,lock]=useState(true);
  const [query,search]=useState("");
  const list=useRef(null);
  const current=lines.findLastIndex(line=>line.time<=now);
  const filtered=useMemo(()=>{
    const match=textMatcher(query);
    return lines.map((line,i)=>({...line,i})).filter(line=>match(line.text));
  },[lines,query]);
  useLayoutEffect(()=>{
    if(!follow||!list.current)return;
    const el=list.current;
    const line=el.querySelector("[aria-current=true]");
    if(line)el.scrollTop=line.offsetTop-(el.clientHeight-line.clientHeight)/2;
    else el.scrollTop=0;
  },[follow,current,query]);
  if(!lines.length)return <small>{tr("음악 보관함과 가사에서 이 곡의 LRC 가사를 추가하세요.")}</small>;
  return <div className="qf-text">
    <div className="qf-tools">
      <input type="search" placeholder={tr("가사 검색")} aria-label={tr("가사 검색")} value={query}
        onChange={e=>{search(e.target.value);lock(!e.target.value);list.current.scrollTop=0;}}/>
      <button type="button" aria-pressed={follow} onClick={()=>{search("");lock(!follow);}}>
        <Crosshair size={14}/>{tr("현재 줄 따라가기")}</button>
    </div>
    <div className="qf-lines" ref={list} onWheel={()=>lock(false)} onTouchMove={()=>lock(false)}
      onKeyDown={e=>{if(["Tab","PageUp","PageDown","Home","End"].includes(e.key))lock(false);}}>
      {filtered.map(({time,text,i})=><button type="button" key={i} aria-current={i===current}
        onClick={()=>{jump(time);lock(true);search("");}}>
        <small>{stamp(time)}</small><span>{text}</span></button>)}
      {!filtered.length&&<small>{tr("검색 결과가 없습니다.")}</small>}
    </div>
  </div>;
}

export function Moments({track,controls,jump,lyric,drafts}) {
  const h=useCenter(), c=useCompanion();
  const key=track.file ? ("file-"+track.file.size+"-"+track.file.lastModified) : track.id;
  const read=()=>seconds(controls.current?.position?.());
  const [now,tick]=useState(read);
  const [draft,set]=useState(()=>drafts.current.get(key));
  const [query,search]=useState("");
  const [removed,remember]=useState(null);
  const [pending,wait]=useState(false);
  const [error,warn]=useState("");
  const field=useRef(null);
  useEffect(()=>{
    const timer=setInterval(()=>tick(read()),350);
    return ()=>clearInterval(timer);
  },[controls]);
  if(lyric)return <Lyrics owner={h.owner} track={track} now={now} jump={jump}/>;
  const marks=c.data?.marks||[];
  const own=marks.filter(m=>m.track===key).sort((a,b)=>a.at-b.at);
  const match=textMatcher(query);
  const visible=own.filter(m=>match(m.text+" "+stamp(m.at)));
  const at=draft?.at??now;
  const length=seconds(controls.current?.length?.())||604800;
  const full=marks.length>=1000;
  const busy=pending||!c.data||h.busy;
  function change(next) {
    warn("");
    if(next&&!next.id)next={...next,id:next.base?.id||uid()};
    if(next)drafts.current.set(key,next);
    else drafts.current.delete(key);
    set(next);
  }
  async function persist(next) {
    if(busy)return false;
    warn("");wait(true);
    try {
      if(await c.save({marks:next}))return true;
      warn(tr("메모를 저장하지 못했습니다. 다시 시도하세요."));
      return false;
    }finally{wait(false);}
  }
  async function submit(e) {
    e.preventDefault();
    const text=draft?.text.trim();
    if(!text||busy)return;
    const previous=draft.base;
    if(previous&&!own.some(m=>m.id===previous.id&&m.text===previous.text&&m.at===previous.at)){
      warn(tr("메모가 변경되었습니다. 다시 열어 확인하세요."));
      return;
    }
    if(full&&!previous)return;
    const item={id:draft.id,track:key,at,text};
    if(await persist(previous?marks.map(m=>m.id===previous.id?item:m):[...marks,item])){
      if(drafts.current.get(key)===draft)change(null);
      search("");field.current?.focus();
    }
  }
  const adjust=position=>change({...draft,text:draft?.text||"",at:Math.min(length,Math.max(0,position))});
  return <div className="qf-text">
    <form onSubmit={submit}>
      <input ref={field} maxLength={180} placeholder={tr("이 지점에 메모")} aria-label={tr("재생 시점 메모")}
        disabled={pending} value={draft?.text||""} onChange={e=>{
          const text=e.target.value;
          change(text||draft?.base?{...draft,text,at:draft?.at??read()}:null);
        }}/>
      <button disabled={!draft?.text.trim()||busy||(!draft.base&&full)}>
        {stamp(at)} {tr(draft?.base?"수정":"저장")}</button>
    </form>
    {draft&&<div className="qf-adjust">
      <button type="button" disabled={pending||!at} onClick={()=>adjust(at-5)}>−5{tr("초")}</button>
      <button type="button" disabled={pending||at>=length} onClick={()=>adjust(at+5)}>+5{tr("초")}</button>
      <button type="button" disabled={pending} onClick={()=>adjust(read())}><Clock3 size={13}/>{tr("현재 시점")}</button>
      <button type="button" aria-label={tr("메모 작성 취소")} disabled={pending} onClick={()=>change(null)}><X size={13}/></button>
    </div>}
    {full&&!draft?.base&&<small>{tr("시점 메모는 최대 1,000개입니다.")}</small>}
    {error&&<small role="alert">{error}</small>}
    {removed&&<div className="qf-adjust" role="status">
      <small>{tr("메모를 삭제했습니다.")}</small>
      <button disabled={busy||full||marks.some(m=>m.id===removed.id)} onClick={async()=>{
        if(await persist([...marks,removed]))remember(null);
      }}><Undo2 size={13}/>{tr("되돌리기")}</button>
    </div>}
    {(own.length>4||query)&&<input type="search" value={query} aria-label={tr("시점 메모 검색")} placeholder={tr("시점 메모 검색")} onChange={e=>search(e.target.value)}/>}
    <div className="qf-notes">
      {visible.map(m=><div key={m.id} className="qf-line">
        <button className="qf-note" title={m.text} onClick={()=>jump(m.at)}>{stamp(m.at)} · {m.text}</button>
        <button aria-label={m.text+" "+tr("메모 수정")} disabled={busy||!!draft} onClick={()=>{
          change({text:m.text,at:m.at,base:m});field.current?.focus();
        }}><Pencil size={13}/></button>
        <button aria-label={m.text+" "+tr("메모 삭제")} disabled={busy||draft?.base?.id===m.id} onClick={async()=>{
          if(await persist(marks.filter(a=>a.id!==m.id)))remember(m);
        }}><Trash2 size={13}/></button>
      </div>)}
      {!visible.length&&<small>{tr(query?"검색 결과가 없습니다.":"입력을 시작하면 그 시점이 고정됩니다.")}</small>}
    </div>
  </div>;
}
