import {fieldMatch} from "./analysis";
import {Color,exportFile,readFile} from "../../widgets/layout/Atelier";
import {thresholdCount} from "../../widgets/layout/atelier";
import {useMetricSources} from "./useMetricSources";
import {useMemo,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {api} from "../../../shared/lib/api";
import {useCenter} from "../../dock/center/useHub";
import {useCompanion} from "../../dock/companion/context";
import {endpoints} from "../services/readings";
import {impacted} from "../../dock/center/rules";
import {uid} from "../../apps/kit";
import {evaluateFormula,numbers,snapshot,stats} from "./signals";

const fmt=n=>Number.isFinite(n)?n.toLocaleString("ko-KR",{maximumFractionDigits:2}):"—";
const stamp=n=>new Date(n*1000).toLocaleString("ko-KR");
function fields(server,series){
  return [...new Set([...numbers(server?.metrics),...(series[server?.id]||[]).flatMap(([,v])=>numbers(v))])];
}
export function Trend({rows}){
  if(rows.length<2)return null;
  const vals=rows.slice(-48),min=Math.min(...vals.map(v=>v[1])),max=Math.max(...vals.map(v=>v[1]));
  const points=vals.map(([t,n])=>[100*(t-vals[0][0])/(vals.at(-1)[0]-vals[0][0]||1),23-20*(n-min)/(max-min||1)]);
  return <svg aria-hidden="true" viewBox="0 0 100 26" preserveAspectRatio="none" className="ds-trend">
    <path fill="none" stroke="currentColor" strokeWidth="1.65" d={points.map(([x,y],i)=>(!i||vals[i][0]-vals[i-1][0]>3600?"M":"L")+x+","+y).join(" ")}/></svg>
}
export function LiveMetrics({full=false,series={},server,select,options}){
  const h=useCenter(),c=useCompanion();
  const [trace,show]=useState("");
  const subject=server||options.find(s=>s.id===c.server)||options[0];
  const formulas=h.modes?.data?.formulas||[];
  const {points,times}=useMemo(()=>{
    const points=new Map(),hours=new Set();
    for(const [id,rows] of Object.entries(series)){
      const byHour=new Map();
      for(const [at,data] of rows){const t=Math.floor(at/3600)*3600;byHour.set(t,data);hours.add(t)}
      points.set(id,byHour);
    }
    return {points,times:[...hours].sort((a,b)=>b-a).slice(0,168)};
  },[series]);
  const byId=new Map(options.map(s=>[s.id,s]));
  function read(sensor,at=h.chartTime){
    if(!sensor)return null;
    const id=sensor.server||subject.id;
    const values=at?points.get(id)?.get(Math.floor(at/3600)*3600):byId.get(id)?.metrics;
    return values?.[sensor.field];
  }
  if(!subject||!formulas.length)return null;
  return <section className="ds-stack ds-linked">
    <div className="ds-line">
      {!full&&<select aria-label="연동할 서버" value={subject.id} onChange={e=>select(e.target.value)}>
        {options.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select>}
      <select aria-label="공통 지표 시점" value={h.chartTime||""} onChange={e=>h.setChartTime(+e.target.value||null)}>
        <option value="">실시간</option>
        {!!h.chartTime&&!times.includes(h.chartTime)&&<option value={h.chartTime}>{stamp(h.chartTime)}</option>}
        {times.map(t=><option key={t} value={t}>{stamp(t)}</option>)}</select>
      {!full&&<button title="지표 편집" onClick={()=>c.show({tab:"서비스 분석",server:subject.id,metrics:true})}>편집</button>}
    </div>
    {subject.widget&&!h.chartTime&&<small>위젯의 마지막 수집값 · {stamp(subject.at)}</small>}
    {trace&&formulas.filter(f=>f.id===trace).map(f=><div className="dx-group" key={f.id}>
      <div className="ds-line"><b>{f.name} · 데이터 출처</b><button onClick={()=>show("")}>닫기</button></div>
      {[f.first,f.second].filter(Boolean).map((s,i)=>{
        const source=byId.get(s.server||subject.id), at=h.chartTime||source?.at;
        return <div className="ds-line" key={i}><span>{source?.name||"연결 확인 필요"} · {s.field}
          <small>{at?stamp(at):"수집 시각 없음"}{source?.error&&" · 연결 오류"}</small>
          {typeof source?.widget?.config?.query==="string"&&<code>{source.widget.config.query}</code>}</span><b>{fmt(read(s))}</b></div>;
      })}
      <small>{fmt(read(f.first))} {f.operator!=="value"&&f.operator+" "+fmt(read(f.second))+(f.operator==="%"?" (비율 × 100)":"")} = {fmt(evaluateFormula(f,read))}{f.unit}</small>
      {!full&&<button onClick={()=>c.show({tab:"서비스 분석",server:f.first.server||subject.id,metrics:true})}>지표 편집</button>}
    </div>)}
    <div className="ds-metrics" data-combined={!!c.data?.group_metrics}>{formulas.map(f=>{
      const v=evaluateFormula(f,read);
      const alert=f.threshold!=null&&v!=null&&(f.below?v<f.threshold:v>f.threshold);
      const samples=times.slice(0,48).reverse().map(t=>[t,evaluateFormula(f,s=>read(s,t))]).filter(r=>r[1]!=null);
      return <div className="ds-metric" style={{"--at-tone":f.accent?"var(--"+f.accent+")":undefined}} data-controls={full} key={f.id} data-alert={alert}>
        <button aria-expanded={trace===f.id} onClick={()=>show(trace===f.id?"":f.id)} title={f.name}>
          <small>{alert?"주의 · ":""}{f.name}</small>
          {f.first.server&&<small>{options.find(s=>s.id===f.first.server)?.name||"연결 확인 필요"}</small>}<b>{v!=null?fmt(v)+f.unit:"미수집"}</b>
          {f.graph!==false&&<Trend rows={samples}/>}
        </button>
        {full&&<button title="지표 삭제" disabled={h.busy} aria-label={f.name+" 지표 삭제"} onClick={()=>h.modes.save({formulas:formulas.filter(r=>r.id!==f.id)})}>×</button>}
      </div>
    })}</div>
  </section>
}
export function MetricStrip(){
  const h=useCenter(),c=useCompanion();
  const visible=!!h.modes?.data?.show_metrics&&!!h.modes.data.formulas.length&&!h.shield&&!h.forge.masked;
  const q=useQuery({queryKey:["observations",h.owner],queryFn:({signal})=>api("hub/observations",{signal}),enabled:visible,staleTime:45000,refetchInterval:visible&&!h.local.paused?60000:false});
  const sources=useMetricSources(q.data?.series,visible);
  return visible?<LiveMetrics {...sources} select={c.setServer}/>:null;
}
import {unitGroups} from "./signals";
function SensorField({value,set,server,options,series,label}){
  const target=options.find(t=>t.id===value.server)||server;
  const keys=fields(target,series);
  return <div className="ds-line"><select aria-label={label+" 서버"} value={value.server} onChange={e=>set({server:e.target.value,field:""})}>
    <option value="">선택 서버 따라가기</option>{options.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
    <select aria-label={label+" 지표"} value={value.field} onChange={e=>set({...value,field:e.target.value})}>
      <option value="">지표 선택</option>{keys.map(k=><option key={k}>{k}</option>)}</select>
    <select aria-label={label+" 입력 단위"} value={value.source_unit||""} onChange={e=>set({...value,source_unit:e.target.value,convert:""})}><option value="">단위 없음</option>{unitGroups.flatMap(g=>Object.keys(g)).map(k=><option key={k}>{k}</option>)}</select>
    {value.source_unit&&<select aria-label={label+" 변환 단위"} value={value.convert||""} onChange={e=>set({...value,convert:e.target.value})}><option value="">자동 변환</option>{Object.keys(unitGroups.find(g=>g[value.source_unit])).map(k=><option key={k}>{k}</option>)}</select>}</div>
}
const blank={name:"",first:{server:"",field:""},second:{server:"",field:""},operator:"value",unit:"",threshold:"",below:false};
export function Explorer({server,series,select,options}){
  const h=useCenter(), c=useCompanion(), book=h.modes;
  const keys=fields(server,series);
  const [chosen,choose]=useState([]),[graph,plot]=useState(true),[accent,tint]=useState(""),[error,fail]=useState("");
  const [q,filter]=useState(""),[draft,set]=useState(()=>server.widget?{...blank,first:{server:server.id,field:""}}:blank);
  if(!book?.data)return null;
  const cards=book.data.formulas, list=keys.filter(k=>k.toLowerCase().includes(q.toLowerCase()));
  const automatic=list.filter(k=>!cards.some(f=>f.first.server===(server.widget?server.id:"")&&f.operator==="value"&&f.first.field===k)).slice(0,Math.max(0,Math.min(6,60-cards.length)));
  function patch(field,v){set({...draft,[field]:v})}
  async function add(rows){
    const formulas=rows[0]?.id?cards.map(f=>f.id===rows[0].id?rows[0]:f):[...cards,...rows.map(r=>({...r,id:uid()}))];
    if(await book.save({show_metrics:true,formulas},"연동 지표를 북마크에 표시합니다.")){
      set(server.widget?{...blank,first:{server:server.id,field:""}}:blank);c.setServer(server.id);choose([]);
    }
  }
  const previous=cards.find(f=>f.id===draft.id),now=Date.now()/1000;
  const old=thresholdCount(previous,series,server.id,now),next=thresholdCount(draft,series,server.id,now);
  function edit(f){
    set({...blank,...f,second:f.second||blank.second,threshold:f.threshold??""});
    const panel=document.getElementById("at-formula");
    panel.open=true;panel.querySelector("input")?.focus();panel.scrollIntoView({block:"nearest"});
  }
  function move(index,by){
    const rows=[...cards];
    rows.splice(index+by,0,...rows.splice(index,1));book.save({formulas:rows});
  }
  function share(f){
    const field=s=>s?{field:s.field,server:"",source_unit:s.source_unit,convert:s.convert}:null;
    const {name,operator,unit,threshold,below,accent,graph}=f;
    exportFile("dock-formula",{kind:"dock-formula",version:1,value:{name,operator,unit,threshold,below,accent,graph,first:field(f.first),second:field(f.second)}});
  }
  async function load(input){
    try{
      const {value:f}=await readFile(input,"dock-formula");
      if(!f.first||[f.name,f.first.field,f.second?.field||"",f.unit||"",f.operator,f.accent||""].some(x=>typeof x!=="string")||f.threshold!=null&&!Number.isFinite(f.threshold))throw Error();
      const changes=[];
      const match=key=>{const to=fieldMatch(key,keys);if(to!==key)changes.push(key+" → "+(to||"직접 선택"));return to||""};
      const sensor=s=>{
        if(s.source_unit&&!unitGroups.some(g=>g[s.source_unit]&&(!s.convert||g[s.convert])))throw Error();
        return {server:server.id,field:match(s.field),source_unit:s.source_unit||"",convert:s.convert||""};
      };
      edit({name:f.name,operator:f.operator,unit:f.unit||"",threshold:f.threshold,below:!!f.below,accent:f.accent||"",graph:f.graph!==false,
        first:sensor(f.first),second:f.second?sensor(f.second):null});fail(changes.join(" · "));
    }catch{fail("계산식 파일을 확인하세요.")}
  }
  function simple(k){return {name:k.slice(0,80),first:{server:server.widget?server.id:"",field:k},operator:"value"}}
  return <div className="ds-stack">
    <LiveMetrics full options={options} server={server} series={series} select={select}/>
    {!!cards.length&&<label><input type="checkbox" checked={book.data.show_metrics} onChange={e=>book.save({show_metrics:e.target.checked})}/>북마크에 연동 지표 표시</label>}
    <details className="dx-group"><summary>지표 위젯 구성 · {server.name}</summary>
      <small>위에서 서비스를 선택한 다음 표시할 데이터와 디자인을 지정하세요.</small>
      <div className="ds-sensors">{keys.map(k=><label key={k}><input type="checkbox" checked={chosen.includes(k)} onChange={e=>choose(e.target.checked?[...chosen,k]:chosen.filter(v=>v!==k))}/>{k}</label>)}</div>
      <div className="ds-line"><Color value={accent} set={tint}/><label><input type="checkbox" checked={graph} onChange={e=>plot(e.target.checked)}/>추이 그래프</label>
      <button disabled={!chosen.length||cards.length+chosen.length>60||h.busy} onClick={()=>add(chosen.map(field=>({...simple(field),first:{server:server.id,field},graph,accent})))}>선택한 지표 추가</button></div></details>
    <details className="dx-group"><summary>계산 지표 관리 · 순서와 공유</summary>
      {cards.map((f,i)=><div className="ds-line" key={f.id}><span>{f.name}</span>
        <button disabled={i===0} onClick={()=>move(i,-1)} aria-label={f.name+" 위로"}>↑</button><button disabled={i===cards.length-1} onClick={()=>move(i,1)} aria-label={f.name+" 아래로"}>↓</button>
        <button onClick={()=>edit(f)}>수정</button><button disabled={cards.length>=60} onClick={()=>edit({...f,id:undefined,name:(f.name.slice(0,75)+" 복사")})}>복제</button>
        <button onClick={()=>share(f)}>내보내기</button></div>)}
      <small>이름과 지표 필드, 계산식, 디자인만 공유합니다. 가져온 후 서버를 다시 지정하세요.</small>
      <input type="file" accept=".json" aria-label="계산식 가져오기" onChange={e=>load(e.target)}/>{error&&<small role="alert">{error}</small>}
    </details>
    <div className="ds-line"><input placeholder="수집한 지표 검색" value={q} onChange={e=>filter(e.target.value)}/>
      <button disabled={!automatic.length||h.busy} title={automatic.join(", ")} onClick={()=>add(automatic.map(simple))}>자동 구성 · {automatic.length}개</button></div>
    <small>최대 6개 지표를 자동으로 추가합니다. {server.widget?"선택한 위젯의 마지막 기록을 사용합니다. 마지막 수집 "+stamp(server.at):"서버를 바꾸면 같은 이름의 지표가 함께 전환됩니다."}</small>
    <div className="ds-sensors">{list.map(k=><div className="ds-line" key={k}><span>{k}</span>
      <b>{fmt(snapshot(server,series,h.chartTime)[k])}</b>
      <button disabled={cards.length>=60||h.busy} onClick={()=>add([simple(k)])}>추가</button></div>)}</div>
    {!list.length&&<small>수집한 숫자 지표가 없습니다. 서버 연결과 수집 상태를 확인하세요.</small>}
    <details id="at-formula" className="dx-group"><summary>직접 계산식 만들기</summary>
      <div className="ds-stack">
        <input maxLength={80} placeholder="계산 이름" value={draft.name} onChange={e=>patch("name",e.target.value)}/>
        <SensorField {...{server,series,options}} label="첫 번째" value={draft.first} set={v=>patch("first",v)}/>
        <select aria-label="연산 방식" value={draft.operator} onChange={e=>patch("operator",e.target.value)}>
          {Object.entries({value:"원래 값","+":"합계","-":"차이","*":"곱하기","/":"나누기","%":"비율 (%)"}).map(([k,n])=><option key={k} value={k}>{n}</option>)}</select>
        {draft.operator!=="value"&&<SensorField {...{server,series,options}} label="두 번째" value={draft.second} set={v=>patch("second",v)}/>}
        <div className="ds-line"><input placeholder="단위" value={draft.unit} maxLength={24} onChange={e=>patch("unit",e.target.value)}/>
          <input placeholder="강조 기준" type="number" value={draft.threshold} onChange={e=>patch("threshold",e.target.value)}/>
          <select aria-label="강조 조건" value={+draft.below} onChange={e=>patch("below",!!+e.target.value)}><option value="0">초과</option><option value="1">미만</option></select></div>
        <div className="ds-line"><Color value={draft.accent} set={v=>patch("accent",v)}/><label><input type="checkbox" checked={draft.graph!==false} onChange={e=>patch("graph",e.target.checked)}/>추이 그래프</label></div>
        {next&&<small>최근 7일 · {old?"기존 "+old.count+"회 → ":""}{next.valid?"예상 경고 "+next.count+"회 · "+next.valid+"시간 수집":"자료 없음"} · 연속 초과는 한 건으로 집계</small>}
        {previous&&<button onClick={()=>set(blank)}>수정 취소</button>}
        <button disabled={h.busy||!draft.name.trim()||!draft.first.field||(draft.operator!=="value"&&!draft.second.field)||!draft.id&&cards.length>=60}
          onClick={()=>add([{...draft,second:draft.operator==="value"?null:draft.second,unit:draft.unit||(draft.operator==="%"?"%":["value","+","-"].includes(draft.operator)?draft.first.convert||draft.first.source_unit||"":""),threshold:draft.threshold===""?null:+draft.threshold}])}>{draft.id?"계산 지표 저장":"계산 지표 추가"}</button>
      </div></details>
  </div>
}

export function Health({server,series,zone}){
  const h=useCenter(),c=useCompanion();
  const [q,filter]=useState("");
  const rows=fields(server,series).filter(k=>k.toLowerCase().includes(q.toLowerCase()));
  const ids=impacted(c.data?.edges||[],server.id,true);
  const affected=endpoints(h).filter(s=>ids.has(s.id));
  ids.add(server.id);
  const widgets=(h.board.dashboard.data?.widgets||[]).filter(t=>ids.has(t.integration_id)||t.config.blocks?.some(b=>ids.has(b.server)));
  const linked=(h.linkup.data?.profiles||[]).filter(p=>p.servers.some(id=>ids.has(id))).map(t=>t.link);
  const links=h.page.tabs.flatMap(t=>t.categories.flatMap(g=>g.links)).filter(l=>linked.includes(l.id)||h.extra.bindings?.[l.id]?.some?.(id=>ids.has(id))||
    h.studio?.data?.bindings?.[l.id]?.some?.(id=>ids.has(id))||ids.has(h.pveLinks?.[l.id]?.id)||h.modes.data?.routes.some(r=>r.id===l.id&&ids.has(r.service)));
  return <>
    <details className="dx-group"><summary>점검 영향 범위 · 서비스 {affected.length} · 위젯 {widgets.length} · 북마크 {links.length}</summary>
      <small>등록된 의존 관계와 연결 기준입니다.</small>
      <div className="ds-line">{affected.map(r=><span key={r.id}>{r.name}</span>)}{widgets.map(w=><span key={w.id}>{w.title||w.widget_type}</span>)}
      {links.map(l=><a key={l.id} href={l.url} target="_blank" rel="noreferrer">{l.name}</a>)}</div></details>
    <details className="dx-group"><summary>사용 추세 · 수집 상태 · 예상 포화일</summary>
      <input placeholder="분석할 지표 찾기" value={q} onChange={e=>filter(e.target.value)}/>
      <small>시간당 관측값 기준입니다. 같은 시각의 과거 표본 4개부터 평소 범위와 비교합니다. 예상일은 최근 최대 7일의 선형 추세입니다.</small>
      {!rows.length&&<small>수집된 자료가 없습니다.</small>}
      {rows.map(field=>{
        const r=stats(series[server.id]||[],field,zone);
        return <div className="ds-stat" key={field}><strong>{field}</strong>
          {r?<><Trend rows={r.values}/><small>최근 {fmt(r.current)} · 하루 변화 {fmt(r.slope)} · 누락 {r.missing}시간</small>
            <small>마지막 수집 {stamp(r.last)} {Date.now()/1000-r.last>7200?" · 갱신 지연":""}</small>
            {r.base!=null&&<small data-alert={r.anomaly}>동일 시간 평균 {fmt(r.base)} {r.anomaly?" · 평소 범위 벗어남":""}</small>}
            {r.days!=null&&<b>포화 예상 {r.days>3650?"10년 이후":stamp(r.last+r.days*86400)}</b>}</>:<small>추세를 계산할 과거 표본이 없습니다.</small>}</div>
      })}
    </details>
  </>;
}
