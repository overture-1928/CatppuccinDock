import {useRef, useState} from "react";
import {ListChecks, Trash2} from "lucide-react";
import {continueChecklist,toggleChecklist} from "./noteTasks.js";
import {tr} from "../../shared/lib/locale.js";

export type NoteDraft = {title:string; text:string; color?:unknown};

export function NoteField({value,limit,change,draft,restore,discard}:{
  value:string; limit:number; change:(text:string)=>void;
  draft?:NoteDraft; restore?:()=>void; discard?:()=>void;
}){
  const input=useRef<HTMLTextAreaElement>(null);
  const [exceeded,warn]=useState(false);
  function apply(next:ReturnType<typeof toggleChecklist>){
    const target=input.current!;
    warn(next.text.length>limit);
    if(next.text.length>limit)return;
    change(next.text);
    target.focus();
    requestAnimationFrame(()=>target.setSelectionRange(next.start,next.end));
  }
  return <>
    {draft && <div className="note-field-tools">
      <button type="button" onClick={restore}>{tr("작성하던 메모 복원")}</button>
      <button type="button" aria-label={tr("임시 메모 삭제")} onClick={discard}><Trash2 size={15}/></button>
    </div>}
    <div className="note-input">
    <label>{tr("메모 내용")}
      <textarea ref={input} required rows={5} maxLength={limit} value={value}
        onChange={e=>{warn(false);change(e.target.value);}}
        onKeyDown={e=>{
          if(e.key!=="Enter" || e.nativeEvent.isComposing || e.keyCode===229)return;
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            const form=e.currentTarget.form;
            if(form?.querySelector(".primary-button:enabled")) form.requestSubmit();
          } else if (!e.shiftKey&&!e.altKey) {
            const next=continueChecklist(value,e.currentTarget.selectionStart,e.currentTarget.selectionEnd);
            if(next){e.preventDefault();apply(next);}
          }
        }}/>
    </label>
    <div className="note-field-tools">
      <button type="button" onClick={()=>{
        const el=input.current!;
        apply(toggleChecklist(value,el.selectionStart,el.selectionEnd));
      }} title={tr("선택한 줄에 체크 표시 추가 또는 변경")}>
        <ListChecks size={15}/>{tr("체크리스트")}
      </button>
      <small>{value.length} / {limit}</small>
    </div>
    </div>
    {exceeded&&<small role="alert">{tr("메모 글자 수를 줄여 주세요.")}</small>}
  </>;
}
