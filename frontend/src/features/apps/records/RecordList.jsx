import {useEffect, useId, useLayoutEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {ArrowUp, BookOpen, ChevronDown, LayoutGrid, List, ListFilter, Pin, PinOff, RotateCcw, Search, SearchX, X} from "lucide-react";
import {usePicker, usePickerPanel} from "../../../shared/hooks/usePicker";
import {stored, remember} from "../../../shared/core/storage";
import {tr,region} from "../../../shared/lib/locale";
import {ListActions} from "./RecordActions";
import {readListOptions, recordHint, indexRecords, arrangeRecords, dateField, withPins} from "./records";
import "./records.css";

export function RecordDirectory({picker, items, pins, pin, jump, initial=""}) {
  const panel=usePickerPanel(picker,picker.button,274);
  const input=useRef(null);
  const [query,search]=useState("");
  const [only,limit]=useState(false);
  const [selected,select]=useState(initial);
  const matches=indexRecords(items,pins,query,only);
  const current=matches.find(r=>r.id===selected) || matches[0];
  const index=matches.indexOf(current);
  const id=useId();
  const list=useRef(null);
  useLayoutEffect(()=>{input.current.focus({preventScroll:true});},[]);
  useLayoutEffect(()=>{
    const el=list.current?.children[index];
    if(!el)return;
    const box=el.getBoundingClientRect(), bounds=list.current.getBoundingClientRect();
    if(box.top<bounds.top || box.bottom>bounds.bottom)el.scrollIntoView({block:"nearest"});
  },[index,selected]);
  function move(e){
    e.stopPropagation();
    if(e.nativeEvent.isComposing || e.keyCode===229)return;
    if(e.key==="Escape"){e.preventDefault();picker.close(true);return;}
    if(e.ctrlKey || e.metaKey || e.altKey || !current)return;
    if(e.target===input.current && e.key==="Enter"){
      e.preventDefault();jump(current.id);
    }
    if(e.key==="ArrowUp" || e.key==="ArrowDown"){
      e.preventDefault();
      const step=e.key==="ArrowDown"?1:-1;
      select(matches[(index+step+matches.length)%matches.length].id);
      input.current.focus({preventScroll:true});
    }
  }
  return createPortal(<div role="dialog" aria-label={tr("기록으로 이동")} id={picker.id}
    className="record-directory" ref={panel} popover="manual" onKeyDown={move} onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
    <div className="record-search">
      <Search size={16}/>
      <input type="search" ref={input} placeholder={tr("제목·내용·초성 검색")} aria-label={tr("목록에서 찾기")}
        aria-controls={id} value={query} onChange={e=>{search(e.target.value);select("");}}/>
      {pin && <button type="button" title={tr("고정만 보기")} aria-label={tr("고정만 보기")} aria-pressed={only}
        onClick={()=>{limit(!only);select("");input.current.focus();}}><Pin/></button>}
      <button type="button" aria-label={tr("닫기")} onClick={()=>picker.close(true)}><X/></button>
    </div>
    <div className="record-matches" ref={list} id={id}>
      {matches.map(r=>{
        const active=pins.includes(r.id);
        const hint=recordHint(r);
        return <div key={r.id} data-current={current===r} data-marked={active}>
          <button type="button" className="record-link" title={r.title} aria-current={current===r}
            onFocus={()=>select(r.id)} onClick={()=>jump(r.id)}>
            <strong>{r.title}</strong>{hint && <small>{hint}</small>}
          </button>
          {pin && <button type="button" aria-pressed={active} aria-label={r.title+" "+tr("목록에 고정")}
            title={tr(active?"고정 해제":"목록에 고정")} onClick={()=>{
              pin(r.id);select(r.id);input.current.focus({preventScroll:true});
            }}>{active?<PinOff/>:<Pin/>}</button>}
        </div>;
      })}
      {!current && <div className="record-no-match">
        {tr(only?"조건에 맞는 고정 기록이 없습니다.":"검색 결과가 없습니다.")}
        <button type="button" onClick={()=>{limit(false);search("");select("");input.current.focus();}}>{tr("모두 보기")}</button>
      </div>}
    </div>
    <div className="record-help">
      <span role="status">{current ? (index+1)+" / "+matches.length+" · "+current.title : tr("검색 결과 없음")}</span>
      <kbd>↑ ↓</kbd><kbd>Enter</kbd>
    </div>
  </div>,picker.button.current.closest("dialog") || document.body);
}

export function EmptyRecords({app, empty, initial, reset, scope}) {
  const Icon=initial ? app.icon : reset ? SearchX : BookOpen;
  return <div className="ws-empty record-empty">
    <Icon aria-hidden="true"/>
    <strong>{tr(initial?"아직 기록이 없습니다.":empty || (reset?"조건에 맞는 기록이 없습니다.":"표시할 항목이 없습니다."))}</strong>
    {initial ? <small>{tr(app.description)}</small> : scope && <small>{scope}</small>}
    {!initial && reset && <button type="button" onClick={reset}><RotateCcw/>{tr("필터 초기화")}</button>}
  </div>;
}

function RecordRow({row, hidden, children, compact, open, toggle, marked, selected, journal, back}) {
  const id=useId();
  const hint=recordHint(row);
  const visible=!compact || open;
  // Mount compact records on demand. Keep them mounted once opened to retain local edits.
  const [visited,markVisited]=useState(visible);
  useLayoutEffect(()=>{ if(visible && !visited)markVisited(true); },[visible,visited]);
  return <div className="record-row" hidden={hidden} data-selected={selected} tabIndex={-1} data-row={row.id}
    id={journal?"entry-"+row.id:undefined}
    onKeyDown={e=>{
      if(back && e.key==="Escape" && e.target===e.currentTarget) {
        e.preventDefault(); e.stopPropagation(); back();
      }
    }}>
    {(compact || back) && <div className="record-line">
      {back && visible && <button className="record-back" type="button" onClick={back}><ArrowUp/>{tr("목록으로")}</button>}
      {compact && <button className="record-summary" type="button" onClick={toggle}
        aria-expanded={open} aria-controls={id} title={row.title}
        aria-label={open ? row.title+" "+tr("접기") : undefined}>
        {open ? tr("접기") : <>
          {marked && <Pin/>}
          <span><strong>{row.title}</strong>{hint && <small>{hint}</small>}</span>
        </>}
        <ChevronDown/>
      </button>}
    </div>}
    <div id={id} className="record-detail" hidden={!visible}>{(visited || visible) && children()}</div>
  </div>;
}

export function useRecordOptions(owner,app,rows,notify) {
  const key="dock:record-view:"+JSON.stringify([owner,app.id]);
  const [options,setOptions]=useState(()=>readListOptions(stored(key)));
  useEffect(()=>{
    const sync=e=>{ if((e.key ?? e.detail)===key)setOptions(readListOptions(stored(key))); };
    window.addEventListener("storage",sync);
    window.addEventListener("dock:record-view",sync);
    return ()=>{
      window.removeEventListener("storage",sync);
      window.removeEventListener("dock:record-view",sync);
    };
  },[key]);
  const save=next=>{
    const json=JSON.stringify(next);
    setOptions(next);
    remember(key,json);
    if(stored(key)===json)window.dispatchEvent(new CustomEvent("dock:record-view",{detail:key}));
    else notify(tr("이 화면에서만 표시 설정이 유지됩니다."),true);
  };
  function pinMany(ids,enabled) {
    save(withPins(options,rows,ids,enabled));
  }
  function pin(id) {
    pinMany([id],!options.pins.includes(id));
  }
  return {options,save,pin,pinMany};
}

export function RecordList({items, grid, children, app, owner, rows, notify, last, empty, reset, scope, pinnedFilter}) {
  const {options,save,pin,pinMany}=useRecordOptions(owner,app,rows,notify);
  const internalFilter=useState(false);
  const [pinned,filter]=pinnedFilter ?? internalFilter;
  const [open,expand]=useState(()=>new Set(last?.openRows));
  const [target,point]=useState("");
  const [arrival,arrive]=useState("");
  const origin=useRef([]);
  const list=useRef(null);
  const picker=usePicker();
  const multiple=app.id!=="feeds" && (items.length>1 || rows.length>1);
  const compact=multiple && options.compact;
  const only=multiple && pinned;
  const field=dateField(rows);
  const ordered=multiple ? arrangeRecords(items,options,field,region()) : items;
  const pins=new Set(options.pins);
  const visible=only ? ordered.filter(row=>pins.has(row.id)) : ordered;
  const previous=new Map(visible.map((row,i)=>[row.id,visible[i-1]]));
  function show(id,force=false) {
    const next=new Set(open);
    if(next.has(id)&&!force)next.delete(id);else next.add(id);
    expand(next);
    if(last)last.openRows=next;
  }
  function jump(id){
    // Split apps and the main dock may have separate scroll containers.
    const offsets=[];
    for(let node=list.current?.parentElement;node;node=node.parentElement){
      if(node.scrollHeight>node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)){
        offsets.push([node,node.scrollTop]);
      }
    }
    origin.current=offsets;
    picker.close(false);
    if(compact)show(id,true);
    point(id);
    arrive(id);
    requestAnimationFrame(()=>{
      const row=Array.from(list.current?.children || []).find(v=>v.dataset.row===id);
      if(!row)return;
      row.focus({preventScroll:true});
      row.scrollIntoView({block:"start",inline:"nearest"});
    });
  }
  function back(){
    arrive("");
    point("");
    const button=picker.button.current;
    button?.focus({preventScroll:true});
    for(const [el,top] of origin.current)el.scrollTop=top;
    origin.current=[];
    button?.scrollIntoView({block:"nearest",inline:"nearest"});
  }
  useEffect(()=>{
    if(!target)return;
    const timer=setTimeout(()=>point(""),1600);
    return ()=>clearTimeout(timer);
  },[target]);
  if(!items.length)return <EmptyRecords {...{app,empty,reset,scope}} initial={!rows.length&&!empty}/>;
  return <>
    {multiple && <div className="record-tools">
      <button type="button" ref={picker.button} disabled={!visible.length} aria-label={tr("기록으로 이동")} title={tr("기록으로 이동")}
        aria-expanded={picker.open} aria-haspopup="dialog" aria-controls={picker.open?picker.id:undefined}
        onClick={()=>picker.setOpen(!picker.open)}>
        <ListFilter/><span>{tr("기록")} {visible.length}</span><ChevronDown/>
      </button>
      <ListActions items={visible} hasPins={items.some(row=>pins.has(row.id))}
        {...{app,options,save,field,only,filter,pinMany}}/>
      <div role="group" aria-label={tr("목록 표시 방식")}>
        <button type="button" aria-pressed={!compact} title={tr("카드 보기")} aria-label={tr("카드 보기")}
          onClick={()=>save({...options,compact:false})}><LayoutGrid/></button>
        <button type="button" aria-pressed={compact} title={tr("간단히 보기")} aria-label={tr("간단히 보기")}
          onClick={()=>save({...options,compact:true})}><List/></button>
      </div>
      {picker.open && <RecordDirectory picker={picker} items={visible} pins={options.pins} pin={pin} jump={jump}/>}
    </div>}
    {only && <div className="record-scope">
      <button type="button" onClick={()=>filter(false)} aria-label={tr("고정 필터 해제")}>
        <Pin/>{tr("고정만 보기")} · {visible.length} / {items.length}<X/>
      </button>
      {!visible.length && <small>{tr("조건에 맞는 고정 기록이 없습니다.")}</small>}
    </div>}
    <div className={grid&&!compact?"ws-grid":"ws-list"} data-summary={compact} ref={list}>
      {ordered.map((r,i)=><RecordRow key={r.id} hidden={only&&!pins.has(r.id)} row={r} compact={compact} journal={app.id==="journal"}
        selected={target===r.id} marked={pins.has(r.id)} open={open.has(r.id)}
        back={multiple&&arrival===r.id?back:null} toggle={()=>show(r.id)}>{()=>children(r,i,previous.get(r.id))}</RecordRow>)}
    </div>
  </>;
}
