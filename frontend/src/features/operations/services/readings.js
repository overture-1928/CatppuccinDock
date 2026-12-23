import { useQuery } from "@tanstack/react-query";
import { useCenter } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";

export function endpoints(h) {
  const out = new Map(h.services.map((s) => [s.id, s]));
  for (const spec of Object.values(h.board.catalog.data || {}))
    if (spec.module === "proxmox")
      for (const [id, name] of Object.entries(spec.connections || {}))
        out.set(id, { id, name, provider: "proxmox", ...out.get(id) });
  return [...out.values()];
}

export function useHistory(enabled=true) {
  const h = useCenter();
  return useQuery({
    enabled,
    queryKey: ["observations", h.owner],
    queryFn: ({signal}) => api("hub/observations",{signal}),
    staleTime: 45000,
    refetchInterval: h.local?.paused ? false : 60000,
  });
}
