import { Loading, FailureScreen } from "../../app/Status";
import {tr} from "../../shared/lib/locale.js"
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, ChevronDown, Plug, GripVertical, Moon, Pencil, Pin, RotateCcw, Search, Sun, X } from "lucide-react";
import { z } from "zod";
import { request, type Session } from "../../shared/core/api";
import { stored, remember } from "../../shared/core/storage";
import { toggleTheme, useTheme } from "../../shared/core/theme";
import LogoutButton from "../../shared/ui/LogoutButton";
import DockBrand from "../../shared/ui/DockBrand";
import { appUrl } from "../../shared/lib/navigation.js";
import { groupSettingsSections, sectionOrderForGroups } from "./adminNavigation.js";
import { useSettingsSearch } from "./SettingsResults";
import { useSortable } from "../../shared/hooks/useSortable";
import { loadSections, type Section } from "./sections";
import { IntegrationBrowser, initialDirectory } from "./IntegrationBrowser";
import { useSidebar } from "./useSidebar";
import "../../shared/styles/admin.css";
import "../../shared/styles/management.css";

type Group = { id: string; name: string; sections: Section[] };
type Result = { section: string; sectionName: string; anchor?: string; title: string; description: string };

export default function Admin({ session }: { session: Session }) {
  const menu = useQuery({
    queryKey: ["navigation", session.username, session.role],
    queryFn: async ({ signal }) => {
      const [registry, { order }] = await Promise.all([
        loadSections(),
        request("navigation", z.object({ order: z.array(z.string()) }), { signal }),
        request("account", z.unknown(), { signal }),
      ]);
      const sections = order.map(id => registry.get(id))
        .filter((item): item is Section => !!item && (!item.adminOnly || session.role === "admin"));
      if (!sections.length) throw new Error("설정 메뉴를 불러오지 못했습니다.");
      return sections;
    },
  });
  if (menu.isError || (!menu.data && menu.isPaused)) return <FailureScreen title="설정 메뉴를 불러오지 못했습니다." paused={menu.isPaused} retry={menu.refetch}/>;
  if (!menu.data) return <Loading label="설정을 불러오는 중이에요"/>;
  return <Settings session={session} sections={menu.data} reload={menu.refetch} />;
}

