import {useEffect,useRef} from "react";
import {createPortal} from "react-dom";
import {ArrowLeft,X} from "lucide-react";
import {Dialog} from "../../../shared/core/forms";

export function Sheet({title,close,children,back}) {
  const ref=useRef(null);
  useEffect(()=>{
    const el=ref.current;
    el.showModal();
    return ()=>el.close();
  },[]);
  return createPortal(<Dialog ref={ref} blocked={false} className="editor-dialog cp-sheet" aria-label={title} onCancel={close}>
    <header className="card-heading">{back&&<button className="fc-back" type="button" title="위젯 목록으로" aria-label="위젯 목록으로" onClick={back}><ArrowLeft size={16}/></button>}<strong>{title}</strong>
      <button type="button" aria-label="닫기" onClick={close}><X size={16}/></button>
    </header>
    {children}
  </Dialog>,document.body);
}
