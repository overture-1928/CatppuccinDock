import {DateField} from "../../../shared/ui/DateField";
import {ask} from "../../../shared/core/confirm";
import {useState,useEffect,useRef} from "react";
import {useQuery} from "@tanstack/react-query";
import {useCenter} from "../../dock/center/useHub";
import {safeRead} from "../../dock/companion/changes";
import {findMeeting,timeLeft,rollup} from "./musicTools";
import {eligible} from "./mixes";
import {onDay,shift} from "../../apps/math";
import {validId} from "../music";
import {remember} from "../../../shared/core/storage";
import {api} from "../../../shared/lib/api";
import {Disc3,Star,ArrowRight,Play} from "lucide-react";

const duration=n=>n>=3600?Math.floor(n/3600)+"시간 "+Math.floor(n%3600/60)+"분":Math.floor(n/60)+"분 "+n%60+"초";
export function Artwork({tracks,selected}){
  const images=tracks.filter(t=>validId(t.id)&&(!selected||t.id===selected));
  const multi=!selected&&images.length>=4;
  return <span className="dx-art" data-multi={multi} style={{"--art-hue":[...(images[0]?.id||tracks[0]?.title||"")].reduce((h,c)=>(h*33+c.charCodeAt(0))%360,0)}}>
    <Disc3 size={21}/>{images.slice(0,multi?4:1).map(t=><img key={t.id} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e=>e.currentTarget.style.visibility="hidden"} src={"https://i.ytimg.com/vi/"+t.id+"/mqdefault.jpg"}/>)}
  </span>;
}
export function FolderTools({shelf,cur,only,filter}){
  const [folder,type]=useState(""),[over,drop]=useState(null);
  const {lists,folders=[]}=shelf.data;
  const save=(patch)=>shelf.save(patch,"재생목록을 정리했습니다.");
  function move(id,folder){
    if(lists.some(p=>p.id===id))save({lists:lists.map(p=>p.id===id?{...p,folder}:p)});
  }
  return <details className="dx-group">
    <summary>폴더와 커버 관리 · {folders.length}개</summary>
    <div className="music-queue-tools">
      <input value={folder} placeholder="새 폴더 이름" maxLength={48} onChange={e=>type(e.target.value)}/>
      <button disabled={!folder.trim()||folders.length>=50||folders.includes(folder.trim())} onClick={async()=>{if(await save({folders:[...folders,folder.trim()]}))type("")}}>폴더 만들기</button>
    </div>
    <small>목록의 커버를 폴더로 끌어 놓거나 아래에서 이동할 수 있습니다.</small>
    <div className="music-queue-tools">
      <button aria-pressed={only==="*"} onClick={()=>filter("*")}>전체</button>
      {["",...folders].map(f=><button key={f} aria-pressed={only===f||over===f} onClick={()=>filter(f)}
        onDragOver={e=>{e.preventDefault();drop(f)}} onDragLeave={()=>drop(null)}
        onDrop={e=>{e.preventDefault();move(e.dataTransfer.getData("application/x-dock-playlist"),f);drop(null)}}>
        {f||"미분류"} · {lists.filter(p=>(p.folder||"")===f).length}</button>)}
    </div>
    {only&&only!=="*"&&<button onClick={async()=>{if(await ask("폴더를 삭제하고 목록을 미분류로 옮길까요?")&&await save({folders:folders.filter(f=>f!==only),lists:lists.map(p=>p.folder===only?{...p,folder:""}:p)}))filter("*")}}>폴더 삭제</button>}
    {cur&&<><strong>{cur.name}</strong>
      <label>폴더 이동<select value={cur.folder||""} onChange={e=>move(cur.id,e.target.value)}><option value="">미분류</option>{folders.map(f=><option key={f}>{f}</option>)}</select></label>
      <label>표지 선택<select value={cur.cover||""} onChange={e=>save({lists:lists.map(p=>p===cur?{...p,cover:e.target.value}:p)})}>
        <option value="">수록곡 자동 조합</option>{cur.tracks.filter(t=>validId(t.id)).map(t=><option value={t.id} key={t.id}>{t.title}</option>)}</select></label></>}
  </details>
}

