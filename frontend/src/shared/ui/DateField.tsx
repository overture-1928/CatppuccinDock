import {
  createContext, useContext, useImperativeHandle, useLayoutEffect, useRef, useState,
  type ComponentPropsWithRef, type KeyboardEvent, type RefObject,
} from "react";
import {createPortal} from "react-dom";
import {CalendarDays, ChevronLeft, ChevronRight, Clock3} from "lucide-react";
import {usePicker, usePickerPanel, type Picker} from "../hooks/usePicker";
import {calendarStep, monthDays, shift} from "../lib/calendar";
import {dayAt} from "../lib/planner";
import {formatClock} from "../lib/clock";
import {language, region, tr} from "../lib/locale";
import {MonthPanel} from "./MonthPicker";
import {clockParts, clockValue, ClockFields} from "./ClockFields";
import "./date-field.css";

export const CalendarNow = createContext("");
type FieldProps = ComponentPropsWithRef<"input"> & {label?: string};
type PanelProps = {
  input: HTMLInputElement;
  picker: Picker;
  field: RefObject<HTMLSpanElement | null>;
};

function candidateFor(input:HTMLInputElement, value:string) {
  const check=input.cloneNode(false) as HTMLInputElement;
  check.value=value;
  return check;
}

function write(input:HTMLInputElement, picker:Picker, value:string) {
  if(input.matches(":disabled") || input.readOnly || (!value && input.required))return;
  // Validate against the native step and bounds before notifying controlled inputs.
  const check=candidateFor(input,value);
  if(value && (!check.value || !check.validity.valid))return;
  // Month fields are text inputs on browsers without native month support.
  if(input.type==="text") Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")?.set?.call(input,value);
  else input.valueAsNumber=check.valueAsNumber;
  input.dispatchEvent(new Event("input",{bubbles:true}));
  input.dispatchEvent(new Event("change",{bubbles:true}));
  picker.close(true);
}

function DatePanel({input, picker, field}: PanelProps) {
  const [today,now]=useContext(CalendarNow).split("T");
  const timeOnly=input.getAttribute("type")==="time";
  const combined=input.getAttribute("type")==="datetime-local";
  const withTime=timeOnly || combined;
  const panel=usePickerPanel(picker,field,timeOnly?130:combined?410:336);
  const min=(!timeOnly && input.min.slice(0,10)) || "0001-01-01";
  const max=(!timeOnly && input.max.slice(0,10)) || "9999-12-31";
  const clamp=(v:string)=>v < min ? min : v > max ? max : v;
  const civilDay=today || dayAt(new Date());
  const tomorrow=shift(civilDay,1);
  const clock=now || formatClock(new Date());
  const [cursor,setCursor]=useState(()=>clamp((!timeOnly && input.value.slice(0,10)) || civilDay));
  const [year,month]=cursor.split("-").map(Number);
  const prev=clamp(calendarStep(cursor,"PageUp")!);
  const next=clamp(calendarStep(cursor,"PageDown")!);
  const weekdays=language()==="en"?["Su","Mo","Tu","We","Th","Fr","Sa"]:[..."일월화수목금토"];
  const caption=new Intl.DateTimeFormat(region(),{year:"numeric",month:"long",timeZone:"UTC"}).format(new Date(cursor));
  const allowed=(v:string)=>v>=min && v<=max && v.length===10;
  const selected=combined ? cursor : input.value;
  const [parts,setParts]=useState(()=>{
    const time=timeOnly ? input.value : input.value.split("T")[1];
    return clockParts(time || clock, Number(input.step)>0 && Number(input.step)<60 || !!time?.includes(":",3));
  });
  const time=clockValue(parts);
  const candidate=(combined?cursor+"T":"")+time;
  const valid=withTime && !!time && candidateFor(input,candidate).validity.valid;
  const apply=()=>{if(valid) write(input,picker,candidate);};
  const choose=(day:string)=>combined ? setCursor(day) : write(input,picker,day);
  useLayoutEffect(()=>{
    const target=panel.current?.querySelector<HTMLElement>(timeOnly ? "input" : '[data-day][tabindex="0"]');
    (target ?? panel.current)?.focus({preventScroll:true});
    if(target && panel.current && panel.current.scrollHeight>panel.current.clientHeight)target.scrollIntoView({block:"nearest"});
  },[cursor,panel,timeOnly]);
  function key(e:KeyboardEvent<HTMLDivElement>) {
    e.stopPropagation();
    if(e.nativeEvent.isComposing || e.keyCode===229)return;
    if(e.key==="Escape") {
      e.preventDefault(); picker.close(true); return;
    }
    if(e.ctrlKey || e.altKey || e.metaKey || !(e.target as HTMLElement).hasAttribute("data-day"))return;
    const value=calendarStep(cursor,e.key,e.shiftKey);
    if(!value)return;
    e.preventDefault();setCursor(clamp(value));
  }
  return <div className="dock-date-panel" ref={panel} id={picker.id} popover="manual" role="group" tabIndex={-1}
      aria-label={tr(timeOnly?"시각 선택":combined?"날짜와 시각 선택":"날짜 선택")} onKeyDown={key} onClick={e=>e.stopPropagation()}>
      {!timeOnly && <>
        <div className="date-heading">
          <button type="button" aria-label={tr("이전 달")} disabled={prev===cursor} onClick={()=>setCursor(prev)}><ChevronLeft size={16}/></button>
          <strong aria-live="polite">{caption}</strong>
          <button type="button" aria-label={tr("다음 달")} disabled={next===cursor} onClick={()=>setCursor(next)}><ChevronRight size={16}/></button>
        </div>
        <div className="date-days">
          {weekdays.map(day=><span key={day} aria-hidden="true">{day}</span>)}
          {monthDays(year,month).map(day=>
            <button key={day.key} type="button" data-day={day.key} data-adjacent={day.month!==month}
              aria-label={day.key} aria-pressed={day.key===selected} aria-current={day.key===civilDay?"date":undefined}
              tabIndex={day.key===cursor ? 0 : -1} disabled={!allowed(day.key)}
              onClick={()=>choose(day.key)}>{day.day}</button>)}
        </div>
      </>}
      {withTime && <ClockFields parts={parts} change={setParts} now={clock} apply={apply}/>}
      {withTime && !valid && <small role="status">{tr("날짜 또는 시각을 확인하세요.")}</small>}
      <div className="date-presets">
        {!timeOnly && <>
          <button type="button" disabled={!allowed(civilDay)} onClick={()=>choose(civilDay)}>{tr("오늘")}</button>
          <button type="button" disabled={!allowed(tomorrow)} onClick={()=>choose(tomorrow)}>{tr("내일")}</button>
        </>}
        {!input.required && <button type="button" disabled={!input.value} onClick={()=>write(input,picker,"")}>{tr("지우기")}</button>}
        {withTime && <button type="button" className="date-apply" disabled={!valid} onClick={apply}>{tr("적용")}</button>}
      </div>
    </div>;
}

