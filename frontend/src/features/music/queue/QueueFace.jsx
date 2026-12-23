import { useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Crosshair, Ellipsis, ListStart, Pause, Play, Redo2, Search, Trash2, Undo2, X } from "lucide-react";
import { tr } from "../../../shared/lib/locale";
import { QueueBatch } from "./QueueBatch";
import { ImportButton } from "./QueueImport";
import { findQueued, moveQueued } from "./queueTools";

function Action({label,Icon,...props}){
  return <button type="button" title={label} aria-label={label} {...props}><Icon size={14}/></button>;
}

export function QueueFace({rows,current,playing,toggle,play,commit,travel,edits,openImport,queueNext,filter,search,pending}) {
  const [tools,show]=useState("");
  const list=useRef(null);
  const drag=useRef("");
  const visible=findQueued(rows,filter);
  const [target,markTarget]=useState("");
  const hasCurrent=rows.some(row=>row.id===current);
  const [message,report]=useState("");
  const filtered=!!filter.trim();
  function reveal(id,focus){
    const node=[...list.current.children].find(el=>el.dataset.songId===id);
    if(!node)return;
    const box=list.current.getBoundingClientRect(),item=node.getBoundingClientRect();
    if(item.top<box.top || item.bottom>box.bottom)
      list.current.scrollTop+=item.top-box.top-(box.height-item.height)/2;
    if(focus)node.querySelector(".qf-song")?.focus({preventScroll:true});
  }
  useLayoutEffect(()=>{list.current.scrollTop=0;},[filter]);
  useLayoutEffect(()=>{if(current&&!filter)reveal(current,false);},[current]);
  useLayoutEffect(()=>{
    if(pending.current)reveal(pending.current,true);
    pending.current=null;
  });
  function findCurrent(){
    if(filtered){pending.current=current;search("");}
    else reveal(current,true);
  }
  function move(id,to) {
    if(filtered)return;
    const result=moveQueued(rows,id,to);
    if(result===rows)return;
    pending.current=id;
    show("");
    commit(result,"move",rows);
    report(tr("순서 변경")+" · "+(to+1));
  }
  function discard(id,i){
    if(id===current)return;
    pending.current=(visible[i+1]||visible[i-1])?.song.id;
    commit(rows.filter(r=>r.id!==id),"remove",rows);
    show("");
    report(tr("대기열에서 제거했습니다."));
  }
  function history(direction) {
    if(!(direction==="undo"?edits.past:edits.future).length)return;
    show("");travel(direction);
    report(tr(direction==="undo"?"되돌렸습니다.":"다시 실행했습니다."));
  }
  return <div className="qf-queue" onKeyDown={e=>{
    if(!e.currentTarget.contains(e.target)||e.target.closest("input,textarea,select,dialog.at-confirm")||e.nativeEvent.isComposing||e.defaultPrevented)return;
    if(e.key==="Escape"&&tools){e.preventDefault();e.stopPropagation();show("");reveal(tools,true);}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){
      e.preventDefault();e.stopPropagation();
      if(!e.repeat)history(e.shiftKey?"redo":"undo");
    }
  }}>
    <div className="qf-tools">
      <label><Search size={13}/><input type="search" placeholder={tr("곡 찾기")}
        value={filter} aria-label={tr("대기열 검색")} onChange={e=>{search(e.target.value);show("");report("");}}/>
        <small className="qf-count">{filtered?visible.length+" / ":""}{rows.length}</small></label>
      <Action Icon={Crosshair} label={tr("현재 곡으로")} onClick={findCurrent} disabled={!hasCurrent}/>
      <ImportButton compact open={openImport}/>
      <QueueBatch compact rows={rows} current={current} commit={commit} filter={filter}/>
      <Action Icon={Undo2} label={tr("되돌리기")} disabled={!edits.past.length} onClick={()=>history("undo")}/>
      <Action Icon={Redo2} label={tr("다시 실행")} disabled={!edits.future.length} onClick={()=>history("redo")}/>
    </div>
    <span className="qf-sr" role="status">{message}</span>
    <div className="qf-rows" ref={list}>
      {visible.map(({song:t,index},i)=>{
        const active=t.id===current;
        const expanded=t.id===tools;
        const name=t.title+" ";
        return <div key={t.id} className="qf-record" data-current={active} data-song-id={t.id} data-target={target===t.id||undefined}
          draggable={!filtered}
          onDragStart={e=>{drag.current=t.id;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("application/x-dock-song",t.id);}}
          onDragOver={e=>{if(drag.current){e.preventDefault();markTarget(drag.current===t.id?"":t.id);}}}
          onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))markTarget("");}}
          onDragEnd={()=>{drag.current="";markTarget("");}}
          onDrop={e=>{if(!drag.current)return;e.preventDefault();e.stopPropagation();move(drag.current,index);drag.current="";markTarget("");}}>
          <div className="qf-line">
            <button className="qf-song" type="button" title={t.title+" · "+t.artist}
              aria-label={name+tr(active&&playing?"일시정지":"재생")} aria-current={active||undefined}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              onClick={()=>active?toggle():play(t)} onKeyDown={e=>{
                if(e.nativeEvent.isComposing||!["ArrowUp","ArrowDown","Home","End"].includes(e.key))return;
                e.preventDefault();e.stopPropagation();
                const delta=e.key==="ArrowDown"?1:-1;
                const to=e.key==="Home"?0:e.key==="End"?visible.length-1:i+delta;
                if(e.altKey)move(t.id,to);
                else if(visible[to])reveal(visible[to].song.id,true);
              }}>
              <span>{active ? playing?<Pause size={13}/>:<Play size={13}/> : index+1}</span>
              <span><b>{t.title}</b><small>{t.artist}</small></span>
            </button>
            {!active&&<Action Icon={ListStart} label={name+tr(hasCurrent?"다음에 재생":"맨 앞으로")}
              onClick={()=>{show("");pending.current=t.id;queueNext(t,rows);report(tr(hasCurrent?"다음에 재생":"맨 앞으로")+" · "+t.title);}}/>}
            <Action Icon={expanded?X:Ellipsis} label={name+tr("순서 편집")} aria-expanded={expanded}
              onClick={e=>{
                show(expanded?"":t.id);
                if(!expanded)requestAnimationFrame(()=>{if(list.current)reveal(t.id,false);});
                e.currentTarget.focus({preventScroll:true});
              }}/>
          </div>
          {expanded&&<div className="qf-menu">
            {filtered?<button onClick={()=>{pending.current=t.id;search("");}}>{tr("전체에서 보기")}</button> : <>
              <Action Icon={ArrowUpToLine} label={name+tr("맨 앞으로")} disabled={!index} onClick={()=>move(t.id,0)}/>
              <Action Icon={ArrowUp} label={name+tr("위로")} disabled={!index} onClick={()=>move(t.id,index-1)}/>
              <Action Icon={ArrowDown} label={name+tr("아래로")} disabled={index===rows.length-1} onClick={()=>move(t.id,index+1)}/>
              <Action Icon={ArrowDownToLine} label={name+tr("맨 뒤로")} disabled={index===rows.length-1} onClick={()=>move(t.id,rows.length-1)}/>
            </>}
            {!active&&<Action className="qf-remove" Icon={Trash2} label={name+tr("대기열에서 제거")} onClick={()=>discard(t.id,i)}/>}
          </div>}
        </div>;
      })}
      {!visible.length&&<small>{tr(filtered?"검색과 일치하는 곡이 없습니다.":"대기열이 비어 있습니다.")}</small>}
    </div>
  </div>;
}
