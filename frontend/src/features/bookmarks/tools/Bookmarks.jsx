import {useEffect, useRef, useState} from "react";
import {ArrowDown,ArrowUp, X} from "lucide-react";
import {useCenter} from "../../dock/center/useHub";
import {useCompanion} from "../../dock/companion/context";
import {recordBookmarkVisit} from "../bookmarkActivity";
import {stored,remember} from "../../../shared/core/storage";
import {api} from "../../../shared/lib/api";
import {patterns} from "../../operations/monitoring/insights";

function logFor(key){
  try {
    const data=JSON.parse(stored(key)||"[]");
    return data.filter(v=>Array.isArray(v)&&typeof v[0]==="string"&&v[1]>Date.now()-30*86400000);
  } catch { return []; }
}
export function usePatterns(h) {
  const key="dock:patterns:"+h.owner;
  const [enabled,toggle]=useState(()=>stored(key+":enabled")==="1");
  useEffect(()=>{
    if(!h.ready||!enabled||h.shield||h.forge.masked)return;
    const record=e=>{
      const rows=logFor(key);
      if(rows.at(-1)?.[0]===e.detail.id&&Date.now()-rows.at(-1)[1]<1000)return;
      remember(key,JSON.stringify([...rows.slice(-1499),[e.detail.id,Date.now()]]));
    };
    window.addEventListener("dock:bookmark-visited",record);
    return ()=>window.removeEventListener("dock:bookmark-visited",record);
  },[enabled,key,h.shield,h.forge.masked,h.ready]);
  return {enabled,key,toggle:v=>{remember(key+":enabled",v?"1":"0");toggle(v);}};
}

import {patterns as breakdown} from "../../operations/monitoring/analysis";
export function PatternPanel({links}){
  const h=useCenter();
  const {visits:{enabled,toggle,key}}=useCompanion();
  const [,update]=useState(0);
  const usage=breakdown(h.page.tabs,logFor(key));
  const {hours,pairs,popular}=patterns(logFor(key),links);
  const name=id=>links.get(id)?.name;
  return <>
    <label><input type="checkbox" checked={enabled} onChange={e=>toggle(e.target.checked)}/>이 기기에서 북마크와 기능 이용 패턴 기록</label>
    <small>북마크는 30일간 최대 1,500회의 ID와 열린 시각을 보관합니다. 기능 검색은 앱 및 설정의 실행 횟수만 이 브라우저에 저장합니다.</small>
    <div className="cp-bars">
      {hours.map((count,i)=><span key={i} style={{height:(3+count*97/Math.max(...hours,1))+"%"}} title={i+"시 · "+count+"회"}/>)}
    </div>
    <small>0시 → 23시 · {popular.length?"가장 자주 이용한 시간은 "+hours.indexOf(Math.max(...hours))+"시입니다.":"기록이 없습니다."}</small>
    {[[usage.categories,"카테고리별 이용 횟수"],[usage.pairs,"5분 안에 함께 연 조합 · 방문 세션별"]].map(([rows,title])=>rows.length>0&&<div key={title}><h4>{title}</h4>
      {rows.map(([name,n])=><div key={name} className="cp-reading">{name}<small>{n}회</small></div>)}</div>)}
    <h4>자주 여는 북마크</h4>
    {popular.map(([id,count])=><div className="cp-reading" key={id}>{name(id)} <small>{count}회</small></div>)}
    <details><summary>10분 안에 연속으로 연 사이트</summary>
    {pairs.map(([pair,count])=><div className="cp-reading" key={pair}>{pair.split("/").map(name).join(" + ")} <small>{count}회</small></div>)}</details>
    <button onClick={()=>{remember(key,"[]");remember(key+":commands","{}");remember("dock:space-log:"+h.owner,"[]");update(v=>v+1);}}>기기 기록 지우기</button>
  </>;
}

