import {useCompanion} from "../companion/context";
import {useForeground} from "../navigation/useForeground"
import {address} from "../../bookmarks/sites/sites"
import { useEffect, useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Columns2, X } from "lucide-react";
import { useCenter } from "./useHub";
import { apps } from "../../apps/catalog";
import { api } from "../../../shared/lib/api";
import { remember, stored } from "../../../shared/core/storage";

export function SplitAction({ tool }) {
  const h = useCenter();
  return (
    <button
      aria-label="화면 분할"
      title="화면 분할"
      className="search-launch"
      aria-pressed={!!h.split}
      onClick={() => h.setSplit(h.split ? "" : apps.find((a) => a.id !== tool).id)}
    >
      <Columns2 size={16} />
    </button>
  );
}
export function Pair({ tool, children, render }) {
  const h = useCenter(),
    host = useRef(null);
  const key = "dock:ratio:" + h.owner;
  const [ratio, set] = useState(() => Math.max(25, Math.min(75, Number(stored(key)) || 50)));
  const second = apps.find((t) => t.id === h.split && t.id !== tool) || apps.find((t) => t.id !== tool);
  const update = (n) => {
    const v = Math.max(25, Math.min(75, Math.round(n)));
    set(v);
    remember(key, String(v));
  };
  return (
    <div className="dock-pair" ref={host} data-open={!!h.split} style={{ "--split": ratio + "%" }}>
      <div>{children}</div>
      {h.split && (
        <>
          <div
            className="dock-divider"
            role="separator"
            tabIndex={0}
            aria-valuemin={25}
            aria-valuemax={75}
            aria-valuenow={ratio}
            aria-label="앱 분할 비율"
            aria-orientation="vertical"
            onDoubleClick={() => update(50)}
            onKeyDown={(e) => {
              if (["ArrowRight", "ArrowLeft"].includes(e.key)) {
                e.preventDefault();
                e.stopPropagation();
                update(ratio + (e.key === "ArrowRight" ? 5 : -5));
              }
            }}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                const b = host.current.getBoundingClientRect();
                update((100 * (e.clientX - b.left)) / b.width);
              }
            }}
          />
          <div>
            <div className="pair-picker">
              <select aria-label="함께 열 앱" value={second.id} onChange={(e) => h.setSplit(e.target.value)}>
                {apps
                  .filter((a) => a.id !== tool)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
              <button aria-label="분할 닫기" className="search-launch" onClick={() => h.setSplit("")}>
                <X size={14} />
              </button>
            </div>
            {render(second)}
          </div>
        </>
      )}
    </div>
  );
}
export function useOps() {
  const h = useCenter();
  return useQuery({
    queryKey: ["dock-operations", h.owner],
    queryFn: () => api("hub/ops"),
    staleTime: 3000,
    refetchInterval: 60000,
  });
}
export function themeVars(s) {
  if (!s) return {};
  return {
    "--dock-radius": s.radius + "px",
    "--dock-alpha": s.opacity + "%",
    "--dock-shadow": s.shadow + "px",
    "--dock-gap": s.gap + "px",
    "--dock-font": { 고딕: "system-ui", 명조: "serif", 고정폭: "monospace" }[s.font] || "inherit",
  };
}
export function DeskEffects() {
  const h = useCenter();
  const c=useCompanion();
  useForeground(h,c.data?.maintenance)
  const done = useRef(false);
  useEffect(() => {
    if (!h.ready || done.current) return;
    done.current = true;
    const hash = new URLSearchParams(location.hash.slice(1));
    if(hash.has("dock-tabs")){
        history.replaceState(history.state,"",location.pathname+location.search)
        try{
            const items=JSON.parse(hash.get("dock-tabs"))
            if(Array.isArray(items)){
             const tabs=items.slice(0,100).filter(t=>typeof t?.title==="string"&&typeof t.url==="string"&&/^https?:\/\//i.test(t.url)&&t.url.length<=2048)
             if(tabs.length){h.importTabs(tabs);h.setPanel("세션")}
            }
        }catch{ /* Ignore malformed tab groups */ }
    }
    const url = hash.get("dock-save");
    if (url && /^https?:\/\//i.test(url)) {
      history.replaceState(history.state, "", location.pathname + location.search);
      const origin=address(hash.get("source")||"")
      if(origin){origin.search="";origin.hash=""}
      const quote=hash.get("quote")?.slice(0,800)
      const citation=[origin?"출처 · "+origin.href:"",quote?"“"+quote+"”":""].filter(Boolean).join("\n").slice(0,2000)
      h.quickAdd({ kind: "bookmark", url, title: hash.get("title")?.slice(0, 120),citation });
    }
  }, [h]);
  useEffect(() => {
    if (
      !h.ready ||
      !h.desk.prefs || h.desk.prefs.utility.primary_delay || h.forge.masked || h.shield ||
      !h.settings.extra?.localNotify ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    )
      return;
    const key = "dock:notification:" + h.owner;
    const seen = Number(stored(key)) || Date.now() / 1000;
    const notice = (c.alerts||h.events).find((e) => e.at > seen && !e.seen && e.kind !== "activity");
    if (notice) {
      try {
        new Notification("CatppuccinDock", { body: notice.message, tag: notice.id });
      } catch {
        /* Some devices require an installed web app. */
      }
    }
    remember(key, String(Math.max(seen, h.events[0]?.at || 0)));
  }, [c.alerts, h.events, h.ready, h.settings.extra, h.owner,h.desk.prefs,h.forge.masked,h.shield]);
  return null;
}
