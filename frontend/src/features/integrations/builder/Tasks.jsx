import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { PanelsTopLeft, ListChecks, Filter } from "lucide-react";
import { useCenter, write } from "../../dock/center/useHub";
import { go } from "./deck";
import "./style.css";
const listeners = new Set();
let local = [];
const listen = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const notify = () => listeners.forEach((fn) => fn());
export function track(name, controller) {
  const item = { name, controller };
  local = [...local, item];
  notify();
  return () => {
    local = local.filter((v) => v !== item);
    notify();
  };
}
export function useTasks(h, open = false) {
  const browser = useSyncExternalStore(listen, () => local);
  const query = useQuery({
    queryKey: ["un-tasks", h.owner],
    queryFn: async () => {
      const [jobs, uploads] = await Promise.all([
        write("wave/jobs", undefined, "GET"),
        write("transfers", undefined, "GET"),
      ]);
      return { items: jobs.items, uploads };
    },
    enabled: h.ready && !h.forge.masked,
    staleTime: 4000,
    refetchInterval: open ? 5000 : 30000,
  });
  return { browser, query, items: query.data?.items || [], uploads: query.data?.uploads || [] };
}
export function TaskIndicator() {
  const h = useCenter();
  return h?.ready && h.deck && !h.forge.masked ? <Indicators h={h} /> : null;
}
function Indicators({ h }) {
  const { items, browser, uploads } = useTasks(h);
  const active = items.filter((v) => ["pending", "running", "stopping", "ready"].includes(v.state));
  const n = active.length + browser.length + uploads.length;
  const { pref, desktops, current } = h.deck;
  return (
    <>
      {!!desktops.length && (
        <label className="statusbar-widget un-select" title={"데스크톱 · " + (current?.name || "기본")}>
          <PanelsTopLeft size={15} />
          <select
            aria-label="데스크톱 바로 전환"
            value={pref.id || ""}
            onChange={(e) =>
              e.target.value === ":edit"
                ? go(h, "배치", "가상 데스크톱과 자동 전환")
                : h.deck.change({ id: e.target.value })
            }
          >
            <option value="">자동 전환</option>
            <option value="all">기본 · 전체 표시</option>
            {desktops.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
            <option value=":edit">데스크톱 설정…</option>
          </select>
        </label>
      )}
      {!!(pref.profile || pref.period || pref.server || pref.cluster) && (
        <button
          className="statusbar-widget"
          title="적용 중인 필터"
          onClick={() => go(h, "배치", "대시보드 공통 필터")}
        >
          <Filter size={15} />
        </button>
      )}
      {!!n && (
        <button
          className="statusbar-widget"
          title="작업과 변경 승인"
          onClick={() => go(h, "운영", "작업과 변경 승인")}
        >
          <ListChecks size={15} />
          {n}
        </button>
      )}
    </>
  );
}
