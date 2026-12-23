import {DateField} from "../../../shared/ui/DateField";
import {SectionTabs} from "../../dock/companion/SectionTabs";
import Topology from "./Topology";
import {LastGood,ServiceMove,Replay} from "./ServiceTools";
import {useMetricSources} from "./useMetricSources";
import {Explorer,Health} from "./Metrics";
import {snapshot} from "./signals";
import {Incident,Report} from "./Report";
import {useMemo, useState} from "react";
import {useCenter} from "../../dock/center/useHub";
import {endpoints, useHistory} from "../services/readings";
import {useBook} from "../../apps/collections/book";
import {useCompanion} from "../../dock/companion/context";
import {compare, incidents, causes, dayKey} from "./insights";

const format=n=>Number.isFinite(n)?n.toLocaleString("ko-KR",{maximumFractionDigits:2}):"—";
const tones=["var(--mauve)","var(--green)","var(--peach)"];
const hour=(at,zone)=>new Date(at*1000).toLocaleTimeString("ko-KR",{hour12:false,hour:"2-digit",minute:"2-digit",timeZone:zone});

export function Compare({id,series,zone,initial}){
  const [selected,pick]=useState(initial||""),[cursor,at]=useState(23);
  const rows=series[id]||[];
  const keys=[...new Set(rows.flatMap(r=>Object.keys(r[1])))];
  const key=keys.includes(selected)?selected:keys[0];
  if(!key)return <small>시간별 수집 기록이 아직 없습니다.</small>;
  const now=Date.now()/1000;
  const lines=compare(rows,key,now);
  const points=lines.flat().filter(Number.isFinite);
  const min=Math.min(...points), range=Math.max(...points)-min||1;
  const x=i=>5+i*11, y=v=>61-(v-min)/range*55;
  return <div className="cp-compare">
    <select value={key} aria-label="비교 지표" onChange={e=>pick(e.target.value)}>{keys.map(k=><option key={k}>{k}</option>)}</select>
    {!points.length?<small>비교 구간에 기록이 없습니다.</small>:<>
      <svg viewBox="0 0 264 68" role="img" aria-label={key+" 24시간 비교"} onPointerMove={e=>{
        const b=e.currentTarget.getBoundingClientRect();
        at(Math.min(23,Math.max(0,Math.round(((e.clientX-b.left)*264/b.width-5)/11))));
      }}>
        {[6,33,61].map(v=><path key={v} d={"M5 "+v+"H258"} stroke="var(--border)"/>)}
        {lines.map((line,n)=><g key={n} stroke={tones[n]} fill={tones[n]}>
          {line.map((v,i)=>v!=null&&<g key={i}>
            {line[i-1]!=null&&<line x1={x(i-1)} x2={x(i)} y1={y(line[i-1])} y2={y(v)} strokeDasharray={n?"4 2":undefined}/>}
            <circle cx={x(i)} cy={y(v)} r={i===cursor?2.6:1.1}/>
          </g>)}
        </g>)}
        <line x1={x(cursor)} x2={x(cursor)} y1="0" y2="67" stroke="currentColor" opacity=".4"/>
      </svg>
      <input aria-label="비교 시각" type="range" min={0} max={23} value={cursor} onChange={e=>at(+e.target.value)}/>
      <div className="cp-legend"><b>{hour((Math.floor(now/3600)-23+cursor)*3600,zone)}</b>
        {["최근","하루 전","7일 전"].map((l,i)=><span style={{color:tones[i]}} key={l}>{l} {format(lines[i][cursor])}</span>)}
      </div>
    </>}
  </div>;
}

