import {useState} from "react";

// Keep the native keyboard/tab order for short collections. Overscan when moving
// focus across a window boundary as well as when scrolling with the pointer.
export function WindowRows({rows,children,className="at-list"}){
  const [top,scroll]=useState(0);
  if(rows.length<=72)return <div className={className}>{rows.map(children)}</div>;
  const start=Math.min(Math.max(0,rows.length-22),Math.max(0,Math.floor(top/56)-6));
  return <div className={className+" at-window"} onScroll={e=>scroll(e.currentTarget.scrollTop)}>
    <div style={{height:start*56}}/>
    {rows.slice(start,start+22).map((r,i)=><div key={r.id||i} className="at-entry" onFocus={e=>{
      if(i===20||i===1)e.currentTarget.scrollIntoView({block:"center"});
    }}>{children(r,start+i)}</div>)}
    <div style={{height:Math.max(0,rows.length-start-22)*56}}/>
  </div>
}
