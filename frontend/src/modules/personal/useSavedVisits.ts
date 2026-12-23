import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { loadVisits } from "../../features/bookmarks/bookmarkActivity.js";

type Visits = {items:Array<{id:string; at:number}>};
const visitTimes = (data:Visits)=>new Map(data.items.map(row=>[row.id,row.at]));

// Visiting a link and removing it from Read later are separate actions. Only
// request visit history when the user explicitly filters by recorded visits.
export function useSavedVisits(owner:string, enabled:boolean) {
  const query = useQuery({
    queryKey:["bookmark-visits",owner],
    queryFn:({signal})=>loadVisits(signal),
    select:visitTimes, enabled, retry:false, gcTime:0, refetchOnWindowFocus:"always",
  });
  const refresh = query.refetch;
  useEffect(()=>{
    if (!enabled) return;
    // recordBookmarkVisit dispatches before adding the pending POST to its set.
    const opened=()=>queueMicrotask(()=>void refresh());
    window.addEventListener("dock:bookmark-visited",opened);
    return ()=>window.removeEventListener("dock:bookmark-visited",opened);
  },[enabled,refresh]);
  return query;
}
