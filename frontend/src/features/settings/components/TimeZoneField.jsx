import {useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {Check, ChevronDown, Clock3, LocateFixed, X} from "lucide-react";
import {usePicker, usePickerPanel} from "../../../shared/hooks/usePicker";
import {tr, region, language} from "../../../shared/lib/locale";
import {matchZones, zoneChoices, zoneClock} from "../../../shared/lib/timeZones";
import "./time-zone.css";

function Suggestions({picker, field, rows, active, pick, device, value}) {
  const menu = usePickerPanel(picker,field);
  useLayoutEffect(()=>{
    const list = menu.current;
    const option = list.children[active];
    if (!option) return;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop - 5;
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight + 5;
  },[menu,active,rows]);
  return <div ref={menu} popover="manual" className="zone-suggestions" id={picker.id}
    role="listbox" aria-label={tr("시간대 목록")} onMouseDown={event=>event.preventDefault()}>
    {rows.map(({id,city},i)=><button type="button" id={picker.id+"-"+i} className="zone-option"
      role="option" key={id} tabIndex={-1} aria-selected={value===id} data-active={i===active}
      onClick={()=>pick(id)}>
      <span>{id}</span>
      {device===id ? <small><LocateFixed size={13}/>{tr("이 기기")}</small>
        : language()==="ko" && city && <small>{city}</small>}
      {value===id && <Check size={15}/>}
    </button>)}
    {!rows.length && <p role="status">{tr("도시명이나 Asia/Seoul 형식으로 찾아보세요.")}</p>}
  </div>;
}

export default function TimeZoneField({value, setValue, fallback, format, personal = false}) {
  const field = useRef(null);
  const picker = usePicker();
  const input = useRef(null);
  const [filter, setFilter] = useState("");
  const [index, setIndex] = useState(0);
  const before = useRef("");
  const [device] = useState(()=>Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [now, tick] = useState(Date.now);
  useEffect(()=>{
    const timer = setInterval(()=>tick(Date.now()),15000);
    return ()=>clearInterval(timer);
  },[]);
  const current = value.trim() || fallback;
  const options = useMemo(()=>zoneChoices(device,fallback),[device,fallback]);
  const rows = useMemo(()=>matchZones(options,filter),[options,filter]);
  const active = Math.min(index,rows.length-1);
  const selected = picker.open && active>=0 ? rows[active].id : current;
  const clock = useMemo(()=>zoneClock(selected,format,region(),now),[selected,format,now]);
  const label = tr(personal?"내 시간대":"시간대");
  const id = picker.id + "-input";

  function open(term) {
    if (!picker.open) before.current=value;
    setFilter(term);
    setIndex(term ? 0 : Math.max(0,options.findIndex(row=>row.id===current)));
    picker.setOpen(true);
  }
  function pick(id) {
    setValue(id);
    picker.close(false);
    input.current.focus({preventScroll:true});
  }
  function keyDown(e) {
    if (e.nativeEvent.isComposing || e.keyCode===229 || e.altKey || e.metaKey || e.ctrlKey) return;
    if (picker.open && e.key==="Escape") {
      e.preventDefault();
      e.stopPropagation();
      pick(before.current);
    } else if (picker.open && e.key==="Enter" && active>=0) {
      e.preventDefault();
      pick(rows[active].id);
    } else if (e.key==="ArrowDown" || e.key==="ArrowUp") {
      e.preventDefault();
      if (!picker.open) open("");
      else if(rows.length) setIndex((active + (e.key==="ArrowDown"?1:-1)+rows.length)%rows.length);
    } else if (e.key==="Tab") picker.close(false);
  }
  return <div className="zone-field" data-settings-anchor={personal?"personal-timezone":"timezone"}>
    <label htmlFor={id}>{label}</label>
    <div className="zone-control" ref={field}>
      <input ref={input} id={id} role="combobox" aria-expanded={picker.open} aria-autocomplete="list"
        aria-controls={picker.open ? picker.id : undefined} aria-describedby={picker.id+"-hint"}
        aria-activedescendant={picker.open&&active>=0 ? picker.id+"-"+active : undefined}
        required={!personal} value={value} maxLength={100} autoComplete="off" spellCheck={false}
        onChange={e=>{open(e.target.value);setValue(e.target.value);}} onKeyDown={keyDown}
        placeholder={fallback || "Asia/Seoul"}/>
      {value && <button type="button" onClick={()=>pick("")} aria-label={tr("시간대 지우기")}><X size={15}/></button>}
      <button type="button" aria-label={tr("시간대 찾기")} ref={picker.button} aria-expanded={picker.open}
        onClick={()=>{
          if(picker.open) picker.close(false);
          else {open("");input.current.focus({preventScroll:true});input.current.select();}
        }}><ChevronDown size={16}/></button>
      {picker.open && <Suggestions picker={picker} field={field} rows={rows} device={device}
        value={current} active={active} pick={pick}/>}
    </div>
    <div id={picker.id+"-hint"} className="zone-clock" data-valid={!!clock}>
      <Clock3 size={14}/><span>{clock ? selected+" · "+clock : tr("시간대 이름을 확인하세요.")}</span>
      {device && device!==current && <button type="button" title={device} onClick={()=>pick(device)}>
        <LocateFixed size={13}/>{tr("기기 시간대")}</button>}
    </div>
  </div>;
}
