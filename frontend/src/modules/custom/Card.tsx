import {region as displayLocale} from "../../shared/lib/locale.js";
import {tr} from "../../shared/lib/locale.js";
import {FreeCard} from "../../features/widgets/designer/FreeCard"
import { RowView } from "./Rows"
import { Explain, visual } from "./Studio"
import {Action,Media} from "./Extras"
import { derive, exceeded } from "./formula";
import { pageOf } from "./pages";
import { useQuery } from "@tanstack/react-query";
import { OwnerContext, PortalContext } from "../../shared/core/portal";
import { request } from "../../shared/core/api";
import { stored } from "../../shared/core/storage";
import { clock, countdown, overview } from "../personal/module";
import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { GripVertical } from "lucide-react";
import { useSortable } from "../../shared/hooks/useSortable";
import { Trend } from "../../features/integrations/readings";
import { ToolStatus } from "../../features/apps/ToolStatus";
import { names, placement, tools, type Block, type Canvas, type Values } from "./model";
import "./canvas.css";

import {
  Cpu,
  Cloud,
  Star,
  Clock,
  HardDrive,
  MemoryStick,
  Zap,
  ChartSpline,
  Heart,
  StickyNote,
  Server,
} from "lucide-react";
export const symbols: Record<string, typeof Cpu> = {
  cpu: Cpu,
  cloud: Cloud,
  star: Star,
  clock: Clock,
  disk: HardDrive,
  memory: MemoryStick,
  energy: Zap,
  chart: ChartSpline,
  heart: Heart,
  note: StickyNote,
  server: Server,
};
function Mark({ name }: { name?: string }) {
  const Icon = name && Object.hasOwn(symbols, name) ? symbols[name] : null;
  return Icon ? (
    <Icon size={13} style={{ display: "inline", verticalAlign: "middle", marginRight: 5 }} />
  ) : null;
}
type Editing = {
  selected: number;
  select: (index: number) => void;
  resize: (i:number,span:number,rows:number)=>void;
  move: (from: number, to: number) => void;
};
type Props = { card: Canvas; values: Values; detailed?: boolean; editing?: Editing };

function LocalTime({ block: b }: { block: Block }) {
  const zone = useContext(PortalContext)?.clock.timezone || "Asia/Seoul";
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), b.field === "seconds" ? 1000 : 10000);
    return () => window.clearInterval(id);
  }, [b.field]);
  if (!b.content) return <span className="canvas-hint">날짜 선택</span>;
  const data: Record<string, unknown> =
    b.kind === "clock"
      ? clock({ config: { zone: b.content, seconds: b.field === "seconds" } })
      : countdown(zone, { config: { target_date: b.content } });
  return <strong>{String(data[b.field === "seconds" ? "time" : b.field] ?? "—")}</strong>;
}

function AppInfo({
  block: b,
  tool,
  interval,
}: {
  block: Block;
  tool: (typeof tools)[number];
  interval: number;
}) {
  const owner = useContext(OwnerContext);
  const { data, isError } = useQuery({
    queryKey: ["reading", owner, "personal", "apps"],
    queryFn: ({ signal }) => request("workspace", overview, { signal }),
    enabled: !!owner && !tool.local && (b.view === "count" || b.view === "updated"),
    staleTime: 5000,
    refetchInterval: Math.max(10, interval || 60) * 1000,
  });
  if (b.view === "name") return tool.name;
  if (b.view === "description") return tool.description;
  if (!tool.local && (b.view === "count" || b.view === "updated")) {
    if (isError || !data) return isError ? "조회 실패" : "불러오는 중…";
    const row = data[tool.id];
    if (b.view === "count") return (row?.count ?? 0) + "개 저장됨";
    return row ? new Date(row.updated * 1000).toLocaleDateString(displayLocale()) : "기록 없음";
  }
  if (tool.id === "music") {
    const count = (key: string) => {
      try {
        const rows = JSON.parse(stored("dock:music:" + key + ":" + owner) || "[]");
        return Array.isArray(rows) ? rows.length : 0;
      } catch {
        return 0;
      }
    };
    return "재생목록 " + count("queue") + "곡 · 좋아요 " + count("liked") + "곡";
  }
  return <ToolStatus tool={tool} interval={interval} />;
}

