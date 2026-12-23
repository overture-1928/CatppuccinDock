import { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { tr } from "../../shared/lib/locale.js";
import "./search-scopes.css";

type Props = {
  groups: Record<string,string>;
  active: string;
  select: (key:string)=>void;
  launcher?: boolean;
};

export function SearchScopes({groups,active,select,launcher}:Props) {
  const ref=useRef<HTMLDivElement>(null);
  const [edges,setEdges]=useState(0);
  const keys=Object.keys(groups).join("|");
  useLayoutEffect(()=>{
    const list=ref.current!;
    function measure(){
      const {scrollLeft,clientWidth,scrollWidth}=list;
      setEdges((scrollLeft>1?1:0) | (scrollLeft+clientWidth<scrollWidth-1?2:0));
    }
    function reveal(){
      const selected=list.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
      if(selected) {
        const left=selected.offsetLeft-list.scrollLeft;
        const right=left+selected.offsetWidth-list.clientWidth;
        if(left<28)list.scrollLeft+=left-28;
        else if(right>-28)list.scrollLeft+=right+28;
      }
      measure();
    }
    const resize=new ResizeObserver(reveal);
    resize.observe(list);
    for(const button of list.children)resize.observe(button,{box:"border-box"});
    list.addEventListener("scroll",measure);
    reveal();
    return ()=>{resize.disconnect();list.removeEventListener("scroll",measure);};
  },[active,keys]);
  const step=(side:number)=>{
    const list=ref.current!;
    list.scrollBy({left:side*Math.max(60,list.clientWidth-90)});
  };
  return <div className="search-scope-rail" data-edges={edges}>
    {edges&1 ? <button type="button" className="scope-back" aria-label={tr("이전 검색 범위 보기")} onClick={()=>step(-1)}><ChevronLeft size={16}/></button>:null}
    <div className={launcher?"launch-filters":"cx-search"} ref={ref} role="group" aria-label={tr("검색 범위")}>
      {Object.entries(groups).map(([key,name],i)=><button key={key} type="button"
        aria-pressed={active===key} title={tr(name)+" · Alt+"+(i+1)} aria-keyshortcuts={"Alt+"+(i+1)}
        aria-label={launcher?tr(name):tr(name+" 범위")}
        onFocus={e=>{
          if(e.currentTarget.matches(":focus-visible")) e.currentTarget.scrollIntoView({block:"nearest",inline:"nearest"});
        }}
        onClick={()=>select(key)}>{tr(name)}</button>)}
    </div>
    {edges&2 ? <button type="button" className="scope-next" aria-label={tr("다음 검색 범위 보기")} onClick={()=>step(1)}><ChevronRight size={16}/></button>:null}
  </div>;
}
