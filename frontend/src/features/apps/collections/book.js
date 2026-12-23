import {loadDraft,storeDraft,pendingChanges,draftApplied} from "../../dock/editor/draft";
import {retrySave,transient} from "../../dock/editor/recovery";
import {viewDelta} from "../../operations/monitoring/analysis";
import {reconcile,resolveConflict} from "../../dock/companion/changes";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
export function useBook(owner, ready, perform, name) {
  const cache = useQueryClient(),
    key = ["wave", name, owner],
    path = "hub/wave/" + name;
  const query = useQuery({ queryKey: key, queryFn: () => api(path), enabled: !!ready, staleTime: 60000 });
  const supported=["companion","music-shelf","work-modes","fleet"].includes(name);
  const recoveryKey=["unsaved",owner,name];
  const draft=useQuery({queryKey:recoveryKey,enabled:false,queryFn:()=>null,gcTime:1800000,initialData:()=>supported?loadDraft(owner,name):null});
  function discard(){
    storeDraft(owner,name,null);
    cache.setQueryData(recoveryKey,null);
  }
  function save(patch, message, onSaved, source=query.data) {
    return perform(async () => {
      if (!query.data) throw new Error("계정 설정을 확인하세요.");
      const write = (body,base=source) => api(path, name==="companion"
        ? {method:"PATCH",body:JSON.stringify(viewDelta(base,body))}
        : { method: "PUT", body: JSON.stringify(body) });
      await cache.cancelQueries({ queryKey: key });
      try {
        let next, previous=source;
        try{
          const send=()=>write({...source,...patch});
          next=supported?await retrySave(send):await send();
        }catch(error){
          if(error.status!==409||!supported)throw error;
          const latest=await api(path);
          cache.setQueryData(key,latest);
          const {data,conflicts}=reconcile(source,patch,latest);
          const answers=conflicts.length?await resolveConflict(conflicts):{};
          if(!answers)throw new Error("서버 변경을 유지했습니다. 작성한 설정을 확인하세요.",{cause:error});
          previous=latest;
          const merged=conflicts.length?reconcile(source,patch,latest,answers).data:data;
          next=JSON.stringify(merged)===JSON.stringify(latest)?latest:await retrySave(()=>write(merged,latest));
        }
        const pending=cache.getQueryData(recoveryKey);
        if(draftApplied(pending,source,patch,next))discard();
        cache.setQueryData(key, next);
        onSaved?.(next,previous);
      } catch (e) {
        if(supported&&transient(e)){
          const prior=cache.getQueryData(recoveryKey);
          const changes=pendingChanges(source,prior,patch);
          const entry={source,patch:changes,at:Date.now()};
          const persisted=storeDraft(owner,name,entry);
          cache.setQueryData(recoveryKey,{...entry,persisted});
        }
        if (e.status === 409) await query.refetch();
        throw e;
      }
    }, message);
  }
  return { unsaved:!!draft.data,draft:draft.data,discard,
    recover:()=>draft.data&&save(draft.data.patch,"이전 변경을 저장했습니다.",null,draft.data.source), data: ready ? query.data : null, save, retry: query.refetch, error: query.isError };
}
