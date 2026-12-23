import {apps} from "../../apps/catalog";
import {useCompanion} from "./context";
import {useCenter} from "../center/useHub";
import {SummaryCard} from "./Rail";
export function shelfRows(h,c){
  if(!h?.ready||h.shield||h.forge.masked)return [];
  return (c.data?.tiles||[]).filter(t=>t.library&&c.allowed(t.id)&&!t.id.startsWith("widget-"))
    .map(t=>apps.find(a=>a.id===t.id)).filter(a=>a&&h.deck.tile(a.id));
}
export function AppShelf({rows}){
  const c=useCompanion(),h=useCenter();
  return <div className="cx-shelf">{rows.map(tool=><button key={tool.id} onClick={()=>h.openTool(tool.id)} onContextMenu={e=>{
    e.preventDefault();c.show({tab:"빠른 작업",id:tool.id,name:tool.name});
  }}><tool.icon size={15}/><span>{tool.name}<small><SummaryCard row={{tool}} rule={c.tile(tool.id)}/></small></span></button>)}</div>;
}
