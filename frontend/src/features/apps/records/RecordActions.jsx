import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDownWideNarrow, ArrowLeft, Check, Copy, Download, ListChecks, Pin, PinOff, Search, X } from "lucide-react";
import { Dialog } from "../../../shared/core/forms";
import { usePicker, usePickerPanel } from "../../../shared/hooks/usePicker";
import { tr } from "../../../shared/lib/locale";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import { downloadText } from "../../bookmarks/collections";
import { appFile, MAX_FILE_BYTES } from "./importRecords";
import { recordHint, searchableRecord, toggleRange } from "./records";
import "./record-actions.css";

export function RecordOrder({picker,options,save,field,only,filter,hasPins}) {
  const panel=usePickerPanel(picker,picker.button,280);
  const choices=[
    ["",tr("앱 기본 순서")],
    ["title",tr("제목 오름차순")],
    ["title-desc",tr("제목 내림차순")],
    ...(field ? [["date",tr(field.label)+" · "+tr("빠른 순")],["date-desc",tr(field.label)+" · "+tr("늦은 순")]] : []),
  ];
  const active=choices.some(([id])=>id===options.order) ? options.order : "";
  useLayoutEffect(()=>{
    panel.current.querySelector("[aria-pressed=true]")?.focus({preventScroll:true});
  },[panel]);
  function order(id) {
    const next={...options,order:id};
    if(!id)delete next.order;
    save(next);
    picker.close(true);
  }
  function keys(e){
    if(e.key==="Escape"){e.preventDefault();e.stopPropagation();picker.close(true);return;}
    if(e.altKey||e.metaKey||e.ctrlKey)return;
    const buttons=[...e.currentTarget.querySelectorAll("button:enabled")];
    const i=buttons.indexOf(e.target);
    const index={ArrowUp:i-1,ArrowDown:i+1,Home:0,End:buttons.length-1}[e.key];
    if(!Number.isInteger(index))return;
    e.preventDefault();e.stopPropagation();
    buttons[(index+buttons.length)%buttons.length].focus();
  }
  return createPortal(<div popover="manual" role="dialog" aria-label={tr("목록 정렬과 고정")}
    id={picker.id} ref={panel} className="record-order" onKeyDown={keys}>
    {choices.map(([id,label])=><button type="button" key={id} aria-pressed={id===active} onClick={()=>order(id)}>
      {label}{id===active && <Check size={15}/>}
    </button>)}
    <div>
      <button type="button" aria-pressed={!!options.pinsFirst} onClick={()=>{
        const next={...options,pinsFirst:true};
        if(options.pinsFirst)delete next.pinsFirst;
        save(next);
      }}>{tr("고정한 기록 먼저")}{options.pinsFirst && <Check size={15}/>}</button>
      <button type="button" aria-pressed={only} disabled={!hasPins&&!only}
        onClick={()=>{filter(!only);picker.close(true);}}>
        {tr("고정만 보기")}{only && <Check size={15}/>}
      </button>
    </div>
  </div>,picker.button.current.closest("dialog") || document.body);
}

export function ListActions({app,items,options,save,field,only,filter,hasPins,pinMany}) {
  const order=usePicker();
  const [selecting,open]=useState(false);
  const highlighted=!!(options.order?.startsWith("title") || (field && options.order) || options.pinsFirst || only);
  return <>
    <button type="button" ref={order.button} aria-label={tr("목록 정렬과 고정")} title={tr("목록 정렬과 고정")}
      aria-expanded={order.open} aria-haspopup="dialog" aria-controls={order.open?order.id:undefined}
      data-ordered={highlighted} onClick={()=>order.setOpen(!order.open)}><ArrowDownWideNarrow/></button>
    {order.open && <RecordOrder picker={order} {...{options,save,field,only,filter,hasPins}}/>}
    <button type="button" aria-label={tr("여러 기록 선택")} title={tr("여러 기록 선택")} disabled={!items.length}
      aria-haspopup="dialog" onClick={()=>open(true)}><ListChecks/></button>
    {selecting && <RecordSelection app={app} items={items} pins={options.pins} pinMany={pinMany} close={()=>open(false)}/>}
  </>;
}

