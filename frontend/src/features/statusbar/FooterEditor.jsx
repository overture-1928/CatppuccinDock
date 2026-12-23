import { useEffect, useRef } from "react";
import { History, PanelsTopLeft, SlidersHorizontal, X } from "lucide-react";
import { tr } from "../../shared/lib/locale";
import "./footer-edit.css";
export const extras = {
  recent: "최근 작업",
  rewind: "시점 되감기",
  indicators: "데스크톱과 승인 작업",
  tray: "진행 중인 작업",
  responses: "대응 알림",
};
export function FooterEditor({ h, active, set, visible, toggleRecent, busy }) {
  const ref=useRef(null);
  const trigger=useRef(null);
  useEffect(()=>{
    if(active) ref.current?.scrollIntoView({block:"nearest"});
  },[active]);
  const p=h.wave.data;
  const types=p.recent_types || [];
  const save=patch=>h.wave.save(patch,tr("하단바 설정을 저장했습니다."));
  const check=(key,label)=><label>
    <input type="checkbox" checked={!!p[key]} onChange={()=>save({[key]:!p[key]})}/>{tr(label)}
  </label>;
  const close=()=>{set("");trigger.current?.focus();};
  return <>
    <button type="button" ref={trigger} className="statusbar-widget" aria-expanded={!!active}
      onClick={()=>set(active ? "" : "bar")}>
      <SlidersHorizontal size={14}/>{tr("하단바 설정")}
    </button>
    {!!active && <div ref={ref} className="dock-footer-controls" onKeyDown={event=>{
      if(event.key==="Escape"){event.preventDefault();event.stopPropagation();close();}
    }}>
      <fieldset disabled={busy || h.pending}>
        <legend><History size={14}/>{tr("최근 작업")}</legend>
        <div>
          <label><input type="checkbox" checked={visible} onChange={()=>toggleRecent(!visible)}/>{tr("표시")}</label>
          <label>{tr("최대 개수")}
            <select value={p.recent_limit} onChange={event=>save({recent_limit:Number(event.target.value)})}>
              {Array.from({length:20},(_,i)=><option key={i}>{i+1}</option>)}
            </select>
          </label>
          {check("recent_caption","이름과 개수")}
          {check("recent_always","기록이 없어도 표시")}
        </div>
        <div>{["북마크","앱","화면"].map((t,i)=>
          <label key={t} title={types.length===1 && types.includes(t)?tr("한 종류 이상 선택하세요."):undefined}>
            <input type="checkbox" checked={types.includes(t)} disabled={types.length===1 && types.includes(t)}
              onChange={()=>save({recent_types:types.includes(t)?types.filter(a=>a!==t):[...types,t]})}/>
            {tr(["북마크 탭","앱","캘린더·위젯"][i])}
          </label>)}
        </div>
      </fieldset>
      <fieldset disabled={busy || h.pending}>
        <legend><PanelsTopLeft size={14}/>{tr("하단바")}</legend>
        <div>
          <label>{tr("간격")}
            <select value={p.footer_spacing} onChange={event=>save({footer_spacing:event.target.value})}>
              {["기본","촘촘하게","넓게"].map(v=><option key={v} value={v}>{tr(v)}</option>)}
            </select>
          </label>
          {check("footer_pins","고정한 앱·위젯")}
        </div>
        <div>
          {Object.entries({music:"음악",status:"서비스 상태",automation:"자동화 현황"}).map(([id,label])=>(
            <label key={id}>
              <input type="checkbox" checked={h.footerItems.includes(id)} onChange={event=>{
                const items=event.target.checked?[...h.footerItems,id]:h.footerItems.filter(k=>k!==id);
                h.save({footer:!!items.length,footer_items:items});
              }}/>{tr(label)}
            </label>
          ))}
        </div>
        <small>{tr("상태 항목은 해당 작업이나 기록이 생기면 나타납니다.")}</small>
      </fieldset>
      <button type="button" className="statusbar-widget" aria-label={tr("하단바 설정 닫기")} onClick={close}><X size={16}/></button>
    </div>}
  </>;
}
