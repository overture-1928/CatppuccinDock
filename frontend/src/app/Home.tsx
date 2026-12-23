import {Badge as LinkBadge,LinkLayer} from "../features/integrations/bindings/Layer"
import {SideBridge} from "../features/dock/editor/Sidebar"
import {BarPins,ViewChoice} from "../features/apps/collections/Personal"
import {QuickWheel,branchButton,FrameButton,styleDock} from "../features/dock/editor/Surface"
import {PortalButton} from "../features/dock/navigation/Portals"
import {tr} from "../shared/lib/locale.js"
import { ask } from "../shared/core/confirm";
import { restoreTagPlan } from "../features/bookmarks/selectionPlan";
import { useVisitPause } from "../features/bookmarks/bookmarkActivity.js";
import {useStart,recovering,lastBoot,runtime,safeFlags} from "../features/dock/navigation/runtime"
import {RecoveryMode} from "../features/dock/navigation/Startup"
import {Coach} from "../features/workspace/research/Coach"
import { FocusOverlay } from "../features/dock/navigation/FocusOverlay"
import {TrayLayer} from "../features/dock/navigation/Tray"
import {BookmarkSheet} from "../features/dock/panels/Bookmarks"
import {Range} from "../features/widgets/designer/Chart";
import {Accent,RightPane,OverviewButton,ZoomButton,CategoryName,Wires,WireButton} from "../features/dock/tools/Dock";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useBookmarkMenu, BookmarkMenu } from "../features/bookmarks/BookmarkActions";
import {Receiver,LinkMetric,ExploreLink,TransferTargets,carry} from "../features/dock/center/DockLive"
import {SurfaceEffects,SurfaceMenu,windowParams} from "../features/dock/center/Surface";
const PopWidget=lazy(()=>import("../features/widgets/PopWidget"));
const Floating=lazy(()=>import("../features/dock/center/Floating"));
import { DeskEffects, SplitAction, Pair, themeVars } from "../features/dock/center/Desk";
import { MetricStrip } from "../features/operations/monitoring/Metrics";
import { resolveAddress } from "../features/operations/monitoring/signals";
import { routeLink } from "../features/dock/center/rules";
import type { GridUndo } from "../features/widgets/useBookmarkGrid";
import { CalendarNow } from "../shared/ui/DateField";
import { HubContext, useHub } from "../features/dock/center/useHub";
import { HubActions, FolderButton } from "../features/dock/center/Shortcuts";
const HubLayer=lazy(()=>import("../features/dock/center/HubLayer"));
import { useQueryClient } from "@tanstack/react-query";
import { CompanionProvider, CompanionButton } from "../features/dock/companion/Companion";
import { PlayerProvider, PlayerParking } from "../features/music/PlayerHost";
import { motionEnabled } from "../shared/hooks/disclosureMotion";
import { useDockMotion } from "../shared/hooks/useDockMotion";
import { ToolActions, ToolAside, ToolDirectory, ToolTitle, PinnedTools, useDockTools } from "../features/dock/layout/DockTools";
import { MonthGrid } from "../modules/personal/MonthGrid";
import { dayAt } from "../shared/lib/planner.js";
import { apps } from "../features/apps/catalog";
import { Grid2x2Plus, Grid3X3, Bookmark as BookmarkSymbol, ChevronDown, ChevronUp, Pencil, CalendarDays, LayoutGrid, GripVertical, History, Undo2, Plus, X } from "lucide-react";
import DockIcon from "../shared/ui/DockIcon";
import { request } from "../shared/core/api";
import { OwnerContext, PortalContext, portal, type DockItem, type Bookmark, type StartPage } from "../shared/core/portal";
import { stored, remember } from "../shared/core/storage";
import { SortableList, useFormState } from "../shared/core/forms";
import { dashboardSchema, type Instance } from "../features/widgets/contracts";
import { useDashboard } from "../features/widgets/useDashboard";
import { RefreshTools } from "../features/widgets/RefreshTools";
import { useToday } from "../modules/personal/useToday";
import { Today, TodayDialog, TodayProgress, SaveLater, titles } from "../modules/personal/Today";
import { useTabSwipe } from "../shared/hooks/useTabSwipe";
import { useBookmarkStatus, useVisibleBookmarks } from "../shared/hooks/useVisibleBookmarks";
import { useProxmox, type Connection } from "../modules/proxmox/useProxmox";
import AppInstall from "../shared/ui/AppInstall";
import ServiceStatus from "../shared/ui/ServiceStatus";
import BookmarkIcon from "../shared/ui/BookmarkIcon";
import { BookmarkGrid, CategoryLinks, type BookmarkLocation } from "../features/bookmarks/CategoryLinks";
import {Scene} from "../features/dock/insights/Display"
import BookmarkShelf from "../features/bookmarks/BookmarkShelf";
import { useFavorite } from "../features/bookmarks/useFavorite";
import { DockDeleteButton, DockDeleteDialog } from "../features/bookmarks/DockDelete";
import type { LaunchStart } from "../features/search/Launcher";
import QuickAddDialog, {type QuickAddTarget, type QuickDraft} from "../features/bookmarks/QuickAddDialog";
import BackgroundArtwork from "../features/backgrounds/BackgroundArtwork";
import ProxmoxBadge from "../features/integrations/proxmox/ProxmoxBadge";
import FooterBar from "../features/statusbar/FooterBar";
import { bookmarkColor } from "../features/bookmarks/bookmarkColors.js";
import { ModeEffects,useRoutine } from "../features/dock/appearance/Modes";
import { backgroundUrl } from "../shared/lib/backgrounds.js";
import { formatDate } from "../shared/lib/clock.js";
import { api } from "../shared/lib/api.js";
import "../shared/styles/management.css";
import "../shared/styles/proxmox.css";
import "../shared/styles/home.css";
import "../shared/styles/statusbar.css";

const LinkRecovery = lazy(()=>import("../features/bookmarks/LinkRecovery"));
const HomeLayout = lazy(()=>import("../features/dock/layout/HomeLayout"));
const Workspace = lazy(() => import("../features/apps/Workspace"));
const calendar = apps.find(a=>a.id==="calendar")!;
const Dashboard = lazy(() => import("../features/widgets/Dashboard"));
const Launcher = lazy(() => import("../features/search/Launcher"));
const PortalSearch = lazy(() => import("../features/search/PortalSearch"));
const ProxmoxPanel = lazy(() => import("../features/integrations/proxmox/ProxmoxPanel"));
const noFolds = new Set<string>();
const flavours = ["green", "peach", "red", "blue", "mauve"];

// The adjacent tab shares the same widgets. Keep a visual copy inert while
// dragging so a second player, subscriptions and API requests never mount.
function WidgetPreview(){
  const anchor=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const root=anchor.current;
    const grid=root?.closest(".startpage-panel")?.querySelector<HTMLElement>(".startpage-content:not([inert]) .home-layout[data-custom=true]");
    if(!root || !grid)return;
    const snapshot=grid.cloneNode(true) as HTMLDivElement;
    snapshot.querySelectorAll("iframe,object,embed,video,audio,source,script,form").forEach(el=>el.remove());
    snapshot.querySelectorAll("[id], [name], [autofocus]").forEach(el=>{el.removeAttribute("id");el.removeAttribute("name");el.removeAttribute("autofocus");});
    root.className=grid.className;
    root.dataset.custom="true";
    root.dataset.fixed=grid.dataset.fixed;
    root.style.cssText=grid.style.cssText;
    root.replaceChildren(...Array.from(snapshot.childNodes));
  },[]);
  return <div ref={anchor} inert aria-hidden="true" style={{display:"none"}}/>;
}

function replaceOrAppend<T extends {id: string}>(items:T[], item:T) {
  const index = items.findIndex(existing => existing.id === item.id);
  if (index === -1) return items.push(item) - 1;
  items[index] = item;
  return index;
}

