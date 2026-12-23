import Canvas,{CopyApp} from "./Canvas";
import {locationFlags} from "./canvas";
import "./canvas.css";
import {surface} from "./atelier";
import {WidgetWizard} from "./Atelier";
import Batch from "../../bookmarks/tools/Batch";
import {Fragment,useState} from "react";
import {matchFeature} from "../../dock/insights/features";
import {LayoutGrid,PanelRight,PanelTop,PanelBottom,Settings2, Star, Pin, ExternalLink, History, SkipBack, Play, Pause, SkipForward, Volume2, Shuffle, Repeat, PanelsTopLeft} from "lucide-react";
import {apps} from "../../apps/catalog";
import {useCenter} from "../../dock/center/useHub";
import {useCompanion,hidden} from "../../dock/companion/context";
import {screens, levels, dateApps} from "../../dock/companion/views";
import {WindowList,Visibility} from "./Widgets";
import Versions from "../../dock/companion/Versions";
import {findServer} from "../designer/Chart";
import {SummaryCard} from "../../dock/companion/Rail";

export function identify(h,id,index){
  const item=index?index.get(id):h.board.dashboard.data?.widgets.find(w=>"widget-"+w.id===id);
  const spec=h.board.catalog.data?.[item?.widget_type];
  const tool=apps.find(a=>a.id===(item?.widget_type==="personal.app"?item.config.target_app:id));
  return {id,name:item?.title||tool?.name||spec?.name,item,spec,tool,server:findServer(h,item)};
}
function open(h,c,row){
  c.close();
  if(row.tool)h.openTool(row.tool.id);
  else if(row.item){h.forge.inspectWidget(row.item.id);h.setPanel("위젯 상세");}
}
export function Placement({draft,patch}){
  const h=useCenter(),id=draft.id,row=identify(h,id);
  const slot=h.board.bookmarks.query.data?.tiles.find(t=>t.i===id);
  const [side,showSide]=useState(false);
  const preview=surface(draft,side?"rail":"home");
  const level=side?draft.rail_level||"summary":draft.level||"auto";
  const Icon=row.tool?.icon||PanelsTopLeft;
  const enabled=draft.screens||Object.keys(screens);
  const names=draft.apps||[];
  const toggle=(values,key,checked)=>checked?[...values,key]:values.filter(v=>v!==key);
  return <>
    <div className="cx-preview" data-kind={level} style={{"--cx-accent":draft.accent?"var(--"+draft.accent+")":row.tool?.color||"var(--mauve)"}}>
      <div className="cx-preview-tabs">
        <small>미리보기 · {levels[level]||"공간에 맞춤"}</small>
        <button type="button" aria-pressed={!side} onClick={()=>showSide(false)}>북마크</button>
        <button type="button" aria-pressed={side} onClick={()=>showSide(true)}>오른쪽</button>
      </div>
      <div><Icon size={20}/>
        {level!=="icon"&&<span className="dx-preview-value">
          {!hidden(preview,"title")&&<strong>{row.name}</strong>}
          {id==="music"?<small>{h.music?.title||"음악 플레이어"} {!hidden(preview,"artist")&&h.music?.artist&&" · "+h.music.artist}</small>:<small><SummaryCard row={row} rule={draft}/></small>}
        </span>}
      </div>
      {id==="music"&& !["icon","summary"].includes(level)&&<div className="cx-preview-controls">
        {!hidden(preview,"cover")&&<i/>}
        {!hidden(preview,"extra")&&<Shuffle size={14}/>}<SkipBack size={16}/>
        {h.music?.playing?<Pause size={20}/>:<Play size={20}/>}<SkipForward size={16}/>
        {!hidden(preview,"extra")&&<Repeat size={14}/>}
        {!hidden(preview,"level")&&<><Volume2 size={14}/><b/></>}
        {!hidden(preview,"next")&&<small>다음 곡</small>}
      </div>}
    </div>
    <h4>표시 위치</h4>
    <div className="cp-options">
      <label><input type="checkbox" disabled={!slot} checked={!!slot&&draft.home!==false} onChange={e=>patch({home:e.target.checked})}/>북마크</label>
      <label><input type="checkbox" checked={draft.library??!!row.item} onChange={e=>patch({library:e.target.checked})}/>위젯 탭</label>
      <label><input type="checkbox" checked={draft.footer??!!slot?.footer} onChange={e=>patch({footer:e.target.checked})}/>하단바</label>
      <label><input type="checkbox" checked={!hidden(draft,"rail")&&(draft.rail??slot?.side??!!slot)} onChange={e=>patch({rail:e.target.checked,hide:toggle(draft.hide,"rail",!e.target.checked)})} aria-label="다른 화면의 오른쪽 요약"/>오른쪽 요약</label>
      <label><input type="checkbox" checked={!!draft.top} onChange={e=>patch({top:e.target.checked})}/>상단바</label>
    </div>
    <div className="cp-row">
      <label>북마크 크기 <select value={draft.level||"auto"} onChange={e=>{showSide(false);patch({level:e.target.value})}}>
        <option value="auto">자동</option>{Object.entries(levels).map(([v,label])=><option key={v} value={v}>{label}</option>)}
      </select></label>
      <label>오른쪽 크기 <select value={draft.rail_level||"summary"} onChange={e=>{showSide(true);patch({rail_level:e.target.value})}}>
        {Object.entries(levels).map(([v,label])=><option key={v} value={v}>{label}</option>)}
      </select></label>
    </div>
    <div className="cp-options">
      <label><input type="checkbox" checked={!!draft.favorite} onChange={e=>patch({favorite:e.target.checked})}/>위젯 즐겨찾기</label>
      <label><input type="checkbox" checked={!!draft.pinned} onChange={e=>patch({pinned:e.target.checked})}/>오른쪽 맨 위 고정</label>
      {dateApps.includes(row.tool?.id)&&<label><input type="checkbox" checked={!!draft.follow_date} onChange={e=>patch({follow_date:e.target.checked})}/>캘린더 날짜 따라가기</label>}
    </div>
    {(draft.rail??slot?.side??!!slot)&&!hidden(draft,"rail")&&<details className="cx-displays"><summary>오른쪽에 표시할 화면 · {enabled.map(k=>screens[k]).join(", ")||"없음"}</summary>
      <div className="cp-options">{Object.entries(screens).map(([v,label])=><label key={v}>
        <input type="checkbox" checked={enabled.includes(v)} onChange={e=>patch({screens:toggle(enabled,v,e.target.checked)})}/>{label}</label>)}</div>
      {enabled.includes("tools")&&<><small>선택한 앱에서만 표시합니다. 선택을 비우면 모든 앱에서 표시합니다.</small>
        <div className="cp-options cx-apps">{apps.filter(a=>a.id!==row.tool?.id).map(a=><label key={a.id}>
          <input type="checkbox" checked={names.includes(a.id)} onChange={e=>patch({apps:toggle(names,a.id,e.target.checked)})}/>{a.name}</label>)}</div></>}
    </details>}
    {id==="music"&&<small>재생 중인 YouTube 영상은 재생 공간을 유지합니다.</small>}
  </>;
}

