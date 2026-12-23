import {inform} from "../../../shared/core/confirm";
import {SummaryCard} from "../companion/Rail";
import {FaceControls, FitButton, TileBack, alertFor, AlertInfo, dragTarget} from "../../widgets/layout/Tiles";
import {useCompanion,hidden,visuals} from "../companion/context";
import {useReaction} from "../editor/Surface"
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import {roomOptions,prioritize,readingOrder,layers} from "../../widgets/templates/placements"
import {TrySpace} from "../../widgets/templates/Placements"
import {newKey} from "../../studio/core"
import {Source,linkedItem,historical,Past} from "../../bookmarks/tools/History"
import {ArrowLeft, Plus} from "lucide-react"
import {api} from "../../../shared/lib/api"
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {useVisible,useArrangement,GridTools,Title} from "../../widgets/designer/Grid"
import {Guest,LiveChart,findServer} from "../../widgets/designer/Chart"
import GridLayout, { getCompactor,verticalCompactor, noCompactor } from "react-grid-layout";
import {
  ChevronLeft,
  ChevronRight,
  Lock,
  LockOpen,
  Grid2x2Plus,
  Settings2,
  PanelBottom,
  PanelTopClose,
  PanelTopOpen,
  Columns2,
  StretchHorizontal,
  GripVertical,
  Maximize2,
  Minimize2,
  X,
} from "lucide-react";
import { revealContent, toggleSection } from "../../../shared/hooks/disclosureMotion";
import { useChange } from "../../../shared/core/forms";
import { stored,remember } from "../../../shared/core/storage";
import { widgetDescriptions } from "../../apps/widgetCatalog";
import { apps } from "../../apps/catalog";
import { Editor } from "../../widgets/Editor";
import {CardGuard} from "../navigation/Startup"
import { NoteChecklist } from "../../widgets/NoteChecklist";
import { Boundary, Reading } from "../../widgets/Dashboard";
import { resolve, widgetIcon } from "../../widgets/registry";
import {Dynamic,Pop,endpoints} from "../center/Surface"
import {period} from "../../integrations/builder/deck"
import { useCenter } from "../center/useHub";
import { widgetPages } from "../center/rules";
import {NoteGrip,HistoryBar} from "../center/DockLive"
import { useStackLayout, StackNav } from "../../bookmarks/folders/Stacks";
import { PlacementPicker, serviceChoices } from "./PlacementPicker";
import "./home-layout.css";

const Workspace = lazy(() => import("../../apps/Workspace"));
const gap = 8;
const layeredCompactor=getCompactor(null,true)
import {ask} from "../../../shared/core/confirm";
import {Viewport,Status} from "../../widgets/layout/Viewport";
const rowHeight = 40;
// Five 40px rows plus four 8px gaps leave 200px after the title and borders.
// Narrow placements reserve one more row for the transport below the video.
const musicHeight = width => width >= 377 ? 5 : 6;
const arrange = (a, b) => a.y - b.y || a.x - b.x;
const Detail=lazy(()=>import("../tools/Inspector").then(m=>({default:m.Detail})))
const TrendPanel=lazy(()=>import("../../studio/systems/Boards").then(m=>({default:m.TrendPanel})));
function Mode({entry,full,children}){
 return full?<Detail entry={entry}>{children}</Detail>:children
}
function restore(key) {
  try {
    const rows = JSON.parse(stored(key));
    if (
      Array.isArray(rows) &&
      rows.length > 0 &&
      new Set(rows.map((t) => t.i)).size === rows.length &&
      rows.every(
        ({ i, x, y, w, h }) =>
          typeof i === "string" &&
          [x, y, w, h].every(Number.isInteger) &&
          x >= 0 &&
          y >= 0 &&
          y < 5000 &&
          w >= 3 &&
          x + w <= 12 &&
          h >= 3 &&
          h <= 16,
      )
    ) {
      // Legacy layouts used a draggable bookmark pane. Keep only the widget identities and order.
      if (rows.some((t) => t.i === "bookmarks")) {
        const old = rows.filter((t) => t.i !== "bookmarks").sort(arrange);
        return old.map((t, n) => ({
          i: t.i,
          x: (n % 2) * 6,
          y: Math.floor(n / 2) * 3,
          w: old.length === 1 ? 12 : 6,
          h: 3,
        }));
      }
      return rows;
    }
  } catch {
    /* Invalid local preferences should never block the dock. */
  }
  return [];
}

export function PinnedWidget(props){
 return <CardGuard owner={props.owner} item={props.entry.item} remote={!resolve(props.entry.item.widget_type,props.entry.spec)?.local}><ActivePinned {...props}/></CardGuard>
}
function ActivePinned({ entry, owner, zone, full, rich = false, editing, open, setOpen, noteBoard, expandNote }) {
  const { item:original, spec, name: title } = entry;
  const ctx=useCenter()
  const linkedWindow=ctx?.plus?.prefs.show_time&&(original.widget_type.startsWith("prometheus.")||original.widget_type==="custom.canvas")
  const item=period(ctx,linkedWindow?{...original,config:{...original.config,window:ctx.plus.range,_range:ctx.plus.range}}:original)
  const dynamic=ctx?.extra.dynamic?.[item.id]
  if(dynamic&&!editing&&item.enabled)return <Dynamic rule={dynamic} full={full}/>
  const renderer = resolve(item.widget_type, spec);
  if (!item.enabled || !renderer || renderer.schemaVersion !== item.schema_version)
    return <p>사용 중지된 위젯입니다.</p>;
  if (
    (spec.connections && !Object.hasOwn(spec.connections, item.integration_id)) ||
    (spec.sources && !Object.hasOwn(spec.sources, item.source_id))
  )
    return <p>위젯에서 연결을 확인하세요.</p>;
  if (renderer.local) return <div className="widget-body">{noteBoard && !editing && item.widget_type==="personal.note"
    ? <NoteChecklist item={item} board={noteBoard} expand={!full ? expandNote : undefined}/>
    : renderer.render(zone, item)}</div>;
  const subtitle = [
    renderer.designer ? "커스텀 위젯" : spec.module_name,
    spec.connections?.[item.integration_id] || spec.sources?.[item.source_id],
  ]
    .filter(Boolean)
    .join(" · ");
  const compact = spec.module !== "personal" && !full && (renderer.summary || renderer.compact);
  return (
    <>
      {compact && !renderer.designer && <span className="pin-origin">{subtitle}</span>}
      <Reading
        owner={owner}
        renderer={renderer}
        card={{ item, title, renderer, editing, open, setOpen, subtitle, rich, inline: !compact }}
      />
    </>
  );
}

