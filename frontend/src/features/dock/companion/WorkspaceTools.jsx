import {useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {useCenter} from "../center/useHub";
import {useCompanion} from "./context";
import {useBook} from "../../apps/collections/book";
import {safeRead} from "./changes";
import {loadDraft} from "../editor/draft";
import {dateOffset,deadlines,widgetLimits} from "./planning";
import {api} from "../../../shared/lib/api";
import {apps} from "../../apps/catalog";
import {onDay} from "../../apps/math";
import {ask} from "../../../shared/core/confirm";

const draftBooks={"companion":"위젯 설정","work-modes":"작업 환경","music-shelf":"음악 보관함",fleet:"장비 이력"};
function RecoveryRow({name,label}){
  const h=useCenter(),client=useQueryClient();
  const cached=client.getQueryData(["unsaved",h.owner,name]);
  const book=useBook(h.owner,!!(cached||loadDraft(h.owner,name)),h.perform,name);
  if(!book.draft)return null;
  const {source,patch,at,persisted}=book.draft;
  return <article className="fc-record">
    <strong>{label} · {new Date(at).toLocaleString("ko-KR")}</strong>
    <small>{Object.keys(patch).map(k=>({tiles:"위젯",lists:"플레이리스트",equipment:"장비",modes:"구성",formulas:"계산식",preferences:"곡 설정",sessions:"재생 순서",spaces:"공간",routes:"전환 규칙"}[k]||k)).join(" · ")} · {persisted?"이 탭에 임시 저장":"메모리에만 저장됨"}</small>
    {book.data&&source.revision!==book.data.revision&&<small>저장된 버전이 바뀌었습니다. 충돌 시 변경할 항목을 선택합니다.</small>}
    <div className="ds-line">
      {book.error?<button onClick={book.retry}>연결 다시 확인</button>:<button disabled={!book.data||h.busy} onClick={book.recover}>저장 다시 시도</button>}
      <button disabled={h.busy} onClick={async()=>{if(await ask(label+"의 미저장 변경을 버릴까요?"))book.discard()}}>초안 버리기</button>
    </div>
  </article>;
}
export function RecoveryList(){
  const h=useCenter(),c=useCompanion();
  const gridKey="dock:grid-draft:"+h.owner+":"+h.device;
  const [grid]=useState(()=>{try{return JSON.parse(sessionStorage.getItem(gridKey))?.tiles}catch{return null}});
  const prefix="dock:view-draft:"+h.owner+":";
  const [ids]=useState(()=>{
    try{return Object.keys(localStorage).filter(k=>k.startsWith(prefix)&&safeRead(k,null)?.patch).map(k=>k.slice(prefix.length))}catch{return []}
  });
  return <div className="ds-stack">
    <small>저장에 실패한 설정은 이 탭에서 새로고침한 뒤에도 다시 시도할 수 있습니다. 탭을 닫기 전에 저장하세요.</small>
    <div className="fc-recover">{Object.entries(draftBooks).map(([key,label])=><RecoveryRow key={key} name={key} label={label}/>)}
      {Array.isArray(grid)&&<button onClick={()=>c.show({tab:"위젯 관리",canvasOpen:true})}>독 배치 편집 계속 · 위젯 {grid.length}개</button>}
      {ids.map(id=>{
        const item=h.board.dashboard.data?.widgets.find(w=>"widget-"+w.id===id);
        const name=item?.title||apps.find(a=>a.id===id)?.name||id;
        return <button key={id} onClick={()=>c.settings(id,name,h.services.find(s=>s.id===item?.integration_id))}>{name} 표시 설정 계속</button>;
      })}
    </div>
  </div>;
}

function Upcoming(){
  const h=useCenter(),c=useCompanion(),book=useBook(h.owner,h.ready,h.perform,"fleet");
  const [expanded,toggle]=useState(false);
  const rows=deadlines(book.data?.equipment||[],h.plus.prefs.devices,h.date);
  if(!rows.length&&!book.error)return null;
  return <div className="fc-record">
    {book.error&&<button onClick={()=>book.retry()}>점검 일정 다시 불러오기</button>}
    <strong>점검·만료 일정 · 지연 및 7일 이내 {rows.length}건</strong>
    {(expanded?rows:rows.slice(0,4)).map((r,i)=><small key={i} data-warn={r.date<=h.date}>{r.date} · {r.name} · {r.type}{r.date<h.date?" 지연":""}</small>)}
    {rows.length>4&&<button aria-expanded={expanded} onClick={()=>toggle(!expanded)}>{expanded?"접기":"일정 "+(rows.length-4)+"건 더보기"}</button>}
    <button onClick={()=>c.show({tab:"서비스 분석",section:"장비·용량"})}>장비 이력 보기</button>
  </div>;
}

function historyList(key){
  const rows=safeRead(key,[]);
  return Array.isArray(rows)?rows:[];
}

export function Weekly(){
  const h=useCenter(),c=useCompanion(),[offset,set]=useState(0);
  const now=h.date,end=dateOffset(now,-offset*7),start=dateOffset(end,-6);
  const calendar=useQuery({queryKey:["workspace",h.owner,"calendar"],queryFn:({signal})=>api("workspace/calendar",{signal}),staleTime:30000});
  const inRange=d=>d&&d>=start&&d<=end;
  const day=new Intl.DateTimeFormat("sv-SE",{timeZone:h.page.clock.timezone||"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"});
  const bookmarks=c.visits.enabled?historyList(c.visits.key).filter(row=>Array.isArray(row)&&Number.isFinite(row[1])&&Math.abs(row[1])<=8640000000000000&&inRange(day.format(row[1]))):null;
  const songs=safeRead("dock:monthly:"+h.owner+":opt",false)?historyList("dock:listen-log:"+h.owner).filter(v=>inRange(v?.day)):null;
  const tasks=h.today.tasks.filter(t=>inRange(t.due));
  const dates=Array.from({length:7},(_,i)=>dateOffset(start,i));
  const events=calendar.data?.records;
  const issues=h.events.filter(e=>e.kind==="alarm"&&inRange(day.format(e.at*1000)));
  return <section className="ds-stack">
    <div className="ds-line"><button disabled={offset>=3} onClick={()=>set(offset+1)}>이전 7일</button><strong>{start} – {end}</strong>
      <button disabled={!offset} onClick={()=>set(offset-1)}>다음 7일</button></div>
    <div className="fc-cards">
      <article><small>북마크 열기</small><strong>{bookmarks?bookmarks.length+"회":"기록 꺼짐"}</strong>
        {bookmarks&&<small>서로 다른 링크 {new Set(bookmarks.map(([id])=>id)).size}개</small>}</article>
      <article><small>음악 재생</small><strong>{songs?songs.length+"회":"기록 꺼짐"}</strong>
        {songs&&<small>서로 다른 곡 {new Set(songs.map(t=>t.track?.id)).size}곡</small>}</article>
      <article><small>마감 할 일 완료</small><strong>{tasks.filter(t=>t.done).length} / {tasks.length}건</strong>
        <small>일정 {events?dates.reduce((sum,d)=>sum+events.filter(r=>onDay(r,d)).length,0)+"건":calendar.isError?"조회 실패":"조회 중…"}</small></article>
      <article><small>장애 알림</small><strong>{issues.length}건</strong><small>현재 오류 서비스 {h.services.filter(s=>s.error).length}개</small></article>
    </div>
    {!offset&&<Upcoming/>}
    <small>이 기기에 남은 이용 기록과 계정의 현재 일정·알림을 사용합니다. 기록이 꺼진 항목은 집계하지 않습니다.</small>
  </section>;
}

export function Projection({mode,app,day,time,failure}){
  const h=useCenter(),c=useCompanion();
  const [device,set]=useState(""),[where,place]=useState("home");
  const other=useQuery({queryKey:["bookmark-grid",h.owner,device],enabled:!!device&&device!==h.device,
    queryFn:()=>api("dashboard/bookmarks?device="+device),staleTime:30000});
  const slots=((!device||device===h.device)?h.board.bookmarks.query.data:other.data)?.tiles;
  const rules=new Map([...c.data.tiles,...(mode?.tiles||[])].map(r=>[r.id,r]));
  const widgets=h.board.dashboard.data?.widgets||[];
  const item=id=>widgets.find(w=>"widget-"+w.id===id);
  const name=id=>apps.find(a=>a.id===id)?.name||item(id)?.title||h.board.catalog.data?.[item(id)?.widget_type]?.name||id;
  const at=Date.now()+Date.parse(day+"T"+time+"Z")-Date.parse(h.date+"T"+h.clockTime.slice(0,5)+"Z");
  const keys=new Set([...(slots||[]).map(t=>t.i),...rules.keys()]);
  return <div className="fc-record">
    <div className="ds-line">
      <select aria-label="미리 볼 기기" value={device} onChange={e=>set(e.target.value)}>
        <option value="">현재 기기</option><option value="desktop">데스크톱</option><option value="tablet">태블릿</option><option value="mobile">모바일</option>
      </select>
      <select aria-label="미리 볼 위치" value={where} onChange={e=>place(e.target.value)}>
        <option value="home">북마크</option><option value="today">캘린더 오른쪽</option><option value="tools">앱 오른쪽</option><option value="widgets">위젯 오른쪽</option>
      </select>
    </div>
    {mode&&<small>{mode.name}의 표시 규칙을 이 기기 배치에 적용합니다. 저장된 위치는 배치 불러오기에서 따로 적용합니다.</small>}
    <small>배치와 표시 규칙 기준 예상입니다. 스택·일시 숨김·화면 크기에 따라 실제 모습은 달라질 수 있습니다.</small>
    {!slots?<small>{other.isError?"기기 배치를 가져오지 못했습니다.":"불러오는 중…"}</small>:!keys.size?<small>배치한 위젯이 없습니다.</small>:[...keys].map(id=>{
      const rule=rules.get(id)||{},slot=slots.find(t=>t.i===id),reasons=widgetLimits(rule,at,h.activeTab,where,app);
      if(item(id)?.enabled===false)reasons.push("사용 중지");
      if(where==="home"?!slot:!(rule.rail??slot?.side??!!slot))reasons.push("미배치");
      if(where==="tools"&&app===id||where==="today"&&id==="calendar")reasons.push("본문에서 열림");
      const fallback=failure&&failure===rule.watch&&rule.fallback;
      const eligible=fallback&&(!!item(fallback)||apps.some(a=>a.id===fallback))&&!widgetLimits(rules.get(fallback)||{},at,h.activeTab,"",app).length&&item(fallback)?.enabled!==false;
      return <div className="ds-line" key={id}><span>{name(id)}</span>
        <small>{reasons.length?reasons.join(" · "):eligible?"대체 → "+name(fallback):"표시"}</small></div>;
    })}
  </div>;
}
