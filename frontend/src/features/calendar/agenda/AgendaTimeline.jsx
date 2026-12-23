import {FormInput} from "../../../shared/ui/DateField";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Clock3, Crosshair, HelpCircle, ZoomIn, ZoomOut } from "lucide-react";
import { dragType } from "../meetings/Planning";
import { ask } from "../../../shared/core/confirm";
import { region as displayLocale, tr } from "../../../shared/lib/locale";
import { minuteOf, busyRanges, clockAt } from "../calendarSlots";
import { placeLabel } from "../meetingPreparation";
import { selectedSlot, timelineBlocks, minutesInDay, minBlock } from "../agenda";
import { changeOccurrence } from "../../apps/math";
import { CalendarBookmark } from "../CalendarBookmark";
import { uid } from "../../apps/kit";
import { Sheet } from "../../dock/companion/Sheet";

const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const weekday=day=>new Date(day+"T12:00:00Z").toLocaleDateString(displayLocale(),{weekday:"short",timeZone:"UTC"});
const gap=30;
const quarter=15;

function Slot({day,zoom,add,busy,tasks}){
  const track=useRef(null),point=useRef(null);
  const [selection,select]=useState(null);
  const [minute,set]=useState(540);
  function position(y,limit){
    const delta=(y-track.current.getBoundingClientRect().top)/zoom;
    return clamp(Math.round(delta/quarter)*quarter,0,limit);
  }
  function stop(){
    point.current=null;
    select(null);
  }
  useEffect(()=>{
    if(!selection)return;
    function cancel(e){if(e.key==="Escape")stop();}
    window.addEventListener("keydown",cancel);
    return ()=>window.removeEventListener("keydown",cancel);
  },[!!selection]);
  function update(e){
    if(point.current?.id!==e.pointerId)return;
    const first=point.current.start;
    const end=position(e.clientY,minutesInDay);
    const slot=selectedSlot(day,first,end);
    select(slot);
    return slot;
  }
  return <div ref={track} className="ag-track"
    onDragOver={e=>{
      if(busy||!e.dataTransfer.types.includes(dragType))return;
      e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect="copy";
      select(selectedSlot(day,position(e.clientY,minutesInDay-quarter)));
    }}
    onDragLeave={stop}
    onDrop={e=>{
      if(busy||!e.dataTransfer.types.includes(dragType))return;
      e.preventDefault();e.stopPropagation();stop();
      const task=tasks.find(t=>t.id===e.dataTransfer.getData(dragType));
      if(task)add({...selectedSlot(day,position(e.clientY,minutesInDay-quarter)),title:task.name});
    }}
    onPointerDown={e=>{
      if(busy||!e.isPrimary||e.button!==0)return;
      const start=position(e.clientY,minutesInDay-quarter);
      e.currentTarget.setPointerCapture(e.pointerId);
      point.current={id:e.pointerId,start};
      select(selectedSlot(day,start));
    }}
    onPointerMove={update}
    onPointerUp={e=>{
      const slot=update(e);
      stop();
      if(slot&&!busy)add(slot);
    }}
    onLostPointerCapture={stop} onPointerCancel={stop}>
    <button className="ag-keyslot" type="button" disabled={busy}
      aria-label={day+" "+clockAt(minute)+" "+tr("일정 추가")}
      aria-keyshortcuts="ArrowUp ArrowDown Enter"
      style={{top:minute*zoom,height:quarter*zoom}}
      onPointerDown={e=>e.preventDefault()}
      onFocus={e=>{
        if(e.target.matches(":focus-visible"))e.target.scrollIntoView({block:"center",inline:"nearest"});
      }}
      onKeyDown={e=>{
        if(!["ArrowUp","ArrowDown","Home","End"].includes(e.key))return;
        e.preventDefault();e.stopPropagation();
        const next=e.key==="Home"?0:e.key==="End"?minutesInDay-quarter:minute+(e.key==="ArrowUp"?-quarter:quarter);
        set(clamp(next,0,minutesInDay-quarter));
        const button=e.currentTarget;
        requestAnimationFrame(()=>button.scrollIntoView({block:"nearest",inline:"nearest"}));
      }}
      onClick={e=>{if(!e.detail)add(selectedSlot(day,minute));}}>+ {clockAt(minute)}</button>
    {selection&&<span className="ag-selection" style={{top:minuteOf(selection.time)*zoom,height:selection.minutes*zoom}}>
      {selection.time} – {clockAt(minuteOf(selection.time)+selection.minutes)}
    </span>}
  </div>;
}

