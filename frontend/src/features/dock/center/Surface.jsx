import {ask} from "../../../shared/core/confirm";
import { visitsPaused } from "../../bookmarks/bookmarkActivity";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { endpoints } from "../../operations/services/readings";
export { endpoints };
import {createPortal} from "react-dom"
import { lazy, Suspense,useEffect, useRef,useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { Shield, ExternalLink } from "lucide-react";
import { useCenter, write } from "./useHub";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { fields, sourceResult } from "../../../modules/custom/model";
import { apps } from "../../apps/catalog";
import "./surface.css";

export const metricsFor = (s) => fields[s?.provider] || [];
export function useReading(s, promql = "") {
  return useQuery(readingOptions(useCenter(),s,promql));
}
export function readingOptions(h,s,promql="") {
  return {
    queryKey: ["dock-surface", h.owner, s?.provider, s?.id, promql],
    enabled: !!s,
    queryFn: async () => {
      if (s.provider === "prometheus") {
        const query = promql || "sum(up)";
        const r = await api("integrations/prometheus/" + encodeURIComponent(s.id) + "/evaluate", {
          method: "POST",
          body: JSON.stringify({ queries: [query], window: "instant" }),
        });
        const sample = r.metrics[0];
        if (sample.error) throw Error(sample.error);
        return { metrics: { query: sample.values.at(-1) }, details: [query] };
      }
      const r = await api("integrations/" + s.provider + "/" + encodeURIComponent(s.id) + "/refresh", {
        method: "POST",
      });
      if (r.error) throw Error(r.error);
      const read = sourceResult(s.provider, r);
      const metrics = Object.fromEntries(
        metricsFor(s).map(([k]) => {
          const x = read(k);
          return [k, x.value ?? x.text];
        }),
      );
      if (s.provider === "proxmox")
        return {
          metrics,
          details: [...r.data.nodes, ...r.data.guests].map((x) => x.name + " · " + x.status),
          inventory: r.data,
        };
      return { ...r, metrics };
    },
    staleTime: 20000,
    refetchInterval: h.local?.paused?false:60000,
    retry: false,
  };
}
export function Readout({ server, field = "", full = false, promql = "" }) {
  const q = useReading(server, promql),
    data = q.data;
  if (!server) return <small>연결을 다시 선택하세요.</small>;
  const rows = metricsFor(server).filter(([k]) => (!field || field === k) && data?.metrics?.[k] != null);
  return (
    <div className="surface-reading">
      <small>
        {server.name} · {server.provider}
      </small>
      {q.isError ? (
        <span role="alert">{q.error.message}</span>
      ) : !data ? (
        <small>{tr("불러오는 중…")}</small>
      ) : (
        <>
          {rows.slice(0, full ? 50 : 3).map(([key, label, unit]) => (
            <div className="hc-row" key={key}>
              <span>{key === "query" && promql ? promql : label}</span>
              <b>
                {data.metrics[key].toLocaleString(displayLocale(), { maximumFractionDigits: 2 })}{" "}
                {key === "query" && promql ? "" : unit}
              </b>
            </div>
          ))}
          {(!field || field === "details") &&
            data.details?.slice(0, full ? 30 : 2).map((r, i) => <small key={i}>{r}</small>)}
          {!rows.length && (!data.details?.length || (field && field !== "details")) && (
            <small>선택한 값이 없습니다.</small>
          )}
        </>
      )}
    </div>
  );
}
export function Dynamic({ rule, full }) {
  const h = useCenter(),
    id = [...h.hoverServer, h.server, ...rule.servers].find((k) => rule.servers.includes(k));
  return (
    <Readout
      server={endpoints(h).find((s) => s.id === id)}
      field={rule.field}
      full={full}
      promql={rule.promql}
    />
  );
}
export const windowParams = new URLSearchParams(location.search);
export function launch(id, profile) {
  const params = new URLSearchParams();
  if (id) params.set("floating", id);
  if (profile) params.set("display", profile);
  window.open(
    appUrl("?" + params),
    "_blank",
    "noopener,popup,width=" + (id ? 510 : 1100) + ",height=" + (id ? 470 : 720),
  );
}
const Picture=lazy(()=>import("./Floating"))
export function Pop({ id, name }) {
 const h=useCenter(),[win,set]=useState(null)
 useEffect(()=>()=>{if(win&&!win.closed)win.close()},[win])
 async function open(){
  if(!window.documentPictureInPicture||!id.startsWith("widget-"))return launch(id)
  if(win&&!win.closed){win.close();return}
  try{
    const page=await window.documentPictureInPicture.requestWindow({width:470,height:340})
    const doc=page.document
    for(const el of document.querySelectorAll("link[rel=stylesheet],style"))doc.head.append(el.cloneNode(true))
    for(const a of document.documentElement.attributes)doc.documentElement.setAttribute(a.name,a.value)
    doc.title=name
    page.addEventListener("pagehide",()=>set(null),{once:true})
    set(page)
  }catch{launch(id)}
 }
  return (
    <><button aria-label={name + " 새 창"} title="화면 속 화면 · 미지원 시 독립 창" onClick={open}>
      <ExternalLink size={14} />
    </button>{win&&!win.closed&&createPortal(<Suspense fallback={null}><Picture id={id} schedule={h.today} monitoring={false}/></Suspense>,win.document.body)}</>
  );
}
export function SurfaceMenu() {
  const h = useCenter(),
    ids = new Set(Object.values(h.extra.dynamic || {}).flatMap((r) => r.servers));
  const list = endpoints(h).filter((r) => ids.has(r.id));
  return (
    <>
      {!!list.length && (
        <select
          className="surface-service"
          aria-label="위젯 공통 서버"
          value={h.server}
          onChange={(e) => {
            h.chooseServer(e.target.value);
            count(h, "service", e.target.value);
          }}
        >
          <option value="">위젯 기본값</option>
          {list.map((r) => (
            <option value={r.id} key={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      )}
      {h.screen && (
        <button className="statusbar-widget" title="이 창에서 기본 배치 복원" onClick={() => h.setScreen("")}>
          {h.screen} ×
        </button>
      )}
    </>
  );
}
export const chord = (e) =>
  [e.ctrlKey ? "Ctrl" : "", e.metaKey ? "Meta" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : "", e.code]
    .filter(Boolean)
    .join("+");
export function count(h, kind, target) {
  if (h.extra.usage && target) write("personal/usage", { kind, target }).catch(() => {});
}
export function SurfaceEffects() {
  const h = useCenter(),
    navigate = useNavigate(),
    latest = useRef(h),
    last = useRef(""),
    position = useRef(null);
  latest.current = h;
  useEffect(() => {
    if (!h.ready) return;
    const app = windowParams.get("floating") || (h.board.view === "tools" ? h.board.target : "");
    if (app !== last.current && apps.some((a) => a.id === app)) count(h, "app", app);
    last.current = app;
  }, [h.ready, h.board.view, h.board.target, h.extra.usage]);
  useEffect(() => {
    const run = (trigger, e) => {
      const s = latest.current;
      if (s.panel || s.editing || document.querySelector("dialog[open]")) return;
      const rule = s.extra.inputs?.find((r) => r.trigger === trigger);
      if (!rule) {
        const binding=s.desk?.prefs?.utility?.hotkeys?.find(k=>k.chord===trigger)
        if (!binding || s.shield || !s.ready) return
        e.preventDefault()
        e.stopImmediatePropagation()
        const id=binding.target
        switch(binding.action){
          case "app": s.openTool(id);break
          case "custom": s.forge.launch(id); break
          case "page": s.setPanel(id);break
          case "widget": s.board.setIntent({action:"open",id});s.board.showWidgets(true);break
          case "flow": {
            const g=s.forge.graphs.data
            if(g?.graphs.some(v=>v.id===id))void ask("저장한 자동화를 실행할까요? 연결된 알림 채널이나 모델을 사용할 수 있습니다.").then(accepted=>{
              if(!accepted)return;
              return s.perform(async()=>{
              await write("graphs/"+id,{revision:g.revision,value:0})
              await s.forge.graphs.refetch()
              s.setPanel("자동화")
              })
            })
          }
        }
        return true
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      const t = rule.target;
      if (rule.kind === "shield") {
        s.setShield(!s.shield);
        return true;
      }
      if (s.shield) return;
      if (rule.kind === "app") navigate("?app=" + encodeURIComponent(t));
      if (rule.kind === "tab") {
        const i = s.page.tabs.findIndex((v) => v.id === t);
        if (i >= 0) s.selectTab(i);
      }
      if (rule.kind === "view") s.switchSurface(t);
      if (rule.kind === "macro") {
        const row = s.extra.macros?.find((m) => m.name === t);
        if (row)
          import("./Automation")
            .then(({ runMacro }) => runMacro(s, navigate, row))
            .catch((err) => {
              s.setPanel("세션");
              s.perform(() => Promise.reject(err));
            });
      }
      return true;
    };
    function press(e) {
      if (e.key === "Escape" && latest.current.shield) {
        e.stopImmediatePropagation();
        latest.current.setShield(false);
        return;
      }
      if (
        e.isComposing ||
        e.repeat ||
        e.target.closest?.("input,textarea,[contenteditable=true],select") ||
        !(e.ctrlKey || e.altKey || e.metaKey)
      )
        return;
      run(chord(e), e);
    }
    let block = 0;
    function start(e) {
      if (e.target.closest?.("input,textarea,select,dialog,video,iframe,[contenteditable=true]")) return;
      if (e.button === 2) position.current = { x: e.clientX, y: e.clientY, type: "우클릭" };
      if (e.touches?.length === 2)
        position.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, type: "두 손가락" };
    }
    function end(e) {
      const p = position.current;
      position.current = null;
      if (!p) return;
      const point = e.changedTouches?.[0] || e,
        dx = point.clientX - p.x,
        dy = point.clientY - p.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 70) return;
      if (
        run(
          p.type +
            " " +
            (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "오른쪽" : "왼쪽") : dy > 0 ? "아래" : "위"),
          e,
        )
      )
        block = Date.now() + 400;
    }
    function menu(e) {
      if (block > Date.now()) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
    function click(e) {
      const id = e.target.closest?.("[data-usage]")?.dataset.usage;
      if (id && !visitsPaused()) count(latest.current, "bookmark", id);
    }
    const events = {
      keydown: press,
      mousedown: start,
      mouseup: end,
      touchstart: start,
      touchend: end,
      contextmenu: menu,
      click,
      auxclick: (e) => {
        if (e.button === 1) click(e);
      },
    };
    for (const [key, fn] of Object.entries(events))
      window.addEventListener(key, fn, { capture: true, passive: false });
    return () => {
      for (const [key, fn] of Object.entries(events)) window.removeEventListener(key, fn, true);
    };
  }, [navigate]);
  useEffect(() => {
    document.documentElement.classList.toggle("surface-private", h.shield);
    return () => document.documentElement.classList.remove("surface-private");
  }, [h.shield]);
  return h.shield ? (
    <button className="surface-unlock" autoFocus onClick={() => h.setShield(false)}>
      <Shield size={16} />
      화면 보호 해제 · Esc
    </button>
  ) : null;
}
