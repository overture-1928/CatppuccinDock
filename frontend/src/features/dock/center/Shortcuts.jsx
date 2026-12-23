import {linkedItem} from "../../bookmarks/tools/History";
import {tr} from "../../../shared/lib/locale.js"
import {Playback} from "../../workspace/media/Audio"
import {SmartButton} from "../../operations/inventory/Device"
import {CustomBar} from "../../studio/Desk"
import {Progress,jobSources} from "./DockLive"
import {Sheet} from "../companion/Sheet";
import {fitCount,musicFooter} from "../companion/changes";
import {cloneElement, useState, useRef, useEffect } from "react";
import {
  Bell,Sparkles,FlaskConical,
  PanelsTopLeft,
  Folder,
  Activity,
  Zap,
} from "lucide-react";
import { Link } from "react-router";
import { services } from "../../integrations/providers";
import { apps } from "../../apps/catalog";
import { paused } from "./rules";
import { useCenter } from "./useHub";
import "./hub.css";
export const dueTasks = (hub) => hub.today.tasks.filter((t) => !t.done && t.due && t.due <= hub.date);
export function HubActions() {
  const companion=useCompanion();
  const h = useCenter();
  if (!h.ready) return null;
  const current=apps.find(a=>a.id===(h.board.view==="today"?"calendar":h.board.target))
  const count = (companion.alerts||h.events).filter((e) => !e.seen).length + dueTasks(h).length;
  return (
    <div className="hub-actions"><SmartButton/>
      {!!h.trials?.features?.length&&<button className="statusbar-widget" title="시험 기능" aria-label="시험 기능" onClick={()=>{h.forge.setJump({panel:"상태",section:"기능별 시험 공개"});h.setPanel("상태")}}><FlaskConical size={15}/></button>}
      {h.services.some(s=>["ollama","openwebui","openai","gemini","claude"].includes(s.provider))&&<button className="statusbar-widget" title={current?current.name+" AI 비서":"AI 비서"} aria-label={tr("AI 비서")} onClick={()=>current&&!h.aiTask?h.askAI({app:current.id,question:current.name+"에서 할 일을 정리해 줘",scopes:current.local?[]:["apps"]}):h.setPanel("AI")}><Sparkles size={15}/></button>}
      <button
        className="statusbar-widget"
        title={"알림 센터 · " + count}
        aria-label="알림 센터"
        onClick={() => h.setPanel("알림")}
      >
        <Bell size={15} />
        {count > 0 && <i />}
      </button>
      <CenterButton/>
    </div>
  );
}
export function CenterButton() {
  const h=useCenter();
  return <button className="statusbar-widget hc-trigger" title={tr("독 센터")} aria-label={tr("독 센터")}
    aria-haspopup="dialog" onClick={()=>h.setPanel("배치")}>
    <PanelsTopLeft size={15}/>{h.settings.edge&&<span>{tr("독 센터")}</span>}
  </button>
}
export function FolderButton({ folder }) {
  const h = useCenter();
  return (
    <button
      className="startpage-link hub-folder"
      data-page-label={folder.name}
      data-folder-links={folder.ids.join(" ")}
      type="button"
      onClick={() => h.setFolder(folder)}
    >
      <Folder size={16} />
      <span>{folder.name}</span>
      <small>{folder.ids.length}</small>
    </button>
  );
}
import {useCompanion} from "../companion/context";
function PinnedLinks({links}){
  const [shown,show]=useState(false);
  const [limit,set]=useState(4),probe=useRef(null);
  const signature=links.map(l=>l.key+l.props.title).join("/");
  useEffect(()=>{
    const root=probe.current,group=root.parentElement,bar=group.closest(".startpage-statusbar");
    if(!bar)return;
    const resize=()=>{
      const gap=parseFloat(getComputedStyle(group).columnGap)||0;
      const fixed=Array.from(group.children).filter(el=>el!==root&&!el.matches("[data-dx-pin]")&&el.offsetWidth);
      const items=bar.querySelector(".footer-items");
      const colGap=items?parseFloat(getComputedStyle(items).columnGap)||0:0;
      const occupied=items?[...items.children].filter(e=>e.offsetWidth).reduce((n,e)=>n+e.offsetWidth+colGap,0):0;
      const room=bar.clientWidth-(window.innerWidth>760?occupied:0)-26;
      const ceiling=window.innerWidth>760?Math.min(560,bar.clientWidth*.46):bar.clientWidth;
      const used=fixed.reduce((n,el)=>n+el.offsetWidth+gap,0);
      set(fitCount([...root.children].map(e=>e.offsetWidth+gap),Math.max(0,Math.min(room,ceiling)-used),42+gap));
    };
    const observer=new ResizeObserver(resize);
    [bar,group,...bar.children,...group.children,...bar.querySelectorAll(".footer-items > *")].forEach(el=>observer.observe(el));resize();
    return ()=>observer.disconnect();
  },[signature]);
  return <><span hidden={!links.length} className="dx-measure" ref={probe} inert aria-hidden="true">{links.map(link=><span key={link.key} className="statusbar-widget">{link.props.children}</span>)}</span>
    {links.slice(0,limit).map(link=>cloneElement(link,{"data-dx-pin":true}))}{links.length>limit&&<button data-dx-pin className="statusbar-widget" title="하단바 더보기" onClick={()=>show(true)}>+{links.length-limit}</button>}
    {shown&&<Sheet title="하단바 바로가기" close={()=>show(false)}>
      <div className="cx-actions" onClick={()=>show(false)}>{links.map(link=>cloneElement(link,{className:"cx-shortcut"},link.props.children,link.type!=="button"&&<span>{link.props.title}</span>))}</div>
    </Sheet>}</>;
}
export function HubFooter() {
  const c=useCompanion();
  const h = useCenter();
  if (!h?.ready) return null;
  const { board, footerItems } = h;
  const slots=board.bookmarks.query.data?.tiles ?? [];
  const pins=h.wave.data?.footer_pins===false?[]:[
    ...slots.filter(t=>c.tile(t.i).footer??t.footer),
    ...(c.mode?.tiles||c.data?.tiles||[]).filter(t=>t.footer&&!slots.some(v=>v.i===t.id)).map(t=>({i:t.id}))
  ];
  const total = footerItems.includes("status") ? h.services.length + h.monitors.length : 0;
  const errors =
    h.services.filter((s) => s.error && !(c.data?.maintenance?.[s.id]>Date.now()) && !paused(h.settings, s.id, Date.now() / 1000)).length +
    h.monitors.filter((s) => s.state === "down").length;
  const probes = footerItems.includes("automation") ? h.probes : [];
  const active = probes.filter((p) => p.state.active && !p.state.muted);
  const pinnedMusic=pins.some(t=>t.i==="music");
  const showMusic=musicFooter({override:c.tile("music").footer,pinned:pinnedMusic,
    inPlayer:board.target==="music",items:footerItems,configured:h.settings.footer_items,video:!!h.music?.cover});
  const m = showMusic && h.music;
  const shortcuts = pins.filter(t=>c.allowed(t.i)).sort((a,b)=>(c.tile(b.i).priority||0)-(c.tile(a.i).priority||0)||Number(!!c.tile(b.i).favorite)-Number(!!c.tile(a.i).favorite))
    .map(({ i }) => {
      const item = board.dashboard.data?.widgets.find((w) => "widget-" + w.id === i);
      if (item && !item.enabled) return null;
      const app = apps.find(
        (a) => a.id === (item?.widget_type === "personal.app" ? item.config.target_app : i),
      );
      const spec = board.catalog.data?.[item?.widget_type];
      const Icon = services[spec?.module]?.icon || PanelsTopLeft;
      const name = item?.title || app?.name || spec?.name;
      if (!name || (i === "music" && m)) return null;
      const rule=c.tile(i,"footer");
      const currentItem=item&&linkedItem(h,item,rule.group);
      const server=h.services.find(s=>s.id===currentItem?.integration_id);
      const info=server?.error?"오류":server?.metrics?.[rule.metric]??(server?.at?"연결됨":app?.id==="calendar"?h.today.selectedDate:"");
      const label=rule.format==="icon"?null:<span>{name}{rule.format==="full"&&info!==""?" · "+info:""}</span>;
      const props = { className: "statusbar-widget", title: name, "aria-label": name + " 하단바 바로가기" };
      if (app)
        return (
          <Link key={i} {...props} to={"?app=" + app.id}>
            <app.icon size={15} />{["summary","full"].includes(rule.format)&&label}
          </Link>
        );
      return (
        <button
          key={i}
          {...props}
          onClick={() => {
            board.showWidgets(true);
            board.setIntent({ action: "open", id: item.id });
          }}
        >
          <Icon size={14} />
          {label}
        </button>
      );
    })
    .filter(Boolean);
  if (!m && !h.speech?.list.length && !total && !probes.length && !shortcuts.length && !h.aiTask && !h.temporary && !h.receiver && !h.forge?.media.track && !h.forge?.media.queue.length && !h.forge?.masked && !h.forge?.desk?.buttons.length && !h.forge?.graphs.data?.signals.length) return null;
  return (
    <div className="hub-footer"><CustomBar/>
      {footerItems.includes("status")&&h.services.some(s=>jobSources.includes(s.provider))&&<Progress/>}
      {h.aiTask&&<button className="statusbar-widget" onClick={()=>h.setPanel("AI")}>{h.aiTask.busy?"AI 처리 중…":h.aiTask.error?"AI 오류":"AI 응답"}</button>}
      {h.receiver&&<button className="statusbar-widget" onClick={()=>h.setPanel("세션")}>수신 중</button>}
      {h.temporary&&<button className="statusbar-widget" onClick={()=>h.setTemporary(null)}>임시 공간 종료</button>}
      <Playback music={m} format={c.tile("music").format}/>
      <PinnedLinks links={shortcuts}/>
      {!!total && (
        <button
          className="statusbar-widget"
          title={"서비스 " + total + "개 · 오류 " + errors + "개"}
          aria-label="서비스 상태 열기"
          onClick={() => h.setPanel("상태")}
        >
          <Activity size={14} color={errors ? "var(--red)" : "var(--green)"} />
          {errors ? errors + "/" + total : total}
        </button>
      )}
      {!!probes.length && (
        <button
          className="statusbar-widget"
          title={"기록 중 " + probes.length + "개 · 경보 " + active.length + "개"}
          aria-label="기록과 자동화 열기"
          onClick={() => h.setPanel("자동화")}
        >
          <Zap size={14} color={active.length ? "var(--peach)" : "var(--accent)"} />
          {probes.length}
        </button>
      )}
    </div>
  );
}