function Network({nodes,edges,save,focus,select}){
  const [to,target]=useState("");
  const linked=edges.filter(e=>e.source===focus);
  const options=nodes.filter(s=>s.id!==focus&&!linked.some(e=>e.target===s.id));
  const name=id=>nodes.find(s=>s.id===id)?.name||"연결 해제됨";
  const chip=id=><button key={id} className="cp-node" onClick={()=>select(id)}>{name(id)}</button>;
  return <>
    <small>왼쪽 서비스가 오른쪽 서비스에 의존합니다. 항목을 누르면 연결 중심이 바뀝니다.</small>
    <div className="cp-network">
      <div>{edges.filter(e=>e.target===focus).map(e=>chip(e.source))}</div>
      <span>→</span><strong>{name(focus)}</strong><span>→</span>
      <div>{linked.map(e=><div key={e.target}>{chip(e.target)}<button aria-label={name(e.target)+" 의존 관계 해제"} onClick={()=>save(edges.filter(r=>r!==e))}>×</button></div>)}</div>
    </div>
    <div className="cp-row">
      <select aria-label="의존 대상" value={to} onChange={e=>target(e.target.value)}>
        <option value="">의존 대상 선택</option>{options.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}
      </select>
      <button disabled={!options.some(s=>s.id===to)} onClick={()=>{save([...edges,{source:focus,target:to}]);target("");}}>연결 추가</button>
    </div>
    <small>서비스 연결과 인프라 자산의 서버·인스턴스를 함께 사용할 수 있습니다.</small>
  </>;
}

