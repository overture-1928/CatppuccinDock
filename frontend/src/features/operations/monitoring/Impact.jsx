import {DateField} from "../../../shared/ui/DateField";
import {ChangeImpact} from "../../integrations/ChangeImpact";
import {shapeKey,baseline} from "./monitor";
import {useEffect,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {useCenter} from "../../dock/center/useHub";
import {remote} from "../../dock/center/Bridge";
import {useCompanion} from "../../dock/companion/context";
import {affectedBy,metricShape,releaseReport,shapeChanges,deploymentRows,selectMetrics} from "../../dock/companion/planning";
import {stored,remember} from "../../../shared/core/storage";
import {evaluateFormula} from "./signals";

const number=n=>Number.isFinite(n)?n.toLocaleString("ko-KR",{maximumFractionDigits:3}):"—";
const stamp=at=>at?new Date(at*1000).toLocaleString("ko-KR"):"시각 미확인";
export function Trace({server,options,initial=""}){
  const h=useCenter(),c=useCompanion();
  const [open,expand]=useState(false);
  const [field,pick]=useState(initial),[error,fail]=useState("");
  const [saved,set]=useState(()=>baseline(h.owner,server.id));
  const metrics=server.metrics||{},shape=metricShape(server);
  const changes=shapeChanges(saved?.fields,shape);
  const keys=[...new Set([...Object.keys(metrics),...Object.keys(saved?.fields||{})])];
  const selected=keys.includes(field)?field:keys[0];
  const affected=k=>affectedBy(server.id,k,h.board.dashboard.data?.widgets||[],h.modes?.data?.formulas||[],c.data?.tiles||[],c.data?.edges);
  const dependents=affected("");
  const source=sensor=>options.find(s=>s.id===(sensor?.server||server.id));
  const read=s=>source(s)?.metrics?.[s.field];
  const rules=(h.modes?.data?.formulas||[]).filter(f=>[f.first,f.second].some(s=>s&&source(s)?.id===server.id&&s.field===selected));
  function capture(reset){
    const next=reset?null:{at:Date.now()/1000,fields:shape};
    const key=shapeKey(h.owner,server.id);
    remember(key,JSON.stringify(next));
    if(stored(key)!==JSON.stringify(next))return fail("이 브라우저에 기준을 저장하지 못했습니다.");
    set(next);fail("");window.dispatchEvent(new Event("dock:metrics-baseline"));
  }
  return <section className="ds-stack">
    <div className="fc-record">
      <strong>{server.name} · {server.provider}</strong><small>{stamp(server.at)} · {server.error?"연결 오류 · 마지막 수집값":"최근 수집값"}</small>
      {keys.length?<div className="ds-line">
        <select aria-label="원본 지표" value={selected} onChange={e=>pick(e.target.value)}>{keys.map(k=><option key={k}>{k}</option>)}</select>
        <strong>{Object.hasOwn(metrics,selected)?String(metrics[selected]??"—"):"미수집"}</strong>
      </div>:<small>수집된 지표가 없습니다. 연결 상태와 갱신 주기를 확인하세요.</small>}
      {rules.map(f=><div key={f.id} className="fc-record">
        <strong>{f.name} · {number(evaluateFormula(f,read))} {f.unit}</strong>
        {[f.first,f.second].filter(Boolean).map((s,i)=><small key={i}>
          {i===1&&f.operator+" "}{source(s)?.name||"연결 없음"} / {s.field} · {number(read(s))} {s.source_unit}
          {s.convert&&" → "+s.convert} · {stamp(source(s)?.at)}
        </small>)}
      </div>)}
      {selected&&affected(selected).map(t=><small key={t}>{t}</small>)}
    </div>
    <details className="dx-group" open={changes.length>0||undefined}>
      <summary>지표 변경 감시 · {saved?(shape?changes.length+"개 변경":"수집 대기"):"기준 미설정"}</summary>
      <small>이 기기에 지표 이름과 자료형만 저장합니다. 정상 수집된 지표를 비교합니다.</small>
      {saved&&<small>비교 기준 · {stamp(saved.at)}</small>}
      {changes.map(d=><div className="fc-record" key={d.key}>
        <b data-warn={!!d.old}>{d.key} · {d.old||"없음"} → {d.value||"누락"}</b>
        {affected(d.key).map(t=><small key={t}>{t}</small>)}
      </div>)}
      <div className="ds-line"><button disabled={!shape} onClick={()=>capture(false)}>{saved?"현재 지표를 새 기준으로":"현재 지표를 기준으로 저장"}</button>
        {saved&&<button onClick={()=>capture(true)}>감시 해제</button>}</div>
      {error&&<small role="alert">{error}</small>}
    </details>
    <details className="dx-group" onToggle={e=>expand(e.currentTarget.open)}><summary>서버 설정 변경 영향</summary>
      <small>연결된 위젯, 선택 서버를 참조하는 계산식과 의존 관계를 확인하세요.</small>
      {open&&!server.widget&&<ChangeImpact id={server.id}/>}
      {dependents.map(t=><small key={t}>{t}</small>)}
    </details>
  </section>;
}

export function Deployments({services,series,focus}){
  const h=useCenter(),sources=services.filter(s=>s.provider==="argocd");
  const [source,connect]=useState(""),[key,pick]=useState(""),[hours,set]=useState(6),[manual,time]=useState("");
  const [term,search]=useState(""),[filter,show]=useState("any");
  const deployment=useQuery({queryKey:["deployment-log",h.owner,source],enabled:!!source,staleTime:60000,
    queryFn:async()=>{const response=await remote(source,"inventory_detail",{question:""});
      return deploymentRows(response.deployments||[]);
    }});
  const records=deployment.data||[];
  const first=records[0]?.key;
  useEffect(()=>{if(!key&&first)pick(first)},[key,first]);
  const chosen=records.find(row=>row.key===(key||first));
  const lost=source&&key&&!chosen&&deployment.isSuccess;
  const at=source?chosen?.epoch:Date.parse(manual)/1000;
  const now=Date.now()/1000;
  const values=at&&at<=now?releaseReport(series[focus.id]||[],at,hours,now):[];
  const shown=selectMetrics(values,term,filter,hours);
  const reset=()=>{search("");show("any")};
  return <div className="ds-stack">
    <div className="ds-line">
      <label>배포 기준<select value={source} onChange={e=>{connect(e.target.value);pick("");reset()}}>
        <option value="">직접 입력</option>{sources.map(s=><option key={s.id} value={s.id}>{s.name} · Argo CD</option>)}
      </select></label>
      {source?<><select aria-label="배포 선택" value={chosen?.key||""} onChange={e=>pick(e.target.value)}>
        {!chosen&&<option value="" disabled>배포를 선택하세요</option>}
        {records.map(d=><option value={d.key} key={d.key}>{d.app} · {stamp(d.epoch)} · {d.revision.slice(0,12)}</option>)}
      </select><button disabled={deployment.isFetching} onClick={()=>deployment.refetch()}>이력 갱신</button></>:
      <label>배포 시각<DateField type="datetime-local" value={manual} onChange={e=>time(e.target.value)}/></label>}
      <label>비교 범위<select value={hours} onChange={e=>set(+e.target.value)}>{[1,3,6,12,24,48].map(n=><option value={n} key={n}>전후 {n}시간</option>)}</select></label>
    </div>
    {lost&&<small role="alert">선택한 배포가 이번 이력에 없습니다. 다른 배포를 선택해 주세요.</small>}
    {source&&records.length>0&&deployment.isError&&<small role="alert">갱신 실패 · 이전에 불러온 배포 이력을 보고 있습니다.</small>}
    {source&&!records.length&&!lost&&<small>{deployment.isFetching?"배포 이력 조회 중…":deployment.isError?"이력 조회 실패 · 연결 설정을 확인하거나 시각을 직접 입력하세요.":"조회된 배포가 없습니다."}</small>}
    <small>위에서 분석할 Prometheus 등 대상 서비스를 선택하세요. 배포가 걸친 시간과 진행 중인 시간은 제외하고 관측값 평균을 비교합니다. 시각은 이 기기 기준입니다.</small>
    {at>now&&<small role="alert">배포가 끝난 시각을 입력하세요.</small>}
    {!!at&&at<=now&&!values.length&&<small>{focus.name}의 해당 구간에 시간별 지표가 없습니다.</small>}
    {values.length>0&&<>
      <div className="ds-line fc-metric-filter">
        <input aria-label="배포 지표 검색" type="search" placeholder="지표 이름 검색" value={term} onChange={e=>search(e.target.value)}/>
        <select aria-label="배포 지표 분류" value={filter} onChange={e=>show(e.target.value)}>
          <option value="any">전체 지표</option><option value="up">증가</option><option value="down">감소</option>
          <option value="complete">전 구간 수집</option><option value="incomplete">일부 구간 미수집</option>
        </select>
      </div>
      <div className="fc-result"><small role="status">{values.length}개 중 {shown.length}개 · 전 구간 수집 {values.filter(v=>v.samples.every(n=>n===hours)).length}개</small>
        {(term||filter!=="any")&&<button onClick={reset}>필터 초기화</button>}</div>
    </>}
    {shown.map(v=><div key={v.key} className="fc-record">
      <div className="ds-line"><strong>{v.key}</strong><span>{number(v.before)} → {number(v.after)}</span>
        <b>{v.delta==null?"비교 불가":(v.delta>0?"+":"")+number(v.delta)} {v.percent!=null&&"("+number(v.percent)+"%)"}</b></div>
      <small data-warn={v.samples.some(n=>n<hours)}>배포 전 {v.samples[0]}/{hours} · 배포 후 {v.samples[1]}/{hours}시간 수집{v.samples.some(n=>n<hours)&&" · 일부 구간 미수집"}</small>
    </div>)}
  </div>;
}
