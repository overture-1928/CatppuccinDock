import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { request } from "../../shared/core/api";
import { tr } from "../../shared/lib/locale.js";
import { appUrl } from "../../shared/lib/navigation.js";
import { quickSettings, settingsPath } from "../settings/quickSettings.js";
import { useConnections, connectionLabels } from "../settings/useConnections";
import { loadSections, type Section } from "../settings/sections";

const orderSchema = z.object({order:z.array(z.string())});
export function useSettingsMatches(owner:string, term:string, enabled:boolean, personal:boolean, servicesOnly = false) {
  const menu = useQuery({
    queryKey:["search-navigation",owner],
    enabled:enabled && !!owner, staleTime:120_000, retry:false,
    queryFn:async ({signal})=>{
      const [registry, {order}] = await Promise.all([loadSections(), request("navigation",orderSchema,{signal})]);
      return order.map(id=>registry.get(id)).filter((item):item is Section=>!!item);
    },
  });
  const include = enabled && personal && !!owner;
  const servers = useConnections(owner,include);
  const connections = include ? servers.data : undefined;
  const rows = useMemo(()=>{
    if (!enabled || !menu.data) return [];
    return quickSettings(menu.data,connections ?? [],term,servicesOnly).map(item=>{
      const type = item.kind === "service" ? tr("연동 설정") : item.kind === "connection"
        ? tr(connectionLabels[item.state as keyof typeof connectionLabels]) : tr("설정");
      return {
        ...item,
        hint: item.hint === type ? type : item.hint + " · " + type,
        run:()=>location.assign(appUrl(settingsPath(item))),
      };
    });
  },[enabled,menu.data,connections,term,servicesOnly]);
  return {
    rows,
    loading:enabled && (menu.isFetching || (include && servers.isFetching)),
    error:enabled && (menu.isError || (include && servers.isError)),
    retry:()=>{if(menu.isError) void menu.refetch(); if(include && servers.isError) void servers.refetch();},
  };
}