function Content({
  block: b,
  result,
  interval,
  detailed,
}: {
  block: Block;
  result?: Values[number];
  interval: number;
  detailed?: boolean;
}) {
  if (b.kind === "clock" || b.kind === "countdown") return <LocalTime block={b} />;
  if(b.kind==="text"&&b.format)return <Media block={b}/>
  if (b.kind === "text") return <span className="canvas-text">{b.content || "내용 입력"}</span>;
  if (b.kind === "app") {
    const tool = tools.find((t) => t.id === b.field);
    return (
      <>
        <span className="canvas-text">{tool && <AppInfo block={b} tool={tool} interval={interval} />}</span>
        {detailed && tool && <Link to={"?app=" + tool.id}>{tool.name} {tr("열기")}</Link>}
      </>
    );
  }
  if (result?.text != null) return <span className="canvas-text">{result.text}</span>;
  const unit = b.unit || result?.unit || "";
  const n = b.kind === "number" ? b.amount : result?.value;
  if (n == null || !Number.isFinite(n))
    return (
      <span className="canvas-hint" data-error={!!result?.error}>
        {result?.error || "—"}
      </span>
    );
  const value = n.toLocaleString(displayLocale(), {
    minimumFractionDigits: b.decimals,
    maximumFractionDigits: b.decimals,
  });
  const showLine = detailed || b.display === "trend";
  return (
    <>
      <strong title={value + unit}>
        {value}
        <small>{unit}</small>
      </strong>
      {b.display === "bar" && (
        <span className="canvas-track" title={value + " / " + b.maximum}>
          <i style={{ width: Math.min(100, Math.max(0, (100 * n) / b.maximum)) + "%" }} />
        </span>
      )}
      {showLine && b.display === "trend" && result?.sampled && result.samples?.length === 1 && (
        <small>다음 조회 대기</small>
      )}
      {showLine && result?.samples && <Trend values={result.samples} label={b.label + " 추이"} />}
    </>
  );
}

export function Card({ card, values, detailed, editing }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const { cols } = placement(card, width);
  const style = detailed ? card.detail : card.summary;
  return (
    <div className="canvas-container" ref={ref} data-designed={style?"true":undefined} data-border={style?.border} data-legend={style?.legend}
      style={style?{"--hz-text":style.size+"px","--hz-gap":style.gap+"px","--hz-pad":style.padding+"px",fontFamily:style.font} as CSSProperties:undefined}>
      {card.free&&!editing?<FreeCard design={card.free} card={card} values={values}/>:<>
      {card.collection&&!editing&&<RowView card={card} values={values} detailed={detailed}/>}
      {(!card.collection||editing||detailed)&&<Cells card={card} values={values} editing={editing} detailed={detailed} cols={style?Math.max(1,Math.min(style.columns,Math.floor(width/85))):detailed?1:cols} />}
      </>}
      {detailed && card.blocks.some((b) => b.kind === "weather") && (
        <p className="widget-attribution">
          <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
            Open-Meteo
          </a>
          {" · "}
          <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">
            GeoNames
          </a>
        </p>
      )}
    </div>
  );
}