function EditEvent({draft,edit,commit,busy}){
  const fields=[["title","일정 이름","text"],["target","날짜","date"],["time","시작","time"],["minutes","소요 시간(분)","number"],["place","장소","text"]];
  return <Sheet title={tr("일정 수정")} close={()=>edit(null)}>
    <form className="ag-editor" onSubmit={e=>{
      e.preventDefault();
      if(!busy&&draft.title.trim())commit(draft.row,{...draft,title:draft.title.trim(),minutes:Number(draft.minutes)});
    }}>
      {fields.map(([key,label,type])=>
        <label key={key}>{tr(label)}
          <FormInput type={type} name={key} min={type==="number"?1:type==="date"?"0001-01-01":undefined}
            max={type==="number"?1440:type==="date"?"9999-12-31":undefined}
            required={key!=="place"} maxLength={200} value={draft[key]}
            onChange={e=>edit({...draft,[key]:e.target.value})}/>
        </label>)}
      <CalendarBookmark apply={fields=>edit({...draft,...fields})}/>
      <div className="at-actions"><button type="button" onClick={()=>edit(null)}>{tr("취소")}</button>
        <button className="cp-primary" disabled={busy||!draft.title.trim()}>{tr("일정 저장")}</button></div>
    </form>
  </Sheet>;
}