function Sequence({list}){
  const [delay,set]=useState(3),[active,run]=useState(false),[msg,say]=useState("");
  const timer=useRef();
  const windows=useRef([]);
  function cancel(){
    clearTimeout(timer.current);
    for(const win of windows.current)try{ if(win?.location.href==="about:blank")win.close(); }catch{ /* user navigated */ }
    windows.current=[];
  }
  useEffect(()=>cancel,[]);
  function begin(){
    if(active)return;
    // Reserve only the requested tabs during the user's click. Fail closed if popups are blocked.
    const allowed=list.filter(l=>/^https?:\/\//i.test(l.url));
    if(!allowed.length || allowed.length!==list.length)return say("HTTP 또는 HTTPS 주소만 실행할 수 있습니다.");
    for(const link of allowed){
      const win=window.open("about:blank","_blank");
      if(!win){cancel();say("여러 탭 열기가 차단되었습니다. 이 사이트의 팝업을 허용하고 다시 실행하세요.");return;}
      win.opener=null;
      win.document.title=link.name+" · 열기 대기";
      windows.current.push(win);
    }
    run(true);
    function launch(i){
      const win=windows.current.shift();
      const l=allowed[i];
      try {
        if(!win.closed && win.location.href==="about:blank"){
          win.location.replace(l.url);
          recordBookmarkVisit(l.id);
        }
      }catch{ /* already navigated */ }
      say((i+1)+" / "+allowed.length+" · "+l.name);
      if(i<allowed.length-1)timer.current=setTimeout(()=>launch(i+1),delay*1000);
      else run(false);
    }
    launch(0);
  }
  return <>
    <div className="cp-row">
      <label>실행 간격 <input aria-label="실행 간격" type="number" min={1} max={120} value={delay} onChange={e=>set(+e.target.value)}/>초</label>
      {active?<button onClick={()=>{cancel();run(false);say("남은 실행을 취소했습니다.");}}>실행 중지</button>:
        <button disabled={!list.length||list.length>10||delay<1||delay>120} onClick={begin}>{list.length}개 순서대로 열기</button>}
    </div>
    <small>최대 10개 탭을 먼저 열고 순서대로 이동합니다. 이 창을 닫으면 대기 중인 탭은 취소됩니다.</small>
    {msg&&<small role="status">{msg}</small>}
  </>;
}

export function Bookmarks({tab}){
  const h=useCenter(), c=useCompanion();
  const groups=h.page.tabs.flatMap(t=>t.categories.map(g=>({...g,label:t.name+" / "+g.name})));
  const links=new Map(groups.flatMap(g=>g.links.map(l=>[l.id,l])));
  const ids=c.data?.tray||[];
  const [category,to]=useState(""),[item,pick]=useState(""),[selected,check]=useState([]);
  const [msg,say]=useState("");
  const choose=ids.filter(k=>links.has(k)&&(!selected.length||selected.includes(k)));
  const save=tray=>c.save({tray});
  function shift(i,j){
    const rows=ids.slice();
    rows.splice(j,0,...rows.splice(i,1));
    save(rows);
  }
  async function move(){
    const ok=await h.perform(async()=>{
      const data=await api("bookmark-tools/bulk",{method:"POST",body:JSON.stringify({action:"move",ids:choose,category_id:category})});
      if (data.undo_id)h.rememberMove(data.undo_id);
      await h.reloadPortal();
    });
    if(ok){
      const saved=await save(ids.filter(id=>!choose.includes(id)));
      say(saved?"이동했습니다.":"이동은 완료됐지만 보관함이 변경되었습니다.");
      check([]);
    }
  }
  if(tab==="이용 패턴")return <PatternPanel links={links}/>;
  return <>
    <div className="cp-row">
      <select aria-label="보관할 북마크" value={item} onChange={e=>pick(e.target.value)}>
        <option value="">북마크 선택</option>
        {groups.map(g=><optgroup label={g.label} key={g.id}>{g.links.filter(l=>!ids.includes(l.id)).map(l=><option value={l.id} key={l.id}>{l.name}</option>)}</optgroup>)}
      </select>
      <button disabled={!item||ids.length>=100||h.busy} onClick={()=>{save([...ids,item]);pick("");}}>임시 보관</button>
    </div>
    <small>북마크를 우클릭해도 담을 수 있습니다. 선택한 항목이 없으면 보관함 전체에 적용합니다.</small>
    {ids.map((id,i)=><div className="cp-row" key={id}>
      <label><input type="checkbox" checked={selected.includes(id)} onChange={e=>check(e.target.checked?[...selected,id]:selected.filter(k=>k!==id))}/>{links.get(id)?.name||"사용할 수 없는 링크"}</label>
      <button disabled={!i} title="위로" onClick={()=>shift(i,i-1)}><ArrowUp size={14}/></button>
      <button disabled={i===ids.length-1} title="아래로" onClick={()=>shift(i,i+1)}><ArrowDown size={14}/></button>
      <button title="보관함에서 빼기" onClick={()=>{save(ids.filter(k=>k!==id));check(selected.filter(k=>k!==id));}}><X size={14}/></button>
    </div>)}
    {!!ids.length&&<>
      <div className="cp-row">
        <select value={category} aria-label="이동할 카테고리" onChange={e=>to(e.target.value)}>
          <option value="">이동할 카테고리</option>{groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}
        </select>
        <button disabled={!category||!choose.length||h.busy} onClick={move}>{choose.length}개 이동</button>
      </div>
      <Sequence list={choose.map(id=>links.get(id))}/>
    </>}
    {msg&&<small role="status">{msg}</small>}
  </>;
}
