import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { request } from "../../shared/core/api";

const connections = z.array(z.object({
  provider:z.string(), id:z.string(), name:z.string(), state:z.enum(["ok","pending","disabled","error"]),
}));

export type Connection = z.infer<typeof connections>[number];
export const connectionLabels = {ok:"연결 확인됨",pending:"확인 전",disabled:"사용 중지됨",error:"확인 필요"};

export function useConnections(owner:string, enabled=true) {
  return useQuery({
    queryKey:["settings-connections",owner],
    queryFn:({signal})=>request("navigation/connections",connections,{signal}),
    enabled, refetchOnMount:"always", retry:false,
  });
}