function describe(t){
  if(!t)return "기본값";
  return [levels[t.level]||"자동", t.home===false?"북마크 숨김":"북마크 표시",t.rail!==false&&!hidden(t,"rail")?"오른쪽 "+(levels[t.rail_level]||"요약"):"오른쪽 숨김", t.favorite&&"즐겨찾기",t.pinned&&"고정",t.top&&"상단바",t.footer&&"하단바",t.library&&"위젯 탭",t.follow_date&&"날짜 연동"].filter(Boolean).join(" · ");
}

function changes(before,after){
  const names={watch:"장애 감지",fallback:"교체 위젯",group:"서버 전환 그룹",top:"상단바",rail:"오른쪽",parts:"화면별 구성",accent:"강조색",height:"높이",priority:"우선순위",format:"하단바 표시",refresh:"갱신 주기",screens:"화면",apps:"앱 선택",hide:"표시 요소",tint:"앨범 색상",adaptive:"상태 강조",motion:"효과",duration:"전환 시간",metric:"지표",limit:"임계값",below:"조건",until_tab:"탭 한정",expires:"만료 시간"};
  return Object.entries(names).filter(([k])=>JSON.stringify(before?.[k])!==JSON.stringify(after?.[k]))
    .map(([,name])=>name).join(", ");
}

