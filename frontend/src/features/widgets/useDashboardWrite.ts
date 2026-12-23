import {useMutation, useQueryClient} from "@tanstack/react-query";
import {request} from "../../shared/core/api";
import {useCenter} from "../dock/center/useHub";
import {dashboardSchema, type Instance} from "./contracts";
import type {useDashboard} from "./useDashboard";

export function useDashboardWrite({dashboard, path, queryKey}: ReturnType<typeof useDashboard>) {
  const hub=useCenter();
  const client=useQueryClient();
  const previous=dashboard.data;
  return useMutation({
    mutationKey:queryKey,
    mutationFn:(widgets:Instance[]) => request(path,dashboardSchema,{
      method:"PUT", body:JSON.stringify({revision:previous!.revision,widgets}),
    }),
    onMutate:()=>previous,
    onSuccess:async(result,_widgets,before)=>{
      await client.cancelQueries({queryKey});
      const cached=client.getQueryData<typeof result>(queryKey);
      if (cached && cached.revision!==before?.revision && cached.revision!==result.revision) {
        await client.invalidateQueries({queryKey});
        return;
      }
      client.setQueryData(queryKey,result);
      if(before && before.revision!==result.revision){
        hub?.rememberDashboard?.({before:before.widgets,revision:result.revision});
        if(before.widgets.length>result.widgets.length)
          void client.invalidateQueries({queryKey:["bookmark-grid",queryKey[1]]});
      }
    },
    onError:()=>client.invalidateQueries({queryKey}),
  });
}