export function Highlights({recent,liked,pool,stats,added,start,artist}){
  const top=pool.filter(t=>stats[t.id]?.plays).sort((a,b)=>stats[b.id].plays-stats[a.id].plays);
  const albums=[["이어서 듣기",recent],["자주 들은 곡",top],["좋아요",liked],["최근 추가",pool.filter(t=>added[t.id]).sort((a,b)=>added[b.id]-added[a.id])],["추천 믹스",pool.filter(t=>t.genre)]].filter(([,r])=>r.length);
  if(!albums.length)return null;
  if (albums.length === 1) {
    const [title, picks] = albums[0];
    const rows = picks.slice(0, 200);
    const first = rows[0];
    return <div className="dx-featured">
      <div className="dx-featured-main">
      <button className="dx-play-set" onClick={() => start(first, rows)}>
        <Artwork tracks={rows}/>
        <span><b>{title} · {rows.length}곡</b>{" "}<strong title={first.title}>{first.title}</strong></span>
        <Play size={16} fill="currentColor"/>
        <span className="control-name"> 모음 재생</span>
      </button>
      {first.artist && <button className="dx-featured-artist" onClick={() => artist(first.artist)}>{first.artist}</button>}
      </div>
      {rows.length > 1 && <div className="dx-featured-next">
        {rows.slice(1, 3).map((track, i) => (
          <button key={track.id} onClick={() => start(track, rows)}>
            <small>0{i+2}</small>{" "}
            <span>{track.title}</span>
            <Play size={13}/>
            <span className="control-name"> 여기부터 모음 재생</span>
          </button>
        ))}
      </div>}
    </div>;
  }
  const seen=new Set();
  for(const album of albums){
    const first=album[1].find(t=>!seen.has(t.id));
    if(first){
      seen.add(first.id);
      album[1]=[first,...album[1].filter(t=>t.id!==first.id)];
    }
  }
  return <div className="dx-albums">{albums.map(([title,rows])=><div key={title}>
    <button aria-label={title+" 모음 재생"} title={rows[0].title} onClick={()=>start(rows[0],rows.slice(0,200))}><Artwork tracks={rows}/><strong>{title}</strong></button>
    <button onClick={()=>artist(rows[0].artist)}>{rows[0].artist}</button>
  </div>)}</div>;
}
export function Artist({name,tracks,liked,stats,start,find}){
  const list=tracks.filter(t=>t.artist===name).sort((a,b)=>(stats[b.id]?.plays||0)-(stats[a.id]?.plays||0));
  const albums=new Map(list.filter(t=>t.album).map(t=>[albumKey(t),t]));
  const related=new Set(tracks.filter(t=>t.artist&&t.artist!==name&&albums.has(albumKey(t))).map(t=>t.artist));
  return <>
    <strong>{list.length}곡 · 좋아요 {list.filter(t=>liked.some(v=>v.id===t.id)).length}곡 · {list.reduce((a,t)=>a+(stats[t.id]?.plays||0),0)}회 재생</strong>
    <button onClick={()=>find(name)}>관련 음악 검색 <ArrowRight size={15}/></button>
    {!!albums.size&&<div className="ds-line">{[...albums].map(([k,t])=><button key={k} onClick={()=>{const rows=albumTracks(tracks.filter(v=>albumKey(v)===k));start(rows[0],rows)}}><Artwork tracks={[t]}/>{t.album} {t.date}</button>)}</div>}
    {!!related.size&&<div className="ds-line">함께 참여한 아티스트 {[...related].map(s=><button key={s} onClick={()=>find(s)}>{s}</button>)}</div>}
    {list.map(t=><button className="dx-song" key={t.id} onClick={()=>start(t,list.slice(0,200))}>
      <Artwork tracks={[t]}/><span>{t.title}</span><small>{stats[t.id]?.plays||0}회</small></button>)}
  </>
}
export function useSearchHistory(owner){
  const key="dock:music-terms:"+owner;
  const [items,set]=useState(()=>safeRead(key,[]));
  const save=rows=>{rows.sort((a,b)=>Number(b.pin)-Number(a.pin));set(rows.slice(0,30));remember(key,JSON.stringify(rows.slice(0,30)))};
  const add=text=>{if(!text||text.includes("://"))return;
    save([{text,pin:!!items.find(r=>r.text===text)?.pin},...items.filter(r=>r.text!==text)])};
  return {add,save,items};
}
export function SearchHistory({history,find}){
  const {items,save}=history;
  if(!items.length)return null;
  return <details className="dx-group"><summary>이 기기의 검색 기록 · {items.length}</summary>
    {items.map(r=><div key={r.text} className="music-queue-tools">
      <button aria-label={r.text+" 고정"} aria-pressed={r.pin} onClick={()=>save(items.map(i=>i===r?{...i,pin:!i.pin}:i))}><Star size={14}/></button>
      <button onClick={()=>find(r.text)}>{r.text}</button>
      <button onClick={()=>save(items.filter(i=>i!==r))}>삭제</button></div>)}
    <button onClick={()=>save(items.filter(i=>i.pin))}>고정 제외 기록 지우기</button>
  </details>
}
export function Selection({rows,rules,recent,stats,anchor}){
  const reason=t=>t.id===anchor?.id?"재생 중":rules.blocked?.[t.id]>Date.now()?"직접 제외":rules.hours&&stats[t.id]?.at>Date.now()-rules.hours*3600000?"최근 재생":
    !eligible([t],anchor,rules,recent,stats).length?"같은 가수 간격":"후보";
  const index=rows.findIndex(t=>t.id===anchor?.id);
  const list=[...rows.slice(index+1),...rows.slice(0,index+1)];
  return <details className="dx-group"><summary>선곡 후보와 제외 이유</summary>
    <small>현재 목록 순서입니다. 셔플 시 후보에서 무작위로 고릅니다.</small>
    {list.slice(0,200).map((t,i)=><div className="dx-log" key={i}><span>{t.title}</span><small>{reason(t)}</small></div>)}</details>
}
export function QueueClock({owner,rows,active,controls,shuffle,loop,playing,guided,radio}){
  const [,tick]=useState(0);
  useEffect(()=>{const id=setInterval(()=>tick(v=>v+1),5000);return()=>clearInterval(id)},[]);
  const lengths=safeRead("dock:length:"+owner,{});
  const current=controls.current?.length?.();
  if(active&&current)lengths[active.id]=current;
  const {seconds,unknown,count}=timeLeft(loop===2&&active?[active]:rows,active,lengths,controls.current?.position?.()||0);
  const mode=loop===2?"한 곡 반복":shuffle?"셔플 · 남은 후보":guided?"현재 선곡 조건 기준":loop===1?"한 바퀴":radio?"라디오 전환까지":"목록 끝까지";
  const end=count&&!unknown&&playing&&!shuffle&&!loop&&!guided&&!radio;
  return <small>{mode} · {count?duration(seconds)+" 남음":"재생 시간 확인 중"}{end?" · "+new Date(Date.now()+seconds*1000).toLocaleTimeString("ko-KR",{hour:"2-digit",minute:"2-digit"})+" 종료 예상":""}{unknown>0?" · 길이 미확인 "+unknown+"곡 제외":""}</small>;
}


