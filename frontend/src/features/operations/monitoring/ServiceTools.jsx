import {resolve} from "../../widgets/registry";
import {switchedItem} from "../../bookmarks/tools/History";
import {summary} from "../../dock/panels/metrics";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {eventService,fieldMatch} from "./analysis";
import {useCompanion} from "../../dock/companion/context";
import {useState,useEffect,useMemo} from "react";
import {api} from "../../../shared/lib/api";
import {useCenter} from "../../dock/center/useHub";
import {ask} from "../../../shared/core/confirm";

export function ServiceMove({server,services}){
  const h=useCenter(), [plan,review]=useState(null),[target,choose]=useState("");
  const cache=useQueryClient(), c=useCompanion();
  const modes=h.modes.data,links=h.linkup.data,dashboard=h.board.dashboard.data;
  const id=server.id;
  const choices=services.filter(s=>s.id!==id&&s.provider===server.provider);
  const name=choices.find(s=>s.id===target)?.name;
  if(!modes||!links||!dashboard||!choices.length)return null;
  const widgets=dashboard.widgets.filter(w=>w.integration_id===id||w.config?.blocks?.some(b=>b.server===id));
  const formulas=modes.formulas.filter(f=>[f.first.server,f.second?.server].includes(id));
  const bookmarks=new Set([...links.profiles.filter(p=>p.servers.includes(id)).map(p=>p.link),...links.bindings.filter(b=>[b.server,b.metric].includes(id)).map(b=>b.link),
    ...modes.routes.filter(r=>r.service===id).map(r=>r.id)]);
  async function move(){
    if(!name)return;
    if(plan&&!await ask(server.name+" → "+name+" · "+plan.changes.length+"곳의 연결을 변경할까요?"))return;
    await h.perform(async()=>{
      const result=await api("hub/wave/references",{method:"POST",body:JSON.stringify({kind:"service",old:id,new:target,digest:plan?.digest||""})});
      if(!plan){review(result);return}
      review(null);
      await Promise.all([h.board.dashboard.refetch(),cache.invalidateQueries({queryKey:["wave"]}),cache.invalidateQueries({queryKey:["hub"]}),cache.invalidateQueries({queryKey:["hub-feed"]}),cache.invalidateQueries({queryKey:["reading"]})]);
      c.setServer(target);c.close();
    },"");
  }
  return <details className="dx-group"><summary>서비스 연결 일괄 교체</summary>
    <small>위젯 {widgets.length}개 · 북마크 {bookmarks.size}개 · 계산식 {formulas.length}개와 관련 알림 정책 및 자동 전환 조건을 함께 옮깁니다. 원래 연결과 과거 기록은 유지됩니다.</small>
    <div className="ds-line"><select aria-label="교체할 연결" value={target} onChange={e=>{choose(e.target.value);review(null)}}><option value="">같은 종류의 서비스 선택</option>
      {choices.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select><button disabled={!name||h.busy||plan?.changes.length===0} onClick={move}>{plan?"일괄 교체":"변경 내용 확인"}</button></div>
    {name&&<ConnectionCheck key={target} from={server} to={choices.find(s=>s.id===target)} widgets={widgets}/>}
    {plan&&<><small>연결 변경 {plan.changes.length}곳 · 변경된 자동 기동은 꺼지며, 관련 자동화는 승인이 필요합니다.</small>
      <ul>{plan.changes.map((path,i)=><li key={i}>{path}</li>)}</ul><button onClick={()=>review(null)}>다시 확인</button></>}
  </details>
}

function ConnectionCheck({from,to,widgets}){
  const h=useCenter();
  const list=widgets.filter(w=>w.enabled&&w.integration_id===from.id);
  const [id,choose]=useState("");
  const item=list.find(w=>w.id===id)||list[0];
  const renderer=item&&resolve(item.widget_type,h.board.catalog.data?.[item.widget_type]);
  const [until,end]=useState(0),[minutes,duration]=useState(3),[log,push]=useState([]);
  const active=until>Date.now()&&!h.shield&&!h.forge.masked&&!h.local?.paused;
  const result=useQuery({
    queryKey:["connection-check",h.owner,from.id,to.id,item?.id,h.board.dashboard.data.revision],
    enabled:active&&!!item&&!!renderer?.load,refetchInterval:active?30000:false,refetchOnWindowFocus:false,retry:false,gcTime:0,
    queryFn:({signal})=>Promise.all([from,to].map(async server=>{
      const instance=server===from?item:switchedItem(item,to.id);
      const value=await renderer.load(instance,signal);
      if(value?._warning||value?.error)throw Error();
      return {...server,at:Date.now()/1000,error:false,metrics:summary(value,instance)};
    }))
  });
  useEffect(()=>{
    if(!until)return;
    const timer=setTimeout(()=>end(0),Math.max(0,until-Date.now()));return ()=>clearTimeout(timer);
  },[until]);
  useEffect(()=>{
    if(!active||(!result.dataUpdatedAt&&!result.errorUpdatedAt))return;
    const stamp=Math.max(result.errorUpdatedAt,result.dataUpdatedAt);
    const [a,b]=result.data||[];
    const diff=Object.entries(a?.metrics||{}).flatMap(([key,v])=>{
      const next=b.metrics[fieldMatch(key,Object.keys(b.metrics))];
      return Number.isFinite(next)&&Number.isFinite(v)?[[key,Math.abs(next-v)]]:[];
    });
    push(old=>old.at(-1)?.stamp===stamp?old:[...old,{stamp,ok:!result.isError&&!!diff.length,diff:result.isError?[]:diff}].slice(-120));
  },[result.dataUpdatedAt,result.errorUpdatedAt]);
  const samples=log.filter(s=>s.ok),fields=[...new Set(samples.flatMap(s=>s.diff.map(([k])=>k)))];
  return <>
    {item&&renderer?.load&&<div className="ds-line">
      <select aria-label="검증할 위젯" disabled={active} value={item.id} onChange={e=>{choose(e.target.value);push([])}}>{list.map(w=><option key={w.id} value={w.id}>{w.title||w.widget_type}</option>)}</select>
      <button disabled={result.isFetching} onClick={()=>result.refetch()}>양쪽 서버 조회</button>
      <select aria-label="검증 기간" disabled={active} value={minutes} onChange={e=>duration(+e.target.value)}>{[1,3,5,15,30].map(m=><option value={m} key={m}>{m}분</option>)}</select>
      <button onClick={()=>{if(active)end(0);else{push([]);end(Date.now()+minutes*60000)}}}>{active?"검증 중지":"연속 검증"}</button>
      {active&&<small>이 창에서 30초마다 조회 · {new Date(until).toLocaleTimeString()} 종료</small>}
      {!!log.length&&<small>유효 표본 {samples.length}/{log.length}회 · {fields.map(k=>{const v=samples.flatMap(s=>s.diff.filter(([key])=>key===k).map(([,d])=>d));return k+" 평균 절대차 "+(v.reduce((a,b)=>a+b,0)/v.length).toFixed(2)}).join(" · ")}</small>}
      {result.isError&&<small role="alert">양쪽 서버에서 이 위젯의 지표를 읽을 수 없습니다.</small>}
    </div>}
    <CompareConnection from={result.isError?{...from,error:true}:result.data?.[0]||from} to={result.isError?{...to,error:true}:result.data?.[1]||to}/>
  </>
}
function CompareConnection({from,to}){
  const keys=Object.keys(to.metrics||{}),rows=Object.entries(from.metrics||{});
  return <div className="dx-group"><strong>교체 전 지표 비교</strong>
    <small>마지막 수집값 · {from.name} → {to.name} · 차이</small>
    <small>{[from,to].map(s=>s.at?new Date(s.at*1000).toLocaleTimeString():"미수집").join(" → ")} · 신뢰도 {from.error||to.error||!rows.length||!keys.length||!from.at||!to.at?"판단 보류":Math.abs(from.at-to.at)>60||Math.min(from.at,to.at)<Date.now()/1000-300?"낮음":rows.every(([k])=>keys.includes(k))?"높음":"필드 확인 필요"}</small>
    {(from.error||to.error||!rows.length||!keys.length)&&<small>정상 수집한 값이 부족해 호환성을 확인할 수 없습니다.</small>}
    {rows.map(([key,v])=>{
      const match=fieldMatch(key,keys),next=to.metrics?.[match];
      return <div key={key} className="cp-reading"><span>{key}{match&&match!==key?" → "+match+" (이름 다름)":""}</span>
        <small>{v} → {match?next+" · Δ "+Number((next-v).toFixed(3)):"필드 없음"}</small></div>
    })}</div>
}
export function LastGood({server,series}){
  if(!server.error)return null;
  const good=(series[server.id]||[]).findLast(([,o])=>Object.values(o).some(Number.isFinite));
  return <div className="at-warning"><b>현재 연결 오류</b>
    {good?<small>마지막 정상 수집 · {new Date(good[0]*1000).toLocaleString()} · {Object.entries(good[1]).filter(([,n])=>Number.isFinite(n)).slice(0,5).map(([k,n])=>k+" "+n).join(" / ")}</small>:<small>이전 정상 데이터 없음</small>}</div>;
}

export function Replay({at,series,services,edges,focus,events:allEvents}){
  const [step,set]=useState(0),[running,play]=useState(false);
  const related=useMemo(()=>{
    const ids=new Set([focus.id]);
    for(const e of edges)if(e.source===focus.id||e.target===focus.id){ids.add(e.target);ids.add(e.source)}
    return services.filter(s=>ids.has(s.id));
  },[services,focus,edges]);
  const events=useMemo(()=>allEvents.filter(e=>related.includes(eventService(e,services))),[allEvents,services,related]);
  const frames=useMemo(()=>{
    const inside=t=>t>=at-3*3600&&t<=at+3*3600;
    return [...new Set([at,...events.map(e=>e.at),...related.flatMap(s=>series[s.id]?.map(r=>r[0])||[])].filter(inside))].sort((a,b)=>a-b);
  },[at,series,events,related]);
  useEffect(()=>{
    if(!running)return;
    const timer=setTimeout(()=>{if(step+1>=frames.length)play(false);else set(step+1)},1200);
    return ()=>clearTimeout(timer);
  },[running,frames.length,step]);
  const time=frames[Math.min(step,frames.length-1)];
  if(!time)return null;
  return <section className="dx-group ds-stack">
    <div className="ds-line"><b>장애 재현 · 전후 3시간</b><button disabled={frames.length<2} onClick={()=>{if(step>=frames.length-1)set(0);play(!running)}}>{running?"일시정지":"재생"}</button>
    <button onClick={()=>{play(false);set(frames.indexOf(at))}}>선택 시점</button></div>
    <input aria-label="장애 재현 시점" type="range" min="0" max={frames.length-1} value={step} onChange={e=>{play(false);set(+e.target.value)}}/>
    <time>{new Date(time*1000).toLocaleString()}</time>
    {events.filter(e=>e.at===time).map((e,i)=><small key={i}>{e.message}</small>)}
    {related.map(s=>{
      const event=events.filter(e=>e.at<=time&&["alarm","recovery"].includes(e.kind)&&eventService(e,services)===s).sort((a,b)=>b.at-a.at)[0];
      const last=series[s.id]?.findLast(([t])=>time>=t&&time-t<3600);
      return <div key={s.id} className="ds-line"><span>{s.name}<small>{event?(event.kind==="alarm"?"장애":"복구")+" 기록 · "+new Date(event.at*1000).toLocaleString():"상태 기록 없음"}</small></span>
        <small>{last?Object.entries(last[1]).filter(([,n])=>Number.isFinite(n)).slice(0,6).map(([k,n])=>k+" "+n).join(" · "):"미수집"}</small></div>
    })}
  </section>
}
