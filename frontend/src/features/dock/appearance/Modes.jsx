import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { activeRule } from "./arrange";
import { useCenter } from "../center/useHub";
import { appName } from "../center/Bridge";
import "../center/bridge.css";

export function useRoutine(owner, extra, date, time) {
  const weather = useQuery({
    queryKey: ["scene-weather", owner],
    queryFn: () => api("weather"),
    enabled: !!extra.routines?.some((r) => r.weather),
    refetchInterval: 600000,
    staleTime: 600000,
  });
  return activeRule(extra.routines, date, time, weather.data?.weather_code);
}

export function ModeEffects() {
  const h = useCenter(),
    last = useRef(""),
    current = useRef(h);
  current.current = h;
  const key = h.routine ? JSON.stringify(h.routine) : "";
  useEffect(() => {
    if (!h.ready || h.panel || h.editing || h.display) return;
    if (last.current === key) return;
    last.current = key;
    if (!key || h.board.view !== "bookmarks") return;
    const i = h.page.tabs.findIndex((t) => t.id === h.routine.tab);
    if (i !== -1 && h.activeTab !== h.routine.tab) h.selectTab(i);
  }, [h, key]);
  useEffect(() => {
    if (!h.display) return;
    const stop = (e) => {
      if (e.key === "Escape") h.setDisplay(null);
    };
    window.addEventListener("keydown", stop);
    let timer;
    if (!h.display.pause && !h.panel && !h.editing)
      timer = setInterval(() => {
        if (document.hidden || document.querySelector("dialog[open]")) return;
        const x = current.current;
        const { items, index } = x.display;
        const next = (index + 1) % items.length;
        const id = items[next];
        if (id === "widgets" || id === "today") x.board.selectView(id);
        else {
          const tab = x.page.tabs.findIndex((t) => t.id === id);
          if (tab >= 0) x.selectTab(tab);
        }
        x.setDisplay({ ...x.display, index: next });
      }, h.display.seconds * 1000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("keydown", stop);
    };
  }, [h.display, h.panel, h.editing]);
  if (!h.display) return null;
  const d = h.display;
  const active = d.items[d.index];
  return (
    <div className="rotation-controls">
      <small>
        {d.index < 0
          ? "자동 순환"
          : h.page.tabs.find((t) => t.id === active)?.name ||
            (active === "widgets" ? "위젯" : appName("calendar"))}{" "}
        · {d.seconds}{tr("초")}
      </small>
      <button onClick={() => h.setDisplay({ ...d, pause: !d.pause })}>
        <span>순환 </span>
        {d.pause ? "계속" : "일시정지"}
      </button>
      <button onClick={() => h.setDisplay(null)}>
        <span>순환 </span>{tr("종료")}
      </button>
    </div>
  );
}
