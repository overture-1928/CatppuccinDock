import {linkedItem} from "../../bookmarks/tools/History";
import {createPortal} from "react-dom";
import {useHistory} from "../../operations/services/readings";
import {Trend} from "../../operations/monitoring/Metrics";
import {snapshot,numbers} from "../../operations/monitoring/signals";
import {memo,useRef,useLayoutEffect} from "react";
import {priority} from "./changes";
import { onDay } from "../../apps/math";
import { railRows, rearrange, dateReading } from "./views";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { stored,remember } from "../../../shared/core/storage";
import { ArrowDown, ArrowUp, ListMusic, Pin, Settings2 } from "lucide-react";
import { lazy,Suspense } from "react";
import { Component, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { OwnerContext, PortalContext } from "../../../shared/core/portal";
import { resolve, widgetIcon } from "../../widgets/registry";
import { selection } from "../../widgets/WidgetDetail";
import { ReadingVisible,useWidgetReading } from "../../widgets/useWidgetReading";
import { useCenter } from "../center/useHub";
import { useStackLayout } from "../../bookmarks/folders/Stacks";
import { recovering, useRuntime } from "../navigation/runtime";
import { derive } from "../../../modules/custom/formula";
import { useVisible } from "../../widgets/designer/Grid";
import { period } from "../../integrations/builder/deck";
import { apps } from "../../apps/catalog";
import { ToolStatus } from "../../apps/ToolStatus";
import { useCompanion } from "./context";

export function useRail(playing) {
  const h = useCenter(), c = useCompanion();
  const { board } = h;
  const active = !c.railHidden && h.ready && c.data && !h.forge.masked && !h.shield && !recovering()
    && board.view !== "bookmarks";
  const available = new Map();
  if (active) {
    for (const tool of apps) available.set(tool.id, { id:tool.id, tool, name:tool.name, icon:tool.icon });
    for (const item of board.dashboard.data?.widgets || []) {
      const spec = board.catalog.data?.[item.widget_type];
      if (!item.enabled || !item.id || !spec) continue;
      const tool = item.widget_type === "personal.app" && apps.find(t=>t.id === item.config.target_app);
      const id = "widget-" + item.id;
      available.set(id, { id, item, tool, spec, name:item.title || tool?.name || spec.name,
        icon:tool?.icon || widgetIcon(item.widget_type, spec) });
    }
  }
  // Respect the same schedules, stacks, display conditions and privacy choices as the main dock.
  const slots = active ? [...(c.mode?.layout || board.bookmarks.query.data?.tiles || [])] : [];
  for (const id of available.keys()) {
    if (c.tile(id).rail && !slots.some(row=>row.i===id)) slots.push({i:id,x:0,y:slots.length+1,w:12,h:3});
  }
  const { layout, stacks } = useStackLayout(slots, available, !active);
  const visible = useVisible(layout, available, !active);
  const arranged=railRows(visible
    .filter(t=>(c.tile(t.i).rail??t.side??true) && c.allowed(t.i) && h.deck.tile(t.i, available.get(t.i).item))
    .map(t=>({...t,...h.deck.current?.positions?.find(p=>p.i === t.i)})),
      c.tile,c.mode?.order||c.data?.order,board.view,board.target)
    .map(t=>{
      const id=c.substitute(t.i,available);
      const row=(id===t.i&&stacks.get(t.i)?.entry)||available.get(id);
      return row.item?{...row,item:linkedItem(h,row.item,c.tile(id).group)}:row;
    }).filter((r,i,rows)=>rows.findIndex(v=>v.id===r.id)===i)
    .filter(({tool})=>!tool || (tool.id !== board.target && !(tool.id === "music" && playing)
      && !(tool.id === "calendar" && board.view === "today")));
  if(!c.data?.smart_rail)return arranged;
  const soon=h.today.tasks.some(t=>!t.done&&t.due&&t.due<=h.date);
  return arranged.map(row=>({...row,priority:priority(row,h.services,soon)})).sort((a,b)=>
    Number(!!c.tile(b.id).pinned)-Number(!!c.tile(a.id).pinned)||b.priority-a.priority);
}

const format = (number,unit="")=>number.toLocaleString(undefined,{maximumFractionDigits:2}) + unit;
function valueFor(renderer, item, data) {
  const { config, widget_type:type } = item;
  if (renderer.summary) {
    const values = renderer.summary.values(data, item);
    if (typeof values === "string") return values;
    const [first] = selection(renderer.summary, config);
    return values?.[first] ?? "데이터 없음";
  }
  if (type === "prometheus.overview") {
    return config.metrics.flatMap((metric,i)=>{
      const v = data.metrics[i]?.values?.at(-1);
      return Number.isFinite(v) ? [metric.name+" "+format(v,metric.unit)] : [];
    }).slice(0,2).join(" · ") || "데이터 없음";
  }
  if (type === "proxmox.overview") {
    const { summary, nodes, guests } = data.data;
    return config.metrics.slice(0,2).map(k=>{
      if (["vm","lxc","nodes"].includes(k)) {
        const rows = k === "nodes" ? nodes : guests.filter(g=>g.type === (k === "vm" ? "qemu" : k));
        return (k === "nodes" ? "노드" : k.toUpperCase())+" "+rows.filter(g=>["online","running"].includes(g.status)).length+"/"+rows.length;
      }
      return ({cpu:"CPU",memory:"메모리",storage:"저장소"}[k] || k)+" "+
        (Number.isFinite(summary?.[k]) ? format(summary[k],"%") : "—");
    }).join(" · ");
  }
  if (type === "custom.canvas") {
    const values = derive(config, data);
    for (const [i,block] of config.blocks.entries()) {
      const v = values[i];
      if (v?.error || v?.stale) return "연결 확인 필요";
      const n = block.kind === "number" ? block.amount : v?.value;
      if (Number.isFinite(n)) return [block.label, format(n,block.unit || v?.unit)].filter(Boolean).join(" ");
      if (v?.text) return v.text;
    }
    return "구성 요소 "+config.blocks.length+"개";
  }
  return "상세 보기";
}

const RemoteValue=memo(function RemoteValue({renderer, item}) {
  const h = useCenter();
  const { query } = useWidgetReading(h.owner, renderer, item);
  if (query.isError || query.data?.error || query.data?._warning) return <b>연결 오류{query.data&&!query.data.error&&<> · 이전 값 {valueFor(renderer,item,query.data)}</>}</b>;
  return query.data == null ? "불러오는 중…" : valueFor(renderer, item, query.data);
});

function Summary({tool, item, spec, rule}) {
  const h = useCenter();
  const state = useRuntime(h.owner);
  if (item && state.stops[item.id]) return "조회 일시 정지";
  if(item?.widget_type==="personal.app"&&item.config.display_mode&&item.config.display_mode!=="status"){
    const renderer=resolve(item.widget_type,spec);
    if(renderer)return <RemoteValue renderer={renderer} item={item}/>;
  }
  if (tool?.id === "music") return h.music?.title||"목록과 검색";
  if (tool && rule?.follow_date && h.today.selectedDate && !tool.local)
    return <DateValue tool={tool} day={h.today.selectedDate}/>;
  if (tool) return <ToolStatus tool={tool} interval={rule?.refresh||Number(item?.config.refresh_interval) || 60}/>;
  const renderer = resolve(item.widget_type, spec);
  if (!renderer || renderer.schemaVersion !== item.schema_version ||
    (spec.connections && !Object.hasOwn(spec.connections, item.integration_id)) ||
    (spec.sources && !Object.hasOwn(spec.sources, item.source_id))) return "설정 확인 필요";
  if (renderer.local) return valueFor(renderer,item,h.page.clock.timezone || "Asia/Seoul");
  if (renderer.summary || ["prometheus.overview","proxmox.overview","custom.canvas"].includes(item.widget_type)) {
    const linked = h.plus.prefs.show_time && (item.widget_type.startsWith("prometheus.") || item.widget_type === "custom.canvas");
    const scoped = period(h, linked ? {...item,config:{...item.config,window:h.plus.range,_range:h.plus.range}} : item);
    return <RemoteValue renderer={renderer} item={scoped}/>;
  }
  const server = h.services.find(s=>s.id === item.integration_id);
  if (server?.error) return <b>연결 오류</b>;
  return server?.name || spec.module_name || "상세 보기";
}

// A provider with an incompatible payload must not interrupt the player beside it.
class SummaryBoundary extends Component {
  state = { failed:false };
  static getDerivedStateFromError() { return {failed:true}; }
  render() { return this.state.failed ? "요약 표시 불가" : this.props.children; }
}

const Workspace=lazy(()=>import("../../apps/Workspace"));
const ServicePanel=lazy(()=>import("../layout/HomeLayout").then(m=>({default:m.PinnedWidget})));

function DateValue({tool,day}){
  const h=useCenter();
  const {data,isError}=useQuery({queryKey:["workspace",h.owner,tool.id],
    queryFn:({signal})=>api("workspace/"+tool.id,{signal}),staleTime:5000});
  if(isError)return "조회 실패";
  if(!data)return "불러오는 중…";
  const text=tool.id==="calendar"?"일정 "+data.records.filter(r=>onDay(r,day)).length+"건":dateReading(tool.id,data.records,day);
  return day.slice(5)+" · "+text;
}
export function SummaryCard({row,rule}){
  const h=useCenter();
  return <OwnerContext.Provider value={h.owner}><PortalContext.Provider value={h.page}>
    <SummaryBoundary><Summary {...row} rule={rule}/></SummaryBoundary>
  </PortalContext.Provider></OwnerContext.Provider>;
}

export function RailDetail({row,full=false}){
  const h=useCenter(),c=useCompanion(),[open,setOpen]=useState(null);
  const id=row.tool?.id, day=c.tile(row.id).follow_date?h.today.selectedDate:"";
  const tasks=h.today.tasks.filter(t=>!day||t.due===day);
  if(id==="music")return <button onClick={()=>h.openTool("music")}><ListMusic size={14}/>음악 앱에서 선택</button>;
  if(id==="calendar")return <div className="cx-checks">
    <button onClick={()=>h.today.add()}>＋ 할 일</button>
    {tasks.slice(0,full?50:4).map(task=><label key={task.id}><input type="checkbox" disabled={h.today.write.isPending}
      checked={task.done} onChange={()=>h.today.write.mutate({method:"PUT",path:"tasks/"+task.id,body:{done:!task.done}})}/>{task.name}</label>)}
    {!tasks.length&&<small>할 일이 없습니다.</small>}
  </div>;
  return <SummaryBoundary><Suspense fallback={<small>불러오는 중…</small>}>
    {row.tool?<Workspace owner={h.owner} app={row.tool} portal={h.page} schedule={h.today}
      monitoring={h.today.monitoring} embedded compact dateOverride={day} expand={()=>h.openTool(id)}/>:
      <ServicePanel owner={h.owner} entry={row} zone={h.page.clock.timezone} full={full} open={open} setOpen={setOpen}/>}
  </Suspense></SummaryBoundary>;
}

function Badge({row}){
  const h=useCenter();
  const tool=row.tool;
  const q=useQuery({queryKey:["workspace",h.owner,tool?.id],queryFn:({signal})=>api("workspace/"+tool.id,{signal}),
    enabled:!!tool&&!tool.local&&!h.local?.paused,staleTime:30000,refetchInterval:h.local?.paused?false:60000});
  const s=h.services.find(r=>r.id===row.item?.integration_id);
  const count=q.data?.records?.length;
  const n=s?.metrics?.[numbers(s?.metrics)[0]];
  const value=row.priority||s?.error?"!":Number.isFinite(count)?(count>99?"99+":count||null):Number.isFinite(n)?Math.round(n):null;
  return value!=null?<sup className="ds-badge">{value}</sup>:null;
}
function RailGraph({service}){
  const h=useCenter(),history=useHistory(),series=history.data?.series;
  const rows=series?.[service.id]||[];
  const key=numbers(service.metrics)[0]||numbers(rows.at(-1)?.[1])[0];
  if(!key)return null;
  const at=h.chartTime;
  const value=snapshot(service,series,at)[key];
  const points=rows.filter(([t,v])=>(!at||t<=at)&&Number.isFinite(v[key])).map(([t,v])=>[t,v[key]]);
  return <div className="ds-line ds-spark"><span>{at?new Date(at*1000).toLocaleString("ko-KR")+" · ":""}{key} · {value==null?"미수집":format(value)}</span><Trend rows={points}/></div>
}
function Card({row,icons,rows,edit,index,heading}){
  const h=useCenter(), c=useCompanion(), t=c.tile(row.id,"rail"), Icon=row.icon;
  const level=row.priority&&!edit?"normal":t.rail_level||"summary";
  const pref="rail:"+row.id+":"+level;
  const [expanded,expand]=useState(()=>c.resume?.get(pref)??null);
  const show=expanded??["normal","full"].includes(level);
  const small=icons||(level==="icon"&&!show&&!edit);
  const [hint,hintAt]=useState(null);
  function peek(e){
    if(!small||edit)return;
    const el=e.currentTarget, rect=el.getBoundingClientRect();
    const left=rect.left>225?rect.left-220:Math.max(8,Math.min(window.innerWidth-220,rect.right+8));
    hintAt({root:el.closest(".startpage")||document.body,left,top:Math.max(8,Math.min(window.innerHeight-84,rect.top))});
  }
  const quick=()=>c.show({tab:"빠른 작업",name:row.name,id:row.id});
  function move(from,to){
    if(!from||!to||from===to||!rows.some(r=>r.id===from)||!!c.tile(from).pinned!==!!c.tile(to).pinned)return;
    c.save({order:rearrange(c.data.order,rows.map(r=>r.id),from,to)});
  }
  const next=i=>rows[i]&&!!c.tile(rows[i].id).pinned===!!t.pinned?rows[i].id:null;
  const service=h.services.find(s=>s.id===row.item?.integration_id);
  const marker=useRef(null),[visible,see]=useState(true);
  useLayoutEffect(()=>{
    const obs=new IntersectionObserver(([entry])=>see(entry.isIntersecting));
    obs.observe(marker.current);return ()=>obs.disconnect();
  },[]);
  const empty=c.data.compact_empty!==false&&!edit&&!show&&!icons;
  return <ReadingVisible.Provider value={visible}><article ref={marker} className="cx-rail-card" data-compact-empty={empty} data-row={row.id} data-pinned={!!t.pinned} style={{"--rail-tone":t.accent?"var(--"+t.accent+")":row.tool?.color,"--at-height":t.height?Math.max(90,t.height)+"px":undefined}}
    onMouseEnter={peek} onMouseLeave={()=>hintAt(null)} onFocus={peek} onBlur={()=>hintAt(null)}
    data-priority={row.priority||undefined} data-size={small?"icon":show?level==="full"?"full":"normal":"summary"}
    onContextMenu={e=>{if(e.target.closest("input,textarea"))return;e.preventDefault();quick();}}
    draggable={edit} onDragStart={e=>e.dataTransfer.setData("application/x-rail",row.id)}
    onDragOver={e=>{if(edit)e.preventDefault();}} onDrop={e=>{e.preventDefault();if(edit)move(e.dataTransfer.getData("application/x-rail"),row.id);}}>
    {heading&&<small className="ds-heading">{heading}</small>}
    <div className="cx-line">
      <button className="cx-row-main" type="button" title={row.name+" 열기"} onClick={()=>{
        if(row.tool)h.openTool(row.tool.id);
        else {h.forge.inspectWidget(row.item.id);h.setPanel("위젯 상세");}
      }}>
        <Icon size={15}/>{small&&<Badge row={row}/>}{!small&&<span><strong>{t.pinned&&<Pin size={10}/>}{!t.hide?.includes("title")&&row.name}{row.priority>0&&<em>{row.priority>2?"오류":"마감"}</em>}</strong>
          <small><SummaryCard row={row} rule={t}/></small>
        </span>}
      </button>
      {!icons&&!t.hide?.includes("actions")&&<button className="cx-drop" aria-label={row.name+" 빠른 조작"} aria-expanded={!!show}
        title="여기에서 조작" onClick={()=>{c.resume?.set(pref,!show);expand(!show)}}>{show?<ChevronUp size={13}/>:<ChevronDown size={13}/>}</button>}
    </div>
    {edit&&!icons&&<div className="cx-line cx-orders">
      <button disabled={!next(index-1)||h.busy} title={row.name+" 위로"} onClick={()=>move(row.id,next(index-1))}><ArrowUp size={14}/></button>
      <button disabled={!next(index+1)||h.busy} title={row.name+" 아래로"} onClick={()=>move(row.id,next(index+1))}><ArrowDown size={14}/></button>
      <button title={row.name+" 고정"} aria-pressed={!!t.pinned} onClick={()=>c.update(row.id,{pinned:!t.pinned})}><Pin size={14}/></button>
      <button title={row.name+" 빠른 작업"} onClick={quick}>⋯</button>
      <button title={row.name+" 표시 설정"} onClick={()=>c.settings(row.id,row.name)}><Settings2 size={14}/></button>
    </div>}
    {small&&hint&&!edit&&createPortal(<div className="dx-peek" style={{left:hint.left,top:hint.top}} role="tooltip">
      <strong>{row.name}</strong><small><SummaryCard row={row} rule={t}/></small>
    </div>,hint.root)}
    {show&&!icons&&!edit&&service&&!t.hide?.includes("trend")&&<RailGraph service={service}/>}
    {show&&!icons&&!edit&&<div className="cx-rail-detail cp-enter"><RailDetail row={row} full={level==="full"}/></div>}
  </article></ReadingVisible.Provider>;
}

export function RailCards({rows, parked}) {
  const h=useCenter(),c=useCompanion();
  const key="dock:rail-fold:"+h.owner+":"+(h.board.view==="tools"?h.board.target:h.board.view);
  const [prefs,set]=useState({});
  const [editing,edit]=useState(false);
  const value=prefs[key]??stored(key);
  const [tabs,groupTabs]=useState(()=>stored(key+":tabs")==="1"),[selected,pick]=useState("");
  const folded=!editing&&(value==null?window.matchMedia("(max-width:960px)").matches||h.board.target==="music"&&window.matchMedia("(min-width:961px) and (max-width:1499px)").matches:value==="1");
  const icons=folded&&!parked&&!window.matchMedia("(max-width:960px)").matches;
  const holder=useRef(null), previous=useRef(new Map());
  const [held,hold]=useState(null);
  const group=row=>c.tile(row.id).pinned?"고정":row.tool?"앱":"서비스";
  const grouped=h.modes?.data?.group&&!editing&&!icons;
  if(grouped){
    const groups=["고정","앱","서비스"];
    rows=[...rows].sort((a,b)=>groups.indexOf(group(a))-groups.indexOf(group(b)));
  }
  const freeze=()=>{if(!editing&&!held)hold(rows.map(row=>row.id))};
  if(held&&!editing){
    const order=new Map(held.map((id,i)=>[id,i]));
    rows=[...rows].sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity));
  }
  useLayoutEffect(()=>{
    const positions=new Map();
    for(const el of holder.current?.children||[]){
      const top=el.offsetTop,prior=previous.current.get(el.dataset.row);
      if(prior!=null&&prior!==top&&!editing&&!window.matchMedia("(prefers-reduced-motion:reduce)").matches){
        el.animate([{transform:"translateY("+(prior-top)+"px)"},{transform:"translateY(0)"}],{duration:180,easing:"ease-out"});
      }
      positions.set(el.dataset.row,top);
    }
    previous.current=positions;
  });
  if(!rows.length)return null;
  return <OwnerContext.Provider value={h.owner}><PortalContext.Provider value={h.page}>
    <section className="cp-rail-list" data-icons={icons} aria-label="북마크 위젯 요약">
      <div className="cx-line">
        <button type="button" className="cp-rail-toggle" onClick={()=>{
          const v=folded?"0":"1";set({...prefs,[key]:v});remember(key,v);edit(false);
        }} aria-expanded={!folded} title={folded?"위젯 요약 펼치기":"위젯 요약 접기"} aria-label={folded?"위젯 요약 펼치기":"위젯 요약 접기"}>
          <span>위젯 · {rows.length}</span>{folded?<ChevronDown size={14}/>:<ChevronUp size={14}/>}
        </button>
        {!folded&&rows.length>1&&<button type="button" aria-pressed={tabs} title="탭으로 묶기" onClick={()=>{remember(key+":tabs",tabs?"0":"1");groupTabs(!tabs)}}>탭</button>}
        {!icons&&<button type="button" title="오른쪽 위젯 편집" aria-pressed={editing} onClick={()=>{hold(null);edit(!editing)}}>{editing?"완료":<Settings2 size={13}/>}</button>}
      </div>
      {editing&&<><button onClick={()=>c.show({tab:"위젯 관리"})}>모든 위젯 관리</button>
        <button onClick={()=>c.hideRail(true)}>이 화면에서 요약 숨기기</button></>}
      {!folded&&tabs&&!editing&&<nav className="cc-tabs">{rows.map(r=><button key={r.id} aria-pressed={r.id===(rows.find(r=>r.id===selected)||rows[0]).id} onClick={()=>pick(r.id)}>{r.name}</button>)}</nav>}
      {(!folded||icons)&&<div className="cp-rail-cards" ref={holder}
        onMouseEnter={freeze} onFocus={freeze}
        onMouseLeave={e=>{if(!e.currentTarget.contains(document.activeElement))hold(null)}}
        onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)&&!e.currentTarget.matches(":hover"))hold(null)}}>{(tabs&&!editing&&!folded?[rows.find(r=>r.id===selected)||rows[0]]:rows).map((row,index)=>
        <Card heading={grouped&&(!index||group(row)!==group(rows[index-1]))?group(row):null} key={row.id+":"+c.tile(row.id).rail_level} row={row} rows={rows} index={index} icons={icons} edit={editing} />)}</div>}
    </section>
  </PortalContext.Provider></OwnerContext.Provider>;
}
