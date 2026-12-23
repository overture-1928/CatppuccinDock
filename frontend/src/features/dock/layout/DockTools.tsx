import {itemCount,tr} from "../../../shared/lib/locale.js";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  PanelLeftClose,
  PanelLeftOpen,
  ChevronRight,
  Grid2X2,
  Maximize2,
  Minimize2,
  Search,
  SearchX, Database, GripVertical, ListCollapse, RefreshCw, X,
  Star,
} from "lucide-react";
import { apps, groups, tones, type Tool } from "../../apps/catalog";
import { useSortable } from "../../../shared/hooks/useSortable";
import { readPins, orderPins, savedApps } from "../../apps/directory.js";
import { DirectoryExtras, useDirectoryExtras } from "../../apps/DirectoryExtras";
import { useChange } from "../../../shared/core/forms";
import { revealContent } from "../../../shared/hooks/disclosureMotion";
import { remember, stored } from "../../../shared/core/storage";
import { api } from "../../../shared/lib/api.js";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import { FilterRail } from "../../apps/records/FilterRail";
import { DraftLinks } from "../../apps/records/DraftRecovery";
import "./dock-tools.css";

export function useDockTools(owner: string, target: string | null) {
  const key = "dock:apps:" + owner;
  const navigate = useNavigate();
  const selected = apps.find((a) => a.id === target);
  const [pins, setPins] = useState(() =>
    readPins(apps, (stored(key) || "").split(",")) as Tool[],
  );
  const [small, setSmall] = useState(() => matchMedia("(max-width: 900px)").matches);
  const [drawer, openDrawer] = useState(false);
  const [closed, close] = useState(() => stored(key + ":closed") === "true");
  const [width, resize] = useState(() => Math.min(45, Math.max(14, Number(stored(key + ":width")) || 27)));
  const open = small ? drawer : !closed;
  const panelButton = useRef<HTMLButtonElement>(null);
  useChange([open], () => {
    const dock = panelButton.current?.closest(".startpage-content");
    revealContent(dock?.querySelector<HTMLElement>(open ? ".tool-aside" : ".startpage-main") ?? null, open ? 1 : -1);
  });
  function toggle() {
    if (small) openDrawer(!drawer);
    else {
      close(!closed);
      remember(key + ":closed", String(!closed));
    }
    requestAnimationFrame(() => panelButton.current?.focus({ preventScroll: true }));
  }
  useEffect(() => {
    const media = matchMedia("(max-width: 900px)");
    function change() {
      setSmall(media.matches);
      openDrawer(false);
    }
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  useEffect(() => openDrawer(false), [target]);
  useEffect(() => {
    if (!drawer) return;
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        openDrawer(false);
        requestAnimationFrame(() => panelButton.current?.focus({ preventScroll: true }));
      }
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [drawer]);
  const [expanded, expand] = useState(false);
  const [query, search] = useState("");
  const [details, describe] = useState(() => stored(key + ":details") === "true");
  const input = useRef<HTMLInputElement>(null);
  const lastEntry = useRef<string | null>(null);
  const [filter, setFilter] = useState("all");
  const summary = useQuery<Record<string, { count: number; updated: number }>>({
    queryKey: ["reading", owner, "personal", "apps"],
    enabled: !!target && !selected,
    queryFn: ({ signal }) => api("workspace", { signal }),
  });
  const index = summary.data ?? {};
  const recent = savedApps(apps, index) as Tool[];
  function choose(group: string) {
    openDrawer(false);
    lastEntry.current=null;
    if (target!=="all") search("");
    setFilter(group);
    if (target !== "all") navigate("?app=all");
  }
  function savePins(next: Tool[]) {
    remember(key, next.map((t) => t.id).join(","));
    setPins(next);
  }
  function pin(a: Tool) {
    savePins(pins.includes(a) ? pins.filter(t=>a!==t) : [...pins,a]);
  }
  useEffect(() => {
    if (!target) return;
    document.title = tr(selected?.name || "앱") + " · CatppuccinDock";
    return () => {
      document.title = "CatppuccinDock";
    };
  }, [selected, target]);
  return {
    selected,
    pins,
    small,
    open,
    panelButton,
    toggle,
    width,
    resize,
    storeWidth(value: number) {
      remember(key + ":width", String(value));
    },
    expanded,
    expand,
    filter,
    choose,
    launch:(id:string)=>navigate("?app="+encodeURIComponent(id)),
    query,
    search,
    pin,
    index,
    recent,
    error: summary.error,
    loading: summary.isFetching,
    retry: summary.refetch,
    input, details, lastEntry,
    returnToDirectory:()=>navigate("?app=all"),
    toggleDetails() {
      describe(!details);
      remember(key + ":details", String(!details));
    },
    reorder(ids: string[]) { savePins(orderPins(pins, ids)); },
  };
}
type Dock = ReturnType<typeof useDockTools>;
function Pin({ dock, tool }: { dock: Dock; tool: Tool }) {
  const on = dock.pins.includes(tool);
  return (
    <button
      className="tool-pin"
      aria-label={tr(tool.name) + " "+tr("고정")}
      aria-pressed={on}
      title={tr(on ? "상단 고정 해제" : "상단에 고정")}
      onClick={event=>{
        const list=event.currentTarget.closest(".tool-directory");
        if(list && dock.filter==="pinned"){
          const buttons=Array.from(list.querySelectorAll<HTMLButtonElement>(".tool-pin"));
          const i=buttons.indexOf(event.currentTarget);
          const next=buttons[i+1]??buttons[i-1];
          requestAnimationFrame(()=>{(next?.isConnected?next:dock.input.current)?.focus();});
        }
        dock.pin(tool);
      }}
    >
      <Star size={14} />
    </button>
  );
}

export function PinnedTools({ dock }: { dock: Dock }) {
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const list=ref.current;
    const current=list?.querySelector<HTMLElement>('[aria-current=page]');
    if(!list || !current)return;
    const reveal=()=>{
      const box=list.getBoundingClientRect(), item=current.getBoundingClientRect();
      if(item.left<box.left)list.scrollLeft+=item.left-box.left-8;
      else if(item.right>box.right)list.scrollLeft+=item.right-box.right+8;
    };
    const observer=new ResizeObserver(reveal);
    observer.observe(list);
    reveal();
    return ()=>observer.disconnect();
  },[dock.selected,dock.pins]);
  if (!dock.pins.length) return null;
  return (
    <div ref={ref} className="dock-pins" role="group" aria-label={tr("고정한 앱")}
      onKeyDown={event=>{
        if(event.altKey || event.ctrlKey || event.metaKey || !(event.target instanceof HTMLAnchorElement))return;
        const links=Array.from(event.currentTarget.querySelectorAll("a"));
        const i=links.indexOf(event.target);
        const next=event.key==="ArrowLeft"?i-1:event.key==="ArrowRight"?i+1:
          event.key==="Home"?0:event.key==="End"?links.length-1:null;
        if(i<0 || next===null)return;
        event.preventDefault();
        links[next]?.focus();
      }}>
      {dock.pins.map((a) => (
        <Link
          to={"?app=" + a.id}
          key={a.id}
          title={tr(a.name)}
          aria-label={tr(a.name)+" "+tr("바로 열기")}
          aria-current={dock.selected === a ? "page" : undefined}
        >
          <a.icon size={15} color={a.color} />
          <span>{tr(a.name)}</span>
        </Link>
      ))}
    </div>
  );
}

