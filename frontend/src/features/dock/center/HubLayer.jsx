import {tr} from "../../../shared/lib/locale.js"
import {WaveSections} from "../editor/Sections"
import {Additions} from "../tools/Sections"
import {names,opsNames} from "../../studio/lab/LabNavigation"
import {lazy,Suspense} from "react"
const Workshop=lazy(()=>import("../../studio/lab/Workshop").then(m=>({default:m.Workshop})))
const LabOps=lazy(()=>import("../../studio/lab/LabOps").then(m=>({default:m.LabOps})))
import {Boards} from "../../studio/systems/Boards"
import {Systems,Diagnostics,InspectorPanel} from "../../studio/systems/Systems"
const Builder=lazy(()=>import("../../studio/Builder").then(m=>({default:m.Builder})))
import {useCompactMenu} from "../../operations/inventory/Device"
import {Customize,ordered} from "../../studio/Desk"
import {Flows} from "../../studio/systems/Flows"
import {Cloud} from "../../studio/systems/Cloud"
import {Admin} from "../../studio/systems/Admin"
import { Sparkles,TableProperties,Cloud as CloudIcon } from "lucide-react"
const AssistantDesk=lazy(()=>import("../../workspace/knowledge/Assistant").then(m=>({default:m.AssistantDesk})))
import { OperationsPlus,Escalation,LiveBookmarks } from "../../operations/services/OperationsPlus"
import { Continuity,Versions,ActivityTrail } from "./Continuity"
import { Together } from "./Together";
import { Reviews, Planning, WebChanges } from "./Personal";
import { Connections, FileSearch } from "../../operations/services/Services";
import { Insights, RuleDraft } from "./Insights";
import { Windows, InputSettings } from "./Controls";
import Summary from "../../integrations/builder/Summary"
import { PagePreview, SavedArticle, Projects, Graph, Cleanup, Continue, Archives } from "../../workspace/knowledge/Knowledge";
import { Section } from "./Bridge";
import { Observe } from "../../operations/services/Observatory";
import { LayoutTools, Personalize, TemplateFiles, Modes } from "../appearance/Design";
import { FileTools, ConnectedTools, Inbox } from "../../operations/services/Remote";
import { Inspector, Collections, BookTools, Clips, AdvancedTheme, LayoutHistory } from "../../workspace/knowledge/Library";
import { Workflows, Macros, Brief, Channels } from "./Automation";
import { Fleet, Sync } from "../../operations/services/Fleet";
import { Publish, LocalCopy } from "./Sharing";
import { Sessions, Operations } from "../appearance/Scenes";
import {Finder,FeaturePins} from "../../search/finder/Finder"
import {revealSection} from "../../search/finder/reveal"
import {Search,ChevronDown,ChevronUp} from "lucide-react"
import { useLayoutEffect, useRef,useState } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Bell,
  Activity,
  ChartSpline,
  LayoutGrid,
  Folder,
  Copy,
  Send,
  Palette,
  Puzzle,
  Server,
  History,
  Layers,
} from "lucide-react";
import { Dialog } from "../../../shared/core/forms";
import { FolderLinks } from "../../bookmarks/folders/FolderDesk";
import { Boundary } from "../../widgets/Dashboard";
import { PinnedWidget } from "../layout/HomeLayout";
import { useCenter, HubContext } from "./useHub";
import { dueTasks } from "./Shortcuts";
import { Theme } from "../appearance/Theme";
import { Layout, Bookmarks, Templates, Transfer, Plugins } from "../appearance/Customize";
import { Health, Timeline, Automation } from "../../operations/services/Monitor";
import {toolLinks,openToolLink} from "../../bookmarks/tools/links";
const menuGroups=[
  ["독 꾸미기","배치","북마크","테마","템플릿"],
  ["모니터링","대시보드","상태","알림","활동"],
  ["서비스","운영","자동화","전송","플러그인"],
  ["내 작업","세션","내 앱","자료","AI"]
];
const pages = {
  대시보드:[LayoutGrid,Boards],
  알림: [Bell, Alerts],
  상태: [Activity, Health],
  운영: [Server, Operations],
  자동화: [ChartSpline, Automation],
  활동: [History, Log],
  전송: [Send, Transfer],
  배치: [LayoutGrid, Layout],
  세션: [Layers, Sessions],
  북마크: [Folder, Bookmarks],
  템플릿: [Copy, Templates],
  테마: [Palette, Theme],
  플러그인: [Puzzle, Plugins],
  AI:[Sparkles, AssistantDesk],
  "내 앱":[TableProperties, Builder],자료:[CloudIcon,Cloud],
};
function Alerts() {
  return <Timeline tasks={dueTasks(useCenter())} />;
}
function Log() {
  return <Timeline activity />;
}
function Preview({ hub, widgets }) {
  const { rect, widget } = hub.hover;
  const data=hub.wave.data
  if(data?.slot&&data.previews[hub.hover.link]&&document.querySelector('[data-tile="'+CSS.escape(data.slot)+'"]'))return null;
  const item = widgets.find((w) => w.id === widget);
  const id=hub.hover.link,link=hub.page.tabs.flatMap(t=>t.categories.flatMap(c=>c.links)).find(l=>l.id===id)
  const monitor=hub.monitors.find(m=>m.links?.includes(id)),status=monitor?.state||hub.statuses?.[id]?.state
  if ((!item && !hub.hover.page&&!link)||hub.editing||hub.forge.masked) return null;
  const left = Math.max(8, Math.min(rect.left, innerWidth - 332));
  const position =
    rect.bottom + 230 > innerHeight ? { bottom: innerHeight - rect.top + 6 } : { top: rect.bottom + 6 };
  return createPortal(
    <div role="tooltip" className="hub-preview" style={{ left, ...position }} inert>
      {link&&<div className="nx-preview"><strong>{link.name}</strong><span>{new URL(link.url,location.origin).hostname}</span>
      <span data-state={status}>{{up:"온라인",auth:"인증 필요",down:"응답 없음"}[status]||"상태 미확인"}{monitor?.ms!=null?" · "+monitor.ms+" ms":""}</span></div>}
      <Summary h={hub} id={id} compact/>{hub.hover.page ? (
        <PagePreview id={hub.hover.page} />
      ) : item&&(
        <>
          <strong>{item.name}</strong>
          <Boundary>
            <PinnedWidget
              entry={{ item, spec: hub.board.catalog.data[item.widget_type], name: item.name }}
              owner={hub.owner}
              zone={hub.page.clock.timezone || "Asia/Seoul"}
              editing
              full={false}
              open={null}
              setOpen={() => {}}
            />
          </Boundary>
        </>
      )}
    </div>,
    document.body,
  );
}
// Move focus without opening a section or abandoning the current form.
function focusMenu(e){
  if(e.altKey||e.ctrlKey||e.metaKey||e.nativeEvent.isComposing)return;
  const buttons=[...e.currentTarget.querySelectorAll("button:not(:disabled)")];
  const current=buttons.indexOf(e.target);
  if(current<0)return;
  const columns=buttons.filter(b=>b.offsetTop===buttons[0].offsetTop).length;
  const next={ArrowLeft:current-1,ArrowRight:current+1,ArrowUp:current-columns,
    ArrowDown:current+columns,Home:0,End:buttons.length-1}[e.key];
  if(!Number.isInteger(next))return;
  e.preventDefault();e.stopPropagation();
  buttons[Math.max(0,Math.min(next,buttons.length-1))].focus();
}

