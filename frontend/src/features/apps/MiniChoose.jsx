import {useState} from "react";
import {ChevronDown, ChevronLeft, ChevronRight, Pin} from "lucide-react";
import {stored,remember} from "../../shared/core/storage";
import {tr} from "../../shared/lib/locale";
import {usePicker} from "../../shared/hooks/usePicker";
import {RecordDirectory,useRecordOptions} from "./records/RecordList";
import {useApp} from "./kit";

// Only remember explicit selections. Without one, follow the app's live order
// (for example the next check due). Split groups use names rather than ids.
export function MiniChoose({items, children, label, blank}) {
  const {app,owner,rows,notify}=useApp();
  const key=app.id==="split" ? null : "dock:mini-selection:"+JSON.stringify([owner,app.id]);
  const [id,select]=useState(()=>key?stored(key):"");
  const {options,pin}=useRecordOptions(owner,app,rows,notify);
  const picker=usePicker();
  const row=items.find(t=>t.id===id) || items[0];
  if(!row)return blank;
  const index=items.indexOf(row);
  const pins=key ? options.pins : [];
  function choose(next){
    select(next);
    if(key)remember(key,next);
    if(picker.open)picker.close(true);
  }
  function step(by){
    choose(items[(index+items.length+by)%items.length].id);
  }
  return <>
    <div className="mini-choose">
      <button type="button" ref={picker.button} className="mini-current" title={row.title}
        aria-label={tr(label)} aria-haspopup="dialog" aria-expanded={picker.open}
        aria-controls={picker.open?picker.id:undefined}
        onKeyDown={e=>{
          if(!["ArrowLeft","ArrowRight","ArrowDown"].includes(e.key)||e.ctrlKey||e.metaKey)return;
          e.stopPropagation();
          e.preventDefault();
          if(e.key==="ArrowDown")picker.setOpen(true);
          else step(e.key==="ArrowLeft"?-1:1);
        }}
        onClick={()=>picker.setOpen(!picker.open)}>
        {pins.includes(row.id) && <Pin size={12}/>}
        <span aria-live="polite">{row.title}</span>
        <ChevronDown/>
      </button>
      {items.length>1 && <div className="mini-step">
        <button type="button" aria-label={tr("이전 기록")} title={tr("이전 기록")} onClick={()=>step(-1)}><ChevronLeft/></button>
        <small>{index+1} / {items.length}</small>
        <button type="button" aria-label={tr("다음 기록")} title={tr("다음 기록")} onClick={()=>step(1)}><ChevronRight/></button>
      </div>}
      {picker.open && <RecordDirectory picker={picker} items={items} initial={row.id}
        pins={pins} pin={key?pin:null} jump={choose}/>}
    </div>
    {children(row)}
  </>;
}
