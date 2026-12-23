import {useEffect,useRef} from "react";
import {remember,stored} from "../../../shared/core/storage";
import {useMetricSources} from "../../operations/monitoring/useMetricSources";
import {useCenter} from "../../dock/center/useHub";
import {useCompanion} from "../../dock/companion/context";

// Capture numeric readings already collected by this tab, never credentials or HTML.
export default function Recorder(){
  const h=useCenter(), c=useCompanion();
  const {options}=useMetricSources(undefined);
  const latest=useRef(null);
  useEffect(()=>{latest.current={options,h,c}});
  useEffect(()=>{
    const key="dock:recording:"+h.owner;
    const session=c.recording;
    if(!session)return;
    let frames=[];
    function sample(){
      const {options,h,c}=latest.current;
      const at=Math.floor(Date.now()/1000);
      if(Date.now()/1000>=session.end||session.owner!==h.owner||!h.ready||h.shield||h.forge.masked||h.local?.paused){
        c.record(null);return;
      }
      const values=Object.fromEntries(options.map(s=>[s.id,Object.fromEntries(Object.entries(s.metrics||{}).filter(([,v])=>Number.isFinite(v)))]));
      const layout=c.mode?.layout||h.board.bookmarks.query.data?.tiles||[];
      const widgets=h.board.dashboard.data?.widgets||[];
      const placed=new Set();
      const tiles=options.slice().sort((a,b)=>Number(!!b.widget)-Number(!!a.widget)).flatMap(s=>{
        if(!Object.keys(values[s.id]).length)return [];
        const slot=layout.find(t=>!placed.has(t.i)&&(t.i==="widget-"+s.widget?.id||widgets.some(w=>"widget-"+w.id===t.i&&w.integration_id===s.id)));
        if(slot)placed.add(slot.i);
        return [{id:s.id,name:s.name,x:slot?.x,y:slot?.y,w:slot?.w,h:slot?.h,accent:slot&&c.tile(slot.i).accent}];
      });
      if(!tiles.length)return;
      const formulas=h.modes.data?.formulas||[];
      const next=[...frames,[at,values,{tiles,formulas}]];
      const text=JSON.stringify({version:1,frames:next,tiles:[],formulas:[],source:session.source});
      if(text.length<=800000)remember(key,text);
      if(text.length>800000||stored(key)!==text){
        c.record(null);
        window.dispatchEvent(new CustomEvent("dock:recorded",{detail:"저장 공간이 부족해 녹화를 중지했습니다."}));
        return;
      }
      frames=next;
      window.dispatchEvent(new CustomEvent("dock:recorded"));
    }
    sample();
    const id=setInterval(sample,60000);
    return ()=>clearInterval(id);
  },[h.owner,c.recording]);
  return null;
}