function FieldPanel(props:PanelProps) {
  const {input,picker}=props;
  const now=useContext(CalendarNow);
  const selected=input.value || (now || dayAt(new Date())).slice(0,7);
  return createPortal(input.getAttribute("type")==="month" ?
    <MonthPanel selected={selected+"-01"} select={v=>write(input,picker,v.slice(0,7))}
      picker={picker} min={input.min || undefined} max={input.max || undefined}/> :
    <DatePanel {...props}/>, input.closest("dialog") || document.body);
}

// Schema-driven forms also use this for non-date columns.
export function FormInput(props:FieldProps) {
  return ["date","time","month","datetime-local"].includes(props.type || "") ?
    <DateField {...props}/> : <input {...props}/>;
}

export function DateField({label,ref,onKeyDown,type="date",...attrs}:FieldProps) {
  const input=useRef<HTMLInputElement>(null);
  const field=useRef<HTMLSpanElement>(null);
  const picker=usePicker();
  useImperativeHandle(ref,()=>input.current!,[]);
  const title=tr(type==="time"?"시각 선택":type==="month"?"연월 선택":type==="datetime-local"?"날짜와 시각 선택":"달력 열기");
  const name=label || attrs["aria-label"];
  const Icon=type==="time"?Clock3:CalendarDays;
  return <span className="dock-date" data-type={type} ref={field}>
    <input {...attrs} type={type} ref={input} onKeyDown={event=>{
      onKeyDown?.(event);
      if(event.defaultPrevented || event.nativeEvent.isComposing || attrs.readOnly)return;
      if(event.altKey && event.key==="ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        picker.setOpen(true);
      }
    }}/>
    {!attrs.readOnly && <button type="button" ref={picker.button} disabled={attrs.disabled}
      aria-expanded={picker.open} aria-controls={picker.open ? picker.id : undefined}
      aria-label={name ? undefined : title}
      title={title+" · Alt + ↓"} onClick={()=>picker.setOpen(!picker.open)}>
      <Icon size={15} aria-hidden="true"/>
      {name && <span className="control-name">{name+" "+title}</span>}
    </button>}
    {picker.open && input.current && <FieldPanel input={input.current} picker={picker} field={field}/>}
  </span>;
}
