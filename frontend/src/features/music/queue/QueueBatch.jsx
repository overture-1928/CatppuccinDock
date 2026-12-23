import {useState} from "react";
import {AudioLines,ListChecks,ListEnd,ListStart,Trash2} from "lucide-react";
import {findQueued} from "./queueTools";
import {tr} from "../../../shared/lib/locale";
import {batchQueue} from "../library/musicPrefs";
import {Sheet} from "../../dock/companion/Sheet";
import "./queueBatch.css";

export function QueueBatch({rows,current,commit,filter="",compact=false}){
  const [open,show]=useState(false);
  return <>
    <button type="button" title={tr("여러 곡 선택")} aria-label={tr("여러 곡 선택")} disabled={!rows.some(t=>t.id!==current)} onClick={()=>show(true)}>
      <ListChecks size={14}/>{!compact&&tr("여러 곡 선택")}
    </button>
    {open&&<QueuePicker {...{rows,current,commit,filter}} close={()=>show(false)}/>}
  </>;
}

function QueuePicker({rows,current,commit,filter,close}){
  const [query,search]=useState(filter);
  const [selected,set]=useState(new Set());
  const visible=findQueued(rows,query).map(({song,index})=>({...song,index}));
  const available=visible.filter(t=>t.id!==current);
  const all=available.length>0&&available.every(t=>selected.has(t.id));
  const count=rows.filter(t=>t.id!==current&&selected.has(t.id)).length;
  const shown=available.filter(t=>selected.has(t.id)).length;
  function mark(items,checked){
    const next=new Set(selected);
    for(const t of items){
      if(checked)next.add(t.id);
      else next.delete(t.id);
    }
    set(next);
  }
  function apply(action){
    const next=batchQueue(rows,selected,current,action);
    if(next.some((t,i)=>t.id!==rows[i].id)||rows.length!==next.length)commit(next,action,rows);
    close();
  }
  return <Sheet title={tr("대기열 일괄 편집")} close={close}>
    <div className="qb-body">
      <input type="search" aria-label={tr("선택할 곡 검색")} placeholder={tr("제목 또는 아티스트 검색")} value={query} onChange={e=>search(e.target.value)}/>
      <div className="ds-line">
        <button disabled={!available.length} aria-pressed={all} onClick={()=>mark(available,!all)}>{tr(query.trim()?"검색 결과":"전체")} {tr(all?"해제":"선택")}</button>
        <button disabled={!selected.size} onClick={()=>set(new Set())}>{tr("선택 초기화")}</button>
        <small role="status">{count}{tr("곡 선택")}{count>shown?tr(" · 검색 밖 ")+(count-shown)+tr("곡"):""}</small>
      </div>
      <div className="qb-songs">
        {visible.map(t=><label key={t.id} data-picked={t.id!==current&&selected.has(t.id)}>
          <small>{String(t.index+1).padStart(2,"0")}</small>
          <span><b>{t.title}</b><small>{t.artist||tr("아티스트 미상")}</small></span>
          {t.id===current?<span className="qb-now"><AudioLines size={14}/>{tr("현재 곡")}</span>:
            <input type="checkbox" aria-label={t.title+" "+tr("선택")} checked={selected.has(t.id)} onChange={e=>mark([t],e.target.checked)}/>}
        </label>)}
        {!visible.length&&<small>{tr("검색과 일치하는 곡이 없습니다.")}</small>}
      </div>
      <small>{tr("선택한 곡의 순서를 유지합니다. 현재 곡은 편집에서 제외됩니다.")}</small>
      <div className="ds-line qb-actions">
        <button disabled={!count} className="cp-primary" onClick={()=>apply("next")}><ListStart size={15}/>{tr(rows.some(t=>t.id===current)?"다음에 재생":"맨 앞으로")}</button>
        <button disabled={!count} onClick={()=>apply("end")}><ListEnd size={15}/>{tr("맨 뒤로")}</button>
        <button disabled={!count} onClick={()=>apply("remove")}><Trash2 size={15}/>{tr("선택 제거")}</button>
      </div>
    </div>
  </Sheet>;
}
