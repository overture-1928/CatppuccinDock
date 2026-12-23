import {useId, useLayoutEffect, useRef, useState} from "react";
import {ChevronDown} from "lucide-react";
import {tr} from "../../../shared/lib/locale";

export function RecordText({children, lines=4, heading=false}) {
  const Tag=heading?"h3":"p";
  const text=useRef(null);
  const root=useRef(null);
  const id=useId();
  const [long,setLong]=useState(false);
  const [open,setOpen]=useState(false);
  const height=useRef(null);
  useLayoutEffect(()=>{
    const el=text.current;
    if(!el)return;
    const measure=()=>{
      if(!el.clientWidth)return;
      const max=lines*parseFloat(getComputedStyle(el).lineHeight);
      setLong(el.scrollHeight>max+1);
    };
    const resize=new ResizeObserver(measure);
    resize.observe(el);
    measure();
    return ()=>resize.disconnect();
  },[children,lines]);
  useLayoutEffect(()=>{
    const el=root.current;
    if(!el || height.current===null)return;
    const start=height.current;
    height.current=null;
    if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const effect=el.animate([{height:start+"px"},{height:el.offsetHeight+"px"}],
      {duration:180,easing:"ease-out"});
    return ()=>effect.cancel();
  },[open]);
  if(!children)return null;
  return <div className="record-text" ref={root}>
    <Tag id={id} ref={text} style={{"--preview-lines":lines}} data-open={open}>{children}</Tag>
    {long && <button type="button" aria-expanded={open} aria-controls={id} onClick={()=>{
      height.current=root.current.getBoundingClientRect().height;
      if(open && root.current.getBoundingClientRect().top<0)root.current.scrollIntoView({block:"start"});
      setOpen(!open);
    }}>{tr(heading?(open?"제목 접기":"제목 펼치기"):(open?"접기":"더보기"))}<ChevronDown/></button>}
  </div>;
}
