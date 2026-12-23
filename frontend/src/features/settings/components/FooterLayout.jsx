import { useRef, useState } from "react";
import { Activity, ArrowDown, ArrowUp, Clock3, CloudSun, GripVertical, Link2, LockKeyhole, LogOut, PanelsTopLeft, Pencil, Redo2, Settings2, Sun, Undo2 } from "lucide-react";
import { SortableList } from "../../../shared/core/forms";
import { tr } from "../../../shared/lib/locale";
import { historyStep, moveItem, sameLayout, snapshot } from "../../statusbar/footerLayout";
import { appUrl } from "../../../shared/lib/navigation";
import { countLabel } from "./Directory";

const builtins={
  fastlink:["빠른 링크",Link2], tabs:["탭 선택",PanelsTopLeft], weather:["날씨",CloudSun], clock:["시계 · 달력",Clock3],
  theme:["테마 전환",Sun], settings:["설정",Settings2], logout:["로그아웃",LogOut], edit:["화면 순서 편집 버튼",Pencil],
};
const required=new Set(["settings","logout"]);

export function FooterLayout({ui,save,refresh}) {
  const [member,asMember]=useState(false);
  const [expanded,expand]=useState(false);
  const list=useRef(null);
  const {order,hidden,metrics}=ui.state;
  const dirty=!sameLayout(ui.state,ui.saved);
  const entries=new Map(metrics.map(m=>["metric:"+m.id,m]));
  const label=key=>entries.get(key)?.name || tr(builtins[key]?.[0] || "모니터링");
  const visible=order.filter(key=>{
    const metric=entries.get(key);
    return !hidden.includes(key) && (!metric || metric.enabled && (!member || metric.audience==="all"));
  });
  function change(next,direction) {
    if (ui.busy || sameLayout(ui.state,next)) return;
    ui.history=historyStep(ui.history,snapshot(ui.state),next,direction);
    Object.assign(ui.state,snapshot(next));
    ui.notice="";
  }
  function move(key,step) {
    change({order:moveItem(order,key,step),hidden});
  }
  function reveal(key) {
    expand(true);
    requestAnimationFrame(()=>{
      const item=Array.from(list.current?.firstElementChild?.children||[]).find(row=>row.dataset.sortId===key);
      item?.querySelector(".reorder-handle")?.focus({preventScroll:true});
      item?.scrollIntoView({block:"nearest"});
    });
  }
  const controls=<div className="footer-save">
    <span role="status">{tr(dirty ? "저장 전 변경 사항" : "기본 배치")}</span>
    <button type="button" disabled={ui.busy || !ui.history.past.length} aria-label={tr("기본 배치 실행 취소")}
      title={tr("실행 취소")} className="icon-button" onClick={()=>change(ui.history.past.at(-1),"undo")}><Undo2 size={15}/></button>
    <button type="button" disabled={ui.busy || !ui.history.future.length} aria-label={tr("기본 배치 다시 실행")}
      title={tr("다시 실행")} className="icon-button" onClick={()=>change(ui.history.future.at(-1),"redo")}><Redo2 size={15}/></button>
    {dirty && <button type="button" className="secondary-button" disabled={ui.busy}
      onClick={()=>change(ui.saved)}>{tr("변경 취소")}</button>}
    <button type="button" disabled={ui.busy || !dirty || ui.conflict} className="primary-button" onClick={save}>{tr("하단바 구성 저장")}</button>
  </div>;
  return <div data-settings-anchor="footer-layout" className="settings-card roster-card footer-layout">
    <div className="card-heading">
      <h2>{tr("하단바 구성")}</h2>
      <a href={appUrl("?edit=1")} className="secondary-button">{tr("메인에서 순서 편집")}</a>
    </div>
    <div className="footer-audience" role="group" aria-label={tr("기본 하단바 미리보기")}>
      <button type="button" aria-pressed={!member} onClick={()=>asMember(false)}>{tr("관리자")}</button>
      <button type="button" aria-pressed={member} onClick={()=>asMember(true)}>{tr("일반 사용자")}</button>
      <small role="status">{countLabel(visible.length+"개 표시",visible.length+" visible")}</small>
    </div>
    <div className="footer-sample" aria-label={tr("표시 순서")}>
      {visible.map((key,i)=>{
        const Icon=builtins[key]?.[1] || Activity;
        return <button key={key} type="button" title={label(key)} onClick={()=>reveal(key)}>
          <Icon size={15}/><span>{label(key)}</span>{" "}<small>{i+1}</small>
          <span className="control-name"> · {tr("배치 편집")}</span>
        </button>;
      })}
    </div>
    <p className="settings-description">{tr("개인 설정 전의 기본 배치입니다. 미리보기에서 항목을 누르면 해당 위치로 이동합니다.")}</p>
    <details open={expanded} onToggle={event=>expand(event.currentTarget.open)}>
      <summary>{tr("순서와 표시 편집")} · {order.length}</summary>
      <p className="settings-description">{tr("손잡이를 드래그하거나 방향키로 이동하세요. 설정과 로그아웃은 항상 표시됩니다.")}</p>
      <div ref={list}>
        <SortableList className="footer-sort" order={{kind:"footer",disabled:ui.busy}}
          onReorder={(_,__,ids)=>change({order:ids,hidden})}>
          {order.map((key,i)=>{
            const fixed=required.has(key), name=label(key), metric=entries.get(key);
            return <article key={key} data-sort-id={key} data-hidden={hidden.includes(key)}>
              <button className="reorder-handle" disabled={ui.busy} aria-label={name+" "+tr("기본 순서 변경 · 위아래 방향키")}
                onKeyDown={event=>{
                  const step={ArrowUp:-1,ArrowDown:1,ArrowLeft:-1,ArrowRight:1,Home:"Home",End:"End"}[event.key];
                  if(!step)return;
                  event.preventDefault();
                  move(key,step);
                }}>
                <GripVertical size={16}/>{i+1}
              </button>
              <div className="roster-copy">
                <strong>{name}</strong>
                {metric && <small>{tr(!metric.enabled?"중지됨":metric.audience==="all"?"모든 사용자":"관리자만")}</small>}
              </div>
              <button aria-label={name+" "+tr("위로 이동")} disabled={!i || ui.busy} onClick={()=>move(key,-1)}><ArrowUp size={14}/></button>
              <button aria-label={name+" "+tr("아래로 이동")} disabled={i===order.length-1 || ui.busy} onClick={()=>move(key,1)}><ArrowDown size={14}/></button>
              {fixed ? <span className="footer-fixed" title={tr("필수 표시")}><LockKeyhole size={14}/>{tr("필수 표시")}</span> :
                <label><input type="checkbox" disabled={ui.busy} aria-label={name+" "+tr("표시")} checked={!hidden.includes(key)}
                  onChange={e=>change({order,hidden:e.target.checked ? hidden.filter(k=>k!==key) : [...hidden,key]})}/>{tr("표시")}</label>}
            </article>;
          })}
        </SortableList>
      </div>
    </details>
    {ui.conflict && <div className="footer-conflict" role="alert">{tr("다른 화면에서 기본 배치가 바뀌었습니다. 내 변경을 취소하고 새 배치를 불러올 수 있습니다.")}
      <button className="secondary-button" disabled={ui.busy} onClick={refresh}>{tr("최신 배치로 교체")}</button></div>}
    {controls}
  </div>;
}
