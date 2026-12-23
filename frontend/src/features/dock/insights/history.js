import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
const path = "hub/orbit/history";
export function combine(a = [], b = [], now = Date.now() / 1000) {
  const times = new Map();
  for (const point of [...a, ...b]) {
    const slot = Math.floor(point[0] / 300);
    if (point[0] >= now - 604800 && (!times.has(slot) || times.get(slot)[0] < point[0]))
      times.set(slot, point);
  }
  return [...times.values()].sort((a, b) => a[0] - b[0]).slice(-2016);
}
export function useArchive(owner, sync, excluded) {
  const [issue, warn] = useState(""),
    queue = useRef(new Map()),
    timing = useRef(new Map()),
    flush = useRef(null);
  const remote = useQuery({
    queryKey: ["history-sync", owner],
    enabled: !!sync,
    staleTime: 60000,
    refetchInterval: 300000,
    queryFn: ({ signal }) => api(path, { signal }),
  });
  const send = useCallback(
    (id, at, values) => {
      if (!sync || Math.floor(at / 300) === timing.current.get(id)) return;
      if (JSON.parse(excluded).includes(id.slice(0, id.lastIndexOf("-")))) return;
      if ((queue.current.get(id)?.at || 0) >= at) return;
      queue.current.set(id, { id, at, values });
      if (!flush.current)
        flush.current = setTimeout(async () => {
          const points = [...queue.current.values()].slice(-120);
          queue.current.clear();
          flush.current = null;
          try {
            await api(path, { method: "POST", body: JSON.stringify({ points }) });
            for (const p of points) timing.current.set(p.id, Math.floor(p.at / 300));
            warn("");
          } catch (e) {
            warn(e.message);
          }
        }, 1200);
    },
    [sync, owner, excluded],
  );
  useEffect(
    () => () => {
      clearTimeout(flush.current);
      flush.current = null;
      queue.current.clear();
      timing.current.clear();
    },
    [sync, owner, excluded],
  );
  async function clear(widget) {
    for (const id of queue.current.keys()) {
      if (!widget || id.slice(0, id.lastIndexOf("-")) === widget) queue.current.delete(id);
    }
    await api(widget ? path + "?widget=" + encodeURIComponent(widget) : path, { method: "DELETE" });
    await remote.refetch();
  }
  return {
    send,
    clear,
    refresh: remote.refetch,
    series: sync ? remote.data?.series : {},
    issue: issue || remote.error?.message,
  };
}
