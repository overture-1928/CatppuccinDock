import {tr} from "../../shared/lib/locale.js";
import {Adaptive} from "../dock/insights/Display"
import { useEffect, useId, useLayoutEffect, useRef, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { usePanelPresence } from "../../shared/hooks/disclosureMotion";
import {popWidget} from "./pop";
import { Pin, X, ExternalLink } from "lucide-react";
import type { Instance, Renderer, Summary } from "./contracts";

export type OpenCard = { id:string; pinned:boolean } | null;
export type CardProps = {
  item:Instance; title:string; inline?:boolean; rich?:boolean; subtitle?:string; renderer:Renderer;
  editing:boolean; open:OpenCard; setOpen:Dispatch<SetStateAction<OpenCard>>;
};

export function selection(summary:Summary, config:Instance["config"]) {
  const chosen = Array.isArray(config.summary_fields) ? config.summary_fields : [];
  const valid = chosen.filter(key => Object.hasOwn(summary.fields,key));
  return valid.length ? valid : [Object.keys(summary.fields)[0]];
}

export function SummaryOptions({summary, config, onChange}:{
  summary:Summary; config:Instance["config"]; onChange:(fields:string[])=>void;
}) {
  const [first, second] = selection(summary,config);
  const entries = Object.entries(summary.fields);
  return <fieldset className="summary-options">
    <legend>{tr("요약 카드에 표시할 내용")}</legend>
    <label>{tr("대표 정보")}<select aria-label={tr("대표 정보")} value={first} onChange={e => {
      const next = e.currentTarget.value;
      onChange(second && second!==next ? [next,second] : [next]);
    }}>
      {entries.map(([key,name]) => <option key={key} value={key}>{tr(name)}</option>)}
    </select></label>
    <label>{tr("추가 정보")}<select aria-label={tr("추가 정보")} value={second ?? ""} onChange={e => onChange([first,e.currentTarget.value].filter(Boolean))}>
      <option value="">{tr("없음")}</option>
      {entries.filter(([key]) => key!==first).map(([key,name]) => <option key={key} value={key}>{tr(name)}</option>)}
    </select></label>
    <small>{tr("카드에 마우스를 올리면 상세 정보가 보이고 누르면 고정됩니다.")}</small>
  </fieldset>;
}

export function WidgetDetail({card, data, error, stale, body, controls, recovery}: {
  card:CardProps; data?:unknown; error?:string; stale?:string; body?:ReactNode; controls?:ReactNode; recovery?:ReactNode;
}) {
  const {item, title, subtitle, renderer, editing, open, setOpen} = card;
  const interactive = item.widget_type==="hub.view" || item.widget_type === "custom.canvas" && (!!item.config.free || Array.isArray(item.config.blocks)
    && item.config.blocks.some(block => block?.action || block?.jump || block?.page || block?.format==="query"));
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const timer = useRef<number>(0);
  const id = useId();
  const visible = !editing && open?.id===item.id;
  const pinned = visible && open?.pinned;
  const present = usePanelPresence(visible, panel, trigger);
  function cancel() { window.clearTimeout(timer.current); }
  function leave() {
    cancel();
    timer.current = window.setTimeout(() => setOpen(old => old?.id===item.id && !old.pinned ? null : old),220);
  }
  function close() { cancel(); setOpen(null); }
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!visible) return;
    const anchor = trigger.current!, el = panel.current!;
    function place() {
      const box=anchor.getBoundingClientRect();
      const width=el.offsetWidth, height=el.offsetHeight;
      const {innerWidth:w, innerHeight:h}=window;
      const right = box.right+width+20 <= w, left = box.left-width-20 >= 0;
      const x = right ? box.right+8 : left ? box.left-width-8 : box.left+(box.width-width)/2;
      const y = left || right ? box.top : box.bottom+height+20 <= h ? box.bottom+8 :
        box.top >= height+20 ? box.top-height-8 : (h-height)/2;
      el.style.left=Math.max(10,Math.min(w-width-10,x))+"px";
      el.style.top=Math.max(10,Math.min(h-height-10,y))+"px";
    }
    function outside(e:PointerEvent) {
      if (!anchor.contains(e.target as Node) && !el.contains(e.target as Node)) setOpen(null);
    }
    function escape(e:KeyboardEvent) {
      if (e.key==="Escape") {
        e.preventDefault();
        setOpen(null);
        anchor.focus({preventScroll:true});
      }
    }
    place();
    if (pinned) el.focus({preventScroll:true});
    const resize=new ResizeObserver(place);
    resize.observe(el);
    window.addEventListener("resize",place);
    document.addEventListener("scroll",place,true);
    document.addEventListener("pointerdown",outside,true);
    document.addEventListener("keydown",escape,true);
    return () => {
      resize.disconnect();
      window.removeEventListener("resize",place);
      document.removeEventListener("scroll",place,true);
      document.removeEventListener("pointerdown",outside,true);
      document.removeEventListener("keydown",escape,true);
    };
  },[visible,pinned,setOpen]);

  const summary = renderer.summary;
  const fields = summary && selection(summary,item.config);
  const values = data !== undefined && summary?.values(data,item);
  const message = error ? <p role="alert">{error}</p> : data===undefined ? <p role="status">{tr("불러오는 중…")}</p> : null;
  if(card.inline)return <><div className="widget-body">{message}{recovery}
    {data!==undefined && renderer.render(data,item)}</div>{controls}</>;
  return <>
    <div className="widget-body widget-compact">
      {stale ? <small className="reading-stale" title={error}>{stale}</small> : message}
      {data !== undefined && <Adaptive item={item} data={data}>{card.rich ? <div inert={!interactive}>{renderer.render(data,item)}</div> : renderer.compact ? renderer.compact(data,item)
        : typeof values==="string" ? <p role="alert">{values}</p> : fields && values
        ? <div className="widget-reading"><strong>{values[fields[0]]}</strong>
            {fields[1] && <span className="widget-secondary">{values[fields[1]]}</span>}</div>
        : renderer.render(data,item)}</Adaptive>}
    </div>
    {!editing && <button className="widget-trigger" data-interactive={interactive} ref={trigger} aria-label={title+" "+tr("상세 보기")}
      aria-haspopup="dialog" aria-expanded={visible} aria-controls={visible ? id : undefined}
      onPointerEnter={e => {
        if(e.pointerType!=="mouse") return;
        cancel();
        timer.current = window.setTimeout(() => setOpen(old => old?.pinned ? old : {id:item.id!,pinned:false}),180);
      }}
      onPointerLeave={leave}
      onClick={() => { cancel(); setOpen(pinned ? null : {id:item.id!,pinned:true}); }}/>}
    {present && createPortal(<section inert={!visible} role="dialog" tabIndex={-1} id={id} ref={panel}
      aria-label={title+" "+tr("상세 정보")} className="widget-detail-panel" data-pinned={!!pinned}
      onPointerEnter={cancel} onPointerLeave={leave}
      onPointerDown={e => {if (!pinned && !(e.target as Element).closest("button,a")) setOpen({id:item.id!,pinned:true});}}
      onClick={e => {if ((e.target as Element).closest(".resource-details")) close();}}>
      <header><div><small>{subtitle}</small><h3 title={title}>{title}</h3></div>
        {item.id&&<button aria-label={title+" "+tr("별도 창에서 열기")} title={tr("별도 창에서 열기")} onClick={()=>popWidget(item.id)}><ExternalLink size={16}/></button>}
        {pinned && <Pin size={14} aria-label={tr("고정됨")}/>}
        <button aria-label={tr("상세 보기 닫기")} onClick={close}><X size={17}/></button>
      </header>
      <div className="widget-body">{message}{recovery}
        {data!==undefined && (body ?? renderer.render(data,item))}
      </div>
      {controls}
    </section>,document.body)}
  </>;
}
