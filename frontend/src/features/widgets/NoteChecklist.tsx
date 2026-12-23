import {useState} from "react";
import {useIsMutating} from "@tanstack/react-query";
import {Check, ListChecks} from "lucide-react";
import {checkLine, checklist} from "./noteTasks";
import {tr} from "../../shared/lib/locale";
import type {Instance} from "./contracts";
import type {useDashboard} from "./useDashboard";
import {useDashboardWrite} from "./useDashboardWrite";

export function NoteChecklist({item,board,expand}:{
  item:Instance; board:ReturnType<typeof useDashboard>; expand?:()=>void;
}) {
  const compact=!!expand;
  const text=String(item.config.text);
  const {lines,total,done}=checklist(text);
  const accent="var(--"+String(item.config.color)+")";
  const [hide,setHide]=useState(false);
  const update=useDashboardWrite(board);
  const busy=useIsMutating({mutationKey:board.queryKey})>0;
  const widgets=board.dashboard.data?.widgets;
  const current=widgets?.find(row=>row.id===item.id);
  const writable=current?.enabled && current.config.text===text && !busy;
  function toggle(at:number) {
    if(!writable || !widgets || !current) return;
    const next=checkLine(text,at);
    if(next!==text) update.mutate(widgets.map(row=>row===current ? {...current,config:{...current.config,text:next}} : row));
  }
  if(!total)return <p className="widget-note" style={{borderColor:accent}}>{text}</p>;
  const visible=compact ? lines.filter(line=>line.at>=0&&!line.checked).slice(0,2) : lines;
  return <div className="note-checklist" data-compact={compact}>
    <div className="note-meter">
      <ListChecks size={16} style={{color:accent}}/>
      <span role="status">{done} / {total}</span>
      <span className="note-track"><span style={{width:100*done/total+"%",background:accent}}/></span>
      {expand ? <button type="button" onClick={expand}>{tr("모두 보기")}</button>
        : (done>0||hide) && <button type="button" aria-pressed={hide} onClick={()=>setHide(!hide)}>
        {tr(hide?"모두 보기":"완료 숨기기")}
      </button>}
    </div>
    {update.isError&&<div role="alert" className="note-failure">
      {(update.error as Error & {status?:number}).status===409
        ? tr("다른 곳에서 변경된 메모입니다. 내용을 확인한 후 다시 선택하세요.")
        : tr("저장하지 못했습니다. 다시 선택해 주세요.")}
    </div>}
    <div className="note-lines" aria-busy={update.isPending}>
      {visible.map(({raw,body,at,checked},i)=>at<0
        ? <div key={i} className="note-plain">{raw||"\u00a0"}</div>
        : !(hide && checked) && <button key={i} type="button" role="checkbox" aria-checked={checked}
            title={compact?body:undefined} aria-disabled={!writable} onClick={()=>toggle(at)}>
            <span className="note-tick" style={{borderColor:accent,background:checked?accent:undefined}}>
              {checked&&<Check size={12} strokeWidth={3}/>}
            </span>
            <span>{body}</span>
          </button>)}
      {(compact||hide)&&done===total&&<small>{tr("모든 항목을 완료했습니다.")}</small>}
    </div>
  </div>;
}
