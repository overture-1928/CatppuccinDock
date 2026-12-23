import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {useCenter} from "../../dock/center/useHub";
import {api} from "../../../shared/lib/api";
import {useCompanion} from "../../dock/companion/context";
import {newKey} from "../../studio/core";

export default function Topology({server}){
  const h=useCenter(),c=useCompanion(),id=server.id;
  const [open,show]=useState(false),[period,select]=useState(30),[q,filter]=useState("");
  const until=c.data?.maintenance?.[id]||0,paused=until>Date.now();
  const {data,isError,refetch}=useQuery({queryKey:["impact",h.owner,id,h.board.dashboard.data?.revision,h.modes.data?.revision,h.linkup.data?.revision,c.data?.revision],
    enabled:open,retry:false,staleTime:0,gcTime:30000,
    queryFn:({signal})=>api("hub/wave/references",{method:"POST",signal,body:JSON.stringify({kind:"index"})})});
  const refs=data?.rows?.filter(r=>r.kind==="service"&&r.target===id);
  function maintenance(){
    const next=Object.fromEntries(Object.entries(c.data.maintenance||{}).filter(([k,at])=>k!==id&&at>Date.now()));
    if(!paused)next[id]=Date.now()+period*60000;
    c.save({maintenance:next});
  }
  const links=h.page.tabs.flatMap(t=>t.categories.flatMap(g=>g.links));
  const profiles=h.linkup.data?.profiles||[],widgets=h.board.dashboard.data?.widgets||[];
  const related=widgets.filter(w=>w.integration_id===id||w.config?.blocks?.some(b=>b.server===id));
  const formulas=h.modes.data?.formulas||[];
  function connect(link,p){
    const next=p?{...p}:{link:link.id,id:newKey(),name:link.name.slice(0,60),servers:[]};
    next.servers=next.servers.includes(id)?next.servers.filter(v=>v!==id):[...next.servers,id];
    if(!next.servers.includes(next.primary))next.primary=next.servers[0]||"";
    h.linkup.save({profiles:p?profiles.map(v=>v===p?next:v):[...profiles,next]},"북마크 연결을 변경했습니다.");
  }
  return <section className="dx-group">
    <div className="ds-line"><b>{server.name}</b>{!paused&&<select aria-label="점검 시간" value={period} onChange={e=>select(+e.target.value)}>{[15,30,60,120,360].map(n=><option value={n} key={n}>{n}분</option>)}</select>}
      <button disabled={!c.data||h.busy} aria-pressed={paused} onClick={maintenance}>{paused?"점검 종료":"점검 모드"}</button></div>
    {paused&&<small role="status">{new Date(until).toLocaleTimeString()}까지 이 서버의 독 알림과 자동 전환을 중지합니다. 수집은 계속됩니다.</small>}
    <details onToggle={e=>show(e.currentTarget.open)}><summary>연결 관계도와 변경 영향</summary>
    {open&&<div className="ds-stack ca-graph"><b>{server.name}</b>
      <div><span>연동 위젯 · {related.length}</span>{related.map(w=><button key={w.id} onClick={()=>c.settings("widget-"+w.id,w.title||w.widget_type,server)}>{w.title||w.widget_type}</button>)}</div>
      <div><span>계산식</span>{formulas.filter(f=>[f.first.server,f.second?.server].includes(id)).map(f=><button key={f.id} onClick={()=>c.show({tab:"서비스 분석",server:id,metrics:true})}>{f.name}</button>)}
        <button onClick={()=>c.show({tab:"서비스 분석",server:id,metrics:true})}>지표 편집</button></div>
      <div><span>북마크 연결 · 눌러서 추가하거나 해제</span><input placeholder="연결할 북마크 검색" value={q} onChange={e=>filter(e.target.value)}/>
        {links.map(link=>({link,p:profiles.find(v=>v.link===link.id)})).filter(({link})=>link.name.toLowerCase().includes(q.toLowerCase()))
          .sort((a,b)=>Number(!!b.p?.servers.includes(id))-Number(!!a.p?.servers.includes(id))).slice(0,20).map(({link,p})=>
          <button disabled={!h.linkup.data||h.busy} aria-pressed={!!p?.servers.includes(id)} key={link.id} onClick={()=>connect(link,p)}>{link.name}</button>)}</div>
      <div><span>관련 설정 {refs?.length??"…"}곳</span><button onClick={()=>refetch()}>다시 검사</button>
        {isError&&<small>연결 정보를 가져오지 못했습니다.</small>}
        {refs?.map((r,i)=><small key={i}>{r.path}</small>)}</div>
    </div>}</details>
  </section>
}
