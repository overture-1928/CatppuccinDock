import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useRef } from "react";
import { api } from "../../shared/lib/api.js";
export function useHouse(owner) {
  return usePlan(owner, "home");
}
export function usePlan(owner, scope = "plan") {
  const path = "hub/" + scope;
  const key = [scope === "plan" ? "timeplan" : scope, owner],
    client = useQueryClient(),
    lock = useRef(false);
  const q = useQuery({ queryKey: key, queryFn: () => api(path), enabled: !!owner, staleTime: 30000 });
  const [saving, busy] = useState(false),
    [message, note] = useState("");
  const data = q.data;
  async function save(patch) {
    if (!data || lock.current) return false;
    lock.current = true;
    busy(true);
    note("");
    try {
      const next = await api(path, { method: "PUT", body: JSON.stringify({ ...data, ...patch }) });
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, next);
      note("계획을 저장했습니다.");
      return true;
    } catch (e) {
      note(e.message);
      if (e.status === 409) q.refetch();
      return false;
    } finally {
      lock.current = false;
      busy(false);
    }
  }
  return { data, save, saving, message: message || q.error?.message };
}
