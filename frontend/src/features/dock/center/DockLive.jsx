import {region as displayLocale} from "../../../shared/lib/locale.js";
import {CompanionView} from "../navigation/Companion"
import {AutoIncoming} from "../../workspace/teams/Incoming"
import { useState, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { Layers, GripVertical } from "lucide-react";
import { apps } from "../../apps/catalog";
import { useCenter, write } from "./useHub";
import { useOps } from "./Desk";
import { useReading, endpoints, metricsFor } from "./Surface";
import { useHistory } from "../../operations/services/readings";

import "./studio.css";

export function Receiver() {
  const h = useCenter(),
    nav = useNavigate(),
    latest = useRef(h);
  const [display,show]=useState(null)
  latest.current = h;
  useEffect(() => {
    if (!h.ready || !h.receiver) return;
    let cancelled = false,
      timer;
    const poll = async () => {
      try {
        const { command } = await write("studio/devices", { device: h.remoteId, name: h.receiver,playing_id:latest.current.music?.publicId||"",transfer:latest.current.music?.transfer||"",output:latest.current.music?.output||"",song:latest.current.music?.title?.slice(0,240)||"",playing:!!latest.current.music?.playing });
        const state = latest.current;
        if(command&&!cancelled&&["metric","outline"].includes(command.action)){
          if(!state.forge.masked)show({...command,receiver:state.receiver})
        }else if(command?.room&&!cancelled){
          state.desk.setCue({...command,received:Date.now()})
          if(command.action==="cue"&&!state.music?.active&&!state.editing&&!state.panel)nav("?app=music")
        }else if (
          command &&
          !cancelled &&
          !state.editing &&
          !state.panel &&
          !document.querySelector("dialog[open]")
        ) {
          const key = command.action;
          if (["next", "previous", "toggle"].includes(key)) {
            if (!state.music?.active) nav("?app=music");
            else state.music.command(key === "toggle" ? "togglePlayback" : key);
          } else if (key === "app") {
            if (apps.some((a) => a.id === command.app)) nav("?app=" + command.app);
          } else state.switchSurface(key === "calendar" ? "today" : key);
        }
      } catch (e) {
        if (e.status === 401 || e.status === 403) latest.current.listen("");
      }
      if (!cancelled) timer = setTimeout(poll, 2000);
    };
    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [h.ready, h.receiver, h.remoteId, nav]);
  return <><AutoIncoming/>{display&&h.receiver&&h.receiver===display.receiver&&!h.forge.masked&&!h.panel&&!h.editing&&<CompanionView command={display} close={()=>show(null)}/>}</>;
}
export function LinkMetric({ id }) {
  const h = useCenter(),
    binding = h.studio.data?.bindings[id];
  return binding ? <Value binding={binding} /> : null;
}
function Value({ binding: b }) {
  const h = useCenter(),
    s = endpoints(h).find((v) => v.id === b.server),
    q = useReading(s, b.query || "");
  const v = q.data?.metrics?.[b.field],
    field = metricsFor(s).find((r) => r[0] === b.field);
  return s ? (
    <small className="dock-live" title={s.name + " · " + (field?.[1] || b.field)}>
      {q.isError
        ? "!"
        : v == null
          ? "…"
          : typeof v === "number"
            ? v.toLocaleString(displayLocale(), { maximumFractionDigits: 1 }) + (field?.[2] || "")
            : String(v).slice(0, 14)}
    </small>
  ) : null;
}
export function ExploreLink({ id }) {
  const h = useCenter();
  return h.studio.data?.bindings[id] ? (
    <button className="dock-explore" aria-label="연결 내부 탐색" onClick={() => h.inspect(id)}>
      <Layers size={12} />
    </button>
  ) : null;
}
export function HistoryBar({ item }) {
  const h = useCenter(),
    q = useHistory(),
    id = item.integration_id || item.config?.blocks?.find((b) => b.server)?.server;
  const hours={ "1h":1,"6h":6,"24h":24,"7d":168 }[h.plus.range]
  const samples = q.data?.series?.[id]?.filter(([t])=>t>=Date.now()/1000-hours*3600) || [];
  const metric = Object.keys(samples.at(-1)?.[1] || {})[0];
  if (!metric) return null;
  const max = Math.max(1, ...samples.map(([, v]) => v[metric] || 0));
  const match = samples.find((s) => s[0] === h.chartTime);
  return (
    <div className="dock-history" title="시간별 지표 · 클릭하면 같은 시각으로 맞춥니다">
      {samples.map(([t, v]) => (
        <button
          key={t}
          type="button"
          title={new Date(t * 1000).toLocaleString(displayLocale()) + " · " + metric + " " + (v[metric] ?? "—")}
          aria-pressed={h.chartTime === t}
          style={{ "--bar": Math.max(10, ((v[metric] || 0) * 100) / max) + "%" }}
          onClick={() => h.setChartTime(h.chartTime === t ? null : t)}
        />
      ))}
      {h.chartTime && (
        <button onClick={() => h.setChartTime(null)}>
          {new Date(h.chartTime * 1000).toLocaleTimeString(displayLocale(), { hour: "numeric" })} ·{" "}
          {match
            ? Object.entries(match[1])
                .slice(0, 4)
                .map(([k, v]) => k + " " + Number(v).toFixed(1))
                .join(" · ")
            : "기록 없음"}{" "}
          ×
        </button>
      )}
    </div>
  );
}
export const jobSources = [
  "jenkins",
  "transmission",
  "qbittorrent",
  "jdownloader",
  "pbs",
  "duplicati",
  "backrest",
  "n8n",
  "forgeactions",
  "argoworkflows",
  "github",
  "gitlab",
];
export function Progress() {
  const h = useCenter(),
    ops = useOps();
  const running = h.services.flatMap((s) => {
    if (!jobSources.includes(s.provider)) return [];
    const d = ops.data?.services[s.id],
      m = d?.metrics;
    if (!m || d.error) return [];
    const n = m.running || m.active || m.downloading || m.in_progress;
    if (!n && !(m.progress > 0 && m.progress < 100 && m.speed > 0)) return [];
    return [s.name + " " + (m.progress != null ? Math.round(m.progress) + "%" : n + "건")];
  });
  return running.length ? (
    <button className="statusbar-widget" title={running.join(" · ")} onClick={() => h.setPanel("운영")}>
      {running[0]}
      {running.length > 1 ? " +" + (running.length - 1) : ""}
    </button>
  ) : null;
}
export function NoteGrip({ entry }) {
  if (entry.item?.widget_type !== "personal.note") return null;
  return (
    <button
      className="note-drag"
      draggable
      title="캘린더 또는 칸반으로 드래그"
      onDragStart={(e) => carry(e, { title: entry.name, body: entry.item.config.text || "" })}
    >
      <GripVertical size={14} />
    </button>
  );
}
export function carry(event, data) {
  event.dataTransfer.setData("application/x-dock-item", JSON.stringify(data));
  event.dataTransfer.effectAllowed = "copy";
  window.dispatchEvent(new CustomEvent("dock-transfer", { detail: data }));
}
export function TransferTargets() {
  const h = useCenter(),
    [row, set] = useState(null),
    [message, notice] = useState(""),
    client = useQueryClient();
  useEffect(() => {
    const start = (e) => set(e.detail),
      end = () => set(null);
    window.addEventListener("dock-transfer", start);
    window.addEventListener("dragend", end);
    return () => {
      window.removeEventListener("dock-transfer", start);
      window.removeEventListener("dragend", end);
    };
  }, []);
  useEffect(() => {
    if (message) {
      const timer = setTimeout(() => notice(""), 3500);
      return () => clearTimeout(timer);
    }
  }, [message]);
  async function drop(e, key) {
    e.preventDefault();
    if (!e.dataTransfer.types.includes("application/x-dock-item")) return;
    set(null);
    if(key==="widget"){
      const {draftFromBookmark}=await import("../../widgets/designer/Design")
      try{ draftFromBookmark(h,row) }catch(e){notice(e.message)}
      return
    }
    try {
      const { appendRecord } = await import("../../workspace/knowledge/Assistant");
      const title = row.title.slice(0, 160),
        detail = row.body || row.url || "";
      await appendRecord(
        key,
        key === "kanban"
          ? { title, body: detail, stage: "대기", project: "독" }
          : { title, place: detail.slice(0, 200), day: h.date, minutes: 30, time: "09:00", repeat: "한 번" },
      );
      await Promise.all(
        ["workspace", "orbit"].map((k) => client.invalidateQueries({ queryKey: [k, h.owner, key] })),
      );
      notice(key === "kanban" ? "칸반 대기에 추가했습니다." : "오늘 09시 일정에 추가했습니다.");
    } catch (error) {
      notice(error.message);
    }
  }
  if (!row && !message && !h.temporary) return null;
  return (
    <div className="dock-transfer" role="status">
      {row ? (
        <>
          {[
            ["calendar", "오늘 09시 일정"],
            ["kanban", "칸반 대기"],
            ...(row.id?[["widget","북마크 위젯"]]:[]),
          ].map(([k, label]) => (
            <span
              key={k}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
              }}
              onDrop={(e) => drop(e, k)}
            >
              {label}에 놓기
            </span>
          ))}
        </>
      ) : (
        message || (
          <>
            <b>임시 공간</b>
            {h.temporary.links.map((l) => (
              <a key={l.id} href={l.url} rel="noreferrer" target="_blank">
                {l.title}
              </a>
            ))}
            <button onClick={() => h.setTemporary(null)}>원래 배치로</button>
          </>
        )
      )}
    </div>
  );
}
