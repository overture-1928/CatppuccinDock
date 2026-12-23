import {DateField} from "../../../shared/ui/DateField";
import {SectionTabs} from "../../dock/companion/SectionTabs";
import {ask} from "../../../shared/core/confirm";
import {useState} from "react";
import {useCenter} from "../../dock/center/useHub";
import {useCompanion} from "../../dock/companion/context";
import {apps} from "../../apps/catalog";
import {uid} from "../../apps/kit";
import {timings} from "../../dock/companion/timing";
import {arrangement} from "../../dock/companion/changes";
import {applies,resolveAddress} from "../../operations/monitoring/signals";
import DeviceData from "../../dock/companion/DeviceData";
import Versions from "../../dock/companion/Versions";
import {LayoutDiff} from "./Widgets";

function Modes({simulate}){
  const h=useCenter(), c=useCompanion(), book=h.modes, data=book.data;
  const grid=h.board.bookmarks, slots=grid.query.data?.tiles||[];
  const empty={name:"",start:"",end:"",app:"",days:[],trigger:"",service:""};
  const [form,set]=useState(empty);
  const causes={music:"음악 재생 중",meeting:"일정 진행 중",failure:"서비스 장애"};
  const [expanded,expand]=useState(false);
  const [check,review]=useState("");
  const source=data.modes.find(r=>r.id===check);
  const target=source&&arrangement(slots,source.layout,source.layout.map(t=>t.i));
  function patch(k,v){set({...form,[k]:v})}
  async function add(){
    const ids=new Set([...slots.map(s=>s.i),...c.data.tiles.map(t=>t.id)]);
    const tiles=[...ids].map(id=>({id,...c.data.tiles.find(t=>t.id===id),
      footer:c.data.tiles.find(t=>t.id===id)?.footer??!!slots.find(t=>t.i===id)?.footer}));
    const entry={...form,id:uid(),name:form.name.trim(),layout:slots,order:c.data.order,tiles};
    const modes=form.id?data.modes.map(m=>m.id===form.id?{...form,name:entry.name}:m):[...data.modes,entry];
    if(await book.save({modes},"위젯 조합을 저장했습니다.")){set(empty);expand(false)}
  }
  return <div className="ds-stack">
    <Simulator {...{h,c,data,causes,simulate}}/>
    <label>사용할 구성<select value={c.manual} onChange={e=>c.changeMode(e.target.value)}>
      <option value="auto">시간 또는 앱에 맞춰 전환</option><option value="base">기본 배치 유지</option>
      {data.modes.map(m=><option value={m.id} key={m.id}>{m.name}</option>)}
    </select></label>
    <small>현재 {c.mode?.name||"기본 배치"} · 조건이 겹치면 위쪽 구성을 우선합니다. 화면 편집 중에는 기본 설정을 사용합니다.</small>
    {data.modes.map((m,i)=><div key={m.id} className="ds-line">
      <span>{m.name}<small>{[causes[m.trigger],m.start&&m.start+"–"+m.end,m.app&&apps.find(a=>a.id===m.app)?.name,m.days.map(n=>"일월화수목금토"[n]).join("")].filter(Boolean).join(" · ")||"수동"} · {m.layout.length}개</small></span>
      {i>0&&<button title="최우선으로" onClick={()=>book.save({modes:[m,...data.modes.filter(t=>t!==m)]})}>↑</button>}
      <button onClick={()=>{set(m);expand(true);requestAnimationFrame(()=>document.getElementById("at-mode-name")?.focus())}}>수정</button>
      <button onClick={()=>review(m.id===check?"":m.id)}>배치 불러오기</button>
      <button onClick={async()=>{if(await ask(m.name+" 구성을 삭제할까요?")&&await book.save({modes:data.modes.filter(t=>t!==m)})&&c.manual===m.id)c.changeMode("base")}}>삭제</button>
    </div>)}
    {source&&<><LayoutDiff before={slots} after={target}/>
      <button disabled={!grid.query.data||grid.update.isPending} onClick={()=>{
        grid.update.mutate({...grid.query.data,tiles:target},{onSuccess:()=>{c.changeMode(source.id);review("")}});
      }}>이 기기에 배치하고 적용</button>
      {grid.update.error&&<small role="alert">{grid.update.error.message}</small>}</>}
    <details className="dx-group" open={expanded} onToggle={e=>expand(e.currentTarget.open)}><summary>{form.id?"구성 수정":"현재 구성으로 템플릿 만들기"}</summary><div className="ds-stack">
      <input id="at-mode-name" placeholder="구성 이름" maxLength={80} value={form.name} onChange={e=>patch("name",e.target.value)}/>
      <label>자동 전환<select value={form.trigger||""} onChange={e=>set({...form,trigger:e.target.value,service:""})}><option value="">시간과 앱 조건만</option>{Object.entries(causes).map(([id,x])=><option key={id} value={id}>{x}</option>)}</select></label>
      {form.trigger==="failure"&&<select aria-label="장애 감지 서비스" value={form.service||""} onChange={e=>patch("service",e.target.value)}><option value="">모든 서비스</option>{h.services.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select>}
      <label>앱 조건<select value={form.app} onChange={e=>patch("app",e.target.value)}><option value="">모든 화면</option>
        {apps.map(a=><option value={a.id} key={a.id}>{a.name}</option>)}</select></label>
      <div className="ds-line">{["start","end"].map((k,i)=><label key={k}>{i?"종료":"시작"}
        <DateField type="time" value={form[k]} onChange={e=>patch(k,e.target.value)}/></label>)}</div>
      <div className="ds-line">{[1,2,3,4,5,6,0].map(i=><button key={i} aria-pressed={form.days.includes(i)} onClick={()=>patch("days",form.days.includes(i)?form.days.filter(d=>d!==i):[...form.days,i])}>{"일월화수목금토"[i]}</button>)}</div>
      <small>자동 전환은 표시와 순서에 적용됩니다. 위치와 크기는 배치 불러오기에서 확인 후 적용하세요. 조건을 비우면 수동으로만 전환합니다.</small>
      <button className="cp-primary" disabled={!form.name.trim()||h.busy||!c.data||!grid.query.data||!form.id&&data.modes.length>=20||!!form.start!==!!form.end} onClick={add}>{form.id?"구성 수정 저장":"위젯 조합 저장"}</button>
      {form.id&&<button onClick={()=>{set(empty);expand(false)}}>취소</button>}
    </div></details>
    <label><input type="checkbox" checked={data.group} onChange={e=>book.save({group:e.target.checked})}/>오른쪽에서 앱과 서비스를 구분</label>
    <Versions book={book} name="work-modes" title="작업 환경"/>
  </div>
}

export function Routing({link}){
  const h=useCenter(),data=h.modes?.data;
  const [draft,set]=useState(null);
  const route=draft||data?.routes.find(t=>t.id===link.id)||{id:link.id,local:"",host:location.hostname,service:""};
  if(!data||link.managed)return null;
  const original=h.raw.tabs.flatMap(t=>t.categories.flatMap(g=>g.links)).find(l=>l.id===link.id)||link;
  const rows=data.routes.filter(t=>t.id!==link.id);
  return <details className="dx-group"><summary>네트워크와 서비스 상태에 따라 주소 선택</summary>
    <div className="ds-stack">
      <label>내부 주소<input type="url" value={route.local} onChange={e=>set({...route,local:e.target.value})}/></label>
      <label>내부에서 사용하는 독 호스트<input value={route.host} onChange={e=>set({...route,host:e.target.value})}/></label>
      <label>상태 확인<select value={route.service} onChange={e=>set({...route,service:e.target.value})}><option value="">호스트만 확인</option>
        {h.services.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <small>호스트가 다르거나 서비스가 응답하지 않으면 원래 주소를 사용합니다. 현재 연결 경로는 {resolveAddress(original,route,location.hostname,h.services,original).url===original.url?"기본 주소":"내부 주소"}입니다.
        <br/>{!route.local?"내부 주소 없음":route.host&&route.host.toLowerCase()!==location.hostname.toLowerCase()?"호스트 불일치 · "+location.hostname:route.service&&!h.services.some(s=>s.id===route.service&&s.at&&!s.error)?"상태 미수집 또는 연결 오류":"접속 조건 일치"}
        <br/>{resolveAddress(original,route,location.hostname,h.services,original).url}</small><small>입력한 조건으로 미리 확인합니다.</small>
      <div className="ds-line"><button disabled={!route.local||!(route.host||route.service)||h.busy} onClick={()=>h.modes.save({routes:[...rows,route]})}>경로 저장</button>
        {data.routes.length!==rows.length&&<button onClick={async()=>{if(await h.modes.save({routes:rows}))set(null)}}>자동 선택 해제</button>}</div>
    </div></details>
}
function Handoff(){
  const h=useCenter(), c=useCompanion(), book=h.modes, last=book.data.handoff;
  const [query,type]=useState(()=>c.transfer?.query||"");
  function send(){
    const m=h.music;
    const song=m?.publicId&&m.active?{id:m.publicId,title:m.title.slice(0,240),artist:(m.artist||"").slice(0,160)}:null;
    book.save({handoff:{at:Date.now(),view:h.board.view,app:h.board.target||"",tab:h.activeTab||"",
      day:h.today.selectedDate||"",server:c.server,at_metric:Math.floor(h.chartTime||0),query,song,
      offset:song?Math.floor(m.position?.()||0):0}},"다른 기기에서 불러올 준비가 됐습니다.");
  }
  function load(){
    c.setServer(last.server);h.setChartTime(last.at_metric||null);
    if(last.view==="tools"&&last.app)h.openTool(last.app);
    else {
      h.switchSurface(last.view);
      if(last.view==="bookmarks"){
        const i=h.page.tabs.findIndex(t=>t.id===last.tab);
        if(i>=0)h.selectTab(i);
      }
      if(last.day)h.today.selectDate(last.day);
    }
    c.close();
    if(last.query)h.openSearch({query:last.query});
  }
  return <div className="ds-stack"><small>같은 계정으로 열린 다른 기기에서 화면, 탭, 선택한 서버와 날짜를 불러옵니다. 로컬 파일은 제외합니다.</small>
    <label>함께 보낼 검색어<input maxLength={180} value={query} onChange={e=>type(e.target.value)} placeholder="선택 사항"/></label>
    <div className="ds-line"><button onClick={send} disabled={h.busy}>현재 작업 보내기</button>
      <button onClick={()=>book.retry()}>새로고침</button></div>
    {last&&<><span>{new Date(last.at).toLocaleString("ko-KR")} · {apps.find(a=>a.id===last.app)?.name||({today:"캘린더",bookmarks:"북마크",widgets:"위젯",tools:"앱"})[last.view]}</span>
      <div className="ds-line"><button onClick={load}>작업 이어받기</button>
        {last.song&&<button onClick={()=>{c.close();h.desk.setCue({action:"cue",track:last.song,offset:last.offset});h.openTool("music")}}>{last.song.title} 이어 듣기</button>}
        <button onClick={()=>book.save({handoff:null})}>전송 기록 지우기</button></div></>}
  </div>
}

import {Projection,Weekly,RecoveryList} from "../../dock/companion/WorkspaceTools";
export default function Studio({initial,simulate}){
  const h=useCenter(), [tab,set]=useState(initial||"상황별 구성");
  if(h.shield||h.forge.masked)return <small>개인 화면을 해제해 주세요.</small>;
  if(!h.modes?.data)return <button onClick={()=>h.modes.retry()}>작업 환경 불러오기</button>;
  return <>
    <SectionTabs label="작업 환경 항목" names={["상황별 구성","기기 간 이어하기","실행 성능","주간 활동","작업 초안"]} value={tab} select={set}/>
    {tab==="주간 활동"?<Weekly/>:tab==="작업 초안"?<RecoveryList/>:tab==="상황별 구성"?<Modes simulate={simulate}/>:tab==="실행 성능"?<Timings/>:<Handoff/>}
  </>;
}
function Timings(){
  const {owner}=useCenter();
  const [samples,set]=useState(()=>timings(owner));
  return <div className="ds-stack"><DeviceData/><small>이 브라우저에서 관찰한 최근 위젯 요청과 화면 갱신 시간입니다.</small>
    {Object.entries(samples).map(([k,v])=><div className="ds-line" key={k}><span>{k}</span><small>{v.ms}ms · {v.count}회</small></div>)}
    <button onClick={()=>set(timings(owner))}>측정 결과 갱신</button></div>
}

function Simulator({h,c,data,causes,simulate}){
  const [date,day]=useState(h.date),[time,clock]=useState(h.clockTime?.slice(0,5)||"09:00");
  const [app,open]=useState(""),[trigger,set]=useState(""),[service,pick]=useState("");
  const [freeze,setFreeze]=useState(true);
  const matched=data.modes.filter(m=>applies(m,date,time,app,r=>r.trigger===trigger&&(!r.service||r.service===service)));
  const explain=m=>[m.name,causes[m.trigger],m.start&&m.start+"~"+m.end,m.app,m.days.map(i=>"일월화수목금토"[i]).join("")].filter(Boolean).join(" · ");
  return <section className="dx-group">
    <div className="ds-line"><b>{c.mode?.name||"기본 배치"}</b>
      <button aria-pressed={!!c.locked} onClick={()=>c.lock(c.locked?null:{mode:c.mode,faults:freeze?c.faults:null})}>{c.locked?"잠금 해제":"현재 배치 잠금"}</button></div>
    <label><input type="checkbox" checked={freeze} disabled={!!c.locked} onChange={e=>setFreeze(e.target.checked)}/>잠금에 장애 위젯 교체 포함</label>
    <details><summary>장애 전환 대기 시간</summary><div className="ds-line">{[["delay","장애 지속"],["hold","복구 후 유지"]].map(([key,name])=><label key={key}>{name}
      <select value={c.data?.[key]||0} disabled={!c.data||h.busy} onChange={e=>c.save({[key]:+e.target.value})}>
        {[0,30,60,180,300,600,1800].map(v=><option key={v} value={v}>{v>0?v>=60?v/60+"분":v+"초":"즉시"}</option>)}</select></label>)}</div></details>
    <small>{c.locked?"잠금 유지 중":c.manual!=="auto"?"직접 선택한 구성":c.matches.length?"위에서 첫 번째로 맞는 조건을 적용합니다.":"일치하는 자동 전환 조건이 없습니다."}</small>
    {c.matches.map((m,i)=><small key={m.id}>{i+1}. {explain(m)}</small>)}
    <details open={simulate||undefined}><summary>작업 환경 시뮬레이션</summary>
      <div className="ds-line"><DateField aria-label="가정 날짜" type="date" value={date} onChange={e=>day(e.target.value)}/>
        <DateField aria-label="가정 시간" type="time" value={time} onChange={e=>clock(e.target.value)}/>
        <select aria-label="가정 앱" value={app} onChange={e=>open(e.target.value)}><option value="">북마크</option>{apps.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <select aria-label="가정 조건" value={trigger} onChange={e=>set(e.target.value)}><option value="">일반</option>{Object.entries(causes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
        {trigger==="failure"&&<select aria-label="가정 장애 서비스" value={service} onChange={e=>pick(e.target.value)}><option value="">서비스 선택</option>{h.services.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>}
      </div>
      <small>예상 순서 · {matched.map(explain).join(" → ")||"기본 배치"}</small>
      {date&&time&&c.data&&<Projection mode={matched[0]} app={app} day={date} time={time} failure={trigger==="failure"?service:""}/>}
      <button disabled={!date||!time||h.editing||trigger==="failure"&&!service} onClick={()=>{c.simulate({mode:matched[0],failure:trigger==="failure"?service:""});c.close()}}>화면에서 30초 미리보기</button>
    </details>
  </section>
}
