import {useEffect,useMemo,useState} from "react";
import {useCenter} from "../../dock/center/useHub";
import {endpoints} from "../services/readings";
import {archive,historical} from "../../bookmarks/tools/History";
import {historyId} from "../../dock/panels/metrics";
import {combine} from "../../dock/insights/history";

// Use the same hourly buckets as service observations, retaining the last widget sample per hour.
export function useMetricSources(observed,enabled=true){
  const h=useCenter(),[revision,tick]=useState(0);
  const widgets=h.board.dashboard.data?.widgets;
  const remote=h.desk?.archive?.series;
  const allowed=enabled&&!h.shield&&!h.forge.masked;
  useEffect(()=>{
    if(!allowed)return;
    let timer;
    const update=()=>{clearTimeout(timer);timer=setTimeout(()=>tick(v=>v+1),120)};
    window.addEventListener("dock:metrics-changed",update);
    return ()=>{window.removeEventListener("dock:metrics-changed",update);clearTimeout(timer)};
  },[allowed]);
  return useMemo(()=>{
    const options=endpoints(h),series={...observed};
    if(allowed){
      const local=archive(h);
      for(const widget of widgets||[]){
        if(!widget.enabled||!widget.id||!historical(widget))continue;
        const key=historyId(widget),id="w-"+widget.id;
        const points=combine(local[key],remote?.[key]);
        if(!points.length)continue;
        const [at,metrics]=points.at(-1);
        options.push({id,name:"위젯 · "+(widget.title||widget.widget_type),provider:"기록",metrics,at,widget});
        series[id]=Array.from(new Map(points.map(([t,v])=>[Math.floor(t/3600)*3600,v])));
      }
    }
    return {options,series};
  },[allowed,h.owner,widgets,remote,h.board.catalog.data,h.services,observed,revision]);
}