function rearrange<T extends { id: string; position: number }>(items: T[], ids: string[]) {
  const original = [...items];
  const byId = new Map(items.map(item => [item.id, item]));
  if (ids.length !== items.length || new Set(ids).size !== items.length || ids.some(id => !byId.has(id))) return;
  const positions = original.map(item => item.position);
  items.splice(0, items.length, ...ids.map(id => byId.get(id)!));
  // The reorder API assigns new positions. Keep subsequent renames in the same order.
  items.forEach((item, i) => { item.position = i; });
  return () => {
    original.forEach((item, i) => { item.position = positions[i]; });
    items.splice(0, items.length, ...original);
  };
}

type Props = { initial: StartPage; owner: string; username: string; modules: Set<string> };

export default function Home({ initial, owner, username, modules }: Props) {
  const main = useRef<HTMLElement>(null);
  const [showRecovery, recoverLinks] = useState(false);
  const [quickAdd, setQuickAdd] = useState<QuickAddTarget | null>(null);
  const [quickDraft, keepQuickDraft] = useState<QuickDraft>();
  const [locationTarget, setLocationTarget] = useState<BookmarkLocation>();
  const [created, setCreated] = useState<DockItem | null>(null);
  const [removing, setRemoving] = useState<DockItem | null>(null);
  const cache = useQueryClient();
  type ViewChange = {before:Record<string, unknown>;after:Record<string, unknown>};
  type DashboardChange = { before:Instance[]; revision:string };
  type TagChange = {id:string;before:string[]|null;after:string[]|null};
  type Undo = {tags?:TagChange[];dashboard?:DashboardChange;view?:ViewChange;id?:string; removed?:DockItem; restoreTab?:string; grid?:GridUndo; imported?:boolean; edit?:boolean};
  const [historyStack, setHistory] = useState<Undo[]>([]);
  const [future,setFuture]=useState<Undo[]>([]);
  const undoAction = historyStack.at(-1), redoAction=future.at(-1);
  function setUndoAction(action:Undo|null){
    if(action)setFuture([]);
    setHistory(list=>action ? [...list.slice(-29),action] : list.slice(0,-1));
  }
  const [tagReceipt,setTagReceipt]=useState<{text:string;action:Undo;redo:boolean}>();
  const [now, setNow] = useState(() => new Date());
  const menuKey = "dock:topbar:hidden:" + owner;
  const lastTabKey = "dock:last-tab:" + owner;
  const tracking = useVisitPause(owner);
  const shelfKey = "catppuccindock:shelf-collapsed:" + username;
  const shelfModeKey = "dock:shelf:mode:" + owner;
  const foldedKey = "dock:folded-categories:" + owner;
  const [folded, setFolded] = useState(() => new Set((stored(foldedKey) || "").split(",").filter(Boolean)));
  function foldCategories(groups: { id: string }[], collapse: boolean) {
    const next = new Set(folded);
    for (const group of groups) {
      if (collapse) next.add(group.id);
      else next.delete(group.id);
    }
    setFolded(next);
    remember(foldedKey, [...next].join(","));
  }
  const page = useFormState(() => structuredClone(initial));
  const favorite = useFavorite(page);

  const ui = useFormState(() => ({
    tabId: (recovering()&&page.tabs.find(t=>t.id===lastBoot(owner).tab)?.id)||page.tabs.find(t=>t.id===new URLSearchParams(location.search).get("dockTab"))?.id || (page.openLastVisitedTab && page.tabs.find(item=>item.id===stored(lastTabKey))?.id) || page.tabs[0].id,
    categoryPages: {} as Record<string, string>,
    hideMenu: !recovering()&&stored(menuKey) === "true",
    shelfMode: ["recent","recommended"].includes(stored(shelfModeKey)||"") ? stored(shelfModeKey) : "favorites",
    collapsed: stored(shelfKey) === "true", shelfRevision: 0, slide: "", leaving: "", pan:0, settle:"", offset:0,
    pinFooter: false,
    editing: new URLSearchParams(location.search).get("edit") === "1" || new URLSearchParams(location.search).has("widgets"),
    branch:undefined as unknown, launcher:null as LaunchStart|null, searchTab: "", search: false, saving: false, error: "", notice: "",
  }));
  const index = page.tabs.findIndex(item => item.id === ui.tabId);
  const tab = page.tabs[index];
  const [tools, setTools] = useState<HTMLDivElement | null>(null);
  const [placement, setPlacement] = useState<HTMLDivElement | null>(null);
  const [guideHost, setGuideHost] = useState<HTMLSpanElement | null>(null);
  const [widgetActions, setWidgetActions] = useState<HTMLDivElement | null>(null);
  const [requestedApp, requestApp] = useState<{id:string;footer:boolean}|null>(null);
  const personal = modules.has("personal");
  const hub=useHub(owner,true,String(page.clock.timezone || "Asia/Seoul"));
  useStart(owner,tab.id,hub.ready)
  const menu = useBookmarkMenu(page,hub);
  const board = useDashboard(owner, personal, hub.device,grid=>setUndoAction({grid}));
  const route = (link:StartPage["tabs"][number]["categories"][number]["links"][number])=>resolveAddress(routeLink(link,hub.settings,location.hostname),hub.modes.data?.routes?.find((r:{id:string})=>r.id===link.id),location.hostname,hub.services,link);
  const ext=hub.extra;
  const displayPage = {...page,tabs:page.tabs.map(t=>({...t,categories:t.categories.map(c=>({...c,links:c.links.map(l=>({...route(l),tags:ext.tags?.[l.id]}))}))}))};
  const clockTime = now.toLocaleTimeString("en-GB",{timeZone:String(page.clock.timezone || "Asia/Seoul"),hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  function restoreSession(session:{tab:string;folded:string[]}){
    ui.editing=false;
    ui.leaving="";
    ui.tabId=page.tabs.find(t=>t.id===session.tab)?.id??page.tabs[0].id;
    setFolded(new Set(session.folded));
    remember(foldedKey,session.folded.join(","));
    setLocationTarget(undefined);
    setCreated(null);
  }
  const inBookmarks = board.view === "bookmarks";
  const canTravel=(action?:Undo)=>inBookmarks||!!action?.dashboard||!!action?.view||!!action?.tags;
  function tagFeedback(action:Undo,redo:boolean) {
    if(!action.tags)return;
    const text=action.tags.length+tr(redo?"개 북마크의 태그를 되돌렸어요.":"개 북마크의 태그를 변경했어요.");
    setCreated(null);
    ui.error="";
    ui.notice=text;
    setTagReceipt({text,action,redo});
  }
  function rememberTags(tags:TagChange[]) {
    const action={tags};
    setUndoAction(action);
    tagFeedback(action,false);
  }
  const tagReply=tagReceipt && ui.notice===tagReceipt.text && (tagReceipt.redo?redoAction:undoAction)===tagReceipt.action ? tagReceipt : null;
  const working = board.view === "tools";
  const dock = useDockTools(owner, board.target);
  const wide = working && !!dock.selected && dock.expanded && !dock.small;
  const { visible: viewingWidgets, showWidgets } = board;
  const motion = ext.transition==="off"||hub.local.value.pageMotion==="off"?"off":page.animationMode || (page.tabAnimation === false ? "off" : "system");
  const {switchView, cancelTransition} = useDockMotion(main, board.view, board.target, motion, ui.hideMenu, personal, tab.id,ext.transition,hub.local.value.pageMotion==="light"?210:ext.speed);
  useEffect(()=>{ if (!inBookmarks) ui.leaving=""; }, [inBookmarks,ui]);
  const layout = JSON.stringify([tab.id, ui.editing, board.view, ui.collapsed, ui.shelfRevision,
    tab.categories.map(category => category.links.map(link => link.id))]);
  const visible = useVisibleBookmarks(main, layout);
  const statuses = useBookmarkStatus(visible, modules.has("monitoring"),!!hub.local.paused);
  const today = useToday(owner, personal, modules.has("monitoring"), board.view === "today", displayPage, statuses, () => {
    ui.leaving = "";
    board.selectView("today");
  });
  const agenda = today.active && today.section==="all";
  const currentApp = agenda ? calendar : working ? dock.selected : null;
  const date = dayAt(now, String(page.clock.timezone || "Asia/Seoul"));
  const routine=useRoutine(owner,ext,date,clockTime);
  const pve = useProxmox(owner, visible, modules.has("proxmox"));

  function select(position: number) {
    hub.plus.show(null);
    ui.pan=0; ui.settle="";
    cancelTransition();
    if (!inBookmarks) {
      showWidgets(false);
      ui.leaving = "";
    }
    const next = page.tabs[(position + page.tabs.length) % page.tabs.length];
    if (!next || next.id === ui.tabId) return;
    setLocationTarget(undefined);
    runtime(owner).start("tab")
    const animate = inBookmarks && motionEnabled(motion);
    ui.leaving = animate ? ui.tabId : "";
    ui.slide = position > page.tabs.findIndex(item => item.id === ui.tabId) ? "next" : "previous";
    ui.tabId = next.id;
    if (!ui.editing && main.current && main.current.getBoundingClientRect().top < 0) {
      main.current.scrollIntoView({ block: "start" });
    }
  }
  function locateBookmark(id: string) {
    const position = page.tabs.findIndex(t => t.categories.some(g => g.links.some(link => link.id === id)));
    if (position < 0) return;
    const group = page.tabs[position].categories.find(g => g.links.some(link => link.id === id))!;
    ui.search = false;
    ui.launcher = null;
    ui.branch = undefined;
    ui.notice = "";
    setCreated(null);
    select(position);
    ui.categoryPages[page.tabs[position].id] = group.id;
    if (!ui.editing && folded.has(group.id)) foldCategories([group], false);
    setLocationTarget({categoryId: group.id, id});
  }
  useEffect(() => {
    if (!locationTarget) return;
    const timer = window.setTimeout(() => setLocationTarget(undefined), 2500);
    return () => window.clearTimeout(timer);
  }, [locationTarget]);

  function saved(result: DockItem, nested: boolean, updated = false, undoId?:string, aliases?:Bookmark[]) {
    if(undoId)setUndoAction({id:undoId,edit:true});
    let destination: number;
    if (result.kind === "tab") {
      destination = replaceOrAppend(page.tabs, result.item);
    } else if (result.kind === "category") {
      destination = page.tabs.findIndex(t => t.id === result.item.tab_id);
      if (updated && result.item.tab_id !== tab.id) {
        tab.categories = tab.categories.filter(group => group.id !== result.item.id);
      }
      replaceOrAppend(page.tabs[destination].categories, result.item);
    } else {
      const { category_id } = result.item;
      if(aliases?.length)for(const group of page.tabs.flatMap(t=>t.categories))for(const l of group.links){
        const alias=aliases.find(a=>a.id===l.id);
        if(alias)Object.assign(l,{name:alias.name,url:alias.url,icon:alias.icon,icon_color:alias.icon_color});
      }
      destination = page.tabs.findIndex(t => t.categories.some(c => c.id === category_id));
      if (updated) {
        const previous = page.tabs.flatMap(t=>t.categories).find(group => group.links.some(link => link.id === result.item.id));
        if (previous && previous.id !== category_id) previous.links = previous.links.filter(link => link.id !== result.item.id);
      }
      replaceOrAppend(page.tabs[destination].categories.find(c => c.id === category_id)!.links, result.item);
    }
    if (nested) return;
    setLocationTarget(undefined);
    select(destination);
    if (result.kind !== "tab") {
      ui.categoryPages[page.tabs[destination].id] = result.kind === "category" ? result.item.id : result.item.category_id;
    }
    setCreated(result);
    const label = {bookmark:"북마크를", category:"카테고리를", tab:"탭을"}[result.kind];
    ui.notice = "‘" + result.item.name + "’ " + label + (updated ? " 수정했어요." : " 추가했어요.");
  }
  useEffect(() => {
    if (!ui.notice || ui.saving) return;
    const timer = window.setTimeout(() => { ui.notice = ""; setCreated(null); }, 6500);
    return () => window.clearTimeout(timer);
  }, [created, ui, ui.notice, ui.saving]);

  function deleted(trashId: string) {
    if (!removing) return;
    const { id, name } = removing.item;
    const restoreTab = removing.kind === "tab" && ui.tabId === id ? id : undefined;
    ui.leaving = "";
    if (removing.kind === "tab") {
      if (restoreTab) ui.tabId = (page.tabs[index + 1] ?? page.tabs[index - 1]).id;
      page.tabs = page.tabs.filter(item => item.id !== id);
    } else if (removing.kind === "category") {
      tab.categories = tab.categories.filter(group => group.id !== id);
    } else {
      const group = page.tabs.flatMap(t=>t.categories).find(group => group.id === removing.item.category_id)!;
      group.links = group.links.filter(link => link.id !== id);
    }
    const recent = page.recentBookmarks;
    if (recent?.length) {
      const remaining = new Set(page.tabs.flatMap(t => t.categories.flatMap(g => g.links.map(l => l.id))));
      page.recentBookmarks = recent.filter(key => remaining.has(key));
    }
    setUndoAction({id:trashId, removed:removing, restoreTab});
    setRemoving(null);
    setCreated(null);
    ui.error = "";
    ui.notice = "‘" + name + "’ 항목을 휴지통으로 이동했어요.";
  }
  async function reorder(kind: string, parent: string | null, ids: string[]) {
    if (ui.saving) return;
    const rollback = kind === "tabs" ? rearrange(page.tabs, ids)
      : kind === "categories" ? rearrange(tab.categories, ids)
      : rearrange(tab.categories.find(item => item.id === parent)?.links ?? [], ids);
    if (!rollback) return;
    ui.saving = true;
    ui.error = "";
    try {
      const result = await api("reorder", { method: "POST", body: JSON.stringify({ kind, parent_id: parent, ids }) });
      setUndoAction({id:result.undo_id});
      return true;
    } catch (cause) {
      rollback();
      ui.error = (cause as Error).message;
    } finally { ui.saving = false; }
  }
  function move(event: KeyboardEvent, kind: string, parent: string | null, list: { id: string }[], i: number) {
    const [previous, next] = kind === "categories" ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
    if (event.key !== previous && event.key !== next) return;
    event.preventDefault();
    event.stopPropagation();
    const j = i + (event.key === previous ? -1 : 1);
    if (!list[j]) return;
    const ids = list.map(item => item.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    const handle = event.currentTarget as HTMLButtonElement;
    void reorder(kind, parent, ids).then(saved => {
      if (!saved || !handle.isConnected || !ui.editing) return;
      // A keyboard move can cross a category page or the last visible row.
      if (handle.closest("[inert],[hidden]")) {
        if (kind === "bookmarks" && parent) setLocationTarget({categoryId:parent, id:ids[j], focusHandle:true});
        if (kind === "categories") setLocationTarget({categoryId:ids[j], focusHandle:true});
      } else if (document.activeElement === document.body) handle.focus();
    });
  }
  // The restore request can finish before the subsequent portal refresh. Keep
  // shortcut order until React has committed the new inverse and the new tabs.
  const [shortcuts, setShortcuts] = useState<boolean[]>([]);
  const restoring = useRef(false);
  useEffect(() => {
    if (!shortcuts.length || ui.saving || board.bookmarks.update.isPending) return;
    if (!canTravel(shortcuts[0]?redoAction:undoAction) || ui.search || ui.error || document.querySelector("dialog[open]")) {
      setShortcuts([]);
      return;
    }
    setShortcuts(q => q.slice(1));
    void travel(shortcuts[0]);
  }, [shortcuts, ui.saving, board.bookmarks.update.isPending, inBookmarks, ui.search, ui.error]);
  async function afterRecovery({entries, count, first_id}: {entries:string[]; count:number; first_id:string}) {
    // A partially used history item is no longer the operation the shortcut recorded.
    setHistory(old=>old.filter(step=>!step.id || !entries.includes(step.id)));
    setFuture([]);
    setCreated(null);
    if (today.readUndo && entries.includes(today.readUndo.id)) today.dismissReadUndo();
    void cache.invalidateQueries({queryKey:["today",owner]});
    void hub.refreshSettings();
    try {
      const refreshed = await request("portal", portal);
      page.tabs = refreshed.tabs;
      page.recentBookmarks = refreshed.recentBookmarks;
      if (!page.tabs.some(t=>t.id===ui.tabId)) ui.tabId=page.tabs[0].id;
      const item=page.tabs.flatMap(t=>t.categories.flatMap(c=>c.links)).find(link=>link.id===first_id);
      if (item) setCreated({kind:"bookmark",item});
      ui.notice = count+tr("개 링크를 복구했습니다.");
      ui.shelfRevision++;
    } catch {
      ui.notice = tr("복원은 완료됐지만 목록을 불러오지 못했어요. 새로고침해 주세요.");
    } finally { recoverLinks(false); }
  }
  async function undo(){return travel(false)}
  async function travel(forward:boolean) {
    const undoAction=forward?redoAction:historyStack.at(-1);
    function advance(next:Undo){
      if(forward){setFuture(old=>old.slice(0,-1));setHistory(old=>[...old,next]);}
      else{setUndoAction(null);setFuture(old=>[...old,next]);}
    }
    if (ui.saving || !undoAction || board.bookmarks.update.isPending) return;
    restoring.current = true;
    ui.saving = true;
    ui.error = "";
    try {
      if(undoAction.tags){
        const live=new Set(page.tabs.flatMap(t=>t.categories.flatMap(c=>c.links.map(link=>link.id))));
        const tags=restoreTagPlan(hub.extra.tags||{},live,undoAction.tags,forward);
        if(!tags) {
          setShortcuts([]);
          ui.notice="";
          if(await ask(tr("북마크가 사라졌거나 태그가 달라져 변경하지 않았습니다. 이 단계만 기록에서 건너뛸까요?"))) {
            if(forward)setFuture(list=>list.slice(0,-1));
            else setUndoAction(null);
          }
          return;
        }
        if(Object.keys(tags).length>2000)throw Error(tr("태그를 지정한 북마크는 최대 2,000개입니다."));
        if(!await hub.saveExtra({tags}))throw Error(tr("태그를 저장하지 못했습니다. 최신 내용을 확인하세요."));
        advance(undoAction);
        tagFeedback(undoAction,!forward);
        return;
      }
      if(undoAction.dashboard){
        const {before,revision}=undoAction.dashboard;
        const {path,queryKey}=board;
        await cache.cancelQueries({queryKey});
        const current=cache.getQueryData<{widgets:Instance[];revision:string}>(queryKey);
        if(!current||current.revision!==revision)throw new Error("다른 화면에서 위젯을 변경했습니다. 최신 구성을 확인하세요.");
        const missing=before.filter(w=>!current.widgets.some(other=>other.id===w.id));
        if(missing.length>1)throw new Error("여러 위젯은 버전 기록에서 개별 복원하세요.");
        const id=missing[0]?.id;
        try{
          const result=await request(id?path+"/restore":path,dashboardSchema,{
            method:id?"POST":"PUT", body:JSON.stringify(id?{id,revision}:{revision,widgets:before})
          });
          cache.setQueryData(queryKey,result);
          advance({dashboard:{before:current.widgets,revision:result.revision}});
          if(before.length!==current.widgets.length)void cache.invalidateQueries({queryKey:["bookmark-grid",owner]});
          ui.notice=forward?"위젯 변경을 다시 적용했어요.":"위젯 변경을 되돌렸어요.";
        }catch(error){
          void cache.invalidateQueries({queryKey});
          throw error;
        }
        return;
      }
      if(undoAction.view){
        const {before,after}=undoAction.view;
        const key=["wave","companion",owner];
        await cache.cancelQueries({queryKey:key});
        const current=cache.getQueryData<Record<string,unknown>>(key);
        if(!current||Object.keys(after).some(field=>JSON.stringify(current[field])!==JSON.stringify(after[field])))
          throw new Error("다른 창에서 표시 설정을 변경했습니다. 설정 이력에서 확인하세요.");
        try {
          const next=await api("hub/wave/companion",{method:"PUT",body:JSON.stringify({...current,...before})});
          cache.setQueryData(key,next);
          advance({view:{before:after,after:before}});
          ui.notice=forward?"표시 설정을 다시 적용했어요.":"표시 설정을 되돌렸어요.";
        } catch(error) {
          await cache.invalidateQueries({queryKey:key});
          throw error;
        }
        return;
      }
      if(undoAction.grid){
        const current=board.bookmarks.query.data;
        const {device,after,before}=undoAction.grid;
        if(!current||device!==hub.device||JSON.stringify(current.tiles)!==JSON.stringify(after)){
          throw new Error("다른 기기 또는 새 배치로 변경되어 되돌릴 수 없어요.");
        }
        await board.bookmarks.update.mutateAsync({revision:current.revision,tiles:before,undo:true});
        advance({grid:{device,before:after,after:before}});
        setCreated(null);
        ui.notice=forward?"위젯 배치를 다시 적용했어요.":"위젯 배치 변경을 취소했어요.";
        return;
      }
      if(forward&&undoAction.removed){
        setRemoving(undoAction.removed);
        return;
      }
      const inverse=await api("trash/" + encodeURIComponent(undoAction.id!) + "/restore?reversible=true", { method: "POST" });
      if (inverse.inverse || undoAction.removed) advance({...undoAction,id:inverse.inverse});
      else { setUndoAction(null); setFuture([]); }
      if (undoAction.edit) void hub.refreshSettings();
      // Refresh the server's visible links, including restored shared bookmarks.
      const restored = await request("portal", portal).catch(() => {
        throw new Error("복원은 완료됐지만 목록을 불러오지 못했어요. 새로고침해 주세요.");
      });
      const active = undoAction.restoreTab ?? ui.tabId;
      ui.leaving = "";
      page.tabs = restored.tabs;
      page.recentBookmarks = restored.recentBookmarks;
      ui.tabId = restored.tabs.find(t => t.id === active)?.id ?? restored.tabs[0].id;
      setCreated(undoAction.removed ?? null);
      ui.notice = forward ? "변경을 다시 적용했어요." : undoAction.removed ? "‘" + undoAction.removed.item.name + "’ 항목을 복원했어요." : undoAction.imported ? tr("북마크 가져오기를 취소했습니다.") : undoAction.edit?"북마크 수정을 취소했어요.":"순서 변경을 취소했어요.";
    } catch (cause) {
      if(undoAction.tags) {
        setShortcuts([]);
        ui.notice=(cause as Error).message;
        return;
      }
      ui.error = (cause as Error).message;
      if (!ui.editing) ui.notice = ui.error;
    } finally { ui.saving = false; restoring.current = false; }
  }
  useEffect(() => {
    if (page.openLastVisitedTab) remember(lastTabKey, tab.id);
  }, [lastTabKey, page, tab.id]);
  useEffect(() => {
    if (ui.editing) {
      const url = new URL(location.href);
      url.searchParams.delete("edit");
      history.replaceState(history.state, "", url);
    }
    const tick = window.setInterval(() => setNow(new Date()), 1000);
    function visited(event: Event) {
      const id = (event as CustomEvent<{ id: string }>).detail?.id;
      if (!page.tabs.some(item => item.categories.some(group => group.links.some(link => link.id === id)))) return;
      page.recentBookmarks = [id, ...(page.recentBookmarks || []).filter(entry => entry !== id)].slice(0,12);
    }
    function keyDown(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || ui.launcher) return;
      // A quick editor may be layered over search. Leave Escape and the editor's
      // shortcuts with the top dialog, without clearing the underlying search.
      if (ui.search && document.querySelector("dialog[open]:not(.portal-search)")) return;
      if (event.ctrlKey || event.metaKey) {
        if((event.key.toLowerCase()==="y" || (event.key.toLowerCase()==="z"&&event.shiftKey)) && canTravel(redoAction) && (redoAction || restoring.current) && !ui.search &&
          !document.querySelector("dialog[open],.link-popover") && !document.activeElement?.closest("input,textarea,select,[contenteditable],.ws,.music,.tile-content")){
            event.preventDefault(); if(!event.repeat)setShortcuts(q => [...q, true]); return;
        }
        if(event.key.toLowerCase()==="z" && !event.shiftKey && canTravel(undoAction) && (undoAction || restoring.current) && !ui.search &&
          !document.querySelector("dialog[open],.link-popover") && !document.activeElement?.closest("input,textarea,select,[contenteditable],.ws,.music,.tile-content")){
          event.preventDefault(); if(!event.repeat)setShortcuts(q => [...q, false]); return;
        }
        if (event.key.toLowerCase()==="k" && !ui.search && !document.querySelector("dialog[open]")) {
          event.preventDefault();
          if (!event.repeat) ui.launcher={};
        }
        return;
      }
      const focus = document.activeElement;
      if (ui.search || document.querySelector("dialog[open]") || focus?.closest("dialog,.ws,.music,.tile-content,.tile-handle,.dashboard-slot,.widget-detail-panel,input,textarea,select,[contenteditable=true]")) return;
      const key = event.key.toLowerCase();
      if (key === "n" && !ui.saving) setQuickAdd({kind:"bookmark"});
      else if (key === "s") { ui.searchTab = inBookmarks && event.shiftKey ? ui.tabId : ""; ui.search = true; }
      else if (inBookmarks && !event.shiftKey && ["arrowleft", "arrowright"].includes(key)) {
        select(page.tabs.findIndex(item => item.id === ui.tabId) + (key === "arrowright" ? 1 : -1));
      } else if (/^[1-9]$/.test(key) && Number(key) <= page.tabs.length) select(Number(key) - 1);
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", keyDown);
    window.addEventListener("dock:bookmark-visited", visited);
    return () => {
      clearInterval(tick);
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("dock:bookmark-visited", visited);
    };
  }, [page, ui, inBookmarks, showWidgets, undoAction, redoAction, board.bookmarks.query.data, hub.device]);

  useEffect(()=>{hub.plus.show(null)},[ui.editing,board.view]);
  const swipeable = inBookmarks && !hub.plus.pane && !ui.editing && page.tabs.length > 1;
  const swipe = useTabSwipe(swipeable, delta => {
    cancelTransition(); ui.leaving=""; ui.settle=""; ui.pan=delta;
  }, (delta,offset,commit) => {
    if(!ui.pan || !swipeable){ui.pan=0;return;}
    if(commit)select(index+delta);
    else {ui.pan=0;ui.leaving=motionEnabled(motion)?page.tabs[(index+delta+page.tabs.length)%page.tabs.length].id:"";}
    if(ui.leaving){ ui.offset=offset;ui.settle=commit?"commit":"cancel";ui.slide=delta>0?"next":"previous"; }
  });
  const adjacent=swipeable&&ui.pan?(index+ui.pan+page.tabs.length)%page.tabs.length:-1;
  const disabled = !ui.editing || ui.saving;
  function tabFlavour(i: number) {
    if (working) return dock.selected?.color || "var(--mauve)";
    if (today.active) return "var(--lavender)";
    if (viewingWidgets) return "var(--accent)";
    return "var(--" + flavours[i % flavours.length] + ")";
  }
  function titleHeight(name: string) {
    return Math.max(250, Array.from(name).reduce((height, ch) => height + (ch === " " ? 15 : 33), 32));
  }

  function setMenuHidden(hidden: boolean) {
    ui.hideMenu = hidden;
    remember(menuKey, String(hidden));
    if (hidden && !board.count && !personal) board.showWidgets(false);
  }

  const viewButtons = <div role="group" aria-label={tr("독 보기")} className="dock-views">
    <button aria-pressed={inBookmarks} onClick={() => switchView("bookmarks",()=>board.showWidgets(false))}>
      <BookmarkSymbol size={14}/>{tr("북마크")}
    </button>
    {personal && <button aria-pressed={today.active} onClick={() => switchView("today",()=>today.open())}>
      <CalendarDays size={14}/>{tr("캘린더")}
    </button>}
    <button aria-label={tr("위젯")} aria-description={board.count+"개"} aria-pressed={board.visible} onClick={() => switchView("widgets",()=>{ ui.leaving = ""; showWidgets(true); })}>
      <LayoutGrid size={14}/>{tr("위젯")}{board.count > 0 && <span>{board.count}</span>}
    </button>
    {personal && <button aria-pressed={working} onClick={()=>switchView("tools",()=>dock.choose("all"))}><Grid3X3 size={14}/>{tr("앱")}</button>}
  </div>;

  function editButton(target: DockItem, content: React.ReactNode) {
    const label = target.item.name + " " + {tab:"탭", category:"카테고리", bookmark:"북마크"}[target.kind] + " 수정";
    return <button type="button" className="dock-edit-name" disabled={ui.saving}
      aria-label={label} aria-haspopup="dialog" title={label} onClick={()=>setQuickAdd(target)}>
      {content}<Pencil size={12}/>
    </button>;
  }

  function panel(tab: StartPage["tabs"][number], i: number) {
    const scene = routine?.background&&routine.tab===tab.id?page.tabs.find(t=>t.id===routine.background):null;
    const wallpaper = inBookmarks ? backgroundUrl(scene||tab) : null;
    const leaving = tab.id !== ui.tabId;
    const widgets = !leaving && viewingWidgets;
    const showCardActions = widgets && !(hub.forge.masked && hub.forge.desk?.mask.includes("cards"));
    const target = !leaving && tab.categories.some(group => group.id === locationTarget?.categoryId) ? locationTarget : undefined;
    const allFolded = tab.categories.length > 0 && tab.categories.every(group => folded.has(group.id));
    const foldLabel = tr(allFolded ? "북마크 펼치기" : "북마크 접기");
    const artTitle = widgets ? "Widgets" : today.active ? "Calendar" : tab.name;
    return <section key={inBookmarks ? leaving ? tab.id : "bookmarks" : working ? "tool-"+board.target : board.view}
      data-editing={ui.editing} data-tools={working} data-wide={wide} data-sidebar={working && dock.open && !wide} data-agenda={agenda} data-today={today.active} className="startpage-content" data-widgets={widgets} inert={leaving} aria-hidden={leaving || undefined}
      data-pan={inBookmarks && ui.leaving && ui.settle || undefined}
      data-slide={inBookmarks && ui.leaving ? ui.slide : undefined}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget && leaving && ui.leaving === tab.id) ui.leaving = "";
      }}
      style={{ "--pan-x":ui.offset+"px", "--app-width":dock.width+"%", "--tab-wallpaper": wallpaper ? "url(" + wallpaper + ")" : "none",
        "--tab-flavour": tabFlavour(i), "--title-height": titleHeight(artTitle) } as CSSProperties}>
        {agenda ? <MonthGrid owner={owner} today={today} date={date}/> :
          working ? <ToolAside dock={dock}/> : <BackgroundArtwork source={inBookmarks ? (scene||tab).background_source : null}>
          <span className="startpage-art-title" aria-hidden="true">
            {Array.from(artTitle, (ch, j) => <span key={j} className={ch === " " ? "title-space" : undefined}>{ch === " " ? "\u00a0" : ch}</span>)}
          </span>
        </BackgroundArtwork>}
        <div className="startpage-main">
          {inBookmarks&&!leaving&&<><RightPane save={saved}/>{ui.editing&&hub.plus.wires&&<Wires revision={layout}/>}</>}
          <header className="startpage-heading">
            {working ? <ToolTitle dock={dock}/> : <div>
              <span className="startpage-eyebrow">CatppuccinDock{inBookmarks&&<span className="wv-counts">{tab.categories.length}개 카테고리 · {tab.categories.reduce((n,c)=>n+c.links.length,0)}개 링크</span>}</span>
              <h1 aria-live="polite" title={inBookmarks ? tab.name : undefined}>{widgets ? tr("위젯") : today.active ? tr(titles[today.section]) : tab.name}</h1>
              <p>{agenda && today.selectedDate ?
                formatDate(new Date(today.selectedDate),{timezone:"UTC"}) : formatDate(now,page.clock)}</p>
            </div>}
            <div className="home-heading-actions" ref={inBookmarks && !leaving ? setWidgetActions : undefined}>
              {!leaving && ui.hideMenu && (personal || board.count > 0 || widgets || ui.editing) && viewButtons}
              {working && dock.selected && <SplitAction tool={dock.selected.id}/>}
              {working && <ToolActions dock={dock}/>}
              {today.active && <TodayProgress today={today}/>}
              {showCardActions && board.count > 0 && <span ref={setGuideHost} style={{display:"contents"}}/>}
              {showCardActions && (board.hasRemote || !!board.pauseUntil) && !ui.editing && <RefreshTools owner={owner} board={board}/>}
              {inBookmarks && !leaving && ui.editing && !hub.shield && !hub.forge.masked &&
                <button type="button" className="search-launch bookmark-fold" disabled={ui.saving}
                  aria-label={tr("북마크 복구")} title={tr("북마크 복구")} onClick={()=>recoverLinks(true)}>
                  <History size={17}/><span>{tr("북마크 복구")}</span>
                </button>}
              {inBookmarks && !ui.editing && <button type="button" disabled={!tab.categories.length}
                className="search-launch bookmark-fold" aria-controls={"bookmarks-" + tab.id}
                aria-label={foldLabel} aria-expanded={!allFolded} title={"이 탭의 " + foldLabel}
                onClick={() => foldCategories(tab.categories, !allFolded)}>
                <BookmarkSymbol size={15}/><span>{foldLabel}</span>
                {allFolded ? <ChevronDown size={13}/> : <ChevronUp size={13}/>}
              </button>}
              {inBookmarks&&!ui.editing&&hub.plus.prefs.show_time&&<Range/>}{inBookmarks&&!ui.editing&&<OverviewButton/>}
              <AppInstall/>
              {inBookmarks && <button className="search-launch" aria-label={tr("북마크 빠른 추가")} title={tr("북마크 · 카테고리 · 탭 추가 (N)")}
                aria-description="북마크, 카테고리 또는 탭 만들기" disabled={ui.saving}
                aria-keyshortcuts="n" onClick={() => setQuickAdd({kind:"bookmark"})}><Plus size={19}/></button>}
              {(!working || dock.selected) && <button className="search-launch" aria-label={tr("검색 열기")} title={tr("검색 (S) · 현재 탭에서 찾기 (Shift+S) · 빠른 실행 (Ctrl/⌘ K)")} aria-keyshortcuts="s Shift+s Control+k Meta+k"
                onClick={e => { ui.searchTab = inBookmarks && e.shiftKey ? ui.tabId : ""; ui.search = true; }}><DockIcon name="search" size={19}/></button>}
            </div>
          </header>
          {!leaving && <Suspense fallback={null}>
            <OwnerContext.Provider value={owner}><PortalContext.Provider value={page}>
              <Dashboard guideHost={showCardActions ? guideHost : null} startEditing={() => { ui.editing = true; }} addTask={today.add} owner={owner} board={board} tools={tools} editing={ui.editing}/>
            </PortalContext.Provider></OwnerContext.Provider>
          </Suspense>}
          {!leaving && personal && today.error && !today.modal && <p className="form-error" role="alert">
            {today.error.message} <button className="secondary-button" onClick={() => {today.write.reset();today.retry();}}>{tr("다시 조회")}</button>
          </p>}
          {working && !dock.selected && <ToolDirectory dock={dock}/>}
          {(agenda || (working && dock.selected)) && <Suspense fallback={<p role="status">{tr("불러오는 중…")}</p>}>
            <Pair key={agenda?"calendar":dock.selected!.id} tool={agenda?"calendar":dock.selected!.id} render={(app:typeof calendar)=><Workspace key={app.id} app={app} owner={owner} portal={page} monitoring={modules.has("monitoring")} schedule={today}/>}>
              <Workspace app={agenda ? calendar : dock.selected!} owner={owner} portal={page}
                monitoring={modules.has("monitoring")} schedule={today}/>
            </Pair>
          </Suspense>}
          {today.active && <Today key={today.section} today={today} onLocate={locateBookmark} onLayoutChange={() => ui.shelfRevision++} page={displayPage}/>}
          {inBookmarks && leaving && (ui.pan!==0||ui.settle!=="") && <WidgetPreview/>}
          {inBookmarks && !leaving && <Suspense fallback={null}>
            <OwnerContext.Provider value={owner}><PortalContext.Provider value={page}>
              {hub.ready&&!ui.editing&&<MetricStrip/>}
              <HomeLayout actions={widgetActions} requestedApp={requestedApp} requestApp={requestApp} owner={owner} board={board} editing={ui.editing} tools={placement} personal={personal} portal={page} monitoring={modules.has("monitoring")} schedule={today}/>
            </PortalContext.Provider></OwnerContext.Provider>
          </Suspense>}
          {inBookmarks && <>
            {!ui.editing && <BookmarkShelf portal={displayPage} favorite={favorite} statuses={statuses} collapsed={ui.collapsed}
              mode={ui.shelfMode} onModeChange={(mode: string) => { ui.shelfMode = mode; remember(shelfModeKey, mode); }}
              onCollapsedChange={(value: boolean) => { ui.collapsed = value; remember(shelfKey,String(value)); }}
              onLayoutChange={() => ui.shelfRevision++} tracking={tracking} onLocate={locateBookmark}
              onHistory={(ids: string[]) => { page.recentBookmarks = ids; }}/>}
            {!tab.categories.length ? <div id={"bookmarks-" + tab.id} className="bookmark-browser"><div className="empty-tab">
                <p>{tr("첫 카테고리를 만들고 북마크를 추가하세요.")}</p>
                {!ui.editing && <button className="quick-create" onClick={() => setQuickAdd({kind:"category"})}><Plus size={15}/>{tr("카테고리 추가")}</button>}
              </div></div> : <BookmarkGrid onDropLink={(categoryId,url)=>{if(!ui.saving&&!ui.editing)setQuickAdd({kind:"bookmark",categoryId,url})}} key={tab.id} tab={tab} location={target} folded={ui.editing ? noFolds : folded} disabled={disabled} onReorder={reorder}
                anchor={ui.categoryPages[tab.id]} onAnchor={id=>{ui.categoryPages[tab.id]=id;}}
                destination={created?.kind==="bookmark" ? created.item.category_id : created?.kind==="category" ? created.item.id : undefined}>
              {(group, i, expanded, toggle) => <CategoryLinks zoom={ui.editing?<ViewChoice group={group}/>:<ZoomButton group={group}/>} name={group.name} expanded={expanded} toggle={toggle}
                folded={!ui.editing && folded.has(group.id)} total={group.links.length}
                location={target?.categoryId === group.id ? target : undefined}
                onFold={ui.editing ? undefined : () => foldCategories([group], !folded.has(group.id))}
                heading={<>{ui.editing && <button className="reorder-handle home-grip" aria-label={group.name + " 카테고리 순서 변경 · 위아래 방향키"}
                  onKeyDown={event => move(event,"categories",tab.id,tab.categories,i)}><GripVertical size={13}/></button>}
                  {ui.editing ? editButton({kind:"category",item:group}, <span>{group.name}</span>) : <CategoryName group={group}/>}
                  {ui.editing && <><button className="category-add" aria-label={group.name + "에 북마크 추가"}
                    disabled={ui.saving} title={group.name + "에 북마크 추가"} onClick={() => setQuickAdd({kind:"bookmark",categoryId:group.id})}><Plus size={13}/></button>
                    <DockDeleteButton busy={ui.saving} target={{kind:"category",item:group}} onSelect={setRemoving}/></>}
                </>}
                empty={!group.links.length && <button className="quick-create" disabled={ui.saving}
                  onClick={() => setQuickAdd({kind:"bookmark",categoryId:group.id})}><Plus size={14}/>{tr("첫 북마크 추가")}</button>}>
                  <SortableList order={{kind: "bookmarks", parentId: group.id, disabled}} onReorder={reorder} className="startpage-links" data-layout={hub.wave.data?.category_views[group.id]}>
                    {group.links.map((link,j) => {
                      const folder = !ui.editing && hub.settings.folders.find((f:{ids:string[]})=>f.ids.includes(link.id));
                      if(folder)return group.links.find(l=>folder.ids.includes(l.id))===link?<FolderButton key={link.id} folder={folder}/>:null;
                      if(!ui.editing){const branch=branchButton(hub,group,link);if(branch!==undefined)return branch;}
                      const connection = !ui.editing && pve.byBookmark.get(link.id);
                      const content = <><BookmarkIcon className="bookmark-icon" name={link.icon} style={{color:bookmarkColor(link,j)}}/><span>{link.name}</span></>;
                      const attrs = { "data-sort-id":link.id, "data-bookmark-id":link.id, "data-page-label":link.name };
                      const url=route(link).url;
                      const anchor = <a data-usage={link.id} draggable onDragStart={e=>{carry(e,{id:link.id,title:link.name,url,service:connection?connection.id:undefined});e.dataTransfer.setData("application/x-dock-bookmark",link.id);e.dataTransfer.effectAllowed="copyMove"}} {...(ui.editing?{}:hub.smart(link.id))} {...menu.actions(link.id,url)} href={url} target="_blank" title={link.name} rel="noopener noreferrer" key={link.id}
                        {...(connection ? {} : attrs)} className={connection ? "pve-bookmark-link" : "startpage-link"}>{content}{hub.ready&&!ui.editing&&<LinkBadge id={link.id}/>}{hub.ready&&<LinkMetric id={link.id}/>}{!connection && <ServiceStatus clock={page.clock} status={statuses[link.id]}/>}</a>;
                      if (ui.editing) return <div {...attrs} className="startpage-link editable-dock-link" key={link.id} title={link.name}>
                        <button className="reorder-handle home-grip" aria-label={link.name+" 북마크 순서 변경 · 좌우 방향키"} onKeyDown={event => move(event,"bookmarks",group.id,group.links,j)}><GripVertical size={12}/></button>
                        {editButton({kind:"bookmark",item:link}, content)}<ServiceStatus clock={page.clock} status={statuses[link.id]}/>
                        <DockDeleteButton busy={ui.saving} target={{kind:"bookmark",item:link}} onSelect={setRemoving}/>
                      </div>;
                      const item = connection ? <div {...attrs} className="startpage-link pve-linked-bookmark" key={link.id}>
                        {anchor}<ProxmoxBadge integration={connection} onOpen={(row: Connection) => pve.select(row.id)}/>
                        <ServiceStatus clock={page.clock} status={statuses[link.id]}/>
                      </div> : anchor;
                      return !personal ? item : <div key={link.id} className="bookmark-with-later">
                        {item}<FrameButton link={{...link,url}}/>{statuses[link.id]?.state==="down"&&hub.plus.prefs.backups?.[link.id]&&<a href={hub.plus.prefs.backups[link.id]} className="pd-backup" rel="noreferrer" target="_blank">대체 주소</a>}<ExploreLink id={link.id}/><SaveLater today={today} id={link.id} name={link.name}/>
                      </div>;
                    })}
                  </SortableList>
              </CategoryLinks>}
              </BookmarkGrid>}
            {ui.editing && <button className="quick-create category-create" disabled={ui.saving}
              onClick={() => setQuickAdd({kind:"category"})}><Plus size={14}/>{tr("카테고리 추가")}</button>}
          </>}
        </div>
      </section>;
  }

  return <CalendarNow.Provider value={date+"T"+clockTime}><HubContext.Provider value={{...hub,rememberTags,rememberDashboard:(dashboard:DashboardChange)=>setUndoAction({dashboard}),rememberView:(view:ViewChange)=>setUndoAction({view}),statuses,openPve:pve.select,pveLinks:pve.byBookmark,reloadPortal:async()=>{const restored=await request("portal",portal);page.tabs=restored.tabs;page.recentBookmarks=restored.recentBookmarks;ui.tabId=restored.tabs.find(t=>t.id===ui.tabId)?.id??restored.tabs[0].id;},openSearch:(branch?:unknown)=>{ui.branch=branch;ui.searchTab="";ui.search=true},rememberMove:(id:string)=>setUndoAction({id,edit:true}),openTool:dock.launch,routine,owner,board,switchSurface:(target:string)=>switchView(target as typeof board.view,()=>{if(target==="today")today.open();else if(target==="tools")dock.choose("all");else board.showWidgets(target==="widgets")}),selectTab:select,quickAdd:setQuickAdd,removeLink:setRemoving,raw:page,linkActions:menu.actions,page:displayPage,today,date,editing:ui.editing,activeTab:tab.id,folded,clockTime,restoreSession}}><CompanionProvider><PlayerProvider owner={owner}><RecoveryMode/><SurfaceEffects/><Coach/>{(!recovering()||safeFlags().has("theme"))&&<><Accent/><DeskEffects/></>}<Receiver/><LinkLayer/>{windowParams.get("popWidget")?<Suspense fallback={null}><OwnerContext.Provider value={owner}><PortalContext.Provider value={page}><PopWidget id={windowParams.get("popWidget")}/></PortalContext.Provider></OwnerContext.Provider></Suspense>:windowParams.get("floating")?<Suspense fallback={null}><OwnerContext.Provider value={owner}><PortalContext.Provider value={page}><Floating id={windowParams.get("floating")} schedule={today} monitoring={modules.has("monitoring")}/></PortalContext.Provider></OwnerContext.Provider></Suspense>:<main data-mask={hub.forge.masked?hub.forge.desk?.mask.join(" "):undefined} data-styled={!!(hub.stylePreview||ext.styles)} ref={main} className="startpage" data-bookmarks={inBookmarks} data-focus={!!hub.settings.focus&&!ui.editing&&!hub.panel} data-menu={!ui.hideMenu || !!hub.display} data-motion={motion}
    style={{...themeVars(hub.stylePreview||ext.styles) as CSSProperties, "--tab-flavour": tabFlavour(index), "--panel-height": Math.max(450, titleHeight(viewingWidgets ? "Widgets" : tab.name) + 64) + "px" } as CSSProperties}>
    {(inBookmarks || tagReply) && ui.notice && <div className="quick-add-notice" role="status">
      <span>{ui.notice}</span>
      {created?.kind === "bookmark" && <button type="button" onClick={()=>locateBookmark(created.item.id)}>위치 보기</button>}
      {tagReply && <button type="button" disabled={ui.saving} onClick={()=>void travel(tagReply.redo)}>{tr(tagReply.redo?"다시 실행":"되돌리기")}</button>}
      {!tagReply && !created && (undoAction?.removed || undoAction?.imported) && <button type="button" disabled={ui.saving} onClick={undo}>{tr("되돌리기")}</button>}
      <button type="button" aria-label="알림 닫기" onClick={()=>{ui.notice="";setCreated(null);}}><X size={13}/></button>
    </div>}
    {(!recovering()||safeFlags().has("theme"))&&<Scene/>}
    <div className="startpage-stage">
      {(ui.hideMenu && !hub.display) ? <ModeEffects/> : <nav className="dock-topbar" aria-label={tr("상단 메뉴")}>
        {viewButtons}{personal&&<TransferTargets/>}
        <ModeEffects/>
        {!hub.display && <>
        {personal && !ui.editing && <PinnedTools dock={dock}/>}
        <BarPins/>
        <div className="dock-actions" ref={setTools}>
          <CompanionButton/><SurfaceMenu/>{personal&&!ui.editing&&<PortalButton/>}<HubActions/>
          {personal && !ui.editing && <button className="statusbar-widget" title={tr("할 일")} disabled={today.write.isPending} onClick={() => today.add("",agenda?today.selectedDate:"")}><Plus size={15}/><span>{tr("할 일")}</span></button>}
        </div>
        {ui.editing && <button className="footer-remove" aria-label={tr("상단 메뉴 숨기기")} title={tr("상단 메뉴 숨기기")}
          onClick={() => setMenuHidden(true)}><X size={14}/></button>}
        </>}
      </nav>}
      <button hidden={!inBookmarks} className="panel-navigation panel-navigation-previous" aria-label={tr("이전 메뉴")} aria-keyshortcuts="ArrowLeft"
        title="이전 메뉴 (←)" onClick={() => select(index-1)}><span aria-hidden="true"/></button>
      <SideBridge/><QuickWheel/><div {...(styleDock(hub) as {style?:CSSProperties})} className="startpage-panel" data-swipeable={swipeable} {...swipe}>
        {panel(tab,index)}
        <PlayerParking/>
        {adjacent>=0 && panel(page.tabs[adjacent],adjacent)}
        {inBookmarks && ui.leaving && page.tabs.map((item,i)=>item.id===ui.leaving ? panel(item,i) : null)}
      </div>
      <button hidden={!inBookmarks} className="panel-navigation panel-navigation-next" aria-label={tr("다음 메뉴")} aria-keyshortcuts="ArrowRight"
        title="다음 메뉴 (→)" onClick={() => select(index+1)}><span aria-hidden="true"/></button>
    </div>
    <FooterBar hiddenMenu={ui.hideMenu&&!hub.display} owner={owner} portal={page} editing={ui.editing}
      onEditingChange={(next: boolean) => {ui.editing=next;}} today={today} activeTab={inBookmarks ? index : -1} now={now} onSelectTab={select}>
      <div className="home-edit-toolbar" role="region" aria-label={tr("탭 순서 편집")}>
        {currentApp && <div className="home-placement">
          {!board.bookmarks.query.data?.tiles.some(t=>t.i===currentApp.id) &&
            <label className="pin-option">
              <input type="checkbox" checked={ui.pinFooter} onChange={e=>{ui.pinFooter=e.target.checked;}}/>
              {tr("하단바에도 표시")}
            </label>}
          <button className="statusbar-widget" title={currentApp.name+" 위젯을 북마크에서 사용"}
            onClick={()=>switchView("bookmarks",()=>{
              requestApp({id:currentApp.id,footer:ui.pinFooter});
              ui.pinFooter=false;
              board.showWidgets(false);
            })}><Grid2x2Plus size={15}/>{tr("북마크에 배치")}</button>
        </div>}
        {inBookmarks && <><div className="home-placement" ref={setPlacement}/><span>{tr("탭 편집")}</span>
        <SortableList order={{kind:"tabs",disabled:ui.saving}} onReorder={reorder} className="home-tab-order">
          {page.tabs.map((item,i) => <span key={item.id} data-sort-id={item.id}>
            <button className="reorder-handle home-grip" aria-label={item.name+" 탭 순서 변경 · 좌우 방향키"} onKeyDown={event => move(event,"tabs",null,page.tabs,i)}><GripVertical size={12}/></button>
            {editButton({kind:"tab",item}, <span>{item.name}</span>)}
            <DockDeleteButton busy={ui.saving} lastTab={page.tabs.length===1} target={{kind:"tab",item}} onSelect={setRemoving}/>
          </span>)}
        </SortableList>
        <button className="statusbar-widget" disabled={ui.saving}
          onClick={()=>setQuickAdd({kind:"tab"})}><Plus size={14}/>{tr("탭 추가")}</button></>}
        {inBookmarks&&<WireButton/>}
        {redoAction&&<button className="statusbar-widget" disabled={ui.saving} onClick={()=>void travel(true)} title="다시 실행 (Ctrl/⌘ Y)">{tr("다시 실행")}</button>}
        {undoAction && <button className="statusbar-widget dock-undo" disabled={ui.saving} onClick={undo}
          aria-keyshortcuts="Control+z Meta+z" title={"되돌리기 · "+historyStack.length+"단계 (Ctrl/⌘ Z)"}>
          <Undo2 size={14}/>{undoAction.tags ? tr("태그 변경 취소") : undoAction.removed ? tr("삭제 취소") : undoAction.dashboard?"위젯 변경 취소":undoAction.view?"표시 설정 취소":undoAction.grid?"배치 변경 취소":undoAction.edit?"북마크 수정 취소":"순서 변경 취소"}</button>}
        {ui.error && <p role="alert">{ui.error}</p>}
      </div>
      {ui.hideMenu && <>
        <button className="statusbar-widget" onClick={() => setMenuHidden(false)}><Plus size={13}/>{tr("상단 메뉴")}</button>
        <div className="dock-actions" ref={setTools}/>
      </>}
    </FooterBar>
    {personal && today.modal && <TodayDialog key={today.modal.type==="task" && today.modal.draft ? "draft" : today.modal.type} today={today} date={date} onLocate={locateBookmark}/>}
    <BookmarkSheet/><TrayLayer/>
    <OwnerContext.Provider value={owner}><PortalContext.Provider value={page}><FocusOverlay/></PortalContext.Provider></OwnerContext.Provider>
    {menu.menu && <BookmarkMenu state={menu} onLocate={locateBookmark} edit={setQuickAdd} remove={setRemoving} favorite={favorite} saved={saved} notice={(text:string)=>{setCreated(null);ui.notice=text;}}/>}
    {removing && <DockDeleteDialog target={removing} onClose={()=>setRemoving(null)} onDeleted={deleted}/>}
    {showRecovery && !hub.shield && !hub.forge.masked && <Suspense fallback={null}><LinkRecovery onClose={()=>recoverLinks(false)} onRestored={afterRecovery}/></Suspense>}
    {quickAdd && <QuickAddDialog draft={quickDraft} keepDraft={keepQuickDraft} showAnnotations={ui.search} linked={!!(quickAdd.item && hub.settings.aliases?.[quickAdd.item.id])} target={quickAdd} tabs={page.tabs} activeTab={tab}
      onSaved={saved} onLocate={locateBookmark} onClose={()=>setQuickAdd(null)}
      onImported={async result=>{
        setQuickAdd(null);
        setCreated(null);
        if(result.undo_id)setUndoAction({id:result.undo_id,edit:true,imported:true});
        try{
          const restored=await request("portal",portal);
          page.tabs=restored.tabs;
          if(result.first_id)locateBookmark(result.first_id);
          ui.notice=result.added+tr("개 북마크를 추가했습니다.");
        }catch{
          ui.notice=tr("변경 사항을 저장했지만 새 목록을 불러오지 못했습니다. 화면을 새로고침하세요.");
        }
      }}/>}
    <Suspense fallback={null}>
      {ui.search && <PortalSearch branch={ui.branch} initialTab={ui.searchTab} portal={displayPage} favorite={favorite} onLocate={locateBookmark} onClose={() => {ui.search=false;ui.branch=undefined;}}
        launch={(entry:LaunchStart)=>{ui.search=false;ui.branch=undefined;ui.launcher=entry;}}/>}
      {ui.launcher && <Launcher startAt={ui.launcher} owner={owner} date={date} privateMode={!!(hub.shield||hub.forge.masked)} portal={displayPage} board={board} today={today}
        tab={select} quickAdd={setQuickAdd} close={()=>{ui.launcher=null;}}
        locate={locateBookmark} edit={id=>{
          const item=page.tabs.flatMap(t=>t.categories).flatMap(c=>c.links).find(link=>link.id===id);
          if(item)setQuickAdd({kind:"bookmark",item});
        }}
        showSearch={branch=>{ui.launcher=null;ui.searchTab="";ui.branch=branch;ui.search=true;}}
        showWidget={id=>{
          ui.editing=false;
          ui.leaving="";
          board.showWidgets(true);
          board.setIntent({action:"open",id});
        }}/>}
      {pve.selected && <ProxmoxPanel integration={pve.selected} onClose={() => pve.select(null)} onUpdated={pve.replace}/>}
    </Suspense>
    {(hub.panel||hub.folder||hub.hover)&&<Suspense fallback={null}><OwnerContext.Provider value={owner}><PortalContext.Provider value={page}><HubLayer/></PortalContext.Provider></OwnerContext.Provider></Suspense>}
  </main>}</PlayerProvider></CompanionProvider></HubContext.Provider></CalendarNow.Provider>;
}