import Inspection,{Anomalies} from "./Inspection";
import Fleet from "./Fleet";
import {Deployments,Trace} from "./Impact";
import {drift} from "./monitor";
export function Operations({initial,selection,metricMode,section,field}){
  const h=useCenter(), c=useCompanion(), history=useHistory();
  const atlas=useBook(h.owner,h.ready,h.perform,"atlas");
  const [now]=useState(()=>Date.now()/1000), zone=h.page.clock.timezone||"Asia/Seoul";
  const today=dayKey(now,zone);
  const [day,choose]=useState(""), [tab,show]=useState(section||(metricMode?"지표 탐색":selection?"비교·내보내기":initial?"서비스 종합":"일일 보고서"));
  const [selected,pick]=useState(initial||c.server||""), [event,inspect]=useState(null);
  const data=history.data||{}, edges=c.data?.edges||[];
  const {series,options}=useMetricSources(data.series,["지표 탐색","기록·진단","값의 출처","배포 영향"].includes(tab));
  const services=useMemo(()=>endpoints(h),[h.services,h.board.catalog.data]);
  const nodes=[...services,...(atlas.data?.machines||[]),...(atlas.data?.instances||[])];
  const visible=tab==="의존 관계"?nodes:["기록·진단","지표 탐색","값의 출처","배포 영향"].includes(tab)?options:services;
  const focus=visible.find(s=>s.id===selected)||visible[0];
  const key=day||today;
  const report=useMemo(()=>incidents(data,services,h.events,key,zone),[data,services,h.events,key,zone]);
  const alarms=report.rows.filter(e=>e.kind==="장애");
  const changed=services.filter(s=>drift(h.owner,s).length);
  const at=event||alarms[0]?.at|| (key===today?now:report.rows[0]?.at);
  const changes=at?causes(series,services,at,focus?.id,edges):[];
  return <>
    <SectionTabs label="서비스 분석 항목" names={["서비스 종합","지표 탐색","비교·내보내기","일일 보고서","원인 후보","지표 비교","의존 관계","기록·진단","값의 출처","배포 영향","장비·용량"]} value={tab} select={show}/>
    {history.isError&&<small role="alert">관측 기록을 가져올 수 없습니다.</small>}
    {["일일 보고서","원인 후보"].includes(tab)&&<label>보고 날짜 <DateField aria-label="보고 날짜" type="date" value={key} max={today} onChange={e=>{choose(e.target.value);inspect(null);}}/></label>}
    {changed.length>0&&<div className="ds-line"><small>지표 변경 감지</small>{changed.map(s=><button key={s.id} onClick={()=>{pick(s.id);show("값의 출처")}}>{s.name} · {drift(h.owner,s).length}건</button>)}</div>}
    {tab==="장비·용량"&&<Fleet atlas={atlas}/>}
    {tab!=="일일 보고서"&&tab!=="장비·용량"&&(focus?<select aria-label="분석 서비스" value={focus.id} onChange={e=>{pick(e.target.value);c.setServer(e.target.value)}}>
      {visible.map(s=><option key={s.id} value={s.id}>{s.name} · {s.provider||s.role}</option>)}
    </select>:<small>분석할 서비스 연결을 먼저 등록하세요.</small>)}
    {focus&&tab==="값의 출처"&&<Trace key={"trace-"+focus.id} server={focus} options={options} initial={field}/>}
    {focus&&tab==="배포 영향"&&<Deployments services={services} series={series} focus={focus}/>}
    {focus&&["서비스 종합","지표 탐색"].includes(tab)&&<LastGood {...{server:focus,series}}/>}
    {focus&&!focus.widget&&tab==="서비스 종합"&&<Topology key={"map"+focus.id} server={focus}/>}
    {focus&&tab==="서비스 종합"&&<ServiceMove key={"servicemove-"+focus.id} server={focus} services={services}/>}
    {tab==="기록·진단"&&<Inspection {...{options,series,focus,zone}}/>}
    {tab==="서비스 종합"&&<Anomalies {...{options,series,zone}} quiet/>}
    {tab==="지표 탐색"&&focus&&<Explorer key={"explorer-"+focus.id} options={options} server={focus} series={series} select={id=>{pick(id);c.setServer(id)}}/>}
    {tab==="서비스 종합"&&focus&&<ServiceOverview comparison={data.comparisons?.[focus.id]} key={"overview-"+focus.id} server={focus} series={series} zone={zone}/>}
    {tab==="비교·내보내기"&&focus&&<Report key={"report-"+focus.id} server={focus} series={series} initial={selection}/>}
    {tab==="지표 비교"&&focus&&<Compare key={"compare-"+focus.id} id={focus.id} series={series} zone={zone}/>}
    {tab==="의존 관계"&&focus&&<Network key={"network-"+focus.id} nodes={nodes} edges={edges} focus={focus.id} select={pick} save={v=>c.save({edges:v})}/>}
    {tab==="원인 후보"&&<>
      {at&&focus&&<Replay key={focus.id+at} {...{at,series,services,edges,focus,events:h.events}}/>}
      <select aria-label="분석 시점" value={event||""} onChange={e=>inspect(+e.target.value||null)}>
        <option value="">최근 장애 또는 현재 시각</option>
        {report.rows.map((r,i)=><option key={i} value={r.at}>{hour(r.at,zone)} · {r.message}</option>)}
      </select>
      <small>{at?hour(at,zone):"시점 없음"} · 해당 시간과 직전 1시간을 앞선 23시간의 평균과 비교합니다. 표본 3개 이상인 지표에서 편차가 큰 변화와 의존 서비스를 우선 표시합니다.</small>
      {!changes.length&&<small>분석할 표본이 부족하거나 두드러진 변화가 없습니다.</small>}
      {changes.map((r,i)=><button className="cp-reading" key={i} onClick={()=>{pick(r.id);show("지표 비교");}}>
        <span>{hour(r.time,zone)} · {r.name} {r.related?"· 관련":""} · {r.field}</span><strong>{format(r.mean)} → {format(r.value)}</strong></button>)}
    </>}
    {tab==="일일 보고서"&&<>
      <strong>{key} · 장애 알림 {alarms.length}건 · 복구 {report.rows.filter(e=>e.kind==="복구").length}건 · 지표 {report.metrics.length}개</strong>
      <small>저장된 시간별 평균과 현재 계정에서 조회 가능한 이벤트 기준입니다. 빈 시간은 제외합니다.</small>
      {report.metrics.map((r,i)=><button key={i} className="cp-reading" onClick={()=>{pick(r.id);show("지표 비교");}}>
        <span>{r.name} · {r.field} ({r.count}시간)</span>
        <small>평균 {format(r.mean)} · 최대 {format(r.max)} · 변화 {format(r.delta)}</small>
      </button>)}
      {report.rows.map((r,i)=><button className="cp-reading" key={i} onClick={()=>{inspect(r.at);show("원인 후보");}}>{hour(r.at,zone)} · {r.kind} · {r.message}</button>)}
      {!report.metrics.length&&!report.rows.length&&<small>해당 날짜에 수집된 기록이 없습니다.</small>}
    </>}
  </>;
}

