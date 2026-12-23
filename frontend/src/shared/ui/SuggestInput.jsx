import {useLayoutEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import { textMatcher } from "../lib/textMatcher.js";
import {tr} from "../lib/locale";
import {usePicker, usePickerPanel} from "../hooks/usePicker";
import "./suggest-input.css";

function Suggestions({picker, input, items, active, choose}) {
  const list = usePickerPanel(picker, input);
  useLayoutEffect(()=>{
    const option = list.current.children[active];
    if (option) option.scrollIntoView({block:"nearest"});
    else list.current.scrollTop = 0;
  }, [active, list, items.length]);
  return createPortal(
    <div ref={list} popover="manual" id={picker.id} role="listbox" aria-label={tr("입력 제안")}
      className="dock-suggestions" onMouseDown={e=>e.preventDefault()}>
      {items.map((text,i)=><div key={text} role="option" id={picker.id+"-"+i} aria-selected={i===active}
        onClick={e=>{e.preventDefault();e.stopPropagation();choose(text);}}>{text}</div>)}
    </div>,
    input.current.closest("dialog") || document.body
  );
}

// Free text remains valid. Enter accepts a suggestion only after arrow navigation.
export function SuggestInput({items:source, value="", onValueChange, ...attrs}) {
  const items=source ?? [];
  const picker=usePicker();
  const input=useRef(null);
  const [index, setIndex]=useState(-1);
  const [all, showAll]=useState(false);
  const matches=textMatcher(all?"":value);
  const rows=picker.open ? [...new Set(items.filter(text=>typeof text==="string" && text &&
    (!attrs.maxLength || text.length<=attrs.maxLength) && matches(text.replaceAll("_"," ")+" "+text)))] : [];
  const open=!!rows.length;
  const active=Math.min(index,rows.length-1);
  function hide() {
    picker.close(false);
    setIndex(-1);
  }
  function choose(text) {
    hide();
    onValueChange(text);
    input.current.focus({preventScroll:true});
  }
  function type(e) {
    if(e.nativeEvent.isComposing || e.keyCode===229 || e.metaKey || e.ctrlKey || e.altKey)return;
    if(e.key==="Tab")return hide();
    if(e.key==="ArrowDown" || e.key==="ArrowUp") {
      if(!items.length)return;
      e.preventDefault();
      e.stopPropagation();
      if(!open) {
        showAll(true);
        picker.setOpen(true);
        setIndex(e.key==="ArrowDown"?0:items.length-1);
      } else setIndex(e.key==="ArrowDown"?(active+1)%rows.length:active<=0?rows.length-1:active-1);
    } else if(open && (e.key==="Escape" || (e.key==="Enter" && active>=0))) {
      e.preventDefault();
      e.stopPropagation();
      if(e.key==="Escape")hide();
      else choose(rows[active]);
    }
  }
  return <>
    <input {...attrs} ref={input} value={value} autoComplete="off" role="combobox"
      aria-expanded={open} aria-autocomplete="list" aria-controls={open?picker.id:undefined}
      aria-activedescendant={active>=0 ? picker.id+"-"+active : undefined}
      onKeyDown={type} onClick={()=>{showAll(true);setIndex(-1);picker.setOpen(true);}}
      onChange={e=>{onValueChange(e.target.value);setIndex(-1);showAll(false);picker.setOpen(true);}}/>
    {open && <Suggestions picker={picker} input={input} items={rows} active={active} choose={choose}/>}
  </>;
}
