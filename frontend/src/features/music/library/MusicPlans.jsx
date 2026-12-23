import {useState,useMemo} from "react";
import {useQuery} from "@tanstack/react-query";
import {ArrowLeftRight,Clock3,Undo2} from "lucide-react";
import {api} from "../../../shared/lib/api";
import {useCenter} from "../../dock/center/useHub";
import {onDay,shift} from "../../apps/math";
import {minuteOf} from "../../calendar/calendarSlots";
import {useLengths} from "./MusicPrefs";
import {validId} from "../music";
import {sourceKey} from "../../workspace/media/playlist";
import {safeRead} from "../../dock/companion/changes";
import {matchFeature} from "../../dock/insights/features";
import {fitMusic,listReview,toggleTracks} from "./musicPlans";
import {Sheet} from "../../dock/companion/Sheet";

export function MusicPlans(props){
  const [panel,set]=useState("");
  const close=()=>set("");
  return <>
    <button onClick={()=>set("시간 맞춤 재생")}><Clock3 size={14}/>시간 맞춤 재생</button>
    {!!props.compare&&<button disabled={props.lists.length<2} title="플레이리스트 두 개를 비교합니다" onClick={()=>set("목록 간 동기화")}><ArrowLeftRight size={14}/>목록 간 동기화</button>}
    {panel&&<Sheet title={panel} close={close}>{panel==="시간 맞춤 재생"?<Timed {...props} close={close}/>:<Synchronize shelf={props.shelf} lists={props.lists} close={close}/>}</Sheet>}
  </>;
}

function Timed({lookup,lists,library,queue,personal,liked,lengths,temporary,close}){
  const h=useCenter();
  const [source,pick]=useState(queue.length?"queue":"all"),[minutes,time]=useState(25),[meeting,follow]=useState(false);
  const calendar=useQuery({queryKey:["workspace",h.owner,"calendar"],enabled:meeting,queryFn:({signal})=>api("workspace/calendar",{signal}),staleTime:30000});
  const events=[0,1].flatMap(n=>(calendar.data?.records||[]).map(e=>onDay(e,shift(h.date,n))).filter(e=>e?.time)
    .map(e=>({...e,remaining:n*1440+minuteOf(e.time)-minuteOf(h.clockTime.slice(0,5))})));
  const next=events.filter(e=>e.remaining>0).sort((a,b)=>a.remaining-b.remaining)[0];
  const budget=meeting?Math.min(180,Math.max(0,(next?.remaining||0)-1)):minutes;
  const pool=source==="queue"?queue:source==="all"?personal:source==="liked"?liked:lists.find(l=>"list/"+l.id===source)?.tracks||[];
  const [measured,set]=useState({}),[excluded,exclude]=useState([]);
  const omit=new Set(excluded);
  const known=useMemo(()=>{
    const saved=safeRead("dock:length:"+h.owner,{});
    return pool.map(t=>({...t,duration:t.duration||library.durations[sourceKey(t)]||lengths?.[t.id]||saved[t.id]||measured[t.id]}));
  },[pool,h.owner,library.durations,lengths,measured]);
  const missing=known.filter(t=>validId(t.id)&&!t.duration&&!Object.hasOwn(measured,t.id)).slice(0,50);
  const query=useLengths(h.owner,missing,false);
  async function measure(){
    const result=await query.refetch();
    if(!result.isError)set(previous=>({...previous,...Object.fromEntries(missing.map(t=>[t.id,result.data[t.id]||0]))}));
  }
  const plan=useMemo(()=>fitMusic(known.filter(t=>!excluded.includes(t.id)),budget*60),[known,budget,excluded]);
  return <div className="ds-stack">
    <div className="ds-line">
      <select aria-label="선곡 범위" value={source} onChange={e=>{pick(e.target.value);exclude([])}}>
        <option value="queue">대기열</option><option value="all">내 음악 전체</option><option value="liked">좋아요</option>
        {lists.map(l=><option key={l.id} value={"list/"+l.id}>{l.name}</option>)}
      </select>
      <label>재생 시간(분)<input type="number" disabled={meeting} min={1} max={180} value={minutes} onBlur={()=>{if(!minutes)time(1)}} onChange={e=>time(e.target.value===""?"":Math.min(180,Math.max(1,Math.floor(e.target.value))))}/></label>
      <label><input type="checkbox" checked={meeting} onChange={e=>follow(e.target.checked)}/>다음 일정까지</label>
    </div>
    {meeting&&<small>{calendar.isFetching?"일정 확인 중…":calendar.isError?"일정을 불러오지 못했습니다.":next?next.title+" · "+next.time+" 시작 · 1분 여유, 최대 180분":"오늘과 내일 예정된 일정이 없습니다."}</small>}
    <strong>{budget}분 중 {Math.floor(plan.seconds/60)}분 {plan.seconds%60}초 · {plan.rows.length}곡</strong>
    <small>길이 미확인 {plan.unknown}곡 제외 · 광고와 로딩 시간에 따라 종료 시각이 달라질 수 있습니다.</small>
    {lookup&&missing.length>0&&<button disabled={query.isFetching} onClick={measure}>
      {query.isFetching?"재생 시간 조회 중…":query.isError?"재생 시간 다시 조회":"YouTube에서 "+missing.length+"곡 길이 확인"}
    </button>}
    <div className="fc-tracks">{plan.rows.map(t=><div key={t.id}>
      <span>{t.title} · {t.artist}</span><small>{Math.floor(t.duration/60)}분 {Math.floor(t.duration%60)}초</small>
      <button type="button" aria-label={t.title+" 이번 선곡에서 제외"} onClick={()=>exclude([...excluded,t.id])}>제외</button>
    </div>)}</div>
    {excluded.length>0&&<div className="fc-record">
      <div className="fc-result"><small>이번 선곡에서 제외 · {excluded.length}곡</small><button onClick={()=>exclude([])}>모두 복원</button></div>
      <div className="fc-chips">{known.filter(t=>omit.has(t.id)).map(t=><button key={t.id} aria-label={t.title+" 선곡에 다시 포함"} onClick={()=>exclude(excluded.filter(id=>id!==t.id))}>{t.title}<Undo2 size={13}/></button>)}</div>
    </div>}
    {!plan.rows.length&&<small>조건에 맞는 곡이 없습니다. 시간을 늘리거나 길이가 확인된 곡을 선택하세요.</small>}
    <small>마지막 곡이 끝나면 원래 대기열을 일시정지 상태로 복원합니다.</small>
    <button className="cp-primary" disabled={!plan.rows.length||query.isFetching||meeting&&(calendar.isError||calendar.isFetching)} onClick={()=>{temporary(plan.rows,true);close()}}>이 구성으로 임시 재생</button>
  </div>;
}