export function Timeline({rows,dates,select,busy,save,reload,day,addAt,now,today,tasks}){
  const scroll=useRef(null),pointer=useRef(null);
  const [draft,edit]=useState(null);
  const [drag,preview]=useState(null);
  const [zoom,scale]=useState(1),[help,explain]=useState(false);
  const start=dates[0],count=dates.length;
  const days=useMemo(()=>dates.map(d=>timelineBlocks(rows,d)),[rows,start,count]);
  const maxColumns=Math.max(1,...days.flat().map(block=>block.columns));
  const upcoming=useRef(null);
  const selected=dates.indexOf(day);
  const occupied=days[selected]||[];
  const current=now?minuteOf(now):540;
  function reveal(index,minute){
    const pane=scroll.current;
    if(!pane)return;
    const column=pane.querySelectorAll(".ds-day")[index];
    if(!column)return;
    const left=column.offsetLeft-40,right=column.offsetLeft+column.offsetWidth;
    if(left<pane.scrollLeft||right>pane.scrollLeft+pane.clientWidth)pane.scrollLeft=left;
    pane.scrollTop=Math.max(0,minute*zoom-Math.min(70,pane.clientHeight/3));
  }
  useLayoutEffect(()=>{
    const focus=upcoming.current;
    if(focus){
      reveal(dates.indexOf(focus.day),focus.minute);
      upcoming.current=null;
    }else{
      const fallback=days.find(items=>items.length)?.[0]?.start;
      reveal(selected,occupied[0]?.start??fallback??(day===today?current:540));
    }
  },[day,count,zoom]);
  function proposed(row,source,delta,deltaDay,resize){
    const time=minuteOf(row.time),target=resize||!deltaDay?source:dates[clamp(dates.indexOf(source)+deltaDay,0,count-1)];
    return {source,id:row.id,target,time:clockAt(resize?time:clamp(time+delta,0,1439)),minutes:resize?clamp(row.minutes+delta,1,1440):row.minutes};
  }
  async function commit(row,d){
    if(!d||busy||(!d.title&&d.source===d.target&&d.time===row.time&&d.minutes===row.minutes))return;
    const from=minuteOf(d.time);
    const conflict=busyRanges(rows,d.target,undefined,true).some(t=>
      !(t.event.id===row.id&&t.date===d.source)&&t.from<from+d.minutes&&t.to>from);
    const repeat=row.repeat!=="한 번";
    if((conflict||repeat)&&!await ask([conflict?tr("다른 일정과 시간이 겹칩니다."):"",repeat?tr("이번 회차만 변경합니다."):"",
      d.target+" "+d.time+" · "+d.minutes+tr("분으로 바꿀까요?")].filter(Boolean).join("\n")))return;
    const patch={time:d.time,minutes:d.minutes,title:d.title||row.title,place:d.place??row.place??""};
    const moved=repeat&&d.source!==d.target;
    const changed=rows.map(r=>r.id!==row.id?r:repeat?changeOccurrence(r,d.source,moved?null:patch):{...r,...patch,day:d.target});
    if(moved)changed.push({...patch,id:uid(),day:d.target,repeat:"한 번"});
    if(await save(changed)){
      edit(null);
      if(d.target!==day)upcoming.current={day:d.target,minute:from};
      else if(d.title)reveal(selected,from);
      select(d.target);
    }else await reload();
  }
  function zoomToggle(){
    upcoming.current={day,minute:(scroll.current.scrollTop+Math.min(70,scroll.current.clientHeight/3))/zoom};
    scale(zoom===1?2:1);
  }
  function cancelDrag(){
    pointer.current=null;
    preview(null);
  }
  return <>
    {draft&&<EditEvent {...{draft,edit,commit,busy}}/>}
    <div className="ag-options">
      <small aria-live="polite">{drag?drag.target+" · "+drag.time+" · "+drag.minutes+tr("분"):tr("빈 시간을 눌러 일정 추가")}</small>
      {dates.includes(today)&&<button onClick={()=>reveal(dates.indexOf(today),current)} aria-label={tr("현재 시각으로 이동")}><Clock3 size={13}/>{now}</button>}
      <button disabled={!occupied.length} title={tr("첫 일정으로 이동")} aria-label={tr("첫 일정으로 이동")} onClick={()=>reveal(selected,occupied[0].start)}><Crosshair size={15}/></button>
      <button aria-label={tr(zoom===1?"시간표 확대":"시간표 축소")} title={tr(zoom===1?"시간표 확대":"시간표 축소")} onClick={zoomToggle}>
        {zoom===1?<ZoomIn size={15}/>:<ZoomOut size={15}/>}
      </button>
      <button aria-label={tr("시간표 조작 방법")} aria-expanded={help} onClick={()=>explain(!help)}><HelpCircle size={15}/></button>
    </div>
    {help&&<small>{tr("할 일을 빈 시간에 끌어 놓으면 원본을 유지한 채 일정으로 복사할 수 있습니다.")} {tr("빈 시간을 누르거나 드래그해 일정을 만드세요. 키보드로는 ↑↓로 15분씩 이동한 뒤 Enter를 누르세요. 일정을 끌어 옮기거나 아래 손잡이로 길이를 바꿀 수 있습니다. Shift와 ↑↓로도 길이를 조절할 수 있습니다.")}</small>}
    <div className="ds-time-scroll" ref={scroll}>
      <div className="ds-hours" style={{"--cols":count,minWidth:40+count*Math.max(96,maxColumns*80),"--hour":60*zoom+"px",height:minutesInDay*zoom+gap}}>
        <div className="ds-axis">{Array.from({length:24},(_,i)=><small key={i} style={{top:i*60*zoom+gap}}>{String(i).padStart(2,"0")}:00</small>)}</div>
        {dates.map((d,index)=><div className="ds-day" data-today={today===d} key={d}>
          <button aria-pressed={day===d} onClick={()=>select(d)}>{d.slice(5)} {weekday(d)}</button>
          <Slot day={d} tasks={tasks} zoom={zoom} add={addAt} busy={busy}/>
          {today===d&&now&&<span className="ag-now" style={{top:gap+current*zoom}}/>}
          {days[index].map(block=>{
            const {event:row,continued,date,columns,column,start,end,to}=block;
            const p=drag?.id===row.id&&drag.source===d?drag:null;
            const delta=p?dates.indexOf(p.target)-index:0;
            const top=p?Math.min(minutesInDay-minBlock,minuteOf(p.time)):start;
            const height=p?Math.min(minutesInDay-top,Math.max(minBlock,p.minutes)):end-start;
            const at=p?.time||row.time;
            const endTime=clockAt((minuteOf(at)+(p?.minutes||row.minutes))%minutesInDay);
            const caption=continued?tr("전날부터 계속"):at;
            const description=row.title+" · "+row.time+" · "+row.minutes+tr("분");
            const describe=continued?tr("전날부터 계속")+" · "+date+" "+description:description;
            const open=()=>edit({row,...proposed(row,date,0,0,false),title:row.title,place:row.place||""});
            return <button key={date+row.id} className="ds-event" disabled={busy} data-drag={!!p}
              data-overlap={columns>1} data-continued={continued} data-narrow={count===7&&columns>1}
              title={describe} aria-label={continued?describe:row.title+" "+row.time+" "+tr("이동 및 길이 조절")}
              style={{top:gap+top*zoom,height:height*zoom,width:(p?100:100/columns)+"%",left:(p?100*delta:100*column/columns)+"%"}}
              onClick={e=>{if(!e.detail||continued)open();}}
              onKeyDown={e=>{
                if(e.key==="Escape"&&pointer.current){cancelDrag();return;}
                if(continued||!["ArrowLeft","ArrowRight","ArrowDown","ArrowUp"].includes(e.key))return;
                e.preventDefault();e.stopPropagation();
                if(!e.repeat)commit(row,proposed(row,d,e.key==="ArrowDown"?15:e.key==="ArrowUp"?-15:0,e.key==="ArrowRight"?1:e.key==="ArrowLeft"?-1:0,e.shiftKey));
              }}
              onPointerDown={e=>{
                if(e.button!==0||!e.isPrimary||continued)return;
                e.currentTarget.setPointerCapture(e.pointerId);
                pointer.current={x:e.clientX,y:e.clientY,width:e.currentTarget.parentElement.clientWidth,resize:e.target.tagName==="I",id:e.pointerId};
              }}
              onPointerMove={e=>{
                const point=pointer.current;
                if(point?.id!==e.pointerId)return;
                point.draft=proposed(row,d,quarter*Math.round((e.clientY-point.y)/zoom/quarter),Math.round((e.clientX-point.x)/point.width),point.resize);
                preview(point.draft);
              }}
              onPointerUp={e=>{
                const point=pointer.current;
                if(point?.id!==e.pointerId)return;
                cancelDrag();
                const next=point.draft;
                if(!next||next.target===d&&next.time===row.time&&next.minutes===row.minutes)open();
                else commit(row,next);
              }}
              onLostPointerCapture={cancelDrag} onPointerCancel={cancelDrag}>
              {height*zoom>=44?<span className="ag-details">
                <b>{row.title}</b>
                <small>{caption}<span className="ag-tail"> – {endTime}{to>minutesInDay?" ↗":""}{row.place?" · "+placeLabel(row.place):""}</span></small>
              </span>:<span>{caption} · {row.title}</span>}
              {!continued&&<i aria-hidden/>}
            </button>;
          })}
        </div>)}
      </div>
    </div>
  </>;
}