export default function HomeLayout({
  actions,
  requestedApp,
  requestApp,
  owner,
  board,
  personal,
  editing:editRequested,
  tools,
  portal,
  schedule,
  monitoring,
}) {
  const companion = useCompanion();
  const editing=editRequested&&!companion.trial;
  const { query, update } = board.bookmarks;
  // Mount a newly placed app before the round trip so a playing track can move with it.
  const adding =
    update.isPending &&
    !update.variables.create &&
    update.variables.tiles.length > (query.data?.tiles.length ?? 0);
  const storedLayout = adding ? update.variables.tiles : (companion.mode?.layout ?? query.data?.tiles ?? []);
  const busy = !query.data || query.isFetching || update.isPending;
  const [notice,announce]=useState("")
  const activeKey=useRef("")
  const [proposal,suggest]=useState(null)
  const [menu,context]=useState(null)
  useEffect(()=>{
    if(!menu)return
    const close=(e)=>{if(e.key==="Escape"||e.type==="pointerdown"&&!e.target.closest(".tile-menu"))context(null)}
    document.addEventListener("pointerdown",close,true)
    document.addEventListener("keydown",close)
    return ()=>{document.removeEventListener("pointerdown",close,true);document.removeEventListener("keydown",close)}
  },[menu])
  const [pickerOptions, setPickerOptions] = useState({});
  const [editor, setEditor] = useState(null);
  const [open, setOpen] = useState(null);
  const migrated = useRef(false);
  const services = serviceChoices(board.catalog.data);
  const foldKey="dock:fold-widgets:"+owner;
  const [folded, setFolded] = useState(()=>stored(foldKey)==="1");
  function fold(next){setFolded(next);remember(foldKey,next?"1":"0");}
  const [picking, pick] = useState(false);
  const [focused, focus] = useState("");
  const [size, measure] = useState({ width: 0 });
  const panel = useRef(null);
  const scrollTo = useRef(null);
  const choices = personal
    ? apps
        .map((app) => ({ ...app, summary: app.description, description: widgetDescriptions[app.id] }))
        .sort((a, b) => Number(b.id === "music") - Number(a.id === "music"))
    : [];
  for (const item of board.dashboard.data?.widgets || []) {
    const spec = board.catalog.data?.[item.widget_type];
    if (!spec || !item.id) continue;
    const linked =
      item.widget_type === "personal.app" ? apps.find((a) => a.id === item.config.target_app) : null;
    choices.push({
      id: "widget-" + item.id,
      item,
      spec,
      name: (item.title || linked?.name || spec.name) + (linked ? " 요약" : ""),
      description: "내 위젯 · " + (resolve(item.widget_type, spec)?.designer ? "커스텀" : spec.name),
      icon: linked?.icon || widgetIcon(item.widget_type, spec),
      color: "var(--accent)",
    });
  }
  const available = new Map(choices.map((t) => [t.id, t]));
  const { layout, stacks, device } = useStackLayout(storedLayout, available, editing);
  const visibleTiles = useVisible(layout,available,editing);
  const narrow = size.width < 560;
  const hub = useCenter();
  const [empty,onEmpty]=useState({});
  const compact=companion.data?.compact_empty!==false;
  const [backId,flip] = useState("");
  const all=editing ? visibleTiles : visibleTiles.filter(t=>companion.tile(t.i).home!==false&&companion.allowed(t.i)&&hub.deck.tile(t.i,available.get(t.i)?.item)).map(t=>({...t,...hub.deck.current?.positions?.find(p=>p.i===t.i)}))
  const pin=hub.plus.pin
  if(pin&&!editing&&available.has(pin.id)&&!all.some(t=>t.i===pin.id))all.unshift({i:pin.id,x:0,y:0,h:3,w:12})
  const [fit,resizeFit]=useState(false);
  const fitKey=JSON.stringify([all.map(t=>[t.i,t.x,t.y,t.w,t.h,companion.tile(t.i).level]),size.width,editing,hub.music?.active,companion.data?.reserve]);
  const [measured,markSize]=useState("");
  useLayoutEffect(()=>{
    if(!companion.data?.auto_fit||editing||!all.length)return;
    const main=panel.current?.closest(".startpage"),node=panel.current;
    if(!main||!node)return;
    let frame;
    const check=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const grid=node.querySelector(".react-grid-layout");
        if(!grid||node.dataset.expanded==="true"||node.inert)return;
        const full=grid.offsetHeight+(companion.data.reserve||120)>window.innerHeight-152||main.scrollHeight>main.clientHeight+3||main.querySelector(".startpage-stage")?.offsetHeight+main.querySelector(".startpage-statusbar")?.offsetHeight+22>window.innerHeight;
        if(node.dataset.fixed!=="true"&&grid.offsetHeight>0){markSize(fitKey);resizeFit(full)}
      });
    };
    const observer=new ResizeObserver(check);
    observer.observe(node);observer.observe(main);
    const reset=()=>markSize("");
    window.addEventListener("resize",reset);check();
    return ()=>{cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener("resize",reset)};
  },[fitKey,companion.data?.auto_fit,measured,editing]);
  const fixed = ((companion.data?.auto_fit&&fit&&measured===fitKey)||!!hub.settings.fixed||!!pin||all.some(t=>t.priority)) && !editing;
  const priorityRows=prioritize(all,narrow)
  // Fixed pages must all have the same height, even when music is on another page.
  const musicRows = priorityRows.find(t => t.i === "music")?.h;
  const pageRows = musicRows >= 5 ? Math.min(musicRows, 6) : 3;
  const anchor=fixed&&priorityRows.find(t=>t.priority==="keep")
  const pages = anchor&&all.length>1 ? priorityRows.filter(t=>t!==anchor).map(t=>[anchor,t]) : widgetPages(priorityRows,narrow);
  const pageKey="dock:widget-page:"+owner;
  const [selected, setPage] = useState(()=>stored(pageKey)||"");
  function select(id){setPage(id);remember(pageKey,id);}
  const page = Math.max(
    0,
    pages.findIndex((group) => group.some((t) => t.i === selected)),
  );
  const layered=all.some(t=>t.layer)&&!fixed
  const overlap=layered&&!narrow
  const active = fixed ? (pages[page] ?? []) : layered&&narrow?[...all].sort(readingOrder):all;
  const reaction=useReaction(hub,active,available,editing||folded||!!hub.panel)
  const groupControls=useArrangement(active,store,editing,[device,query.data?.revision,query.data?.base_revision].join(":"))
  function configure(id){
    hub.plus.setConfigure(id)
    hub.forge.setJump({panel:"배치",section:"카드 표시와 동작"})
    hub.setPanel("배치")
  }
  useChange([pin?.id],()=>{if(pin){fold(false);select(pin.id)}})
  useChange([hub.activeTab],()=>focus(""))
  useChange([fixed, selected], () => {
    focus("");
    setOpen(null);
  });
  useChange([page], () => {
    if (fixed) {
      setOpen(null);
      focus("");
      revealContent(panel.current);
    }
  });
  const change = (n) => {
    focus("");
    setOpen(null);
    select((anchor?pages[n].at(-1):pages[n][0]).i);
  };
  const ready = !!board.dashboard.data && !!board.catalog.data && !busy;
  useLayoutEffect(()=>{
    const id=board.placedTile;
    if(!id || !ready || !size.width || !layout.some(tile=>tile.i===id))return;
    select(id);
    scrollTo.current=id;
    fold(false);
    board.setPlacedTile("");
  },[board.placedTile,ready,layout,size.width]);
  // Import the first browser's old placements once, before handling a direct pin from an app.
  // A server grid cleared by the user still has a revision.
  useLayoutEffect(() => {
    if (!ready) return;
    if (!device && !query.data.revision && !migrated.current) {
      migrated.current = true;
      const legacy = restore("dock:home-grid:" + owner).filter((t) => available.has(t.i));
      if (legacy.length) return store(legacy);
    }
    if (!requestedApp || !size.width || update.isError) return;
    if (available.has(requestedApp.id)) {
      scrollTo.current = requestedApp.id;
      add(requestedApp.id, undefined, undefined, requestedApp.footer);
    }
    requestApp(null);
  }, [ready, owner, query.data?.revision, requestedApp, size.width, update.isError]);
  useLayoutEffect(() => {
    const node = panel.current;
    const observer = new ResizeObserver(([{ contentRect: r }]) =>
      measure((previous) => (previous.width === r.width ? previous : { width: r.width })),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!scrollTo.current || !size.width) return;
    const el = panel.current.querySelector('[data-tile="' + CSS.escape(scrollTo.current) + '"]');
    if (el) {
      el.scrollIntoView({ block: "nearest" });
      scrollTo.current = null;
    }
  }, [layout, size, focused, selected, folded]);
  useEffect(() => {
    if (editing) {
      fold(false);
      setOpen(null);
      focus("");
      return;
    }
    if (!focused) return;
    const escape = (e) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) focus("");
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [focused, editing]);
  function store(rows, create) {
    if (busy) return;
    // react-grid-layout strips custom fields when compacting and moving tiles.
    const pinned = new Set(rows.filter((t) => t.footer).map((t) => t.i));
    const locked = new Set(rows.filter((t) => t.locked).map((t) => t.i));
    const tags = new Map(layout.map(t=>[t.i,t]))
    for(const t of rows){
      const old=tags.get(t.i)
      tags.set(t.i,{layer:t.layer??old?.layer,reading:t.reading??old?.reading,priority:t.priority??old?.priority,deck:t.deck??old?.deck})
    }
    const free=rows.some(t=>tags.get(t.i)?.layer)
    if(free)for(const tag of layers(rows.map(t=>({...t,...tags.get(t.i)}))))tags.set(tag.i,tag)
    const next = (free?layeredCompactor:hub.extra.freeGrid&&!layered?noCompactor:verticalCompactor)
      .compact(
        rows.map((t) => ({ ...t, static: locked.has(t.i) })),
        12,
      )
      .map(({ i, w, h, x, y }) => ({
        side: layout.find(t=>t.i===i)?.side ?? (layout.some(t=>t.i===i)?undefined:false),
        i,
        w,
        h,
        x,
        y,
        ...(free?{layer:tags.get(i).layer,reading:tags.get(i).reading}:{}),
        ...(tags.get(i)?.priority?{priority:tags.get(i).priority}:{}),
        ...(tags.get(i)?.deck?{deck:tags.get(i).deck}:{}),
        ...(pinned.has(i) ? { footer: true } : {}),
        ...(locked.has(i) ? { locked: true } : {}),
      }));
    // A late dashboard response must not drop placements while the user edits an app.
    for (const t of layout) {
      if (
        !available.has(t.i) &&
        !next.some((r) => r.i === t.i) &&
        (!board.dashboard.data ||
          !t.i.startsWith("widget-") ||
          board.dashboard.data.widgets.some((w) => "widget-" + w.id === t.i))
      )
        next.push(t);
    }
    const newIndex = next.findIndex((t) => t.i === "new-widget");
    update.mutate(
      { revision: query.data.revision, tiles: next, create },
      {
        onSuccess: ({ tiles }) => {
          const tile=tiles.find(t=>t.i===activeKey.current)
          if(tile){
            const taken=tiles.filter(t=>t.y<tile.y+tile.h&&t.y+t.h>tile.y)
            const free=12-new Set(taken.flatMap(t=>Array.from({length:t.w},(_,i)=>t.x+i))).size
            announce((available.get(tile.i)?.name||"카드")+" · "+(tile.y+1)+"행 "+(tile.x+1)+"열 · 너비 "+tile.w+" 높이 "+tile.h+" · 같은 구간에 빈 열 "+free+"개")
          }
          activeKey.current=""
          if (create) {
            scrollTo.current = tiles[newIndex].i;
            select(tiles[newIndex].i);
            setEditor(null);
          }
        },
      },
    );
  }
  function choose(entry, point, options) {
    const { footer } = options;
    pick(false);
    if (entry.picker) {
      setPickerOptions(options);
      setEditor({ ...entry.picker, bookmark: true, point, footer });
      return;
    }
    add(entry.id, point, undefined, footer);
  }
  function add(i, point, create, footer = false, skip=false) {
    const place = (rows) =>
      store(
        rows.map((t) => (t.i === i ? { ...t, footer } : t)),
        create,
      );
    if (layout.some((t) => t.i === i)) return;
    if(editing&&!skip&&!point&&active.length&&(narrow||active.length>=2&&Math.max(...active.map(t=>t.y+t.h))>=(hub.settings.fixed?3:6))){
      suggest({i,footer,create,revision:query.data.revision,options:roomOptions(active,{i,footer},newKey())})
      return
    }
    if (!create) {
      scrollTo.current = i;
      select(i);
    }
    const half = !narrow && (point || (editing ? active : layout).length);
    const h = i === "music" ? musicHeight(half ? (size.width - gap) / 2 : size.width) : 3;
    const w = point && !narrow ? 6 : 12;
    let rows = editing?active:layout;
    if (!rows.length) {
      place([{ i, x: point?.left || 0, y: 0, w, h }]);
      return;
    }
    // Make room for a second mini widget alongside the first one.
    if (rows.length === 1 && rows[0].w === 12 && !rows[0].locked) {
      const right = point?.left !== 0;
      place([
        { ...rows[0], w: 6, x: right ? 0 : 6 },
        { i, w: 6, h, x: right ? 6 : 0, y: 0 },
      ]);
      return;
    }
    const bottom = Math.max(...rows.map((t) => t.y + t.h));
    let pos = point ? { x: point.left, y: point.top } : { x: 0, y: bottom };
    if (!point) {
      find: for (let y = 0; y <= bottom; y++)
        for (const x of [0, 6]) {
          if (rows.every((t) => x + 6 <= t.x || x >= t.x + t.w || y + h <= t.y || y >= t.y + t.h)) {
            pos = { x, y };
            break find;
          }
        }
    }
    if (
      rows.some(
        (t) => t.locked && t.x < pos.x + 6 && t.x + t.w > pos.x && t.y < pos.y + h && t.y + t.h > pos.y,
      )
    )
      pos = { x: 0, y: bottom };
    const rest = rows.map((t) =>
      point && t.x < pos.x + 6 && t.x + t.w > pos.x && t.y < pos.y + h && t.y + t.h > pos.y
        ? { ...t, y: pos.y + h }
        : t,
    );
    place([{ i, ...pos, w: 6, h }, ...rest]);
  }
  function order(ids) {
    if(layered&&narrow){
      if(ids.length===active.length&&!active.some((v,i)=>v.locked&&v.i!==ids[i]))
        store(active.map(v=>({...v,reading:ids.indexOf(v.i)+1})))
      return
    }
    const sorted = active.slice().sort(arrange);
    if (sorted.some((t, i) => t.locked && t.i !== ids[i])) return;
    store(
      active
        .slice()
        .sort(arrange)
        .map((t,n)=>{const item=active.find(v=>v.i===ids[n]);return {...item,x:t.x,y:t.y,w:t.w,h:t.h}}),
    );
  }
  function nudge(e, slot) {
    if (slot.locked || !e.key.startsWith("Arrow")) return;
    e.preventDefault();
    e.stopPropagation();
    if(busy){announce("배치를 저장하고 있습니다.");return}
    activeKey.current=slot.i
    const direction=["ArrowLeft","ArrowUp"].includes(e.key)?-1:1
    const horizontal=["ArrowLeft","ArrowRight"].includes(e.key)
    if(e.shiftKey||e.altKey){
      const t={...slot}
      if(e.shiftKey){
        if(horizontal)t.w=Math.max(5,Math.min(12,t.w+direction))
        else t.h=Math.max(grid.find(r=>r.i===slot.i)?.minH||3,Math.min(16,t.h+direction))
        t.x=Math.min(t.x,12-t.w)
      }else if(horizontal)t.x=Math.max(0,Math.min(12-t.w,t.x+direction))
      else t.y=Math.max(0,t.y+direction)
      if(active.some(r=>r.locked&&r.x<t.x+t.w&&t.x<r.x+r.w&&r.y<t.y+t.h&&t.y<r.y+r.h)){
        activeKey.current="";announce("고정된 카드와 겹칩니다.");return
      }
      store(active.map(r=>r.i===t.i?t:r))
      return
    }
    const ids = active
      .slice()
      .sort(layered&&narrow?readingOrder:arrange)
      .map((t) => t.i);
    const index = ids.indexOf(slot.i);
    const next = index + (["ArrowLeft", "ArrowUp"].includes(e.key) ? -1 : 1);
    if (ids[next]) {
      [ids[index], ids[next]] = [ids[next], ids[index]];
      order(ids);
    } else if (!narrow && slot.w < 12)
      store(active.map((t) => (t === slot ? { ...t, x: e.key === "ArrowRight" ? 12 - t.w : 0 } : t)));
  }
  const grid = (groupControls.preview&&groupControls.draft&&!groupControls.lost?groupControls.draft.rows:active)
    .slice()
    .sort(anchor?((a,b)=>Number(b.i===anchor.i)-Number(a.i===anchor.i)):layered&&narrow?readingOrder:arrange)
    .map((t, n) => {
      const entry = stacks.get(t.i)?.entry ?? available.get(t.i);
      const w = fixed ? (active.length === 1 ? 12 : 6) : t.w;
      const width = narrow ? size.width : ((size.width + gap) * w) / 12 - gap;
      if (anchor && narrow && active.length > 1) {
        return { i: t.i, x: 0, y: n ? 2 : 0, w: 1, h: n ? 1 : 2, static: true };
      }
      if (fixed)
        return { i: t.i, x: n * 6, y: 0, w: narrow ? 1 : w, h: pageRows, static: true };
      // In one column the y value is only a sort key. Leave compact tiles
      // movable by the vertical compactor so they don't retain the spacer rows.
      if(!editing&&compact&&empty[t.i]&&entry?.id!=="music")return {...t,static:!narrow,h:2,...(narrow?{x:0,y:n*16,w:1}:{})};
      const level=companion.tile(t.i).level;
      const small=!editing&&!(entry?.id==="music"&&hub.music?.active)&&["icon","summary"].includes(level);
      if(small)return {...t,static:!narrow,h:level==="icon"?1:2,...(narrow?{x:0,y:n*16,w:1}:{})};
      const item = entry?.item;
      const metrics = item?.config.metrics;
      const height = item && resolve(item.widget_type, entry.spec)?.minRows?.(item, width, rowHeight);
      const minHeight =
        height ??
        (width < 266 && Array.isArray(metrics) && metrics.length > 3 ? 4 : 3);
      return {
        ...t,
        static: !narrow && !!t.locked,
        ...(t.locked ? { isDraggable: false, isResizable: false } : {}),
        ...(narrow ? { x: 0, y: n * 16, w: 1 } : {}),
        h: Math.max(t.h, minHeight, !editing&&level==="full"?8:0),
        minW: narrow ? 1 : 5,
        minH: minHeight,
        maxH: 16,
      };
    });
  function dimensions(_,old,item) {
    if(!item)return;
    const tile=panel.current?.querySelector('[data-tile="'+CSS.escape(item.i)+'"]');
    if(tile)tile.dataset.dimensions=item.w+" × "+item.h;
  }
  function moved(next, changed, resized = false) {
    if(!narrow&&groupControls.stop(changed,resized))return
    groupControls.show(false)
    if (narrow)
      return order(
        next
          .slice()
          .sort(arrange)
          .map((t) => t.i),
      );
    if (!changed || active.find((t) => t.i === changed.i)?.locked) return;
    const prev = active.find((t) => t.i === changed.i);
    const neighbor = active.find(
      (t) => !t.locked && t !== prev && t.y === prev.y && t.w === 6 && prev.w === 6,
    );
    if (!overlap && !resized && groupControls.snap && neighbor && Math.abs(prev.x - changed.x) >= 3 && Math.abs(prev.y - changed.y) < prev.h)
      return store(active.map((t) => (t === prev || t === neighbor ? { ...t, x: t.x ? 0 : 6 } : t)));
    if(!overlap&&groupControls.snap&&!resized){
      const guides=[0,12-changed.w,...active.filter(v=>v.i!==changed.i).flatMap(v=>[v.x,v.x+v.w-changed.w])]
      const x=guides.find(x=>x>=0&&x+changed.w<=12&&Math.abs(changed.x-x)===1)
      if(!guides.includes(changed.x)&&x!=null)next=next.map(t=>t.i===changed.i?{...t,x}:t)
    }
    store(
      next.map((t) => {
        const saved = active.find((a) => a.i === t.i);
        if (saved.locked) return saved;
        return { ...t, footer: saved.footer, h: resized && changed.i === t.i ? t.h : saved.h };
      }),
    );
  }
  const expanded = !editing && active.some((t) => t.i === focused) ? focused : "";
  useChange([expanded], () => revealContent(panel.current, expanded ? 1 : -1));
  function toggle(id,pane="내용") {
    hub.plus.setStartPane({id,pane})
    const main = panel.current.closest(".startpage-main");
    const parent=main.closest(".startpage-panel")
    if(!expanded&&parent)parent.style.setProperty("--before-detail",parent.getBoundingClientRect().height+"px")
    main.scrollTop = 0;
    setOpen(null);focus(expanded === id && pane==="내용" ? "" : id);
    if (expanded) scrollTo.current = id;
  }
  return (
    <>
      {menu&&!editing&&createPortal(<div role="menu" className="tile-menu" style={{left:Math.max(6,Math.min(innerWidth-214,menu.x)),top:Math.max(6,Math.min(innerHeight-275,menu.y))}} onClick={()=>context(null)}>
        <strong>{menu.entry.name}</strong>
        <button role="menuitem" onClick={()=>toggle(menu.id)}>{expanded===menu.id?"축소":"확대"}</button>
        {menu.entry.item&&hub.desk.prefs&&<button role="menuitem" onClick={()=>hub.desk.tray.pin(hub.desk.tray.pinned===menu.entry.item.id?null:menu.entry.item.id)}>{hub.desk.tray.pinned===menu.entry.item.id?"고정 해제":"상세 화면 고정"}</button>}
        {menu.entry.item&&hub.desk.prefs&&<button role="menuitem" onClick={()=>hub.desk.tray.toggle("widgets",menu.entry.item.id)}>{hub.desk.tray.widgets.includes(menu.entry.item.id)?"선택 해제":"하단바에서 선택"}</button>}
        {menu.entry.item?<><button role="menuitem" onClick={()=>{hub.forge.inspectWidget(menu.entry.item.id);hub.setPanel("위젯 상세")}}>위젯 상세</button><button role="menuitem" onClick={()=>board.setIntent({action:"edit",id:menu.entry.item.id})}>위젯 설정</button></>:<button role="menuitem" onClick={()=>hub.openTool(menu.entry.id)}>{tr("앱 열기")}</button>}
        <button role="menuitem" onClick={()=>companion.settings(menu.id,menu.entry.name,findServer(hub,menu.entry.item))}>표시 설정</button>
        <button role="menuitem" onClick={()=>companion.show({tab:"빠른 작업",name:menu.entry.name,id:menu.id})}>빠른 작업</button>
        <button role="menuitem" onClick={()=>configure(menu.entry.id)}>{tr("카드 표시와 동작")}</button>
        <button role="menuitem" onClick={()=>hub.setPanel("배치")}>배치 설정</button>
        <button role="menuitem" onClick={()=>hub.askAI({question:menu.entry.name+" 지표를 분석해 줘",focus:menu.entry.item?.integration_id||menu.entry.item?.config?.blocks?.[0]?.server||"",scopes:["servers","events"]})}>AI 분석</button>
        </div>,document.body)}
      {editing&&tools&&query.data&&grid.length>0&&createPortal(<FitButton {...{panel,grid,layout,available,store,busy,narrow}}/>,tools)}
      {editing&&tools&&query.data&&createPortal(<GridTools key={device} g={groupControls} rows={active} available={available}/>,tools)}
      {editing &&
        tools &&
        (choices.length > 0 || services.length > 0) &&
        createPortal(
          <button
            className="statusbar-widget"
            title="북마크에 앱과 서비스 위젯 추가"
            disabled={!ready}
            aria-label={tr("북마크에 배치")}
            onClick={() => {
              update.reset();
              setPickerOptions({});
              pick(true);
            }}
          >
            <Grid2x2Plus size={15} />
            <span>{tr("북마크에 배치")}</span>
          </button>,
          tools,
        )}
      {!!active.length &&
        actions &&
        !editing &&
        createPortal(
          <button
            className="search-launch widget-fold"
            aria-expanded={!folded}
            title={(folded ? "위젯 펼치기" : "위젯 접기") + " · " + all.length + "개"}
            aria-label={folded ? "북마크 위젯 펼치기" : "북마크 위젯 접기"}
            onClick={() => toggleSection(panel.current, () => fold(!folded))}
          >
            {folded ? <PanelTopOpen size={17} /> : <PanelTopClose size={17} />}
          </button>,
          actions,
        )}
      {editing&&<span className="hz-readout" role="status" aria-live="polite">{notice}</span>}
      {(query.isError || (!editor && update.isError)) && (
        <p className="form-error" role="alert">
          {query.error?.message || update.error?.message}
          <button
            className="secondary-button"
            onClick={() => {
              update.reset();
              query.refetch();
              board.dashboard.refetch();
            }}
          >
            {tr("다시 불러오기")}
          </button>
        </p>
      )}
      {editing&&proposal&&<TrySpace options={proposal.options} close={()=>suggest(null)} name={proposal.create?.title||available.get(proposal.i)?.name||"새 위젯"} available={available} apply={rows=>{
        if(proposal.revision!==query.data.revision){suggest(null);hub.notify?.({error:"배치가 바뀌었습니다. 다시 추가하세요."});return}
        if(busy)return
        suggest(null)
        if(!rows)return add(proposal.i,undefined,proposal.create,proposal.footer,true)
        if(!proposal.create){scrollTo.current=proposal.i;select(proposal.i)}
        store(rows,proposal.create)
      }}/>}
      {editing && editor && board.catalog.data && (
        <Editor
          catalog={board.catalog.data}
          widgets={board.dashboard.data?.widgets || []}
          item={null}
          picker={editor}
          saving={busy}
          error={update.error?.message}
          close={() => {
            update.reset();
            setEditor(null);
          }}
          back={() => {
            update.reset();
            setEditor(null);
            pick(true);
          }}
          save={(item) => {
            const create = { ...item };
            delete create.id;
            add("new-widget", editor.point, create, editor.footer);
          }}
        />
      )}
      {editing && picking && (
        <PlacementPicker
          initial={pickerOptions}
          options={[...services, ...choices]}
          layout={active}
          add={choose}
          panel={panel}
          close={() => pick(false)}
        />
      )}
      <div
        ref={panel}
        className="home-layout"
        data-layered={overlap}
        data-guides={groupControls.guides}
        onDragOver={e=>{if(!editing&&e.dataTransfer.types.includes("application/x-dock-bookmark")){e.preventDefault();e.dataTransfer.dropEffect="copy"}}}
        onDrop={e=>{
          const id=e.dataTransfer.getData("application/x-dock-bookmark")
          if(!editing&&id){e.preventDefault();e.stopPropagation();import("../../widgets/designer/Design").then(m=>hub.perform(()=>m.draftFromBookmark(hub,{id})))}
        }}
        inert={folded}
        data-folded={folded}
        data-custom={!!active.length && !folded}
        data-fixed={fixed}
        data-music={musicRows >= 5}
        data-editing={editing}
        data-expanded={!!expanded}
      >
        {active.length > 0 && size.width > 0 && (
          <GridLayout
            compactor={overlap?layeredCompactor:hub.extra.freeGrid&&!narrow?noCompactor:verticalCompactor}
            width={size.width}
            layout={grid}
            gridConfig={{ cols: narrow ? 1 : 12, rowHeight, margin: [gap, gap], containerPadding: [0, 0] }}
            dragConfig={{ enabled: editing && !busy, handle: ".tile-handle" }}
            resizeConfig={{ enabled: editing && !busy && !narrow }}
            onDragStart={()=>groupControls.show(true)}
            onResizeStart={()=>groupControls.show(true)}
            onDrag={dimensions}
            onResize={dimensions}
            onDragStop={(next, _old, item) => moved(next, item)}
            onResizeStop={(next, _old, item) => moved(next, item, true)}
          >
            {active.map((slot) => {
              const id = slot.i;
              const stack = stacks.get(id);
              const previewing=reaction.slot===id;
              const swapped=editing?id:companion.substitute(id,available);
              const original = previewing?reaction.entry:swapped!==id?available.get(swapped):(stack?.entry ?? available.get(id));
              const entry=!editing&&original.item?{...original,item:linkedItem(hub,original.item,companion.tile(original.id).group)}:original;
              const past=!editing&&hub.desk?.rewind&&historical(entry.item);
              const name = entry.name;
              const full = expanded === id;
              const rule=hub.plus.prefs.tiles?.[entry.id]||{}
              const server=findServer(hub,entry.item)
              const display=companion.tile(id,full?"expanded":"home");
              const inFooter=display.footer??slot.footer;
              const level=!editing&&!full&&!(entry.id==="music"&&hub.music?.active)?display.level:"auto";
              const brief=["icon","summary"].includes(level);
              const back=!editing&&!full&&backId===id;
              const alarm=!editing&&!full&&!back&&alertFor(server,display);
              const selected=hub.plus.selectedVM[rule.group||server?.id]
              const linked=rule.follow&&rule.follow!=="기본"&&selected&&endpoints(hub).find(s=>s.id===selected.server&&s.provider==="proxmox")
              const skin=hub.plus.prefs.skins?.[hub.plus.prefs.links?.[entry.id]]
              const tile = grid.find((t) => t.i === id);
              const width = narrow ? size.width : ((size.width + gap) * tile.w) / 12 - gap;
              const detail = !editing && !fixed && !full && width >= 300 && tile.h >= 5;
              const large = level==="full" || (level!=="normal"&&detail && width >= 450 && tile.h >= 8);
              return (
                <div
                  key={id}
                  className="home-tile"
                  {...dragTarget(entry,hub,editing)}
                  data-tight={width < 260} data-level={level} data-back={back}
                  data-empty-app={!editing && !full && !back && !brief && compact && !!empty[id] && entry.item?.widget_type === "personal.app"}
                  data-alert={!!alarm}
                  data-omit={!editing?display.hide?.join(" "):undefined}
                  data-tile={id} data-wv-preview={previewing?entry.id:undefined}
                  data-only-title={anchor&&narrow&&!full&&tile.h===1?true:undefined}
                  tabIndex={!editing&&entry.item?0:undefined}
                  aria-keyshortcuts={!editing&&entry.item?"Space":undefined}
                  data-peek={!editing&&entry.item?.id||undefined}
                  data-selected-widget={entry.item&&hub.desk.tray.widgets.includes(entry.item.id)||undefined}
                  data-picked={editing&&groupControls.ids.includes(id)}
                  data-density={full||large?"full":detail?"roomy":"compact"}
                  onDragOver={e=>{if(!editing&&entry.item&&e.dataTransfer.types.includes("application/x-dock-widget")){e.preventDefault();e.dataTransfer.dropEffect="link"}}}
                  onDrop={async e=>{
                    const source=e.dataTransfer.getData("application/x-dock-widget")
                    if(editing||!source||!entry.item||!hub.ready)return
                    const a=board.dashboard.data?.widgets.find(w=>w.id===source)
                    const b=entry.item
                    if(!a||a.id===b.id)return
                    e.preventDefault();e.stopPropagation()
                    if(a.widget_type==="hub.view"&&b.widget_type==="hub.view"&&![a,b].some(w=>w.config.source.startsWith("board_"))){
                      const channel=a.config.send||"ch_"+a.id.replaceAll("-","").slice(0,24)
                      if(await ask("첫 위젯의 항목을 선택할 때 ‘"+name+"’의 결과를 필터링할까요? 기존 수신 채널은 교체됩니다."))hub.perform(async()=>{await api("dashboard/layout",{method:"PUT",body:JSON.stringify({revision:board.dashboard.data.revision,widgets:board.dashboard.data.widgets.map(w=>w===a?{...w,config:{...w.config,send:channel}}:w.id===b.id?{...w,config:{...w.config,receive:channel}}:w)})});await board.dashboard.refetch()},"위젯을 연결했습니다.")
                      return
                    }
                    const taken=hub.settings.stacks.flatMap(s=>s.ids)
                    if(taken.includes(a.id)||taken.includes(b.id)){await inform("배치에서 기존 위젯 스택을 먼저 해제하세요.");return}
                    if(await ask("두 위젯을 한 칸의 스택으로 묶을까요?"))hub.save({stacks:[...hub.settings.stacks,{ids:[b.id,a.id],every:0}]})
                  }}
                  data-full={full}
                  data-display={large ? "full" : detail ? "details" : "summary"}
                  data-locked={!!slot.locked}
                  inert={!!expanded && !full}
                  style={{ ...visuals(display),"--canvas-depth":overlap?(tile.layer||1):undefined,"--tile": display.accent?"var(--"+display.accent+")":skin?.color||entry.color,...(skin?{"--accent":skin.color,borderRadius:skin.radius,fontSize:skin.size,borderColor:skin.color}:{}) }}
                >
                  <header title={!editing&&entry.item?"스페이스 키를 누르고 있으면 임시 확대":undefined} inert={editing && busy} onContextMenu={e=>{if(editing||!hub?.ready)return;e.preventDefault();context({x:e.clientX,y:e.clientY,entry,id})}}>
                    {!editing&&!full&&compact&&empty[id]&&!brief&&<button title={name+" 내용 추가"} aria-label={name+" 내용 추가"} onClick={()=>toggle(id)}><Plus size={15}/></button>}
                    {brief&&<button className="cx-tile-icon" title={name+" 열기"} aria-label={name+" 열기"} onClick={()=>toggle(id)}><entry.icon size={18}/></button>}
                    {full&&<button aria-label="독 상세에서 돌아가기" title="돌아가기 (Esc)" onClick={()=>toggle(id)}><ArrowLeft size={16}/></button>}
                    {previewing&&reaction.control}
                    {!editing&&pin?.id===id&&<button title="임시 고정 해제" aria-label="임시 고정 해제" onClick={()=>hub.plus.pinFor("",0)}>◷ {new Date(pin.until).toLocaleTimeString(displayLocale(),{hour:"2-digit",minute:"2-digit"})} ×</button>}
                    {!editing&&entry.item&&<><Status server={server}/><Source item={original.item} override={companion.tile(original.id).group}/></>}
                    {!editing&&<NoteGrip entry={entry}/>}
                    {!editing&&entry.id!=="music"&&<Pop id={entry.item?"widget-"+entry.item.id:id} name={name}/>} 
                    {editing && !slot.locked && (
                      <button
                        className="tile-handle"
                        title="방향키로 순서, Shift+방향키로 크기, Alt+방향키로 위치 변경" aria-description="방향키는 순서, Shift와 방향키는 크기, Alt와 방향키는 위치를 조절합니다."
                        aria-label={name + " 위치 변경"}
                        onKeyDown={(e) => nudge(e, slot)}
                      >
                        <GripVertical size={16} />
                      </button>
                    )}
                    {editing&&!slot.locked?<button type="button" title="여러 카드 선택" aria-label={name+" 함께 이동"} aria-pressed={groupControls.ids.includes(id)} onClick={()=>groupControls.toggle(id)}><entry.icon size={15}/></button>:<entry.icon size={15}/>}
                    {editing&&<button title={tr("카드 표시와 동작")} aria-label={name+" 카드 동작"} onClick={()=>configure(entry.id)}>⋯</button>}
                    {!editing&&hub.ready?<Title entry={entry} rule={rule} full={full} activate={pane=>toggle(id,pane)} config={()=>configure(entry.id)} openMenu={e=>context({x:e.clientX,y:e.clientY,entry,id})}>
 {past?<Past item={entry.item}/>:entry.item?<Boundary><PinnedWidget entry={entry} owner={owner} zone={portal.clock.timezone} editing full /></Boundary>:entry.description}
 </Title>:<strong>{name}</strong>}
                    {!full && <FaceControls {...{entry,id,server,editing,back}} flip={()=>flip(back?"":id)}/>}
                    {stack && <StackNav stack={stack} pause={folded || !!expanded} />}
                    {editing ? (
                      <>
                        <button
                          title={slot.locked ? "배치 잠금 해제" : "위치와 크기 잠금"}
                          aria-label={name + (slot.locked ? " 배치 잠금 해제" : " 배치 잠금")}
                          aria-pressed={!!slot.locked}
                          onClick={() =>
                            store(layout.map((t) => (t.i === id ? { ...t, locked: !t.locked } : t)))
                          }
                        >
                          {slot.locked ? <Lock size={14} /> : <LockOpen size={14} />}
                        </button>
                        {entry.item && resolve(entry.item.widget_type, entry.spec) && (
                          <button
                            title="위젯 설정"
                            aria-label={name + " 설정"}
                            onClick={() => board.setIntent({ action: "edit", id: entry.item.id })}
                          >
                            <Settings2 size={14} />
                          </button>
                        )}
                        <button
                          title={inFooter ? "하단바에서 숨기기" : "하단바에 표시"}
                          aria-label={name + (inFooter ? " 하단바에서 숨기기" : " 하단바에 표시")}
                          aria-pressed={!!inFooter}
                          onClick={() => display.footer!=null?companion.update(id,{footer:!inFooter}):
                            store(layout.map((t) => (t.i === id ? { ...t, footer: !t.footer } : t)))
                          }
                        >
                          <PanelBottom size={14} />
                        </button>
                        {!slot.locked && !narrow && (
                          <button
                            title={slot.w === 12 ? "절반 너비" : "전체 너비"}
                            aria-label={name + (slot.w === 12 ? " 절반 너비" : " 전체 너비")}
                            onClick={() =>
                              store(
                                active.map((t) => (t === slot ? { ...t, x: 0, w: t.w === 12 ? 6 : 12 } : t)),
                              )
                            }
                          >
                            {slot.w === 12 ? <Columns2 size={14} /> : <StretchHorizontal size={14} />}
                          </button>
                        )}
                        <button
                          disabled={!!slot.locked}
                          title={entry.item ? "배치 해제 · 위젯 탭에 유지" : "배치 해제 · 앱 데이터 유지"}
                          aria-label={name + " 배치 해제"}
                          onClick={e => {
                            focus("");
                            if(!matchMedia("(prefers-reduced-motion: reduce)").matches)
                              e.currentTarget.closest(".home-tile")?.animate([{opacity:1},{opacity:0,scale:.98}],{duration:160});
                            store(layout.filter((t) => t.i !== id));
                          }}
                        >
                          <X size={16} />
                        </button>
                      </>
                    ) : (
                      <button
                        aria-label={name + (full ? " 축소" : " 확대")}
                        title={full ? "위젯으로 돌아가기" : "오른쪽에서 전체 보기"}
                        onClick={() => toggle(id)}
                      >
                        {full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                      </button>
                    )}
                  </header>
                  <Viewport key={previewing?entry.id:"base"} {...{editing,id,onEmpty,compact}} widgetType={entry.item?.widget_type}>
                    {alarm&&<AlertInfo rule={display} server={server}/>}
                    {!hidden(display,"trend")&&!editing&&!past&&hub.ready&&(entry.item?.integration_id||entry.item?.config?.blocks?.some(b=>b.server))&&<HistoryBar item={entry.item}/>}
                    <Boundary>
                      <Suspense fallback={<p>{tr("불러오는 중…")}</p>}>
                        {brief&&!back?<button className="cx-tile-summary" onClick={()=>toggle(id)}>
                          <SummaryCard row={{...entry,tool:entry.item?null:entry}} rule={display}/>
                        </button>:back?<TileBack {...{entry,id,server}} rule={display} expand={()=>{flip("");toggle(id);}}/>:past?<Past item={entry.item}/>:entry.item ? (
                          <Mode entry={entry} full={full}>
                          {linked?<Guest server={linked} rule={rule} selection={selected} full={full}/>:server&&rule.chart&&rule.chart!=="기본"&&!full?<LiveChart server={server} widget={entry.item} rule={rule}/>:<PinnedWidget
                            key={entry.id}
                            expandNote={()=>toggle(id)}
                            noteBoard={!previewing&&!hub?.shield&&!hub?.forge?.masked ? board : undefined}
                            entry={entry}
                            full={full}
                            rich={detail && slot.h >= 5}
                            editing={editing || folded || (!!expanded && !full)}
                            open={open}
                            setOpen={setOpen}
                            owner={owner}
                            zone={portal.clock.timezone || "Asia/Seoul"}
                          />}
                          {!hidden(display,"trend")&&large&&!linked&&(!rule.chart||rule.chart==="기본")&&entry.item.integration_id&&<Suspense fallback={null}><TrendPanel id={entry.item.integration_id} days={hub.deck.pref.period==='1h'||hub.deck.pref.period==='24h'?1:7}/></Suspense>}
                          </Mode>
                        ) : (
                          <Workspace
                            app={entry}
                            dateOverride={display.follow_date?schedule?.selectedDate:""}
                            owner={owner}
                            portal={portal}
                            schedule={schedule}
                            monitoring={monitoring}
                            embedded
                            suspended={folded || (!!expanded && !full)}
                            compact={!full && !(large && (entry.id !== "music" || display.level==="full"))}
                            fitVideo={entry.id === "music" && width >= 202 && !slot.locked && !anchor &&
                              !slot.priority && tile.h < 5 && !busy
                              ? () => store(layout.map(t => t.i === id ? { ...t, h: musicHeight(width) } : t))
                              : undefined}
                            expand={() => toggle(id)}
                          />
                        )}
                      </Suspense>
                    </Boundary>
                  </Viewport>
                </div>
              );
            })}
          </GridLayout>
        )}
        {fixed && !expanded && !!active.length && (
          <div className="widget-pages" role="group" aria-label="북마크 위젯 페이지">
            <button
              title="이전 위젯 페이지"
              aria-label="이전 위젯 페이지"
              disabled={!page}
              onClick={() => change(page - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            <span aria-live="polite">
              {page + 1} / {pages.length}
            </span>
            <button
              title="다음 위젯 페이지"
              aria-label="다음 위젯 페이지"
              disabled={page === pages.length - 1}
              onClick={() => change(page + 1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
