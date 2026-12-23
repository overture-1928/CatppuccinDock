import {DateField} from "../../../shared/ui/DateField";
import {useState} from "react";
import {uid} from "../../apps/kit";
import {useCenter} from "../../dock/center/useHub";
import {useBook} from "../../apps/collections/book";
import {ask} from "../../../shared/core/confirm";
import {useCompanion} from "../../dock/companion/context";
import {capacity,dateOffset,deadlines} from "../../dock/companion/planning";

const format=n=>n.toLocaleString("ko-KR",{maximumFractionDigits:2});
const empty={name:"",host:"",visits:[]};

function Planner({machines,instances}){
  const [id,choose]=useState(""),[reserve,keep]=useState(15),[plan,change]=useState([{id:"1",name:"VM",cpu:2,ram:4,count:1}]);
  const [custom,configure]=useState({id:"",cpu:8,ram:32});
  const host=machines.find(m=>m.id===id)||custom;
  const fields=(row,update,keys)=>keys.map(([key,label])=><label key={key}>{label}
    <input type="number" min={key==="count"?1:0} max={key==="count"?500:1000000} step={key==="count"?1:"any"} value={row[key]}
      onBlur={e=>{if(e.target.value==="")update({...row,[key]:+e.target.min})}}
      onChange={e=>update({...row,[key]:e.target.value===""?"":Math.max(key==="count"?1:0,Math.min(+e.target.max,key==="count"?Math.floor(e.target.value):+e.target.value))})}/></label>);
  const stats=capacity(host,instances,plan,reserve);
  const resources=[["cpu","CPU 코어"],["ram","메모리 GiB"]];
  return <div className="ds-stack">
    <div className="ds-line"><label>대상 장비<select value={id} onChange={e=>choose(e.target.value)}>
      <option value="">직접 입력</option>{machines.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
    </select></label>
    {!host.id&&fields(custom,configure,resources)}
    <label>남겨둘 여유 {reserve}%<input type="range" min={0} max={80} step={5} value={reserve} onChange={e=>keep(+e.target.value)}/></label></div>
    <small>인벤토리에 등록한 할당량을 사용합니다. 직접 입력 시 현재 사용량을 제외한 가용량을 적으세요.</small>
    {plan.map((row,i)=><div className="ds-line fc-alloc" key={row.id}>
      <select aria-label={"종류 "+(i+1)} value={row.name} onChange={e=>change(plan.map(v=>v===row?{...v,name:e.target.value}:v))}><option>VM</option><option>컨테이너</option></select>
      {fields(row,next=>change(plan.map(v=>v===row?next:v)),[...resources,["count","개수"]])}
      <button aria-label={"계획 "+(i+1)+" 삭제"} onClick={()=>change(plan.filter(v=>v!==row))}>삭제</button>
    </div>)}
    <button disabled={plan.length>=30} onClick={()=>change([...plan,{id:uid(),name:"컨테이너",cpu:1,ram:1,count:1}])}>할당 계획 추가</button>
    <div className="fc-cards" role="status">{stats.map((v,i)=><article key={v.field} data-warn={v.left<0}>
      <small>{resources[i][1]} · 총 {format(v.total)}</small>
      <strong>{format(Math.abs(v.left))} {v.left<0?"부족":"여유"}</strong>
      <div className="fc-capacity" role="meter" aria-label={resources[i][1]+" 예상 할당량"}
        aria-valuenow={Math.min(v.total,v.used+v.extra)} aria-valuemin={0} aria-valuemax={v.total||1}
        aria-valuetext={format(v.used+v.extra)+" 할당 · "+format(Math.abs(v.left))+(v.left<0?" 부족":" 여유")}>
        <i style={{width:Math.min(100,(v.used+v.extra)*100/(v.total||1))+"%"}}/>
        <i style={{width:Math.min(100,v.used*100/(v.total||1))+"%"}}/>
        {reserve>0&&<span style={{width:reserve+"%"}}/>}
      </div>
      <small>기존 {format(v.used)} · 추가 {format(v.extra)} · 확보 {format(v.total*reserve/100)}</small>
    </article>)}</div>
    <small>입력한 계획의 합계만 계산합니다. 실제 장비 구성은 변경되지 않습니다.</small>
  </div>;
}

function Hardware({machines}){
  const h=useCenter(),c=useCompanion(),book=useBook(h.owner,h.ready,h.perform,"fleet");
  const [draft,set]=useState(null),[query,search]=useState("");
  const rows=book.data?.equipment||[];
  const dates=[["installed","설치일"],["warranty","보증 만료"],["due","다음 점검"]];
  const soon=date=>date&&date<=dateOffset(h.date,30);
  const save=equipment=>book.save({equipment},"장비 이력을 저장했습니다.",()=>set(null));
  if(!book.data)return book.error?<button onClick={book.retry}>장비 이력 다시 불러오기</button>:<small>장비 이력 불러오는 중…</small>;
  const visit=(id,patch)=>set({...draft,visits:draft.visits.map(v=>v.id===id?{...v,...patch}:v)});
  const invalid=draft?.installed&&[draft.due,draft.warranty,...draft.visits.map(v=>v.day)].some(d=>d&&d<draft.installed);
  if(draft)return <form className="ds-stack" onSubmit={e=>{
    e.preventDefault();
    const entry={...draft,id:draft.id||uid(),name:draft.name.trim(),visits:[...draft.visits].sort((a,b)=>b.day.localeCompare(a.day))};
    save([entry,...rows.filter(r=>r.id!==entry.id)]);
  }}>
    <div className="ds-line"><label>장비 이름<input required maxLength={80} value={draft.name} onChange={e=>set({...draft,name:e.target.value})}/></label>
    <label>인벤토리 장비<select value={draft.host} onChange={e=>set({...draft,host:e.target.value,name:draft.name||machines.find(m=>m.id===e.target.value)?.name||""})}>
      <option value="">연결 안 함</option>
      {machines.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
    </select></label></div>
    <div className="ds-line">{dates.map(([key,label])=><label key={key}>{label}<DateField type="date" value={draft[key]||""} onChange={e=>set({...draft,[key]:e.target.value||null})}/></label>)}</div>
    {draft.visits.map(v=><div key={v.id} className="ds-line">
      <DateField aria-label="정비 날짜" type="date" required max={h.date} value={v.day} onChange={e=>visit(v.id,{day:e.target.value})}/>
      <select aria-label="정비 유형" value={v.kind} onChange={e=>visit(v.id,{kind:e.target.value})}>
        {["점검","부품 교체","수리","업그레이드"].map(t=><option key={t}>{t}</option>)}
      </select>
      <input aria-label="정비 내용" placeholder="정비 내용" required maxLength={80} value={v.note} onChange={e=>visit(v.id,{note:e.target.value})}/>
      <button type="button" onClick={()=>set({...draft,visits:draft.visits.filter(t=>t!==v)})}>제외</button>
    </div>)}
    {invalid&&<small role="alert">설치일보다 이른 날짜를 확인하세요.</small>}
    <div className="ds-line">
      <button type="button" disabled={draft.visits.length>=200} onClick={()=>set({...draft,visits:[{id:uid(),day:h.date,kind:"점검",note:""},...draft.visits]})}>정비 이력 추가</button>
      <button type="button" onClick={()=>set(null)}>취소</button>
      <button className="cp-primary" disabled={invalid||h.busy||!draft.name.trim()||draft.visits.some(v=>!v.note.trim())}>장비 저장</button>
    </div>
  </form>;
  const scheduled=deadlines([],h.plus.prefs.devices,h.date,30);
  const lifecycle=()=>{
    c.close();
    h.forge.setJump({panel:"운영",section:"장비 수명과 인증 만료"});
    h.setPanel("운영");
  };
  const filtered=rows.filter(r=>[r.name,...r.visits.map(v=>v.note)].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="ds-stack">
    <div className="ds-line"><input type="search" placeholder="장비 또는 정비 내용 검색" value={query} onChange={e=>search(e.target.value)}/>
      <button className="cp-primary" disabled={rows.length>=200} onClick={()=>set(empty)}>장비 등록</button></div>
    <details className="dx-group"><summary>기존 만료·교체 일정 · 30일 이내 {scheduled.length}건</summary>
      {scheduled.map((row,i)=><small key={i}>{row.date} · {row.name} · {row.type}</small>)}
      <button onClick={lifecycle}>장비 수명과 인증 만료 관리</button>
    </details>
    {!filtered.length&&<small>{rows.length?"검색 결과가 없습니다.":"장비를 등록하면 점검과 보증 만료 30일 전부터 표시됩니다."}</small>}
    {filtered.sort((a,b)=>Number(!!(soon(b.due)||soon(b.warranty)))-Number(!!(soon(a.due)||soon(a.warranty)))).map(r=><article key={r.id} className="fc-record">
      <div className="ds-line"><strong>{r.name}</strong>
      {r.host&&<small>{machines.find(m=>m.id===r.host)?.name||"인벤토리 연결 확인"}</small>}
      <button onClick={()=>set(r)}>수정</button><button disabled={h.busy} onClick={async()=>{if(await ask(r.name+"의 장비 기록과 정비 이력을 삭제할까요?"))save(rows.filter(v=>v!==r))}}>삭제</button></div>
      <div className="ds-line">{dates.map(([k,label])=>r[k]&&<small key={k} data-warn={k!=="installed"&&!!soon(r[k])}>{label} {r[k]}{k!=="installed"&&r[k]<h.date?" · 지남":""}</small>)}</div>
      {r.visits.map(v=><small key={v.id}>{v.day} · {v.kind} · {v.note}</small>)}
    </article>)}
  </div>;
}

export default function Fleet({atlas}){
  const h=useCenter(),[planning,toggle]=useState(false);
  if(h.shield||h.forge.masked)return <small>개인 화면을 해제해 주세요.</small>;
  if(!atlas.data)return atlas.error?<button onClick={atlas.retry}>인벤토리 다시 불러오기</button>:<small>불러오는 중…</small>;
  return <section className="ds-stack">
    <div className="ds-line"><button aria-pressed={!planning} onClick={()=>toggle(false)}>장비 이력</button>
      <button aria-pressed={planning} onClick={()=>toggle(true)}>용량 계획</button></div>
    <div hidden={planning}><Hardware machines={atlas.data.machines}/></div>
    <div hidden={!planning}><Planner machines={atlas.data.machines} instances={atlas.data.instances}/></div>
  </section>;
}
