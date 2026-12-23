import {newWidgetTile} from "./widgetSpace.js";
import {ask} from "../../shared/core/confirm";
import {useCompanion} from "../dock/companion/context";
import {AppShelf,shelfRows} from "../dock/companion/AppShelf";
import {region as displayLocale} from "../../shared/lib/locale.js";
import {tr} from "../../shared/lib/locale.js"
import {useWatchReading,runtime} from "../dock/navigation/runtime"
import {CardGuard} from "../dock/navigation/Startup"
import {useRecord,Source,linkedItem,historical,Past} from "../bookmarks/tools/History"
import { useWidgetReading } from "./useWidgetReading";
import { revealWidget, type ReadingCards } from "./widgetNavigation";
import { WidgetGuide } from "./WidgetGuide";
import { readingState } from "./readingPolicy";
import { ConnectionHint, Retry } from "../integrations/Diagnosis";
import {period} from "../integrations/builder/deck"
import { useCenter } from "../dock/center/useHub";
import { apps } from "../apps/catalog";
import { lazy,Suspense,Component, useEffect, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { hashKey, useIsMutating } from "@tanstack/react-query";
import {useDisplay} from "../dock/insights/Display"
import GridLayout, { type Layout } from "react-grid-layout";
import { ArrowDownUp, ListFilter, Copy, LayoutGrid, ListPlus, GripVertical, Plus, RefreshCw, Settings2, SquarePen, Trash2 } from "lucide-react";
import type { useDashboard } from "./useDashboard";
import { useDashboardWrite } from "./useDashboardWrite";
import { PortalContext } from "../../shared/core/portal";
import type { Instance, Renderer } from "./contracts";
import { resolve, widgetIcon } from "./registry";
import { WidgetDetail, type CardProps, type OpenCard } from "./WidgetDetail";
import {NoteChecklist} from "./NoteChecklist";
import {checklist,noteTasks} from "./noteTasks.js";
const NoteTasks=lazy(()=>import("./NoteTasks").then(module=>({default:module.NoteTasks})));
import type { Picker } from "./Editor";
const Editor=lazy(()=>import("./Editor").then(m=>({default:m.Editor})));
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import "./dashboard.css";
import "./note.css";

export class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <button className="secondary-button" onClick={() => this.setState({ failed: false })}>위젯 다시 불러오기</button>
      : this.props.children;
  }
}