export function useListening({owner,active,playing,version,controls,shelf,compact}){
  const h=useCenter(), date=h?.date;
  const key="dock:monthly:"+owner;
  const [opt,toggle]=useState(()=>safeRead(key+":opt",false));
  const [status,notify]=useState(null);
  const enabled=!!(opt&&date&&!h?.local?.paused&&!h?.shield&&!h?.forge.masked&&!h?.plus?.prefs?.paused_media?.includes(/^(jf|koel):/.test(active?.id)?"audio":"youtube"));
  const minutes=shelf.data?.pause_before||0;
  const calendar=useQuery({queryKey:["workspace",owner,"calendar"],enabled:!!minutes&&!!active,
    queryFn:({signal})=>api("workspace/calendar",{signal}),staleTime:15000,refetchInterval:60000});
  const [hr,min]=String(h?.clockTime||"00:00").split(":").map(Number);
  const muted=useRef("");
  useEffect(()=>{
    if(!date||!minutes||!calendar.data||!active){notify(null);return}
    let meet;
    for(const delta of [-1,0,1]){
      const day=shift(date,delta);
      const event=findMeeting(calendar.data.records,day,hr*60+min-delta*1440,minutes,onDay);
      if(event){meet={...event,key:event.id+day};break}
    }
    if(!meet&&status?.title&&!playing)notify({resume:true});
    if(meet&&playing&&muted.current!==meet.key){
      muted.current=meet.key;
      controls.current?.pause?.();notify({title:meet.title});
    }else if(playing&&status)notify(null);
  },[date,minutes,calendar.data,active,hr,min,playing,status,controls]);
  useEffect(()=>{
    if(!active||!playing)return;
    const durationKey="dock:length:"+owner;
    let last=performance.now(),known=0;
    const save=()=>{
      const seconds=Math.floor((performance.now()-last)/1000);
      const len=Math.round(controls.current?.length?.());
      if(len>0&&Number.isFinite(len)&&len!==known&&!active.file&&!h?.shield&&!h?.forge.masked&&!h?.local?.paused){
        known=len;
        const map=safeRead(durationKey,{});
        delete map[active.id];
        remember(durationKey,JSON.stringify(Object.fromEntries(Object.entries({...map,[active.id]:len}).slice(-800))));
      }
      if(!enabled||seconds<1)return;
      last+=seconds*1000;
      const rows=safeRead(key,[]);
      const artist=active.file?"기기 파일":active.artist||"미분류";
      const genre=active.genre||"미분류";
      const trackId=active.file?"":active.id;
      const row=rows.find(r=>r.date===date&&r.hour===hr&&r.artist===artist&&r.genre===genre&&r.trackId===trackId);
      if(row)row.seconds+=seconds;
      else rows.push({artist,genre,date,hour:hr,seconds,trackId});
      remember(key,JSON.stringify(rows.slice(-5000)));
    };
    const timer=setInterval(save,10000);
    window.addEventListener("pagehide",save);
    return ()=>{save();clearInterval(timer);window.removeEventListener("pagehide",save)};
  },[key,owner,active,playing,version,controls,date,hr,enabled,h?.shield,h?.forge.masked,h?.local?.paused]);
  return {enabled,status,notify,opt,toggle:value=>{toggle(value);remember(key+":opt",JSON.stringify(value))},key,minutes,date,compact};
}
import {albumKey,albumTracks,monthly} from "./musicInsights";
export function HistorySettings({state,shelf}){
  const {key,date,opt,toggle}=state;
  const [month,select]=useState((date||new Date().toISOString()).slice(0,7));
  const [,refresh]=useState(0);
  const log=safeRead(key,[]);
  const stats=rollup(log,month);
  const music=monthly(safeRead(key.replace("dock:monthly:","dock:listen-log:"),[]),month);
  const previous=rollup(log,month?shift(month+"-01",-1).slice(0,7):"no-month");
  return <>
    <details className="dx-group"><summary>감상 통계 · {duration(stats.total)}</summary>
      <label><input type="checkbox" checked={opt} onChange={e=>toggle(e.target.checked)}/>이 기기에서 감상 시간 기록</label>
      <small>기기에서 들은 곡과 시간을 기록합니다. 기기 파일은 파일명 없이 합산합니다.</small>
      <DateField type="month" aria-label="감상 월" value={month} min="2000-01" max={date?.slice(0,7)} onChange={e=>{if(e.target.value)select(e.target.value)}}/>
      <p>이전 달 {duration(previous.total)} · 가장 많이 들은 장르 {previous.genres[0]?.[0]||"—"} → {stats.genres[0]?.[0]||"—"}</p>
      <strong>이달의 곡 · {music.count}곡</strong>
      <small>보관된 기록에서 처음 들은 곡 {music.fresh}곡 · {Math.round(music.fresh*100/(music.count||1))}%</small>
      {music.top.map(t=><div className="dx-log" key={t.id}><span>{t.title} · {t.artist}</span><meter max={music.top[0].count} value={t.count}/>{t.count}회</div>)}
      {stats.artists.map(([artist,n])=><div className="dx-log" key={artist}><span>{artist} · {previous.artists.some(([a])=>a===artist)?(previous.artists.findIndex(([a])=>a===artist)-stats.artists.findIndex(([a])=>a===artist)>0?"↑":previous.artists.findIndex(([a])=>a===artist)===stats.artists.findIndex(([a])=>a===artist)?"–":"↓"):"새 진입"}</span><meter max={stats.artists[0][1]} value={n}/>{duration(n)}</div>)}
      {stats.slots.map((n,i)=><div key={i} className="dx-log"><small>{i*6}~{i*6+6}시</small><meter max={Math.max(...stats.slots,1)} value={n}/>{duration(n)}</div>)}
      <button onClick={async()=>{if(await ask("이 기기의 월별 감상 시간을 삭제할까요?")){remember(key,"[]");remember(key.replace("dock:monthly:","dock:listen-log:"),"[]");refresh(v=>v+1)}}}>기록 지우기</button>
    </details>
    {shelf.data&&<details className="dx-group"><summary>일정과 재생 오류</summary>
      <label>일정 시작 전 일시정지<select value={state.minutes} onChange={e=>shelf.save({pause_before:+e.target.value})}>
        {[0,1,3,5,10,15].map(v=><option value={v} key={v}>{v?v+"분 전":"끄기"}</option>)}
      </select></label>
      <label><input type="checkbox" checked={shelf.data.skip_errors} onChange={e=>shelf.save({skip_errors:e.target.checked})}/>오류가 난 곡 자동 건너뛰기</label>
      <small>연속 오류가 3곡이면 재생을 멈춥니다. 일정이 끝나면 이어 듣기를 제안합니다.</small>
    </details>}
  </>
}