function Settings({ session, sections, reload }: { session: Session; sections: Section[]; reload: () => Promise<unknown> }) {
  const admin = session.role === "admin";
  const role = admin ? "관리자" : "일반 사용자";
  const [selected, setSelected] = useState(() => new URLSearchParams(location.search).get("section") || "bookmarks");
  const pinKey = "dock:settings:pins:" + session.username;
  const [pins, setPins] = useState(() => (stored(pinKey) || "").split(",")
    .filter(id => sections.some(item=>item.id===id)));
  const [expanded, setExpanded] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [destination, setDestination] = useState<Result|undefined>(()=>{const anchor=new URLSearchParams(location.search).get("anchor");return anchor&&/^[a-z0-9-]+$/.test(anchor)?{anchor,section:selected,title:"",description:"",sectionName:""}:undefined});
  const nav = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const remembered = useRef(new Map<string, string>());
  const sidebar = useSidebar(session.username!);
  const dark = useTheme() === "mocha";
  const search=useSettingsSearch(session.username!,sections,searchInput,row=>{
    select(row.section, {section:row.section,sectionName:row.hint,title:row.name,description:row.description??"",anchor:row.anchor}, true);
  });
  const {query,edit:setQuery,keys:searchKeys}=search;
  const searching = !!query.trim();
  const groups: Group[] = groupSettingsSections(sections);
  const [directory, setDirectory] = useState(initialDirectory);
  const integrations=groups.find(group=>group.id==="integrations");
  const overview=selected==="integrations" && !!integrations;
  const section = overview ? integrations.sections[0] : sections.find(item => item.id === selected) || sections[0];
  const active = groups.find(group => group.sections.includes(section))!;
  useEffect(() => {
    if (editing || expanded || searching || !nav.current) return;
    const list = nav.current;
    function revealCurrent() {
      const item = list.querySelector<HTMLElement>(".active");
      if (!item || list.scrollWidth <= list.clientWidth) return;
      list.scrollLeft += item.getBoundingClientRect().left - list.getBoundingClientRect().left
        - (list.clientWidth - item.offsetWidth) / 2;
    }
    const observer = new ResizeObserver(revealCurrent);
    observer.observe(list);
    return () => observer.disconnect();
  }, [active.id, editing, expanded, searching, sections]);

  useEffect(() => {
    function shortcut(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k" ||
        document.querySelector('dialog[open], [aria-modal="true"]:not([hidden])')) return;
      event.preventDefault();
      searchInput.current?.focus();
      searchInput.current?.select();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  const order = useMutation({
    mutationFn: async (ids: string[] | null) => {
      await request("navigation", z.unknown(), ids
        ? { method: "PUT", body: JSON.stringify({ order: sectionOrderForGroups(groups, ids) }) }
        : { method: "DELETE" });
      await reload();
    },
  });
  useSortable(nav, { kind: "navigation", disabled: !editing || order.isPending }, (_, __, ids) => order.mutate(ids));
  useEffect(() => {
    if (!destination) return;
    heading.current?.focus({ preventScroll: true });
    if (!destination.anchor) { heading.current?.scrollIntoView(); return; }
    const panel = content.current!;
    const selector = `[data-settings-anchor="${destination.anchor}"]`;
    let current: HTMLElement | null = null;
    let frame = 0;
    let clearMark = 0;
    function position() {
      if (!current?.isConnected || panel.hidden) return;
      const block = current.offsetHeight > window.innerHeight ? "start" : "center";
      current.scrollIntoView({ block, behavior: "instant" });
    }
    function reveal() {
      const target = panel.querySelector<HTMLElement>(selector);
      if (!target || target === current) return;
      current = target;
      for (let node: HTMLElement | null = target; node; node = node.parentElement) {
        if (node instanceof HTMLDetailsElement) node.open = true;
      }
      position();
      target.querySelector<HTMLElement>("input:not([type=hidden]),button,select,textarea")?.focus({ preventScroll: true });
      target.classList.remove("settings-search-highlight");
      cancelAnimationFrame(frame);
      clearTimeout(clearMark);
      frame = requestAnimationFrame(() => {
        target.classList.add("settings-search-highlight");
        clearMark = window.setTimeout(() => target.classList.remove("settings-search-highlight"), 2100);
      });
    }
    // Async settings above the destination can push it offscreen after the
    // first reveal. Reposition without refocusing until the user takes over.
    const controller = new AbortController();
    const changes = new MutationObserver(reveal);
    const resizes = new ResizeObserver(position);
    const timer = window.setTimeout(stop, 5000);
    function stop() {
      controller.abort();
      changes.disconnect();
      resizes.disconnect();
      clearTimeout(timer);
    }
    for (const event of ["wheel", "keydown", "pointerdown", "touchstart"]) {
      window.addEventListener(event, stop, { capture: true, passive: true, signal: controller.signal });
    }
    changes.observe(panel, { childList: true, subtree: true });
    resizes.observe(panel);
    reveal();
    return () => {
      stop();
      cancelAnimationFrame(frame);
      clearTimeout(clearMark);
      current?.classList.remove("settings-search-highlight");
    };
  }, [destination]);

  function togglePin(id:string) {
    const next = pins.includes(id) ? pins.filter(key=>key!==id) : [...pins, id];
    setPins(next);
    remember(pinKey, next.join(","));
  }
  useEffect(() => {
    function back() {
      const id = new URLSearchParams(location.search).get("section") || "bookmarks";
      setSelected(id);
      setExpanded(false);
      if(search.returnTo?.from===location.href){
        setDestination(undefined);
        search.restore();
        return;
      }
      setQuery("");
      const anchor=new URLSearchParams(location.search).get("anchor");
      setDestination(anchor&&/^[a-z0-9-]+$/.test(anchor)?{anchor,section:id,title:"",description:"",sectionName:""}:undefined);
    }
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [search.returnTo]);
  function select(id: string, result?: Result, fromSearch = false) {
    if (selected !== id || result?.anchor !== (new URLSearchParams(location.search).get("anchor") || undefined)) {
      const url = new URL(location.href);
      url.searchParams.set("section", id);
      if (result?.anchor) url.searchParams.set("anchor", result.anchor);
      else url.searchParams.delete("anchor");
      history.pushState(history.state, "", url);
    }
    setExpanded(false);
    setSelected(id);
    if(!fromSearch)setQuery("");
    setDestination(result);
    const group = groups.find(g => g.sections.some(item => item.id === id));
    if (group) remembered.current.set(group.id, id);
  }
  function move(event: KeyboardEvent, index: number) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const next = index + (event.key === "ArrowUp" ? -1 : 1);
    if (!groups[next] || order.isPending) return;
    const ids = groups.map(item => item.id);
    [ids[index], ids[next]] = [ids[next], ids[index]];
    order.mutate(ids);
  }
  function tabs(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || !["Home", "End", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const items = active.sections;
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 :
      (items.indexOf(section) + (event.key === "ArrowRight" ? 1 : -1) + items.length) % items.length;
    select(items[next].id);
    document.getElementById("settings-tab-" + items[next].id)?.focus();
  }
  const inServices=active.id==="integrations";
  const hasTabs = !inServices && active.sections.length > 1;
  function showDirectory(){select("integrations");heading.current?.scrollIntoView({block:"nearest"});}
  function visit(id:string,anchor?:string){select(id,{section:id,sectionName:"",title:"",description:"",anchor});}
  return <div className={"dock-shell management-shell" + (sidebar.resizing ? " sidebar-resizing" : "")} style={{ "--sidebar-width": sidebar.width + "px" } as CSSProperties}>
    <aside className="sidebar">
      <div className="settings-brand-row"><a className="brand" href={appUrl()} aria-label={tr("CatppuccinDock 메인 페이지")}>
        <DockBrand/>
      </a>
        <button className="icon-button settings-mobile-theme" onClick={toggleTheme} aria-label={tr(dark ? "라이트 모드" : "다크 모드")}>
          {dark ? <Sun size={17}/> : <Moon size={17}/>}
        </button>
      </div>
      <div className="settings-search-control"><Search size={15}/>
        <input ref={searchInput} aria-keyshortcuts="Control+k Meta+k" title="Ctrl / ⌘ + K" value={query} type="search" aria-label={tr("설정 기능 검색")} placeholder={tr("기능 검색")} maxLength={120} onChange={event => setQuery(event.target.value)} onKeyDown={event => searchKeys(event)}/>
        {query && <button aria-label={tr("설정 검색 지우기")} onClick={() => { setQuery(""); searchInput.current?.focus(); }}><X size={14}/></button>}
      </div>
      {!!pins.length && <div className="settings-pins" role="group" aria-label={tr("고정한 설정")}>
        {pins.map(id=>sections.find(item=>item.id===id)).map(item=>item &&
          <button key={item.id} aria-pressed={item.id===selected} onClick={()=>visit(item.id)}>
            <item.icon size={14}/><span>{tr(item.name)}</span>
          </button>)}
      </div>}
      <div className="navigation-heading"><span>{tr("설정 메뉴")}</span><div className="navigation-edit-controls">
        {!editing && <button className="navigation-edit-button show-settings-menu" aria-controls="settings-menu"
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <ChevronDown size={14}/>{tr(expanded ? "접기" : "전체 메뉴")}
        </button>}
        {editing && <button className="navigation-edit-button" aria-label={tr("메뉴 기본 순서 복원")} disabled={order.isPending} onClick={() => order.mutate(null)}><RotateCcw size={13}/></button>}
        <button className="navigation-edit-button" aria-label={tr(editing ? "메뉴 순서 편집 완료" : "메뉴 순서 편집")} aria-pressed={editing} disabled={order.isPending} onClick={() => setEditing(!editing)}>
          {editing ? <Check size={13}/> : <Pencil size={13}/>}<span>{tr(editing ? "완료" : "순서 편집")}</span>
        </button>
      </div></div>
      {order.error && <p className="navigation-error" role="alert">{order.error.message}</p>}
      <nav ref={nav} id="settings-menu" className={"navigation" + (editing ? " navigation-editing" : expanded ? " navigation-expanded" : "")} aria-label={tr("설정 메뉴")}>
        {groups.map((item, index) => {
          const Icon = item.id === "integrations" ? Plug : item.sections[0].icon;
          const current = active.id === item.id;
          return <div key={item.id} data-sort-id={item.id} className="navigation-entry" data-current={current}>
            {editing && <button className="reorder-handle navigation-grip" aria-label={item.name + " 메뉴 순서 변경 · 위아래 방향키"} disabled={order.isPending} onKeyDown={event => move(event, index)}><GripVertical size={14}/></button>}
            <button className={"nav-item" + (current && !searching ? " active" : "")} aria-current={current && !searching ? "page" : undefined} title={tr(item.name)} onClick={() => {
              if (current && !expanded && !editing && !searching && window.matchMedia("(max-width:700px)").matches && (!inServices || overview)) setExpanded(true);
              else if(item.id==="integrations") showDirectory();
              else select(current ? section.id : remembered.current.get(item.id) || item.sections[0].id);
            }}>
              <Icon size={18}/><span>{tr(item.name)}</span>
            </button>
          </div>;
        })}
      </nav>
      <div className="sidebar-bottom">
        <button className="theme-toggle" onClick={toggleTheme}>{dark ? <Sun size={17}/> : <Moon size={17}/>}<span>{tr(dark ? "라이트 모드" : "다크 모드")}</span></button>
        <span className="sidebar-version">{session.username} · {role}</span>
      </div>
      <div className="sidebar-resize-handle" role="separator" tabIndex={0} aria-label={tr("설정 메뉴 너비 조절")} aria-orientation="vertical" aria-valuemin={200} aria-valuemax={sidebar.max} aria-valuenow={sidebar.width} title={tr("드래그로 너비 조절 · 두 번 클릭으로 초기화")} {...sidebar.events}/>
    </aside>
    <main className="main-content">
      <header className="topbar">
        <a className="back-to-home" href={appUrl()}><ArrowLeft size={16}/><span>{tr("메인으로")}</span></a>
        <span className="management-account">{session.username} <span className="role-badge">{role}</span></span>
        <LogoutButton/>
      </header>
      {search.returnTo && <button type="button" className="secondary-button settings-result-return"
        onClick={()=>{setDestination(undefined);search.restore();}}><ArrowLeft size={15}/>{tr("검색 결과로 돌아가기")}</button>}
      <div className="management-heading">
        {inServices && !overview && !searching && <button className="secondary-button directory-return" onClick={showDirectory}>
          <ArrowLeft size={15}/>{tr("서비스 목록")}
        </button>}
        <h1 id="settings-heading" ref={heading} tabIndex={-1}>{tr(searching ? "설정 검색" : inServices && !overview ? section.name : active.name)}</h1>
        {!searching && !overview && <button className="icon-button pin-setting" aria-label={tr(section.name)+" "+tr("고정")} title={tr(section.name)+" "+tr("바로가기 고정")}
          aria-pressed={pins.includes(section.id)} onClick={()=>togglePin(section.id)}><Pin size={16}/></button>}
      </div>
      {searching && search.result}
      <div hidden={searching} ref={content}>
        {hasTabs && <div className="settings-subnavigation" role="tablist" aria-label={tr("세부 설정")} onKeyDown={tabs}>
          {active.sections.map(item => <button key={item.id} id={"settings-tab-" + item.id} role="tab" aria-selected={section.id === item.id} tabIndex={section.id === item.id ? 0 : -1} aria-controls="settings-section-panel" onClick={() => select(item.id)}>
            <item.icon size={15}/><span>{tr(item.name)}</span>
          </button>)}
        </div>}
        <section id="settings-section-panel" data-section={overview?"integrations":section.id} role={hasTabs ? "tabpanel" : "region"} aria-labelledby={hasTabs ? "settings-tab-" + section.id : "settings-heading"} tabIndex={0}>
          {overview ? <IntegrationBrowser state={directory} change={setDirectory} owner={session.username!}
            sections={active.sections} select={visit} pin={togglePin} pins={pins}/>
            : <section.view key={section.id} isAdmin={admin}/>}
        </section>
      </div>
    </main>
  </div>;
}