function RecordSelection({app,items,pins,pinMany,close}) {
  // Freeze the reviewed data and order. Background sync must not silently
  // replace the contents between selecting rows and downloading the file.
  const [snapshot]=useState(()=>items.slice());
  const [query,search]=useState("");
  const [reviewing,review]=useState(false);
  const [selected,select]=useState(new Set());
  const [message,notify]=useState("");
  const [failed,error]=useState(false);
  const dialog=useRef(null);
  const searchField=useRef(null);
  const back=useRef(null);
  const list=useRef(null);
  const anchor=useRef("");
  const top=useRef(0);
  const match=textMatcher(query);
  const chosen=snapshot.filter(r=>selected.has(r.id));
  const visible=reviewing ? chosen : query.trim() ? snapshot.filter(r=>match(searchableRecord(r))) : snapshot;
  const all=visible.length>0 && visible.every(r=>selected.has(r.id));
  const allPinned=chosen.length>0 && chosen.every(r=>pins.includes(r.id));
  useLayoutEffect(()=>{
    const root=dialog.current;
    root.showModal();
    return ()=>root.close();
  },[]);
  useLayoutEffect(()=>{
    (reviewing?back:searchField).current?.focus({preventScroll:true});
    list.current.scrollTop=reviewing?0:top.current;
    anchor.current="";
  },[reviewing]);
  function change(next) {
    notify("");
    select(next);
    if(!next.size)review(false);
  }
  function mark(row,e) {
    const group=e.nativeEvent.shiftKey?anchor.current:"";
    change(toggleRange(selected,visible,group,row.id,e.target.checked));
    anchor.current=row.id;
  }
  function bulk() {
    const next=new Set(selected);
    for(const row of visible) {
      if(all)next.delete(row.id);
      else next.add(row.id);
    }
    change(next);
    anchor.current="";
  }
  function move(e) {
    if(e.nativeEvent.isComposing||e.keyCode===229||e.ctrlKey||e.altKey||e.metaKey)return;
    if(e.target===searchField.current && e.key==="Escape" && query) {
      e.preventDefault();e.stopPropagation();setQuery("");return;
    }
    if(!["ArrowDown","ArrowUp","Home","End"].includes(e.key))return;
    if(e.target===searchField.current && e.key!=="ArrowDown")return;
    const boxes=[...list.current.querySelectorAll("input")];
    if(!boxes.length)return;
    e.preventDefault();e.stopPropagation();
    const i=boxes.indexOf(e.target);
    const next={ArrowDown:i+1,ArrowUp:i-1,Home:0,End:boxes.length-1}[e.key];
    if(next<0)(reviewing?back:searchField).current?.focus();
    else boxes[Math.min(next,boxes.length-1)].focus();
  }
  function setQuery(value) {
    search(value);
    list.current.scrollTop=0;
    anchor.current="";
  }
  function report(text,bad=false){notify(tr(text));error(bad);}
  async function copy() {
    try {
      await navigator.clipboard.writeText(chosen.map(r=>r.title).join("\n"));
      report("제목을 복사했습니다.");
    } catch { report("클립보드 권한을 확인하세요.",true); }
  }
  function download(){
    const text=appFile(app.id,chosen);
    if(new Blob([text]).size>MAX_FILE_BYTES)return report("4 MiB를 초과합니다. 기록을 나누어 선택하세요.",true);
    downloadText(text,"application/json","dock-"+app.id+"-selection.json");
    report("선택한 기록을 파일로 내보냈습니다.");
  }
  return createPortal(<Dialog ref={dialog} blocked={false} className="editor-dialog record-select"
    aria-label={tr("여러 기록 선택")} onCancel={e=>{
      if(reviewing){e.preventDefault();review(false);notify("");}
      else close();
    }}>
    <header className="card-heading">
      <div><small>{tr(app.name)}</small><h2>{tr(reviewing?"선택한 앱 기록":"여러 기록 선택")}</h2></div>
      <button type="button" aria-label={tr("닫기")} onClick={close}><X size={16}/></button>
    </header>
    {reviewing ? <div className="rs-controls">
      <button type="button" ref={back} onClick={()=>{review(false);notify("");}}><ArrowLeft/>{tr("목록으로")}</button>
      <strong aria-live="polite">{tr("선택")} {selected.size} / {snapshot.length}</strong>
    </div> : <>
      <label className="rs-find"><Search size={16}/>
        <input type="search" aria-label={tr("목록에서 찾기")} ref={searchField} value={query} maxLength={180}
          placeholder={tr("제목·내용·초성 검색")} onKeyDown={move} onChange={e=>setQuery(e.target.value)}/>
      </label>
      <div className="rs-controls">
        <span role="status">{tr("결과")} {visible.length} / {snapshot.length}</span>
        <button type="button" disabled={!visible.length} onClick={bulk}>{tr(all?"결과 해제":"결과 선택")}</button>
      </div>
    </>}
    <div ref={list} className="rs-list" onKeyDown={move}>
      {visible.map(row=>{
        const hint=recordHint(row);
        return <label key={row.id}>
          <input type="checkbox" checked={selected.has(row.id)} onChange={e=>mark(row,e)}
            aria-label={row.title} aria-description={hint || undefined}/>
          <span><strong>{row.title}</strong>{hint && <small>{hint}</small>}</span>
          {pins.includes(row.id)&&<Pin size={14} aria-label={tr("고정")}/>}
        </label>;
      })}
      {!visible.length && <p>{tr("검색 결과가 없습니다.")} <button type="button" onClick={()=>{setQuery("");searchField.current.focus();}}>{tr("모두 보기")}</button></p>}
    </div>
    {reviewing && <small className="rs-tip">{tr("JSON에는 선택한 기록의 모든 필드가 암호화 없이 저장됩니다.")}</small>}
    {message && <small role={failed?"alert":"status"}>{message}</small>}
    <footer>
      {reviewing ? <>
        <button type="button" onClick={()=>{pinMany([...selected],!allPinned);notify("");}}>
          {allPinned?<PinOff/>:<Pin/>}{tr(allPinned?"고정 해제":"고정")}
        </button>
        <button type="button" onClick={copy}><Copy/>{tr("제목 복사")}</button>
        <button type="button" className="rs-primary" onClick={download}><Download/>{tr("JSON 저장")}</button>
      </> : <>
        <button type="button" disabled={!selected.size} onClick={()=>change(new Set())}>{tr("선택 초기화")}</button>
        <button type="button" className="rs-primary" disabled={!selected.size}
          onClick={()=>{top.current=list.current.scrollTop;review(true);}}>
          {tr("선택 확인")} · {selected.size}
        </button>
      </>}
    </footer>
  </Dialog>,document.body);
}
