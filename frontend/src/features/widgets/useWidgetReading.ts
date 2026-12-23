import {createContext,useContext} from "react";
export const ReadingVisible=createContext(true);
export const ReadingPreview=createContext(false);
import {measure} from "../dock/companion/timing";
import {useCompanion} from "../dock/companion/context";
import { useQuery } from "@tanstack/react-query";
import { useCenter } from "../dock/center/useHub";
import type { Instance, Renderer } from "./contracts";
import {limitedRead} from "./loadGate";
import { readingSchedule } from "./readingPolicy";

// Use the same request, cache entry, and backoff for the dock, dashboard and summary column.
export function useWidgetReading(owner: string, renderer: Exclude<Renderer, { local: true }>, item: Instance, near=true) {
  const hub = useCenter();
  near = useContext(ReadingVisible) && near;
  const rule = useCompanion().tile("widget-"+item.id);
  const interval = rule.refresh || Number(item.config.refresh_interval) || 60;
  // A new configuration needs its first reading even during layout editing.
  // Suppress subsequent background refreshes until the preview is closed.
  const preview = useContext(ReadingPreview);
  const paused = preview || !!hub?.board?.pauseUntil || !!hub?.local?.paused;
  const queryKey = ["reading", owner, item.widget_type.split(".")[0], renderer.dataKey(item)];
  const query = useQuery({
    queryKey,
    queryFn: ({ signal, client, queryKey }) => {
      const load=async()=>{
        const start=performance.now(), child=new AbortController();
        const stop=()=>child.abort(signal.reason);
        if(signal.aborted)stop();
        else signal.addEventListener("abort",stop,{once:true});
        const timer=setTimeout(()=>child.abort(new DOMException("응답 시간 초과","TimeoutError")),25000);
        try {
          return await renderer.load(item,child.signal,client.getQueryData(queryKey));
        } finally {
          clearTimeout(timer);
          signal.removeEventListener("abort",stop);
          measure(owner,item.title+" · "+String(item.id).slice(-5)+" 요청",start);
        }
      };
      const cache=client.getQueryCache();
      const idle=cache.findAll({queryKey:["reading",owner],type:"inactive",fetchStatus:"idle"}).filter(q=>!q.getObserversCount());
      if(idle.length>64)idle.sort((a,b)=>a.state.dataUpdatedAt-b.state.dataUpdatedAt).slice(0,-64).forEach(q=>cache.remove(q));
      return limitedRead(item.integration_id||item.source_id||"local",signal,()=>hub?.local?.budget?hub.local.budget.read(item,signal,load):load())
    },
    meta: { dockReading: true, title: item.title },
    staleTime: Math.min(30000, Math.max(5000, interval * 500)),
    gcTime:120000,
    enabled:near,
    ...readingSchedule(Math.max(10, interval) * 1000, paused||!near,!!rule.adaptive_refresh),
  });
  return { query, paused, queryKey };
}