import {measure} from "../dock/companion/timing";
export function Reading({ owner, renderer, card, index }: { index?: ReadingCards; owner: string; renderer: Exclude<Renderer, { local: true }>; card: CardProps }) {
  const { item } = card;
  const hub = useCenter();
  const marker=useRef<HTMLSpanElement>(null);
  const [near,setNear]=useState(true);
  useEffect(()=>{
    const node=marker.current?.closest(".home-tile,.dashboard-widget,[data-tile]");
    if(!node||!window.IntersectionObserver)return;
    const observer=new IntersectionObserver(([entry])=>setNear(entry.isIntersecting),{rootMargin:"120px"});
    observer.observe(node);
    return ()=>observer.disconnect();
  },[]);
  const frame=performance.now();
  useLayoutEffect(()=>{ measure(owner,item.title+" · "+String(item.id).slice(-5)+" 화면",frame); });
  const { query, paused, queryKey } = useWidgetReading(owner, renderer, item, near);
  const hash = index && hashKey(queryKey);
  useLayoutEffect(() => {
    const id = item.id;
    if (!index || !hash || !id) return;
    index.set(id, { hash, title: card.title });
    return () => { index.delete(id); };
  }, [index, hash, item.id, card.title]);
  const mounted=useRef(performance.now())
  useEffect(()=>{
    if (query.isSuccess&&mounted.current>0) {
      runtime(owner).sample("widget",performance.now()-mounted.current)
      mounted.current=0
    }
  },[query.isSuccess,owner])
  const cached = query.data as { error?:string; checked_at?:number; _last_good?:number; _warning?:string; _issue?:string; _retry_in?:number } | undefined;
  const failure = query.error as (Error & {issue?:string; retryAfter?:number}) | null;
  const provider = item.widget_type.split(".")[0];
  const diagnose = !!item.integration_id && !card.editing && !!(query.error || cached?._warning || cached?.error);
  const previous = cached?._last_good ?? (item.widget_type.startsWith("proxmox.") && !card.inline && !renderer.compact && cached?.error && cached.checked_at ? cached.checked_at : 0);
  const last = previous ? previous * 1000 : cached?.error ? 0 : query.dataUpdatedAt;
  const stale = !!(previous || query.error || cached?._warning || cached?.error);
  useWatchReading(owner,item.id,query,!!stale)
  const checkedAt = last ? (stale ? "마지막 정상 조회 " + new Date(last).toLocaleString(displayLocale()) : "조회 " + new Date(last).toLocaleTimeString(displayLocale())) : "";
  const revoked = query.error && "status" in query.error && [401, 403, 404, 409, 422].includes(Number(query.error.status));
  const reason = query.error?.message || cached?._warning || cached?.error;
  const warning = !stale ? undefined : revoked || !last ? reason : reason + " · " + checkedAt;
  useRecord(hub,item,query.data,Math.floor(last/1000),stale);
  const age = last ? Math.max(0, Date.now()-last) : 0
  const delayed=stale||age>Math.max(30,Number(item.config.refresh_interval||60)*2)*1000
  return <><span ref={marker} hidden/>{!revoked&&!!last&&!!item.integration_id&&<small className="nx-fresh" data-paused={paused} data-stale={!!delayed} title={checkedAt}>{paused?"일시 정지 · ":delayed?"지연 · ":""}{new Date(last).toLocaleTimeString(displayLocale(),{hour:"2-digit",minute:"2-digit"})}</small>}<WidgetDetail card={card} data={revoked ? undefined : query.data} error={warning}
    recovery={diagnose ? <ConnectionHint provider={provider} id={item.integration_id!} kind={failure?.issue || cached?._issue}/> : null}
    stale={stale && !revoked && last ? checkedAt : undefined} controls={
    <footer><span>{checkedAt}</span>
      {diagnose ?
        <Retry busy={query.isFetching} label={tr("위젯 새로고침")} retry={()=>query.refetch({cancelRefetch:false})}
          until={readingState({state:query}).until} /> :
      <button aria-label={tr("위젯 새로고침")} disabled={query.isFetching} onClick={() => query.refetch({ cancelRefetch: false })}>
        <RefreshCw size={14}/>{query.isFetching ? "조회 중" : tr("새로고침")}
      </button>}
    </footer>
  }/></>;
}

function NoteActions({item, edit, task, batch, busy}: {busy:boolean;batch:()=>void;item:Instance;edit:()=>void;task:(name:string)=>void}) {
  const [result,setResult] = useState("");
  const text = String(item.config.text);
  const first=noteTasks(text, checklist(text).total>0).names[0];
  async function copy() {
    try { await navigator.clipboard.writeText(text); setResult("복사됨"); }
    catch { setResult("복사 권한을 확인하세요"); }
  }
  return <footer className="note-actions">
    <button disabled={busy} onClick={edit}><SquarePen size={14}/>{tr("메모 수정")}</button>
    <button onClick={copy}><Copy size={14}/>{tr(result || "복사")}</button>
    {first && <button disabled={busy} title={first} onClick={()=>task(first)}><ListPlus size={14}/>{tr("할 일로 추가")}</button>}
    {text.trim().includes("\n")&&<button disabled={busy} onClick={batch}><ListPlus size={14}/>{tr("여러 줄 선택")}</button>}
  </footer>;
}

type Props = {
  guideHost: HTMLSpanElement | null;
  addTask:(name:string)=>void;
  owner: string; editing: boolean; startEditing: () => void;
  board: ReturnType<typeof useDashboard>; tools: HTMLDivElement | null;
};
export default function Dashboard(props: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({width: 0, height: 0});
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({width, height});
    });
    observer.observe(containerRef.current!);
    return () => observer.disconnect();
  }, []);
  return <div ref={containerRef} className="dashboard-slot" data-open={props.board.visible}>
    {size.width > 0 && <Board {...props} {...size}/>}
  </div>;
}