export default function Manager({tab,id,favorites,canvasOpen,restore,returnTo}){
  const h=useCenter(),c=useCompanion();
  const [q,search]=useState(restore?.q||""),[status,filter]=useState(restore?.status||(favorites?"즐겨찾기":"전체")),[placing,place]=useState("");
  const [area,scope]=useState(restore?.area||"");
  const [kind,group]=useState(restore?.kind||"전체 유형"),[canvas,toggle]=useState(!!canvasOpen);
  if(!c.data)return <small>표시 설정을 불러오는 중…</small>;
  const board=h.board.bookmarks,layout=board.query.data;
  const slots=layout?.tiles||[];
  const ids=new Set([...slots.map(s=>s.i),...(h.board.dashboard.data?.widgets||[]).map(w=>"widget-"+w.id),...apps.map(a=>a.id)]);
  const index=new Map((h.board.dashboard.data?.widgets||[]).map(w=>["widget-"+w.id,w]));
  const all=[...ids].map(k=>identify(h,k,index)).filter(r=>r.name);
  const rows=all.filter(r=>!r.item||r.item.enabled);
  if(tab==="변경 이력")return <><Versions name="companion" book={c} title="위젯 설정"/>
    <small>최근 40건의 표시 설정입니다. 복원하면 해당 위젯만 변경됩니다.</small>
    {!c.data.history.length&&<p>아직 변경한 설정이 없습니다.</p>}
    {[...c.data.history].reverse().map((v,i)=>{
      const row=rows.find(r=>r.id===v.id);
      return <div key={i} className="cp-row"><span><strong>{row?.name||"삭제된 위젯"}</strong> · {new Date(v.at).toLocaleString("ko-KR")}
        <small>{describe(v.before)} → {describe(v.after)}</small>
        {v.before&&v.after&&changes(v.before,v.after)&&<small>변경 항목 · {changes(v.before,v.after)}</small>}</span>
        <button disabled={!row||h.busy} onClick={()=>c.save({tiles:[...c.data.tiles.filter(t=>t.id!==v.id),...(v.before?[v.before]:[])]})}><History size={14}/>변경 전 복원</button>
      </div>;
    })}
  </>;
  if(tab==="빠른 작업"){
    const row=identify(h,id),t=c.tile(id);
    return <div className="cx-actions">
      <button onClick={()=>open(h,c,row)}><ExternalLink size={15}/>{row.tool?"앱 열기":"상세 보기"}</button>
      <button onClick={()=>c.show({tab:"위젯 설정",id,name:row.name,server:row.server,returnTo})}><Settings2 size={15}/>표시 설정</button>
      <button onClick={()=>c.update(id,{favorite:!t.favorite})}><Star size={15}/>{t.favorite?"즐겨찾기 해제":"즐겨찾기 추가"}</button>
      <button onClick={()=>c.update(id,{pinned:!t.pinned})}><Pin size={15}/>{t.pinned?"상단 고정 해제":"오른쪽 상단 고정"}</button>
      {row.tool&&<CopyApp row={row} done={()=>c.show({tab:"위젯 관리"})}/>}
      {row.item&&<button onClick={()=>{c.close();h.board.showWidgets(true);h.board.setIntent({action:"create",picker:{copy:{...row.item,id:null,title:(row.name+" 복사본").slice(0,80)},type:row.item.widget_type}})}}>복제 후 변경</button>}
      {row.server&&<button onClick={()=>c.show({tab:"서비스 분석",server:row.server.id,report:[row.server.id]})}>지표 내보내기</button>}
      {row.server&&<button onClick={()=>c.show({tab:"서비스 분석",server:row.server.id})}>서비스 종합 보기</button>}
    </div>;
  }
  const slotsById=new Map(slots.map(s=>[s.i,s]));
  const positions=[["home","북마크",LayoutGrid],["library","위젯 탭",PanelsTopLeft],["top","상단바",PanelTop],["footer","하단바",PanelBottom],["rail","오른쪽",PanelRight]];
  function locations(row){
    const flags=locationFlags(c.tile(row.id),slotsById.get(row.id),row.item);
    return positions.filter(([k])=>flags[k]);
  }
  const type=r=>r.tool?"앱":r.item?.integration_id||r.spec?.integration?"서비스":"커스텀";
  const list=rows.filter(r=>{
    if(kind!=="전체 유형"&&type(r)!==kind)return false;
    if(area&&!locationFlags(c.tile(r.id),slotsById.get(r.id),r.item)[area])return false;
    if(q.trim()&&!matchFeature({section:r.server?.name||"",label:r.name,original:[r.tool?.name,r.spec?.name,r.server?.provider].filter(Boolean).join(" ")},q))return false;
    if(status==="즐겨찾기")return c.tile(r.id).favorite;
    if(status==="오류")return r.server?.error||r.item?.integration_id&&!r.server;
    return status==="전체"||!!locations(r).length===(status==="배치됨");
  });
  const filtered=q||area||kind!=="전체 유형"||status!=="전체";
  const reset=()=>{search("");scope("");filter("전체");group("전체 유형");place("")};
  function details(e,row,tab){
    const sheet=e.currentTarget.closest(".cp-sheet");
    const restore={q,status,area,kind,id:row.id,action:tab,scroll:sheet.scrollTop,offset:sheet.querySelector(".cx-manager").scrollTop};
    sheet.scrollTop=0;
    c.show({tab,id:row.id,name:row.name,server:row.server,returnTo:{tab:"위젯 관리",restore}});
  }
  function position(r,k){
    const t=c.tile(r.id),slot=slotsById.get(r.id);
    if(k==="home"&&!slot){
      board.update.mutate({revision:layout.revision,tiles:[...slots,{i:r.id,x:0,y:Math.max(0,...slots.map(v=>v.y+v.h)),side:false,w:12,h:r.id==="music"?5:3}]},
        {onSuccess:()=>{if(t.home===false)c.update(r.id,{home:true});place("")}});
      return;
    }
    const value=!locationFlags(t,slot,r.item)[k];
    c.update(r.id,{[k]:value,...(k==="rail"&&value?{hide:(t.hide||[]).filter(v=>v!=="rail")}:{})});
    place("");
  }
  if(canvas&&layout)return <>
    <button aria-expanded="true" onClick={()=>toggle(false)}><LayoutGrid size={15}/> 편집기 닫기</button>
    <Canvas key={h.device} rows={rows} layout={layout}/>
  </>;
  const filters=<div className="ca-filters"><div className="at-manage"><input aria-label="관리할 위젯 검색" placeholder="위젯·앱·서버 검색" type="search" value={q} onChange={e=>search(e.target.value)}/><select aria-label="위젯 유형" value={kind} onChange={e=>group(e.target.value)}>{["전체 유형","앱","서비스","커스텀"].map(t=><option key={t}>{t}</option>)}</select>
      <select aria-label="위젯 배치 위치" value={area} onChange={e=>{scope(e.target.value);if(status==="미배치")filter("전체")}}>
        <option value="">모든 위치</option>
        {positions.map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select>
      <WidgetWizard/>
    </div>
    <nav className="cp-tabs">{["전체","배치됨","미배치","즐겨찾기","오류"].map(k=><button key={k} aria-pressed={status===k} onClick={()=>{filter(k);if(k==="미배치")scope("")}}>{k}</button>)}</nav>
    {filtered&&<div className="fc-result"><small role="status">{rows.length}개 중 {list.length}개</small>
      <button type="button" onClick={reset}>필터 초기화</button></div>}
    </div>;
  const controls=<Fragment key="controls">
    <button disabled={!layout} aria-expanded={canvas} onClick={()=>toggle(!canvas)}><LayoutGrid size={15}/> {canvas?"편집기 닫기":"독 배치 편집기"}</button>
    <div className="ca-groups"><details className="dx-group"><summary>독 크기와 지표 표시</summary>
      <label><input type="checkbox" checked={c.data.auto_fit} disabled={h.busy} onChange={e=>c.save({auto_fit:e.target.checked})}/>높이가 부족할 때 북마크 위젯을 페이지로 나누기</label>
      <label>북마크 최소 공간<select value={c.data.reserve||120} onChange={e=>c.save({reserve:+e.target.value,auto_fit:true})}>{[60,120,180,240,300,360].map(v=><option value={v} key={v}>{v}px</option>)}</select></label>
      <label><input type="checkbox" checked={c.data.compact_empty!==false} onChange={e=>c.save({compact_empty:e.target.checked})}/>빈 위젯 자동 축소</label>
      <label><input type="checkbox" checked={!!c.data.group_metrics} onChange={e=>c.save({group_metrics:e.target.checked})}/>연동 지표를 종합 카드로 묶기</label>
    </details>
    <details className="dx-group"><summary>상단바와 하단바 순서</summary>
      <small>높은 숫자가 앞에 표시됩니다. 공간이 부족하면 우선순위가 낮은 위젯을 더보기에 모읍니다.</small>
      {rows.filter(r=>locations(r).some(([k])=>["top","footer"].includes(k))).map(r=><div key={r.id} className="ds-line">
        <span>{r.name}</span>
        {positions.slice(2,4).map(([k,label])=><button key={k} onClick={()=>position(r,k)} aria-pressed={locations(r).some(([v])=>v===k)}>{label}</button>)}
        <select aria-label={r.name+" 표시 우선순위"} value={c.tile(r.id).priority||0} onChange={e=>c.update(r.id,{priority:+e.target.value})}>{Array.from({length:10},(_,i)=><option key={i}>{i}</option>)}</select></div>)}
    </details>
    <Batch rows={rows}/></div>
    <Visibility rows={all} slots={slots}/>
    {!!c.data.order.length&&<button onClick={()=>c.save({order:[]})}>오른쪽 순서를 북마크 배치 순서로 복원</button>}
  </Fragment>;
  const matches=<Fragment key="matches">
    {!list.length&&<small>표시할 항목이 없습니다. 검색어나 배치 위치를 확인하세요.</small>}
    <WindowList rows={list} restore={restore} filters={JSON.stringify([q,kind,status,area])}>{row=>{
      const t=c.tile(row.id),flags=locations(row);
      if(placing===row.id)return <div key={row.id} className="cp-row cc-location">
        <b>{row.name}</b>
        {positions.map(([k,label,Icon])=><button key={k} title={label} aria-label={k==="home"&&!slotsById.has(row.id)?"북마크에 배치":label} aria-pressed={flags.some(f=>f[0]===k)} disabled={board.update.isPending||h.busy} onClick={()=>position(row,k)}><Icon size={15}/><span>{label}</span></button>)}
        <button onClick={()=>place("")}>취소</button></div>;
      return <div key={row.id} className="cp-row" data-widget={row.id}>
        <button title={row.name+" 즐겨찾기"} aria-pressed={!!t.favorite} disabled={h.busy} onClick={()=>c.update(row.id,{favorite:!t.favorite})}><Star size={14}/></button>
        <button className="cx-title" onClick={()=>open(h,c,row)}>{row.name}<small>{type(row)} · {flags.length?flags.map(f=>f[1]).join(" · "):"미배치"}</small></button>
        <button disabled={!layout||board.update.isPending} onClick={()=>place(row.id)}>배치</button>
        <button aria-label={row.name+" 빠른 작업"} data-action="빠른 작업" onClick={e=>details(e,row,"빠른 작업")}>⋯</button>
        <button aria-label={row.name+" 표시 설정"} data-action="위젯 설정" onClick={e=>details(e,row,"위젯 설정")}><Settings2 size={15}/></button>
      </div>;
    }}</WindowList>
    {board.update.error&&<small role="alert">{board.update.error.message}</small>}
  </Fragment>;
  return <>{filters}{filtered?[matches,controls]:[controls,matches]}</>;
}
