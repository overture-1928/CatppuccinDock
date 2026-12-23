import {DateField} from "../../shared/ui/DateField";
import { useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Dialog } from "../../shared/core/forms";
import { tr } from "../../shared/lib/locale.js";
import { checklist, noteTasks } from "./noteTasks.js";
import type { TodayState } from "../../modules/personal/useToday";

export function NoteTasks({text,today,date,close}:{
  text:string; today:TodayState; date:string; close:()=>void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [due,setDue]=useState(date);
  const [important,setImportant]=useState(false);
  const [omit,setOmit]=useState(new Set<string>());
  const [saved,setSaved]=useState<{count:number;undo?:string}>();
  const [error,setError]=useState("");
  const {total}=checklist(text);
  const all=noteTasks(text);
  const checks=noteTasks(text,true);
  const [onlyChecks,setOnlyChecks]=useState(!!total);
  const [filter,setFilter]=useState("");
  const {names,completed,tooLong}=onlyChecks ? checks : all;
  const visible=names.filter(name=>name.toLowerCase().includes(filter.trim().toLowerCase()));
  const existing=new Set(today.tasks.filter(row=>row.due===due).map(row=>row.name.trim()));
  const available=names.filter(name=>!existing.has(name));
  const chosen=available.filter(name=>!omit.has(name));
  const selectable=visible.filter(name=>!existing.has(name));
  const selected=selectable.filter(name=>!omit.has(name)).length;
  function selectVisible(checked:boolean){
    const next=new Set(omit);
    for(const name of selectable) {if(checked)next.delete(name);else next.add(name);}
    setOmit(next);
  }
  const remaining=200-today.tasks.length;
  const busy=today.write.isPending || today.restore.isPending;
  const disabled=busy || today.pending || !due || !chosen.length || chosen.length>remaining;

  useLayoutEffect(()=>{
    const dialog=modal.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  async function submit(){
    if(disabled)return;
    setError("");
    try{
      const result=await today.write.mutateAsync({method:"POST",path:"tasks/import",
        body:{tasks:chosen.map(name=>({name,due,important}))}});
      setSaved({count:result.imported??chosen.length,undo:result.undo_id});
    }catch(e){setError((e as Error).message);}
  }
  const title=tr("메모에서 할 일 선택");
  return <Dialog ref={modal} className="editor-dialog note-task-dialog" aria-label={title} blocked={busy} onCancel={close}>
    <div className="card-heading"><h2>{title}</h2>
      <button className="icon-button" aria-label={tr("닫기")} disabled={busy} onClick={close}><X size={17}/></button>
    </div>
    {saved ? <div className="settings-form">
      <p className="form-notice" role="status">{tr("추가한 할 일")} · {saved.count}{tr("개")}</p>
      <div className="inline-actions">
        {saved.undo&&today.undoId===saved.undo&&<button className="secondary-button" disabled={busy} onClick={async()=>{
          try {await today.restore.mutateAsync();close();} catch(e) {setError((e as Error).message);}
        }}>{tr("추가 취소")}</button>}
        <button className="primary-button" onClick={close} disabled={busy}>{tr("완료")}</button>
      </div>
    </div> : <form className="settings-form" onSubmit={event=>{event.preventDefault();void submit();}}>
      <fieldset className="note-task-filters" disabled={busy}>
      <label>{tr("마감일")}<DateField type="date" value={due} onChange={e=>setDue(e.target.value)} max="9999-12-31" required/></label>
      {total>0 && all.names.length>checks.names.length && <div className="note-scope">
        {[true,false].map(mode=><button key={String(mode)} type="button" aria-pressed={mode===onlyChecks}
          onClick={()=>{setOnlyChecks(mode);setFilter("");}}>{tr(mode?"체크 항목만":"모든 줄")}</button>)}
      </div>}
      {names.length>5 && <input type="search" value={filter} onChange={event=>setFilter(event.target.value)}
        placeholder={tr("할 일 검색")} aria-label={tr("할 일 검색")} onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}}/>}
      <label className="checkbox-label"><input type="checkbox" checked={important} onChange={e=>setImportant(e.target.checked)}/>{tr("중요 표시")}</label>
      </fieldset>
      <fieldset className="note-task-results" disabled={busy}>
      <div className="note-selection">
        <label className="checkbox-label"><input type="checkbox" checked={!!selectable.length && selectable.length===selected}
          ref={input=>{if(input)input.indeterminate=selected>0&&selected<selectable.length;}}
          disabled={!selectable.length} onChange={e=>selectVisible(e.target.checked)}/>{tr(filter.trim()?"검색 결과 전체 선택":"전체 선택")}</label>
        <small>{chosen.length} / {available.length}</small>
      </div>
      <div className="note-task-rows">
        {!visible.length&&<p>{tr(filter.trim()?"검색 결과가 없습니다.":"추가할 항목이 없습니다.")}</p>}
        {visible.map(name=>
        <label key={name} className="checkbox-label">
          <input type="checkbox" checked={!existing.has(name)&&!omit.has(name)} disabled={existing.has(name)}
            onChange={e=>{const next=new Set(omit);if(e.target.checked)next.delete(name);else next.add(name);setOmit(next);}}/>
          <span>{name}</span>{existing.has(name)&&<small>{tr("이미 등록됨")}</small>}
        </label>)}</div>
      {(completed>0||tooLong>0)&&<small>{tr("제외된 줄")}{completed>0&&" · "+tr("완료")+" "+completed}{tooLong>0&&" · "+tr("160자 초과")+" "+tooLong}</small>}
      {chosen.length>remaining&&<small role="alert">{tr("추가 가능한 할 일")} · {remaining}{tr("개")}</small>}
      </fieldset>
      <button className="primary-button" disabled={disabled}>{tr("선택한 할 일 추가")}{filter.trim()&&chosen.length>0?" · "+chosen.length:""}</button>
    </form>}
    {error&&<p role="alert" className="form-error">{error}</p>}
  </Dialog>;
}
