import {useId, useLayoutEffect, useRef, useState} from "react";
import {CircleHelp, Info, Keyboard, X} from "lucide-react";
import {Dialog} from "./forms";
import {tr} from "../lib/locale";
import "./confirm.css";

export function ConfirmDialog({message, mode, expected, finish}) {
  const ref=useRef(null);
  const description=useId();
  const [text, setText]=useState("");
  const typed=mode==="type", notice=mode==="notice";
  const title=tr(typed ? "입력 확인" : notice ? "안내" : "변경 확인");
  const Icon=typed ? Keyboard : notice ? Info : CircleHelp;
  const valid=!typed || text===expected;
  useLayoutEffect(()=>{
    const dialog=ref.current;
    dialog.showModal();
    dialog.querySelector("input, .inline-actions button").focus({preventScroll:true});
  },[]);
  return <Dialog ref={ref} className="editor-dialog at-confirm" blocked={false}
    aria-label={title} aria-describedby={description}
    onClose={e=>finish(e.currentTarget.returnValue==="accept" && valid, text)}>
    <div className="card-heading">
      <Icon aria-hidden="true" size={20}/>
      <h2>{title}</h2>
      <button type="button" className="icon-button" aria-label={tr("닫기")} onClick={()=>ref.current.close()}>
        <X size={16}/>
      </button>
    </div>
    <p id={description}>{message}</p>
    {typed && <div className="at-type">
      <code dir="auto">{expected}</code>
      <label>
        {tr("위 문구를 정확히 입력하세요.")}
        <input autoComplete="off" autoCapitalize="none" spellCheck={false}
          value={text} onChange={e=>setText(e.target.value)} aria-invalid={!!text && !valid}
          onKeyDown={e=>{
            if(e.key==="Enter" && valid && !e.repeat && !e.nativeEvent.isComposing && e.keyCode!==229){
              e.preventDefault();ref.current.close("accept");
            }
          }}/>
      </label>
    </div>}
    <div className="inline-actions">
      {!notice && <button type="button" className="secondary-button" onClick={()=>ref.current.close()}>{tr("취소")}</button>}
      <button type="button" disabled={!valid} className="primary-button" onClick={()=>ref.current.close("accept")}>{tr("확인")}</button>
    </div>
  </Dialog>;
}