function Board({ owner, board, tools, guideHost, editing, startEditing, width, height, addTask }: Props & { width: number; height: number }) {
  const hub=useCenter();
  const { dashboard, visible, showWidgets, noteDraft, keepDraft } = board;
  const writing=useIsMutating({mutationKey:board.queryKey})>0;
  const catalog = board.catalog;
  const { query: pins, update: pin } = board.bookmarks;
  const zone = useContext(PortalContext)?.clock.timezone || "Asia/Seoul";
  const [guide, setGuide] = useState<string>();
  useEffect(() => { setGuide(undefined); }, [visible, editing, guideHost]);
  const [open,setOpen] = useState<OpenCard>(null);
  useEffect(() => { if (editing || !visible) setOpen(null); }, [editing,visible]);
  const [picker, setPicker] = useState<Picker>(() => {
    const params = new URLSearchParams(location.search);
    return {module: params.get("widgets") || undefined, connection: params.get("connection") || undefined};
  });
  const [noteLines,setNoteLines]=useState("");
  const [editor, setEditor] = useState<Instance | null | undefined>(picker.module ? null : undefined);
  useEffect(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has("widgets")) return;
    url.searchParams.delete("widgets");
    url.searchParams.delete("connection");
    history.replaceState(history.state, "", url);
  }, []);
  function openPicker(options: Picker = {}) {
    update.reset();
    pin.reset();
    setPicker(options);
    setEditor(null);
  }
  const update = useDashboardWrite(board);
  useEffect(() => {
    const action = board.intent;
    if (!action || !dashboard.data || !catalog.data) return;
    if (action.action==="create") {
      openPicker(action.picker);
    } else if (action.action==="note") {
      openPicker({type:"personal.note"});
    } else if (action.action==="locate") {
      // The dashboard remounts on view changes. Resolve the ID on the new grid.
      if (!visible) return;
      revealWidget(action.id);
    } else if (action.action==="edit") {
      const current = dashboard.data.widgets.find(item => item.id === action.id);
      if (current && editing) {
        update.reset();
        setPicker({bookmark:true});
        setEditor(current);
      }
    } else {
      if (!visible || editing) return;
      const el = document.getElementById("widget-"+action.id);
      el?.scrollIntoView({block:"nearest"});
      el?.querySelector<HTMLButtonElement>(".widget-trigger")?.focus({preventScroll:true});
      setOpen({id:action.id, pinned:true});
    }
    board.setIntent(undefined);
  }, [board.intent, visible, editing, dashboard.data, catalog.data]);
  const companion=useCompanion();
  const showCard=useDisplay(editing,"widgets");
  if ((dashboard.isError && !dashboard.data) || (catalog.isError && !catalog.data)) return <p role="alert">위젯을 불러올 수 없어요. <button className="secondary-button" onClick={() => { dashboard.refetch(); catalog.refetch(); }}>{tr("다시 시도")}</button></p>;
  if (!dashboard.data || !catalog.data) return null;
  const widgets = dashboard.data.widgets;
  const specs = catalog.data;
  const canWriteNote = !!resolve("personal.note", specs["personal.note"]);
  const activeTool = board.view==="today" ? "calendar" : board.target;
  const tool = specs["personal.app"] && apps.find(a=>a.id===activeTool);
  const full = widgets.length >= 48;
  const narrow = width < 580;
  // Keep the stored grid coordinates. Compact cards leave room for three standard rows.
  const gap = 8;
  const rowHeight = narrow ? 32 : Math.max(25, Math.min(32, Math.floor((height - gap * 8) / 9)));
  const busy = writing || dashboard.isFetching;
  const editable = editing && !busy;
  const shelf=visible?shelfRows(hub,companion):[];
  const ordered = widgets.filter(w=>showCard(w.id)&&(editing||(companion.tile("widget-"+w.id).library!==false&&(!hub?.deck||hub.deck.visible(w))))).sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);
  const layout = ordered.map((item, i) => {
    const { id, layout, config, widget_type } = item;
    const dense = Array.isArray(config.metrics) && config.metrics.length > 3;
    const tileWidth = narrow ? width : (width + gap) * layout.w / 12 - gap;
    const minH = resolve(widget_type, specs[widget_type])?.minRows?.(item,tileWidth,rowHeight)
      ?? (dense && tileWidth < 266 ? 5 : dense ? 4 : 3);
    return {
      ...layout, i: id!, minW: 3, minH, h: Math.max(minH, layout.h), maxH: 12,
      ...(narrow && { x: 0, w: 12, y: i * 12 }),
    };
  });

  async function remove(item: Instance) {
    const title = item.title || specs[item.widget_type]?.name || item.widget_type;
    if (busy || !await ask(`‘${title}’ 위젯을 삭제할까요?`)) return;
    setEditor(undefined);
    update.mutate(widgets.filter(other => item.id !== other.id));
  }
  function finishPlacement(id:string) {
    board.setPlacedTile(id);
    setEditor(undefined);
    showWidgets(false);
  }
  function reuseWidget(id:string,bookmark:boolean) {
    if (pin.isPending || update.isPending) return;
    if (!bookmark) {
      board.setIntent({action:"locate",id});
      setEditor(undefined);
      showWidgets(true);
      return;
    }
    if (!pins.data) return;
    const {revision,tiles}=pins.data;
    const key="widget-"+id;
    if (tiles.some(tile=>tile.i===key)) return finishPlacement(key);
    pin.mutate({revision,tiles:[...tiles,{...newWidgetTile(tiles),i:key}]},{
      onSuccess:()=>finishPlacement(key)
    });
  }
  function append(item: Instance, usedDraft=false) {
    const bottom = Math.max(0, ...widgets.map(w => w.layout.y + w.layout.h));
    const layout = { ...item.layout, x: 0, y: bottom };
    for (let y = 0; y <= bottom; y++) {
      const x = Array.from({length: 13 - layout.w}, (_, i) => i).find(x =>
        widgets.every(({ layout: r }) => x + layout.w <= r.x || r.x + r.w <= x || y + layout.h <= r.y || r.y + r.h <= y));
      if (x !== undefined) { Object.assign(layout, { x, y }); break; }
    }
    update.mutate([...widgets, { ...item, id: null, layout }], { onSuccess: () => {
      if(usedDraft)keepDraft(undefined);
      setEditor(undefined);
      showWidgets(true);
    } });
  }
  function move(positions: Layout) {
    if (!editable || narrow) return;
    const next = widgets.map(item => {
      const position = positions.find(pos => pos.i === item.id);
      if (!position) return item;
      const { x, y, w, h } = position;
      // A display-only minimum height can change as the viewport narrows.
      // Dragging another tile must not make that height permanent.
      const shown = layout.find(tile => tile.i === item.id);
      const height = h === shown?.h ? item.layout.h : h;
      return { ...item, layout: { x, y, w, h: height } };
    });
    update.mutate(next);
  }

  function showGuide(id: string) {
    setOpen(null);
    update.reset();
    setGuide(id);
  }
  const guideTitle = tr(editing ? "위젯 배치 정리" : "위젯 목록");
  return <section aria-label="대시보드 위젯" className="dashboard-grid">
    {visible && guideHost && ordered.length > 0 && createPortal(
      <button className="search-launch" aria-label={guideTitle} title={guideTitle} aria-haspopup="dialog"
        disabled={update.isPending} onClick={() => showGuide(ordered[0].id!)}>
        {editing ? <ArrowDownUp size={17}/> : <ListFilter size={18}/>}
      </button>, guideHost)}
    {visible && guideHost && guide && ordered.length > 0 && <WidgetGuide
      title={guideTitle} initialId={guide} rows={ordered} catalog={specs} editing={editing} narrow={narrow}
      revision={dashboard.data.revision} busy={busy} saving={update.isPending} error={update.error?.message} clearError={update.reset}
      close={() => { setGuide(undefined); update.reset(); }}
      save={(positions, id) => {
        const next = widgets.map(item => ({ ...item, layout: positions.get(item.id!) ?? item.layout }));
        update.mutate(next, { onSuccess: () => { setGuide(undefined); board.setIntent({action:"locate",id}); } });
      }}/>}

    {tools && createPortal(<>
      {canWriteNote && <button className="statusbar-widget" disabled={busy || full}
        title={full ? "위젯을 48개까지 추가할 수 있습니다" : tr("메모 작성")} onClick={() => openPicker({type: "personal.note"})}>
        <SquarePen size={14}/><span>{tr("메모 작성")}</span>
      </button>}
      {editing && <button className="statusbar-widget" disabled={busy || full} aria-label={tr("위젯 추가")} title={tool ? "위젯 탭에 "+tool.name+" 요약 추가" : "위젯 탭에 추가"}
        onClick={() => openPicker(tool ? {type:"personal.app", tool} : {})}><Plus size={15}/><span>{tr("위젯 추가")}</span></button>}
    </>, tools)}
    {update.error && !guide && editor === undefined && <p role="alert" className="form-error">{update.error.message}</p>}
    {!!shelf.length&&<AppShelf rows={shelf}/>}
    {visible && !widgets.length && !shelf.length && <div className="empty-tab widget-welcome">
      <LayoutGrid size={24} />
      <strong>{tr("첫 위젯을 배치해 보세요")}</strong>
      <p>{tr("앱이나 연결한 서비스에서 자주 보는 정보를 모아 둘 수 있어요.")}</p>
      <button className="secondary-button" disabled={busy} onClick={() => {
        if (!editing) startEditing();
        openPicker();
      }}>
        {editing ? <Plus size={15}/> : <SquarePen size={15}/>}
        {tr(editing ? "위젯 선택" : "편집 시작")}
      </button>
    </div>}
    {visible && !!widgets.length && !ordered.length && !shelf.length && <p className="empty-tab">조건에 맞는 위젯이 없습니다. 편집에서 모두 볼 수 있습니다.</p>}
    {visible && ordered.length > 0 && <GridLayout width={width} layout={layout}
      gridConfig={{ cols: 12, rowHeight, margin: [gap, gap], containerPadding: [0, 0] }}
      dragConfig={{ enabled: editable && !narrow, handle: ".widget-grip" }}
      resizeConfig={{ enabled: editable && !narrow }}
      onDragStop={move} onResizeStop={move}>
      {ordered.map(original => {
        const group=companion.tile("widget-"+original.id).group;
        const item:Instance = editing?original:period(hub,linkedItem(hub,original,group));
        const spec = specs[item.widget_type];
        const target = item.widget_type==="personal.app" ? apps.find(a=>a.id===item.config.target_app) : undefined;
        const Icon = target?.icon || (spec && widgetIcon(item.widget_type,spec));
        const renderer = resolve(item.widget_type, spec);
        const supported = renderer && item.schema_version === spec.schema_version;
        const missing = (spec?.connections && !Object.hasOwn(spec.connections, item.integration_id ?? "")) ||
          (spec?.sources && !Object.hasOwn(spec.sources, item.source_id ?? ""));
        const title = item.title || tr(target?.name || spec?.name || item.widget_type);
        const server = spec?.connections?.[item.integration_id ?? ""] || spec?.sources?.[item.source_id ?? ""];
        const card = {item,title,subtitle:[spec?.module_name && tr(spec.module_name),server].filter(Boolean).join(" · "),editing,open,setOpen};
        return <div key={item.id} id={"widget-"+item.id} className="dashboard-widget" tabIndex={-1} aria-label={title} role="group" onContextMenu={event=>{
          if(!hub?.ready || editing || (event.target as HTMLElement).closest("a,input,textarea,select"))return;
          event.preventDefault();
          const blocks=item.config.blocks;
          hub.askAI({question:title+" 지표를 분석해 줘",focus:item.integration_id||(Array.isArray(blocks)&&blocks.find(b=>b.server)?.server)||"",scopes:["servers","events"]});
        }}>
          <header>
            {editing && narrow && <button disabled={!editable} aria-label={title+" "+tr("순서와 크기")} onClick={() => showGuide(item.id!)}><ArrowDownUp size={16}/></button>}
            {editing && !narrow && <span className="widget-grip" title="드래그해서 위젯 이동"><GripVertical size={17}/></span>}
            {!editing && Icon && <Icon size={17} aria-hidden/>}
            <strong title={title}>{title}</strong>{!editing&&<Source item={original} override={group}/>}
            <div>
              {hub?.ready&&<button className="dx-more" aria-label={title+" 표시와 빠른 작업"} title={title+" 표시와 빠른 작업"} onClick={()=>companion.show({tab:"빠른 작업",id:"widget-"+item.id,name:title})}>⋯</button>}
              {editing && <button aria-label={title + " 설정"} disabled={!editable || !supported} onClick={() => { update.reset(); setPicker({}); setEditor(item); }}><Settings2 size={16}/></button>}
              {editing && <button aria-label={title + " 복제"} disabled={!editable || !supported || !!missing || full} onClick={() => append(item)}><Copy size={15}/></button>}
              {editing && <button className="widget-remove" aria-label={title + " 삭제"} disabled={!editable} onClick={() => remove(item)}><Trash2 size={15}/></button>}
            </div>
          </header>
          {!supported ? <p>사용할 수 없는 모듈 또는 위젯 버전입니다.</p>
            : !item.enabled ? <p>{tr("사용 중지됨")}</p>
            : missing ? <p>설정에서 연결을 다시 선택하세요.</p>
            : !editing&&hub?.desk?.rewind&&historical(item)?<Past item={item}/>: <Boundary key={item.widget_type==="personal.note" ? item.id : JSON.stringify(item)}>
              <CardGuard owner={owner} item={item} remote={!renderer.local}>{renderer.local ? <WidgetDetail card={{...card,renderer}} data={zone}
                body={item.widget_type==="personal.note"&&!hub?.shield&&!hub?.forge?.masked ? <NoteChecklist item={item} board={board}/> : undefined}
                controls={item.widget_type==="personal.note" && <NoteActions item={item} busy={writing}
                  edit={()=>{setOpen(null);update.reset();setPicker({});setEditor(item);}}
                  batch={()=>{setOpen(null);setNoteLines(String(item.config.text));}}
                  task={name=>{setOpen(null);addTask(name);}}/>}/>
                : <Reading index={board.readingCards} owner={owner} renderer={renderer} card={{...card,renderer}}/>}</CardGuard>
            </Boundary>}
        </div>;
      })}
    </GridLayout>}
    {noteLines && <Suspense fallback={null}><NoteTasks text={noteLines} today={hub.today} date={hub.date} close={()=>setNoteLines("")}/></Suspense>}
    {editor !== undefined && <Suspense fallback={<small>편집기 여는 중…</small>}><Editor privateMode={!!(hub?.shield||hub?.forge?.masked)} noteDraft={noteDraft} keepDraft={keepDraft} catalog={specs} widgets={widgets} picker={picker} remove={remove} item={editor??picker.copy??null}
      placement={{reuse:reuseWidget,tiles:pins.data?.tiles.map(tile=>tile.i)??[],change:bookmark=>{pin.reset();setPicker({...picker,bookmark});}, loaded:!!pins.data,
        retry:pins.isError?()=>void pins.refetch():undefined}}
      saving={update.isPending || pin.isPending} error={update.error?.message || pin.error?.message}
      close={() => { update.reset(); pin.reset(); setEditor(undefined); }} save={(item,usedDraft) => {
      if (!item.id && picker.bookmark) {
        if (!pins.data) return;
        const create: Omit<Instance, "id"> & {id?: string | null} = { ...item };
        delete create.id;
        const { revision, tiles } = pins.data;
        pin.mutate({ revision, create, tiles:[...tiles,newWidgetTile(tiles)] },
          {onSuccess:result=>{
            const placed=result.tiles.find(tile=>!tiles.some(old=>old.i===tile.i));
            if(usedDraft)keepDraft(undefined);
            finishPlacement(placed?.i??"");
          }});
      }
      else if (!item.id) append(item,usedDraft);
      else update.mutate(widgets.map(row => row.id === item.id ? item : row), { onSuccess: () => setEditor(undefined) });
    }}/></Suspense>}
  </section>;
}