function Modal() {
  const h = useCenter();
  const ref = useRef(null);
  const namesInOrder=menuGroups.flatMap(g=>g.slice(1));
  const compact=useCompactMenu(h,ordered(namesInOrder,h.forge))
  const grouped=compact.menus.join()===namesInOrder.join();
  const [finder,find]=useState(false)
  const [expanded,expand]=useState(true)
  const finderButton=useRef(null)
  const dismiss=()=>{find(false);finderButton.current?.focus({preventScroll:true})}
  useLayoutEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  useLayoutEffect(()=>{
    const j=h.forge.jump
    if(!j||j.panel!==h.panel||!ref.current)return
    if(j.finder){find(true);h.forge.setJump(null);return}
    if(finder){find(false);return}
    return revealSection(ref.current,j,()=>h.forge.setJump(null))
  },[h.forge.jump,h.panel,finder,h.plus.ready,!!h.forge.desk])
  // Disabling the fieldset during a save drops keyboard focus onto the body.
  const lastControl = useRef(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (h.pending || !node?.open || document.activeElement !== document.body) return;
    const control = lastControl.current;
    if (node.contains(control) && !control.matches(":disabled")) {
      control.focus({ preventScroll: true });
    }
    if (document.activeElement === document.body) node.focus({ preventScroll: true });
  }, [h.pending]);
  // A folder replaces its parent panel inside the same native dialog.
  // Keep Escape in the dialog when the triggering button unmounts.
  const inFolder = !!h.folder;
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node.contains(document.activeElement)) node.focus({preventScroll:true});
  }, [inFolder]);
  const close = () => {
    if (h.folder) h.setFolder(null);
    else h.setPanel("");
  };
  const detail = !h.folder && ["모음", "상세", "보관함","위젯 상세"].includes(h.panel);
  const Page = h.panel==="위젯 상세"&&!h.folder?InspectorPanel:h.folder
    ? FolderLinks
    : detail
      ? h.panel === "보관함"
        ? SavedArticle
        : h.panel === "모음"
          ? Collections
          : Inspector
      : pages[h.panel][1];
  const additions = {
    북마크: (
      <>
        <LiveBookmarks/><WebChanges />
        <BookTools />
        <Archives />
        <Section name="정리할 북마크">
          <Cleanup />
        </Section>
        <Section name="개인 지식 그래프">
          <Graph />
        </Section>
        <Clips />
      </>
    ),
    배치: (
      <>
        <Customize/><Windows />
        <LayoutTools />
        <LayoutHistory /><Versions/>
      </>
    ),
    템플릿: <TemplateFiles />,
    세션: (
      <>
        <Continuity/><Together />
        <Planning />
        <Modes />
        <Section name="다른 기기에서 이어하기">
          <Continue />
        </Section>
        <Section name="프로젝트 공간">
          <Projects />
        </Section>
        <Macros />
      </>
    ),
    자동화: (
      <>
        <Flows/><Escalation/><RuleDraft />
        <Workflows />
        <Channels />
      </>
    ),
    상태:<Diagnostics/>,
    운영: (
      <>
        <Systems/><Admin/><OperationsPlus/><Connections />
        <Insights />
        <Observe />
        <ConnectedTools />
        <Fleet />
        <Sync />
      </>
    ),
    활동:<ActivityTrail/>,
    알림: (
      <>
        <Reviews />
        <Brief />
        <Inbox />
      </>
    ),
    테마: (
      <>
        <InputSettings />
        <Personalize />
        <AdvancedTheme />
      </>
    ),
    전송: (
      <>
        <FileSearch />
        <FileTools />
        <Publish />
        <LocalCopy />
      </>
    ),
  };
  return (
    <Dialog
      className="editor-dialog hub-center"
      data-palette={Page===Theme} data-workbench={h.panel==="대시보드"&&!h.folder} data-quiet={h.panel==="대시보드"||h.panel==="자료"}
      data-large={["내 앱","자료","자동화","운영","AI"].includes(h.panel)&&!h.folder}
      data-detail={detail}
      data-folder={!!h.folder}
      ref={ref}
      blocked={h.pending}
      aria-labelledby="hub-title"
      onCancel={event=>{
        if (h.folder && h.panel) event.preventDefault();
        close();
      }}
      onKeyDown={e=>{
        if(!h.folder && !detail && (e.metaKey||e.ctrlKey) && e.key.toLowerCase()==="k" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          if(finder) ref.current.querySelector(".or-find input")?.select();
          else find(true);
          return;
        }
        if(e.key!=="Escape" || e.defaultPrevented || e.nativeEvent.isComposing || e.keyCode===229 || !e.currentTarget.contains(e.target))return
        e.preventDefault()
        e.stopPropagation()
        if(finder)dismiss()
        else if(!h.pending)close()
      }}
    >
      <header className="card-heading">
        <h2 id="hub-title" title={tr("끌어서 이동 · 두 번 눌러 가운데로")}>
          {h.folder ? <><Folder size={18}/><span>{h.folder.name}</span></> :
            (h.panel === "보관함"
              ? tr("페이지 보관함")
              : detail
                ? h.panel === "모음"
                  ? tr("스마트 카테고리")
                  : tr(h.panel==="위젯 상세"?"위젯 상세":"서비스 상세")
                : tr("독 센터"))}
        </h2>
        {!h.folder&&!detail&&!finder&&<button className="hc-menu-toggle" aria-expanded={expanded}
          aria-label={tr(expanded?"독 센터 메뉴 접기":"독 센터 메뉴 펼치기")}
          title={tr(expanded?"메뉴 접기":"메뉴 펼치기")} onClick={()=>expand(!expanded)}>
          {tr(h.panel)}{expanded?<ChevronUp size={13}/>:<ChevronDown size={13}/>}
        </button>}
        {!h.folder && (
          <small className="hc-live" data-active={h.live}>
            {tr(h.live ? "실시간" : "주기적 갱신")}
          </small>
        )}
        {!h.folder&&!detail&&<button ref={finderButton} aria-label={tr("독 센터 기능 검색")} title={tr("기능 검색과 고정")+" · Ctrl / ⌘ K"} aria-keyshortcuts="Control+k Meta+k" aria-pressed={finder} onClick={()=>find(!finder)}><Search size={16}/></button>}
        <button aria-label={tr("독 센터 닫기")} disabled={h.pending} onClick={close}>
          <X size={17} />
        </button>
      </header>
      {!h.folder && !detail && (
        finder?<Finder close={dismiss} pages={pages}/>:expanded&&<>
        <nav className="hc-menu" data-grouped={grouped} aria-label={tr("독 센터 메뉴")} onKeyDown={focusMenu}>
          {compact.menus.map(label=>[label,pages[label]]).map(([label,[Icon]],i) => (
            <button
              key={label}
              aria-label={tr(label)}
              data-section={grouped&&i%4===0?tr(menuGroups[i/4][0]):undefined}
              disabled={h.pending}
              aria-pressed={h.panel === label}
              onClick={() => h.setPanel(label)}
            >
              <Icon size={15} />
              {tr(label)}
            </button>
          ))}
        {compact.extra}</nav>
        {compact.hint}<FeaturePins/>
        </>
      )}
      {h.notice && (
        <div className="hc-notice" role={h.notice.error ? "alert" : "status"}>
          {h.notice.message}
        </div>
      )}
      <fieldset hidden={finder&&!h.folder&&!detail} disabled={h.pending} key={h.panel} className="hc-content"
        aria-busy={!!h.pending}
        onFocusCapture={event => {
          if (event.currentTarget.contains(event.target)) lastControl.current = event.target;
        }}>
        <Boundary>
          {!h.folder&&h.panel==="배치"&&<div className="fc-jumps">
          {toolLinks.slice(0,4).map(([label])=><button key={label} aria-label={label} disabled={h.pending}
            onClick={()=>{h.setPanel("");openToolLink(label)}}>{label}</button>)}
        </div>}
          {Page === Theme && <Theme/>}
          {!h.folder && <>{names[h.panel]&&<Workshop/>}{opsNames[h.panel]&&<LabOps/>}<Additions/><WaveSections/>{additions[h.panel]}</>}
          {Page !== Theme && <Page />}
        </Boundary>
      </fieldset>
    </Dialog>
  );
}
export default function HubLayer() {
  const h = useCenter();
  const widgets = (h.board.dashboard.data?.widgets ?? [])
    .filter((w) => w.enabled && h.board.catalog.data?.[w.widget_type])
    .map((w) => ({ ...w, name: w.title || h.board.catalog.data[w.widget_type].name }));
  if (!h.folder && !h.panel) return h.hover ? <Preview widgets={widgets} hub={h} /> : null;
  const links = h.page.tabs.flatMap((t) =>
    t.categories.flatMap((c) =>
      c.links.map((l, position) => ({
        ...l,
        position,
        location: t.name + " / " + c.name,
        category_id: c.id,
        title: l.name,
        name: t.name + " / " + c.name + " / " + l.name,
      })),
    ),
  );
  return (
    <HubContext.Provider value={{ ...h, links, widgets }}>
      <Suspense fallback={<span role="status">메뉴 여는 중…</span>}><Modal /></Suspense>
    </HubContext.Provider>
  );
}
