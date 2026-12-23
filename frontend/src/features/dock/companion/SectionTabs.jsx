import {useLayoutEffect,useRef} from "react";

export function SectionTabs({names,value,select,label}){
  const ref=useRef(null);
  useLayoutEffect(()=>{
    const track=ref.current;
    function reveal(){
      const button=track.querySelector('[aria-pressed="true"]');
      if(!button||track.scrollWidth<=track.clientWidth)return;
      const {left,right}=button.getBoundingClientRect(),box=track.getBoundingClientRect();
      if(left<box.left||right>box.right)track.scrollLeft+=(left+right-box.left-box.right)/2;
    }
    const ro=new ResizeObserver(reveal);
    ro.observe(track);
    reveal();
    return ()=>ro.disconnect();
  },[value]);
  return <div className="cp-tabs" role="group" aria-label={label} ref={ref}>
    {names.map(name=><button key={name} aria-pressed={value===name} onClick={()=>select(name)}>{name}</button>)}
  </div>;
}
