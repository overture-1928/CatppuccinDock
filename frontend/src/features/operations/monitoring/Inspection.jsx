import {DateField} from "../../../shared/ui/DateField";
import {useMemo,useState,useEffect} from "react";
import {stored,remember} from "../../../shared/core/storage";
import {useCenter} from "../../dock/center/useHub";
import {useCompanion} from "../../dock/companion/context";
import {deviations,diagnose} from "./analysis";
import {evaluateFormula} from "./signals";
import {ask} from "../../../shared/core/confirm";

const stamp=t=>new Date(t*1000).toLocaleString("ko-KR");
import Archive from "../../bookmarks/tools/Archive";
import {validRecording} from "../../apps/recorder/recording";
function read(key){
  try{const r=JSON.parse(stored(key));return validRecording(r)?r:null}catch{return null}
}
export function Anomalies({series,options,zone,quiet=false}){
  const alerts=useMemo(()=>options.flatMap(s=>deviations(series[s.id],zone).map(d=>({...d,name:s.name}))),[series,zone,options]);
  if(!alerts.length)return quiet?null:<small>감지된 이상 없음 · 같은 요일과 시간대의 과거 표본이 2주 이상 필요합니다.</small>;
  return <details className="dx-group"><summary>평소 범위를 벗어난 지표 {alerts.length}개</summary>
    <small>최근 8주 같은 요일과 시각의 평균에서 25% 및 표준편차 3배를 모두 벗어난 값입니다.</small>
    {alerts.map((v,i)=><small key={i}>{v.name} · {v.key} · {v.count}주 평균 {v.mean.toFixed(2)} → {v.value}</small>)}</details>
}
export default function Inspection({options,series,focus,zone}){
  const h=useCenter(), c=useCompanion(), key="dock:recording:"+h.owner;
  const [live,put]=useState(()=>read(key)),[step,seek]=useState(0),[running,play]=useState(false);
  const [viewing,view]=useState(null);
  const data=viewing?.data||live;
  function restore(entry){view(entry);seek(0);play(false)}
  const [length,duration]=useState(15);
  const [hours,set]=useState(24),[end,until]=useState(""),[error,fail]=useState("");
  const widgets=h.board.dashboard.data?.widgets||[], formulas=h.modes.data?.formulas||[];
  useEffect(()=>{
    const sync=e=>{put(read(key));fail(e.detail||"")};
    window.addEventListener("dock:recorded",sync);
    return ()=>window.removeEventListener("dock:recorded",sync);
  },[key]);
  const issues=diagnose(formulas,options,c.data?.tiles||[],widgets,focus?.id,series);
  useEffect(()=>{
    if(!running)return;
    const timer=setTimeout(()=>{if(step+1>=data.frames.length)play(false);else seek(step+1)},900);
    return ()=>clearTimeout(timer);
  },[running,step,data]);
  function capture(){
    const hi=end?+new Date(end)/1000:Date.now()/1000,lo=hi-hours*3600;
    const frames=new Map(),tiles=[],layout=c.mode?.layout||h.board.bookmarks.query.data?.tiles||[];
    for(const s of options){
      const rows=(series[s.id]||[]).filter(([at])=>at>=lo&&at<=hi);
      if(!rows.length)continue;
      const slot=layout.find(t=>!tiles.some(v=>v.x===t.x&&v.y===t.y)&&(t.i==="widget-"+s.widget?.id||widgets.some(w=>"widget-"+w.id===t.i&&w.integration_id===s.id)));
      tiles.push({id:s.id,name:s.name,x:slot?.x,y:slot?.y,w:slot?.w,h:slot?.h,accent:slot&&c.tile(slot.i).accent});
      for(const [at,values] of rows){
        const time=Math.floor(at/3600)*3600;
        if(!frames.has(time))frames.set(time,{});
        frames.get(time)[s.id]=Object.fromEntries(Object.entries(values).filter(([,v])=>Number.isFinite(v)));
      }
    }
    if(!frames.size)return fail("선택 기간에 저장된 지표가 없습니다.");
    const next={version:1,frames:[...frames].sort((a,b)=>a[0]-b[0]),tiles,formulas,source:focus?.id};
    const text=JSON.stringify(next);
    if(text.length>800000)return fail("기록이 큽니다. 기간을 줄이세요.");
    remember(key,text);
    if(stored(key)!==text)return fail("브라우저 저장 공간을 확인하세요.");
    fail("");put(next);seek(0);play(false);
  }
  const frame=data?.frames[step], values=frame?.[1]||{},design=frame?.[2]||data;
  return <div className="ds-stack">
    <h4>위젯 연결 검사 · {issues.length}건</h4>
    {issues.map((s,i)=><small key={i}>{s}</small>)}
    <Anomalies {...{options,series,zone}}/>
    <h4>지표 대시보드 녹화</h4>
    <Archive data={live} session={c.recording} owner={h.owner} viewing={viewing} restore={restore}/>
    {viewing?<div className="ds-line"><b>보관 녹화 · {viewing.name}</b><button onClick={()=>restore(null)}>현재 기록으로 돌아가기</button></div>:<>
    <small>현재 브라우저 탭에서 1분마다 수집된 수치와 배치, 계산식을 기록합니다. 보호 모드를 켜거나 페이지를 떠나면 종료됩니다.</small>
    <div className="ds-line">
      <select aria-label="실시간 녹화 길이" value={length} onChange={e=>duration(+e.target.value)}>{[5,15,30,60,180].map(n=><option value={n} key={n}>{n}분</option>)}</select>
      {c.recording?<button onClick={()=>c.record(null)}>녹화 종료</button>:<button disabled={!options.some(s=>Object.values(s.metrics||{}).some(Number.isFinite))||h.local?.paused} onClick={async()=>{
        if(data&&!await ask("기존 녹화를 교체할까요?"))return;
        seek(0);play(false);fail("");c.record({owner:h.owner,source:focus?.id,end:Date.now()/1000+length*60});
      }}>지금부터 녹화</button>}
    </div>
    <h4>수집 이력에서 저장</h4>
    <small>현재 배치와 계산식, 수집된 시간별 수치를 이 브라우저에 한 건 저장합니다. 종료 시각을 비우면 지금까지의 기록을 사용합니다.</small>
    <div className="ds-line">
      <DateField type="datetime-local" aria-label="녹화 종료 시각" value={end} onChange={e=>until(e.target.value)}/>
      <select value={hours} aria-label="녹화 기간" onChange={e=>set(+e.target.value)}>{[6,24,72,168,720].map(n=><option value={n} key={n}>{n}시간</option>)}</select>
      <button disabled={!!c.recording} onClick={async()=>{if(!data||await ask("저장된 기록을 교체할까요?"))capture()}}>기간 저장</button>
    </div>
    {error&&<small role="alert">{error}</small>}</>}
    {frame&&<><div className="ds-line"><button onClick={()=>{if(step===data.frames.length-1)seek(0);play(!running)}}>{running?"정지":"재현"}</button>
      <span>{stamp(frame[0])}</span><input aria-label="기록 시점" type="range" min="0" max={data.frames.length-1} value={step} onChange={e=>seek(+e.target.value)}/>
      {!viewing&&<button disabled={!!c.recording} onClick={async()=>{if(await ask("이 기기의 녹화를 삭제할까요?")){play(false);put(null);remember(key,"null")}}}>기록 삭제</button>}</div>
      <div className="ds-metrics">{design.formulas.map(f=><div key={f.id} className="ds-metric">{f.name} · {evaluateFormula(f,s=>values[s.server||data.source]?.[s.field])??"—"}{f.unit}</div>)}</div>
      <div className="cc-replay">{design.tiles.map(t=><section className="dx-group" key={t.id} style={{gridColumn:t.w?(t.x+1)+" / span "+t.w:"span 6",gridRow:t.h?(t.y+1)+" / span "+t.h:"auto",borderColor:t.accent?"var(--"+t.accent+")":undefined}}>
        <strong>{t.name}</strong>{values[t.id]?Object.entries(values[t.id]).map(([k,v])=><small key={k}>{k} · {v}</small>):<small>미수집</small>}</section>)}</div>
    </>}
  </div>
}
