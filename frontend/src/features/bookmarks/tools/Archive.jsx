import {useState,useEffect,useMemo} from "react";
import {stored,remember} from "../../../shared/core/storage";
import {ask} from "../../../shared/core/confirm";
import {localList} from "../../widgets/layout/canvas";
import {compareFrames,duration,frameAt,validRecording,isStaleFrame} from "../../apps/recorder/recording";

const bytes=row=>JSON.stringify(row).length*2;
const size=n=>(n/1024).toFixed(1)+" KB";
const value=n=>Number.isFinite(n)?Number(n.toPrecision(6)).toString():"—";
const signed=n=>(n>0?"+":"")+value(n);
const interval=s=>Math.floor(s/60)+"분 "+s%60+"초";

function Countdown({data,session}){
  const [now,tick]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>tick(Date.now()),1000);return ()=>clearInterval(timer)},[]);
  const left=Math.max(0,Math.ceil(session.end-now/1000));
  const used=useMemo(()=>bytes(data),[data]);
  return <small role="status">녹화 중 · 남은 시간 {interval(left)} · {size(used)} 사용 · 종료 시 약 {size(used*(1+Math.floor(left/60)/Math.max(data.frames.length,1)))}</small>;
}

function Comparison({list}){
  const [ids,pick]=useState(["",""]),[step,seek]=useState(0),[elapsed,align]=useState(false);
  const [changes,filter]=useState(true),[query,search]=useState("");
  const pair=ids.map(id=>list.find(t=>t.at===+id));
  const complete=pair.every(Boolean);
  const limit=elapsed&&complete?Math.min(...pair.map(t=>duration(t.data))):100;
  const position=Math.min(step,limit);
  const frames=pair.map(t=>frameAt(t?.data,position,elapsed));
  const ages=frames.map((f,i)=>f&&elapsed?position-(f[0]-pair[i].data.frames[0][0]):0);
  const stale=ages.some((age,i)=>isStaleFrame(frames[i],age));
  const diff=complete&&!stale?compareFrames(...frames):[];
  const names=new Map();
  const groups=pair.map((v,i)=>{
    const tiles=frames[i]?.[2]?.tiles||v?.data.tiles||[];
    for(const t of tiles)names.set(String(t.id),t.name);
    return tiles;
  });
  const visible=diff.filter(r=>(!changes||r.changed)&&
    [names.get(r.id),r.key].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="ca-compare">
    <strong>녹화 비교</strong>
    <div className="ds-grids">{pair.map((v,i)=><div key={i}>
      <select aria-label={"비교 녹화 "+(i+1)} value={v?ids[i]:""} onChange={e=>{pick(ids.map((id,j)=>i===j?e.target.value:id));seek(0)}}>
        <option value="">{i?"비교 녹화 선택":"기준 녹화 선택"}</option>
        {list.map(t=><option value={t.at} key={t.at} disabled={+ids[1-i]===t.at}>{t.name}</option>)}
      </select>
      {frames[i]&&<small>{new Date(frames[i][0]*1000).toLocaleString()}{ages[i]>0&&" · "+interval(ages[i])+" 전 측정"}</small>}
    </div>)}</div>
    {complete&&<>
      <div className="ds-line">
        <select aria-label="비교 방식" value={elapsed?"time":"index"} onChange={e=>{align(e.target.value==="time");seek(0)}}>
          <option value="index">진행률 기준</option><option value="time">시작 후 경과 시간</option>
        </select>
        <b>{elapsed?interval(position):position+"%"}</b>
        <input aria-label="비교 진행률" type="range" min={0} max={limit} value={position} disabled={!limit} onChange={e=>seek(+e.target.value)}/>
      </div>
      {elapsed&&<small>두 기록이 겹치는 구간에서 각각 해당 시각까지 수집한 마지막 값을 표시합니다.</small>}
      <div className="ds-line">
        <label><input type="checkbox" checked={changes} onChange={e=>filter(e.target.checked)}/>변경만 {diff.filter(r=>r.changed).length}/{diff.length}</label>
        <input type="search" aria-label="비교 지표 검색" placeholder="서비스 또는 지표 검색" value={query} onChange={e=>search(e.target.value)}/>
      </div>
      <div className="ca-deltas" aria-label="지표별 변화">
        {visible.length===0&&<small>{stale?"측정 공백이 길어 증감 계산을 보류했습니다. 아래는 마지막 수집값입니다.":query?"검색과 일치하는 지표가 없습니다.":changes?"이 시점에는 달라진 지표가 없습니다.":"이 시점에 수집된 지표가 없습니다."}</small>}
        {visible.map(({id,key,from,to,delta,percent})=><div key={JSON.stringify([id,key])}>
          <span><strong>{names.get(id)||id}</strong> · {key}</span>
          <span>{value(from)} → {value(to)}</span>
          <b data-direction={delta>0?"up":delta<0?"down":"same"}>
            {from===null?"새로 수집":to===null?"미수집":signed(delta)}
            {Number.isFinite(percent)&&" ("+signed(percent)+"%)"}
          </b>
        </div>)}
      </div>
      <div className="ds-grids">{groups.map((tiles,i)=><div key={i}>{tiles.map(t=><div className="ca-log" key={t.id}>
        <b>{t.name}</b>{Object.entries(frames[i][1][t.id]||{}).map(([k,n])=><small key={k}>{k} · {value(n)}</small>)}
      </div>)}</div>)}</div>
    </>}
  </section>;
}

export default function Archive({data,session,owner,viewing,restore}){
  const key="dock:archive:"+owner;
  const [list,set]=useState(()=>localList(key,stored)),[name,type]=useState(""),[error,fail]=useState("");
  const entries=useMemo(()=>list.filter(a=>a?.name&&validRecording(a.data)),[list]);
  const usage=useMemo(()=>size(bytes(list)),[list]);
  function save(rows){
    const text=JSON.stringify(rows);
    if(text.length*2>3200000)return fail("보관함 한도를 초과했습니다. 이전 녹화를 정리하세요.");
    remember(key,text);
    if(stored(key)!==text)return fail("브라우저 저장 공간이 부족합니다.");
    set(rows);type("");fail("");return true;
  }
  return <>
    {session&&data&&<Countdown data={data} session={session}/>}
    <details className="dx-group"><summary>녹화 보관함 · {entries.length}개 · {usage} / 3,125 KB</summary>
      <div className="ds-line"><input maxLength={60} placeholder="녹화 이름" value={name} onChange={e=>type(e.target.value)}/>
        <button disabled={!!viewing||!!session||!data||!name.trim()} onClick={()=>{
          if(entries.some(t=>t.name===name.trim()))return fail("같은 이름의 녹화가 있습니다. 다른 이름을 입력하세요.");
          save([{at:Date.now(),name:name.trim(),data},...list]);
        }}>현재 기록 보관</button></div>
      {error&&<small role="alert">{error}</small>}
      {entries.map(a=><div className="ds-line" key={a.at}><b>{a.name}</b><small>{new Date(a.at).toLocaleString()} · {a.data.frames.length}개 시점</small>
        <button disabled={!!session} aria-pressed={viewing===a} onClick={()=>restore(a)}>보기</button>
        <button onClick={async()=>{
          if(await ask(a.name+" 녹화를 삭제할까요?")&&save(list.filter(t=>t!==a))&&viewing===a)restore(null);
        }}>삭제</button></div>)}
      {entries.length>1&&<Comparison list={entries}/>}
    </details>
  </>
}