function ServiceOverview({comparison,server,series,zone}){
  const h=useCenter(),c=useCompanion();
  const related=new Set((h.linkup.data?.profiles||[]).filter(p=>p.servers.includes(server.id)).map(p=>p.link));
  const links=h.page.tabs.flatMap(t=>t.categories.flatMap(g=>g.links)).filter(l=>
    related.has(l.id)||h.extra.bindings?.[l.id]?.includes(server.id)||h.studio?.data?.bindings?.[l.id]?.includes(server.id)||h.pveLinks?.[l.id]?.id===server.id);
  const monitors=h.monitors.filter(m=>links.some(l=>m.links.includes(l.id)));
  const widgets=(h.board.dashboard.data?.widgets||[]).filter(w=>w.enabled&&
    (w.integration_id===server.id||w.config.blocks?.some(b=>b.server===server.id)));
  const errors=h.events.filter(e=>["alarm","recovery","warning"].includes(e.kind)&&e.message.includes(server.name)).slice(0,8);
  return <div className="cx-service">
    <div className="cx-summary"><strong>{server.name}</strong><span>{server.error?"연결 오류":server.at?"최근 연결 성공":"상태 미확인"}</span>
      <small>{server.at?new Date(server.at*1000).toLocaleString("ko-KR",{timeZone:zone}):server.provider}</small>
    </div>
    {h.chartTime&&<button onClick={()=>h.setChartTime(null)}>{hour(h.chartTime,zone)} 관측값 · 실시간으로</button>}
    <div className="cx-actions">{Object.entries(snapshot(server,series,h.chartTime)).map(([field,v])=>
      <div key={field}><small>{field}</small> <b>{format(v)}</b></div>)}</div>
    <Health server={server} series={series} zone={zone}/>
    <Incident comparison={comparison} server={server} series={series}/>
    <Compare id={server.id} series={series} zone={zone}/>
    <h4>연결된 북마크와 위젯</h4>
    <div className="cx-actions">{links.map(l=><a key={l.id} href={l.url} target="_blank" rel="noreferrer">{l.name} ↗</a>)}
      {widgets.map(w=><button key={w.id} onClick={()=>{c.close();h.forge.inspectWidget(w.id);h.setPanel("위젯 상세")}}>
        {w.title||h.board.catalog.data?.[w.widget_type]?.name||w.widget_type}</button>)}</div>
    {!links.length&&!widgets.length&&<small>통합 서비스 관리에서 대표 북마크와 위젯을 연결할 수 있습니다.</small>}
    <h4>최근 오류와 복구</h4>
    {server.error&&<small>최근 서비스 조회에 실패했습니다.</small>}
    {monitors.map(m=><div key={m.id}>{m.name} · {m.state} {m.ms!=null&&" · "+m.ms+"ms"}
      {m.failures?.slice(-3).map(at=><small key={at}>{new Date(at*1000).toLocaleString("ko-KR",{timeZone:zone})} 응답 실패</small>)}</div>)}
    {errors.map((e,i)=><div key={i}>{hour(e.at,zone)} · {e.message}</div>)}
    {!errors.length&&!server.error&&!monitors.some(m=>m.failures?.length)&&<small>관련 기록이 없습니다.</small>}
  </div>;
}
