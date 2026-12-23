import {useEffect,useState,useRef} from "react";
import {useQuery} from "@tanstack/react-query";
import {providers} from "./musicPrefs";
import {api} from "../../../shared/lib/api";
import {validId} from "../music";
import {playlistDelta,applyDelta} from "./playback";

export function MusicPrefs({shelf,rows}){
  const [pick,set]=useState("");
  if(!shelf.data)return null;
  const {sources=[],tastes={},covers}=shelf.data;
  const values=[...new Set([...Object.keys(tastes),...rows.flatMap(t=>[t.artist&&"a:"+t.artist,t.genre&&"g:"+t.genre]).filter(k=>k&&k.length<=160)])];
  const key=pick||values[0];
  const order=[...new Set([...sources,...Object.keys(providers)])];
  return <details className="dx-group"><summary>음원 우선순위와 추천 취향</summary>
    <label><input type="checkbox" checked={!!covers} onChange={e=>shelf.save({covers:e.target.checked})}/>앨범 표지 불러오기 · Cover Art Archive에 발매 ID 전송</label>
    <small>같은 곡이 여러 출처에 있을 때 적용됩니다. 누른 출처를 맨 앞으로 옮깁니다.</small>
    <div className="ds-line">{order.map((k,i)=><button key={k} onClick={()=>shelf.save({sources:[k,...order.filter(v=>v!==k)]})}>{sources.length?(i+1)+". ":""}{providers[k]}</button>)}<button aria-pressed={!sources.length} onClick={()=>shelf.save({sources:[]})}>곡별 기본값</button></div>
    {key&&<div className="ds-line"><select aria-label="추천 아티스트 또는 장르" value={key} onChange={e=>set(e.target.value)}>{values.map(k=><option key={k} value={k}>{k.startsWith("g:")?"장르":"가수"} · {k.slice(2)} {tastes[k]>0?"↑":tastes[k]<0?"↓":""}</option>)}</select>
      {[-1,0,1].map(v=><button aria-pressed={(tastes[key]||0)===v} key={v} onClick={()=>{const next={...tastes};if(v)next[key]=v;else delete next[key];shelf.save({tastes:next})}}>{["줄이기","기본","늘리기"][v+1]}</button>)}</div>}
  </details>
}

export function Filters({value,set}){
  function prop(k){return {value:value[k]||"",onChange:e=>set({...value,[k]:e.target.value})}}
  return <details className="ca-filter"><summary>상세 필터 {Object.values(value).filter(Boolean).length||""}</summary>
    <div className="music-queue-tools">
      <select aria-label="음원 출처" {...prop("source")}><option value="">모든 출처</option>{Object.entries({...providers,local:"기기 파일"}).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
      <input placeholder="아티스트" {...prop("artist")}/><input placeholder="앨범" {...prop("album")}/>
      <select aria-label="곡 길이" {...prop("time")}><option value="">모든 길이</option><option value="short">3분 미만</option><option value="normal">3~6분</option><option value="long">6분 이상</option><option value="unknown">미확인</option></select>
      <button onClick={()=>set({})}>초기화</button>
    </div>
  </details>
}

export function useLengths(owner,tracks,enabled){
  const ids=tracks.filter(t=>validId(t.id)).map(t=>t.id).slice(0,50).sort();
  return useQuery({queryKey:["music-lengths",owner,ids],enabled:!!enabled&&!!ids.length,staleTime:3600000,retry:false,
    queryFn:({signal})=>api("music/durations",{method:"POST",body:JSON.stringify({ids}),signal})});
}

// Only append new tracks. Removals always require the playlist review screen.
export function usePlaylistRefresh(owner,shelf,enabled){
  const latest=useRef(shelf),[message,report]=useState("");
  latest.current=shelf;
  const signature=shelf.data?.lists.filter(p=>p.watch&&p.youtube_list).map(p=>p.id+":"+p.youtube_list).join(",");
  useEffect(()=>{
    if(!enabled||!signature)return;
    const controller=new AbortController();
    let running=false;
    async function check(){
      if(running||document.hidden)return;
      running=true;
      try{
        const entry=latest.current;
        const updates=new Map();
        for(const p of entry.data.lists.filter(p=>p.watch&&p.youtube_list)){
          if(controller.signal.aborted)return;
          const id=p.youtube_list;
          const result=await api("music/playlist",{method:"POST",body:JSON.stringify({id}),signal:controller.signal});
          const remote={...result,id,tracks:result.tracks.filter(t=>validId(t.id)).map(t=>({id:t.id,title:t.title.slice(0,240),artist:(t.artist||"").slice(0,160)}))};
          const {added}=playlistDelta(p,remote);
          const keys=new Set(added.slice(0,200-p.tracks.length).map(t=>t.id));
          if(keys.size)updates.set(p.id,applyDelta(p,remote,keys));
        }
        if(controller.signal.aborted||latest.current.data.revision!==entry.data.revision)return;
        if(updates.size)await entry.save({lists:entry.data.lists.map(p=>updates.get(p.id)||p)});
        report("외부 목록 확인 · "+new Date().toLocaleTimeString());
      }catch{if(!controller.signal.aborted)report("외부 목록을 확인하지 못했습니다.")}finally{running=false}
    }
    check();
    const timer=setInterval(check,1800000);
    return ()=>{clearInterval(timer);controller.abort()};
  },[owner,signature,enabled]);
  return message;
}