function PanelToggle({ dock }: { dock: Dock }) {
  if (!dock.small && dock.expanded && dock.selected) return null;
  const label = tr(dock.open ? "왼쪽 패널 접기" : "왼쪽 패널 펼치기");
  return (
    <button
      className="app-panel-toggle"
      ref={dock.panelButton}
      title={label}
      aria-label={label}
      aria-expanded={dock.open}
      onClick={dock.toggle}
    >
      {dock.open ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
    </button>
  );
}
export function ToolActions({ dock }: { dock: Dock }) {
  const label = tr(dock.expanded ? "기본 너비로 보기" : "독 넓게 보기");
  if (!dock.selected)
    return (
      <div className="tool-find">
        <div className="tool-search">
          <Search size={15} />
          <input ref={dock.input} type="search" value={dock.query}
            onChange={e=>dock.search(e.target.value)}
            onKeyDown={e=>{
              if(e.nativeEvent.isComposing || e.keyCode===229 || e.altKey || e.ctrlKey || e.metaKey)return;
              if(e.key==="Escape" && dock.query){
                e.stopPropagation();e.preventDefault();dock.search("");return;
              }
              if(!["ArrowDown","Enter"].includes(e.key))return;
              const main=e.currentTarget.closest(".startpage-main");
              const first=main?.querySelector<HTMLElement>(".tool-directory [data-app-open]") ??
                main?.querySelector<HTMLElement>(".tool-shortcuts [data-app-open]");
              if(!first)return;
              e.preventDefault();
              if(e.key==="Enter" && dock.query.trim())first.click();
              else first.focus();
            }}
            aria-label={tr("앱 검색")} placeholder={tr("이름·초성 검색")}/>
          {dock.query && <button aria-label={tr("앱 검색어 지우기")} onClick={()=>{
            dock.search("");dock.input.current?.focus();
          }}><X size={15}/></button>}
        </div>
        <button className="tool-describe" aria-pressed={dock.details}
          title={tr("앱 설명 표시")} aria-label={tr("앱 설명 표시")} onClick={dock.toggleDetails}>
          <ListCollapse size={16}/>
        </button>
      </div>
    );
  return (
    <>
      <Pin dock={dock} tool={dock.selected} />
      <button
        className="search-launch tool-expand"
        title={label}
        aria-label={label}
        onClick={() => dock.expand(!dock.expanded)}
      >
        {dock.expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </button>
    </>
  );
}

function ToolLink({ tool: a, active = false }: { tool: Tool; active?: boolean }) {
  return (
    <Link aria-label={tr(a.name)} to={"?app=" + a.id} title={tr(a.description)} aria-current={active ? "page" : undefined}>
      <a.icon size={16} color={a.color} />
      <span>{tr(a.name)}</span>
    </Link>
  );
}
export function ToolAside({ dock }: { dock: Dock }) {
  const { selected, recent, pins, choose, filter } = dock;
  const related = selected ? apps.filter((a) => a.group === selected.group) : [];
  if (!dock.open || (!dock.small && dock.expanded && selected)) return null;
  function adjust(node: HTMLElement, value: number, save = true) {
    const min = Math.max(14, 17200 / node.parentElement!.clientWidth);
    const width = Math.max(min, Math.min(45, value));
    dock.resize(width);
    if (save) dock.storeWidth(width);
  }
  return (
    <>
      {dock.small && <button aria-label={tr("패널 닫기")} className="app-backdrop" onClick={dock.toggle} />}
      <nav className="tool-aside" aria-label={tr("앱 탐색")} onKeyDown={event => {
        if (!dock.small || event.key !== "Tab") return;
        const controls = event.currentTarget.querySelectorAll<HTMLElement>("a[href], button:enabled");
        const first = controls[0], last = controls[controls.length - 1];
        if (event.target === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }}>
        <div className="tool-aside-heading">
          <PanelToggle dock={dock} />
          <button onClick={() => choose("all")} aria-pressed={!selected && filter === "all"}>
            <Grid2X2 size={16} />
            {tr("전체 앱")}
          </button>
        </div>
        <button onClick={() => choose("pinned")} aria-pressed={!selected && filter === "pinned"}>
          <Star size={16} />
          {tr("고정한 앱")} <small>{pins.length}</small>
        </button>
        <button onClick={()=>choose("saved")} aria-pressed={!selected && filter==="saved"}>
          <Database size={16}/>{tr("기록이 있는 앱")}{!selected && <small>{recent.length}</small>}
        </button>
        {selected && (
          <>
            <h2>{tr(groups[selected.group])}</h2>
            {related.map((a) => (
              <ToolLink key={a.id} tool={a} active={selected === a} />
            ))}
          </>
        )}
        {!selected && (
          <div className="tool-sections">
            {groups.map((name, i) => (
              <button key={name} aria-pressed={filter === String(i)} onClick={() => choose(String(i))}>
                <i style={{ background: "var(--" + tones[i] + ")" }} />
                {tr(name)}
              </button>
            ))}
          </div>
        )}
        {!selected && !!recent.length && (
          <>
            <h2>{tr("최근 저장")}</h2>
            {recent.slice(0,4).map((a) => (
              <ToolLink key={a.id} tool={a} />
            ))}
          </>
        )}
      </nav>
      {!dock.small && (
        <div
          role="separator"
          aria-label={tr("왼쪽 패널 너비")}
          aria-orientation="vertical"
          tabIndex={0}
          className="app-divider"
          title={tr("드래그 또는 방향키로 너비 변경 · 두 번 눌러 초기화")}
          aria-valuemin={14}
          aria-valuemax={45}
          aria-valuenow={Math.round(dock.width)}
          onPointerDown={(e) => {
            if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const box = e.currentTarget.parentElement!.getBoundingClientRect();
            adjust(e.currentTarget, ((e.clientX - box.left) * 100) / box.width, false);
          }}
          onLostPointerCapture={() => dock.storeWidth(dock.width)}
          onDoubleClick={(e) => adjust(e.currentTarget, 27)}
          onKeyDown={(e) => {
            if (e.key === "Home" || e.key === "End") {
              e.preventDefault();
              adjust(e.currentTarget, e.key === "Home" ? 14 : 45);
            } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              adjust(e.currentTarget, dock.width + (e.key === "ArrowLeft" ? -2 : 2));
            }
          }}
        />
      )}
    </>
  );
}

function AppList({dock,items,name,tone,reorder=false}:{
  dock:Dock; items:Tool[]; name:string; tone:string; reorder?:boolean;
}) {
  const list=useRef<HTMLDivElement>(null);
  const [message,say]=useState("");
  const draggable=reorder && items.length>1;
  useSortable(list,{kind:"app-pin",disabled:!draggable},(_,__,ids)=>dock.reorder(ids));
  function move(from:number,to:number){
    if(from===to || to<0 || to>=items.length)return;
    const next=items.map(a=>a.id);
    next.splice(to,0,next.splice(from,1)[0]);
    dock.reorder(next);
    say(tr(items[from].name)+" · "+(to+1)+" / "+items.length);
    requestAnimationFrame(()=>list.current?.querySelector<HTMLButtonElement>(
      '[data-sort-id="'+items[from].id+'"] .reorder-handle')?.focus());
  }
  return <section className="startpage-category" style={{"--group":tone} as CSSProperties}>
    <h2>{tr(name)}</h2>
    {draggable && <p className="pin-order-help">{tr("손잡이를 드래그하거나 ↑ ↓ 키로 상단바 순서를 바꾸세요.")}</p>}
    <div ref={list}>
      {items.map((app,i)=><div key={app.id} data-sort-id={app.id} className="tool-entry">
        {draggable && <button className="reorder-handle" aria-label={tr(app.name)+" "+tr("고정 순서 변경")}
          title={tr("고정 순서 변경")} aria-keyshortcuts="ArrowUp ArrowDown Home End"
          onKeyDown={e=>{
            const to=e.key==="Home"?0:e.key==="End"?items.length-1:e.key==="ArrowUp"?i-1:e.key==="ArrowDown"?i+1:null;
            if(to==null)return;
            e.preventDefault(); e.stopPropagation(); move(i,to);
          }}><GripVertical size={15}/></button>}
        <Link data-app-open={app.id} aria-label={tr(app.name)} aria-description={tr(app.description)} title={tr(app.description)}
          to={"?app="+app.id} onClick={event=>{
            if(!event.metaKey && !event.ctrlKey && !event.shiftKey)dock.lastEntry.current=app.id;
          }}>
          <app.icon size={16} color={app.color}/>
          <span>{tr(app.name)}{dock.details&&<small>{tr(app.description)}</small>}</span>
        </Link>
        {dock.index[app.id]?.count>0 && <small title={tr("저장한 항목")}>{dock.index[app.id].count}</small>}
        <Pin dock={dock} tool={app}/>
      </div>)}
    </div>
    {draggable && <span className="tool-live" role="status">{message}</span>}
  </section>;
}

export function ToolDirectory({dock}:{dock:Dock}) {
  const {query,filter,pins,choose,recent}=dock;
  const directory=useRef<HTMLDivElement>(null);
  const matches=textMatcher(query);
  const results=(filter==="pinned"?pins:filter==="saved"?recent:apps).filter(app=>
    (["all","pinned","saved"].includes(filter) || app.group===Number(filter)) &&
    matches([app.name,app.description,app.id,groups[app.group],tr(app.name),tr(app.description),tr(groups[app.group])].join(" ")));
  const extras=useDirectoryExtras(matches);
  const links=filter==="all"?extras:[];
  const count=results.length+links.length;
  const single=filter==="pinned" || filter==="saved";
  const waiting=filter==="saved" && (dock.loading || dock.error);
  const {lastEntry}=dock;
  useEffect(()=>{
    const id=lastEntry.current;
    if(!id)return;
    const entry=directory.current?.querySelector<HTMLElement>('[data-app-open="'+id+'"]');
    if(!entry && dock.loading)return;
    lastEntry.current=null;
    if(entry){
      entry.focus({preventScroll:true});
      entry.scrollIntoView({block:"nearest",inline:"nearest"});
    }
  },[lastEntry,dock.loading]);
  function reset(){
    if(filter==="all")dock.search("");
    else choose("all");
    dock.input.current?.focus();
  }
  return <>
    <FilterRail className="app-filters" active={filter} name={tr("앱 분류")}>
      {["전체","고정","기록이 있는 앱",...groups].map((name,i)=>{
        const value=["all","pinned","saved"][i]??String(i-3);
        return <button key={value} onClick={()=>choose(value)} aria-pressed={filter===value}>{tr(name)}</button>;
      })}
    </FilterRail>
    {!query && filter==="all" && <DraftLinks/>}
    {dock.error && <div className="tool-index-error" role="alert">
      <span>{tr("저장한 항목 수를 불러오지 못했습니다. 앱은 계속 열 수 있습니다.")}</span>
      <button type="button" disabled={dock.loading} onClick={()=>void dock.retry()}>
        <RefreshCw size={14}/>{tr("다시 시도")}
      </button>
    </div>}
    {query.trim() && count>0 && <div className="tool-match-count" role="status">
      <span>{tr("검색 결과")} · {itemCount(count)}</span>
      {filter!=="all" && <button onClick={reset}>{tr("전체에서 찾기")}</button>}
    </div>}
    {!count && !waiting && <div className="tool-empty" role="status">
      {!query && filter==="pinned"?<Star size={22}/>:!query && filter==="saved"?<Database size={22}/>:<SearchX size={22}/>}
      <p>{tr(!query && filter==="pinned"?"앱 옆 별을 눌러 상단에 고정하세요.":!query && filter==="saved"?
        "앱에 기록을 저장하면 최근에 수정한 순서로 여기에 표시됩니다.":"일치하는 앱이 없어요.")}</p>
      <button type="button" onClick={reset}>{tr(filter==="all"?"앱 검색어 지우기":query?"전체에서 찾기":"전체 앱 보기")}</button>
    </div>}
    {filter==="saved" && dock.loading && !count && <p role="status">{tr("불러오는 중…")}</p>}
    <DirectoryExtras actions={links}/>
    <div className="tool-directory" ref={directory} data-details={dock.details} data-list={filter!=="all"}
      onKeyDown={e=>{
        if(e.altKey||e.ctrlKey||e.metaKey||!(e.target instanceof HTMLAnchorElement))return;
        const anchors=Array.from(e.currentTarget.querySelectorAll<HTMLAnchorElement>("[data-app-open]"));
        const at=anchors.indexOf(e.target);
        const next=e.key==="ArrowUp"?at-1:e.key==="ArrowDown"?at+1:e.key==="Home"?0:e.key==="End"?anchors.length-1:null;
        if(next==null||at<0)return;
        e.preventDefault();
        if(next<0)dock.input.current?.focus();else anchors[next]?.focus();
      }}>
      {single ? !!results.length && <AppList key={filter} dock={dock} items={results} reorder={filter==="pinned"}
        name={filter==="pinned"?"고정한 앱":"최근 저장"} tone="var(--tab-flavour)"/> :
        groups.map((name,i)=>{
          const items=results.filter(a=>a.group===i);
          return !!items.length && <AppList key={name} dock={dock} items={items} name={name} tone={items[0].color}/>;
        })}
    </div>
  </>;
}
export function ToolTitle({ dock }: { dock: Dock }) {
  return (
    <div className="tool-title">
      {!dock.open && <PanelToggle dock={dock} />}
      {dock.selected ? (
        <>
          <button onClick={dock.returnToDirectory} aria-label={tr("전체 앱으로 돌아가기")}>
            <Grid2X2 size={15} />
            {tr("앱")}
            <ChevronRight size={13} />
          </button>
          <h1 aria-live="polite">{tr(dock.selected.name)}</h1>
        </>
      ) : (
        <div>
          <span className="startpage-eyebrow">CatppuccinDock</span>
          <h1 aria-live="polite">{tr("앱")}</h1>
        </div>
      )}
    </div>
  );
}
