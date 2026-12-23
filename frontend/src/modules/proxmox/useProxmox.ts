import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../shared/lib/api.js";
import { onPanelRequest } from "./panel";

import type { Connection } from "./types";
export type { Connection } from "./types";

export function useProxmox(owner: string, ids: string[], enabled: boolean) {
  const client = useQueryClient();
  const [selectedId, select] = useState<string | null>(null);
  const key = ["connections", owner];
  const { data, refetch } = useQuery<Connection[]>({
    queryKey: key, enabled,
    queryFn: async ({ signal }) => (await api("integrations/proxmox", { signal })).integrations,
  });
  const connections = enabled ? data ?? [] : [];
  function replace(row: Connection) {
    client.setQueryData<Connection[]>(key, rows => rows?.map(item => item.id === row.id ? row : item));
  }
  useEffect(() => {
    if (!enabled) return;
    return onPanelRequest(id => {
      if (!data?.some(row => row.id === id)) void refetch();
      select(id);
    });
  }, [data, refetch, enabled]);
  useEffect(() => {
    if (!enabled || !data?.length || !ids.length) return;
    const controller = new AbortController();
    const pending = new Set<string>();
    async function tick() {
      if (document.hidden || !data) return;
      const due = data.filter(row => row.config.enabled && row.config.bookmark_ids.some(id => ids.includes(id))
        && (row.refreshing || row.next_check <= Date.now() / 1000) && !pending.has(row.id));
      for (const row of due.slice(0, 2)) {
        if (controller.signal.aborted) return;
        pending.add(row.id);
        try {
          const result = await client.fetchQuery({
            queryKey: ["reading", owner, "proxmox", row.id],
            queryFn: ({ signal }) => api("integrations/proxmox/" + encodeURIComponent(row.id) + "/refresh", { method: "POST", signal }),
            staleTime: 5000,
          });
          if (!controller.signal.aborted) replace(result);
        } catch { /* Retain the previous summary until the next check. */ }
        finally { pending.delete(row.id); }
      }
    }
    void tick();
    const interval = window.setInterval(tick, 15_000);
    document.addEventListener("visibilitychange", tick);
    return () => { controller.abort(); clearInterval(interval); document.removeEventListener("visibilitychange", tick); };
  }, [ids, data, enabled, owner, client]);
  const byBookmark = new Map<string, Connection>();
  for (const row of connections) if (row.config.enabled) for (const id of row.config.bookmark_ids) byBookmark.set(id, row);
  return { byBookmark, selected: connections.find(row => row.id === selectedId && row.config.enabled), select, replace };
}