function Cells({ card, values: readings, editing, detailed, cols }: Props & { cols: number }) {
  const values = derive(card, readings);
  const [tab,set]=useState("")
  const scope=detailed?"detail":"summary"
  const visible=(b:Block)=>editing||!b.visible||b.visible==="both"||b.visible===scope
  const any=card.blocks.some(visible)
  const pages=[...new Set(card.blocks.filter(b=>!any||visible(b)).map(pageOf))]
  const active=pages.includes(tab)?tab:pages[0]
  const ref = useRef<HTMLDivElement>(null);
  const dragged = useRef(-1);
  useSortable(ref, { kind: "blocks", disabled: !editing }, (_kind, _parent, ids) => {
    const from = dragged.current;
    const to = ids.indexOf(String(from));
    if (from >= 0 && to >= 0 && from !== to) editing?.move(from, to);
    dragged.current = -1;
  });
  return (
    <div
      ref={editing ? ref : undefined}
      className="canvas-grid"
      data-detail={!!detailed}
      data-design={!!editing}
      style={{ gridTemplateColumns: "repeat(" + cols + ",minmax(0,1fr))" }}
    >
      {!editing&&pages.length>1&&<div className="canvas-tabs">{pages.map(page=><button type="button" key={page} aria-pressed={active===page} onClick={e=>{e.stopPropagation();set(page)}}>{page}</button>)}</div>}
      {card.blocks.map((block, i) => (!any||visible(block))&&(editing||pageOf(block)===active)&&(
        <div
          key={i}
          className="canvas-cell"
          data-sort-id={String(i)}
          data-active={editing?.selected === i}
          data-warn={exceeded(block, values[i])}
          style={
            {
              "--ink": "var(--" + (exceeded(block, values[i]) ? block.warning || "red" : block.color) + ")",
              borderTop: block.divider ? "2px solid var(--ink)" : undefined,
              gridColumn: block.wide ? "1/-1" : "span "+Math.min(cols,block.span||1),
              gridRow: "span "+(block.rows||1),
            } as CSSProperties
          }
        >
          <span className="canvas-label">
            {editing && card.blocks.some((b) => b.kind === "formula") ? "ABCDEF"[i] + " · " : null}
            {editing && pages.length>1 && <span className="canvas-page-badge" title={pageOf(block)}>{pageOf(block)}</span>}
            {values[i]?.stale && (
              <span title={values[i].error}>
                마지막 정상 {new Date(values[i].measured!).toLocaleTimeString(displayLocale())} ·{" "}
              </span>
            )}
            <Mark name={exceeded(block,values[i])&&block.warningIcon||block.icon} />
            {block.label || "이름 입력"}
          </span>
          <Content block={visual(block,values[i])} result={values[i]} interval={card.refresh_interval} detailed={detailed} />
          {block.responsive&&(values[i]?.stale||values[i]?.error||exceeded(block,values[i]))&&<small>{values[i]?.stale?"수집 지연":block.diagnosis||"원본과 연결 상태를 확인하세요."}</small>}
          {detailed&&<Explain index={i} card={card} values={values}/>} 
          {!editing&&(block.action||block.jump)&&(!block.responsive||!block.alarm_only||values[i]?.stale||values[i]?.error||exceeded(block,values[i]))&&<Action block={block} pages={pages} set={set}/>}
          {detailed && (
            <small>
              {names[block.kind]}
              {block.kind === "clock" && " · " + block.content}
              {block.kind === "countdown" && " · " + block.content}
              {block.display === "trend" &&
                values[i]?.sampled &&
                " · 최근 조회 " + values[i]?.samples?.length + "회"}
              {block.display === "bar" && " · 최댓값 " + block.maximum}
            </small>
          )}
          {editing && (
            <>
              <button
                type="button"
                className="canvas-select"
                aria-label={(block.label || "항목") + " 편집"}
                aria-pressed={editing.selected === i}
                onClick={() => editing.select(i)}
              />
              <button
                type="button"
                className="reorder-handle"
                onPointerDown={() => {
                  dragged.current = i;
                }}
                aria-label={(block.label || "항목") + " 이동"}
                onKeyDown={(event) => {
                  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
                  event.preventDefault();
                  const to = i + (["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 1);
                  if (to >= 0 && to < card.blocks.length) editing.move(i, to);
                }}
              >
                <GripVertical size={14} />
              </button>
              <Resize name={block.label||"항목"} cols={cols} block={block} apply={(span,rows)=>editing.resize(i,span,rows)}/>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

function Resize({name,cols,block,apply}:{name:string;cols:number;block:Block;apply:(x:number,y:number)=>void}){
 const drag=useRef<{x:number;y:number;w:number;h:number;s:number;r:number}|null>(null)
 const span=block.wide?cols:Math.min(cols,block.span||1),rows=block.rows||1
 const fit=(s:number,r:number)=>apply(Math.min(cols,Math.max(1,s)),Math.min(4,Math.max(1,r)))
 return <button type="button" className="canvas-resizer" aria-label={name+" 크기 조절"} title={span+"열 × "+rows+"행 · 드래그하거나 방향키로 조절"}
 onPointerDown={e=>{
  e.preventDefault();e.stopPropagation()
  const cell=e.currentTarget.parentElement!
  e.currentTarget.setPointerCapture(e.pointerId)
  drag.current={x:e.clientX,y:e.clientY,w:(cell.offsetWidth+10)/span,h:(cell.offsetHeight+7)/rows,s:span,r:rows}
 }}
 onPointerMove={e=>{
  const p=drag.current
  if(!p)return
  const s=p.s+Math.round((e.clientX-p.x)/p.w),r=p.r+Math.round((e.clientY-p.y)/p.h)
  if(span!==s||r!==rows)fit(s,r)
 }}
 onLostPointerCapture={()=>{drag.current=null}}
 onKeyDown={e=>{
  if(!e.key.startsWith("Arrow"))return
  e.preventDefault();e.stopPropagation()
  fit(span+Number(e.key==="ArrowRight")-Number(e.key==="ArrowLeft"),rows+Number(e.key==="ArrowDown")-Number(e.key==="ArrowUp"))
 }}>◢</button>
}