function Synchronize({lists,shelf,close}){
  const h=useCenter();
  const [ids,set]=useState(()=>lists.slice(0,2).map(l=>l.id));
  const [checked,mark]=useState([]),[query,search]=useState("");
  const [a,b]=ids.map(id=>lists.find(l=>l.id===id));
  const comparison=useMemo(()=>a&&b?listReview(a.tracks,b.tracks):null,[a,b]);
  if(!comparison)return <small>목록이 변경되었습니다. 창을 닫고 다시 선택하세요.</small>;
  const {common,send,receive}=comparison;
  const pick=(rows,n)=>rows.filter(r=>checked.includes(n+r.track.id)).map(r=>r.track);
  const plusB=pick(send,"a"),plusA=pick(receive,"b");
  const overflow=a.tracks.length+plusA.length>200||b.tracks.length+plusB.length>200;
  const matches=t=>matchFeature({section:t.title,label:t.artist||""},query.trim());
  async function apply(){
    const next=lists.map(l=>l===a?{...l,tracks:[...l.tracks,...plusA]}:l===b?{...l,tracks:[...l.tracks,...plusB]}:l);
    if(await shelf.save({lists:next},"선택한 곡을 두 목록에 반영했습니다."))close();
  }
  return <div className="ds-stack">
    <div className="ds-line">{ids.map((id,i)=><select aria-label={"비교할 목록 "+(i+1)} key={i} value={id} onChange={e=>{set(ids.map((v,j)=>i===j?e.target.value:v));mark([])}}>
      {lists.map(l=><option key={l.id} disabled={ids[1-i]===l.id} value={l.id}>{l.name}</option>)}</select>)}
      <input type="search" aria-label="비교할 곡 검색" placeholder="제목 또는 아티스트" value={query} onChange={e=>search(e.target.value)}/></div>
    {!!common.length&&<details className="dx-group"><summary>같은 곡 {common.length}개</summary>
      <div className="fc-tracks">{common.filter(matches).map(t=><div key={t.id}><span>{t.title} · {t.artist}</span></div>)}</div>
    </details>}
    <div className="fc-tracks fc-sync">{[[send,"a",a,b,plusB],[receive,"b",b,a,plusA]].map(([rows,key,from,to,added])=>{
      const visible=rows.filter(r=>matches(r.track));
      const keys=visible.map(r=>key+r.track.id);
      const remaining=200-to.tracks.length-added.length;
      const all=keys.length>0&&keys.every(id=>checked.includes(id));
      const remove=all||remaining<=0;
      const canRemove=keys.some(id=>checked.includes(id));
      const action=remove?"검색 결과 해제":"검색 결과 선택";
      return <section key={key}>
        <div className="fc-sync-head"><div><b>{from.name} → {to.name}</b>
          <small>{visible.length}곡 표시 · {added.length}곡 선택 · {Math.max(0,remaining)}곡 더 추가 가능</small></div>
          {keys.length>0&&<button disabled={remove&&!canRemove} aria-label={to.name+"에 추가할 "+action}
            onClick={()=>mark(remove?checked.filter(id=>!keys.includes(id)):toggleTracks(checked,keys,remaining))}>{action}</button>}
        </div>
        {!visible.length&&<small>{rows.length?"검색 결과가 없습니다.":"추가할 곡이 없습니다."}</small>}
        {visible.map(({track,other})=><label key={track.id}><input type="checkbox" checked={checked.includes(key+track.id)}
          disabled={remaining<=0&&!checked.includes(key+track.id)} onChange={()=>mark(toggleTracks(checked,[key+track.id],remaining))}/>
          <span>{track.title} · {track.artist}{other&&<small>다른 버전 후보 · {other.title}</small>}</span></label>)}
      </section>;
    })}</div>
    <div className="fc-result"><small>목록마다 최대 200곡까지 뒤에 추가합니다. 기존 순서는 유지됩니다.</small>
      {!!checked.length&&<button onClick={()=>mark([])}>모두 해제</button>}</div>
    {overflow&&<small role="alert">목록별 최대 200곡입니다. 추가할 곡 수를 줄이세요.</small>}
    {h.notice?.error&&<small role="alert">{h.notice.message}</small>}
    <button className="cp-primary" disabled={h.busy||overflow||!plusA.length&&!plusB.length} onClick={apply}>선택한 {plusA.length+plusB.length}곡 반영</button>
  </div>;
}
