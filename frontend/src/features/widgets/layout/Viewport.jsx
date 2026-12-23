import {useEffect,useRef,useState} from "react";
import {freshness} from "../../operations/monitoring/faults";
import {ReadingPreview,ReadingVisible} from "../useWidgetReading";

export function Viewport({children,editing,id,onEmpty,compact,widgetType}){
  const node=useRef(null),[near,show]=useState(true);
  useEffect(()=>{
    const el=node.current;
    const observer=new IntersectionObserver(([entry])=>show(entry.isIntersecting));
    observer.observe(el);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    if(editing)return;
    // Only apps have an empty record list. A missing metric or the text of
    // a note must not collapse the entire service or note widget.
    if(!compact || (widgetType && widgetType !== "personal.app")){
      onEmpty(prev=>prev[id]?{...prev,[id]:false}:prev);
      return;
    }
    const el=node.current;
    function check(){
      const text=el.textContent.trim();
      const empty=!!el.querySelector('[data-empty="true"]')||text.length<100&&!el.querySelector("input,textarea,video,iframe,canvas")&&/기록이 없습니다|데이터가 없습니다|아직 .+없습니다|항목이 없습니다|기록 없음|데이터 없음|등록된 .+없습니다/.test(text);
      onEmpty(prev=>!!prev[id]===empty?prev:{...prev,[id]:empty});
    }
    const observer=new MutationObserver(check);
    check();observer.observe(el,{subtree:true,childList:true,characterData:true,attributeFilter:["data-empty"]});
    return ()=>observer.disconnect();
  },[editing,compact,id,onEmpty,widgetType]);
  return <div ref={node} className="tile-content" inert={editing}>
    <ReadingVisible.Provider value={near}>
      <ReadingPreview.Provider value={!!editing}>{children}</ReadingPreview.Provider>
    </ReadingVisible.Provider>
  </div>
}
export function Status({server}){
  if(!server)return null;
  const state=freshness(server), at=server.at?new Date(server.at*1000):null;
  const label=({error:"연결 오류",ok:"정상 · 최근 수집",stale:"오래됨",late:"수집 지연",pending:"수집 대기"}[state])+" "+(at?.toLocaleString("ko-KR")||"");
  return <i role="img" aria-label={label} title={label} className="cc-status" data-state={state}/>
}
