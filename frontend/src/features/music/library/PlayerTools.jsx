import {DateField} from "../../../shared/ui/DateField";
import {EditList} from "./TrackEditor";
import {ask} from "../../../shared/core/confirm";
import {useState,useEffect,useRef,useMemo} from "react";
import {useQuery} from "@tanstack/react-query";
import {api} from "../../../shared/lib/api";
import {remember,stored} from "../../../shared/core/storage";
import {uid} from "../../apps/kit";
import {validId,mergeTracks} from "../music";
import {useCenter} from "../../dock/center/useHub";
import {safeRead} from "../../dock/companion/changes";
import {Sheet} from "../../dock/companion/Sheet";
import Versions from "../../dock/companion/Versions";

function clean(list){
  return mergeTracks(list.filter(t=>t&&!t.file&&(validId(t.id)||/^(jf|koel):/.test(t.id)))).slice(0,200)
    .map(t=>({id:t.id,title:String(t.title||t.id).slice(0,240),artist:String(t.artist||"").slice(0,160)}));
}
function position(controls){
  const n=controls.current?.position?.();
  return Number.isFinite(n)?Math.max(0,Math.min(604800,Math.floor(n))):0;
}
export function useSession({owner,active,playing,version,controls,listening,shuffle,loop}){
  const key="dock:continue:"+owner, historyKey="dock:listen-log:"+owner;
  const h=useCenter(), [mode,choose]=useState(()=>stored(key+":opt")||"off");
  const [last,restore]=useState(()=>safeRead(key,null));
  const [timer,sleep]=useState(null);
  const [edit,configure]=useState(null);
  const canStore=!!(h?.ready&&!h.shield&&!h.forge.masked&&!h.local?.paused&&!h.plus?.prefs?.paused_media?.includes(/^(jf|koel):/.test(active?.id)?"audio":"youtube"));
  const track=useMemo(()=>clean([active])[0],[active]);
  useEffect(()=>{
    if(!playing||!track||mode==="off"||!canStore)return;
    const store=()=>{
      if(stored(key+":opt")!==mode)return;
      remember(key,JSON.stringify({track,offset:mode==="time"?position(controls):0,shuffle,loop}));
    };
    store();
    const interval=setInterval(store,8000);
    window.addEventListener("pagehide",store);
    return ()=>{clearInterval(interval);window.removeEventListener("pagehide",store);if(controls.current)store()};
  },[key,playing,track,controls,mode,canStore,shuffle,loop]);
  const logged=useRef(-1);
  useEffect(()=>{
    if(!listening.enabled||!track||!playing||logged.current===version)return;
    logged.current=version;
    const item={at:Date.now()/1000,day:h.date,hour:Number(h.clockTime?.slice(0,2))||0,kind:"음악",message:track.title,track};
    remember(historyKey,JSON.stringify([item,...safeRead(historyKey,[])].slice(0,1000)));
  },[historyKey,track,playing,version,listening.enabled,h?.date,h?.clockTime]);
  const fav=useMemo(()=>{
    if(!listening.enabled||active)return null;
    const day=new Date(h.date+"T12:00Z").getUTCDay(),hour=Number(h.clockTime.slice(0,2));
    const scores=new Map();
    let best=null;
    for(const e of safeRead(historyKey,[])){
      if(!e.track)continue;
      const distance=Math.abs(hour-e.hour);
      const score=(new Date(e.day+"T12:00Z").getUTCDay()===day?2:0)+(Math.min(distance,24-distance)<=2?2:0);
      if(!score)continue;
      const count=(scores.get(e.track.id)||0)+score;
      scores.set(e.track.id,count);
      if(count>(best?.count||0))best={track:e.track,count};
    }
    return best?.track;
  },[historyKey,listening.enabled,active,h?.date,h?.clockTime]);
  useEffect(()=>{
    if(!timer?.at)return;
    const timeout=setTimeout(()=>{controls.current?.pause?.();sleep(null)},Math.max(0,timer.at-Date.now()));
    return ()=>clearTimeout(timeout);
  },[timer,controls]);
  function finished(end){
    if(!timer)return false;
    if(timer.count>1){sleep({...timer,count:timer.count-1});return false;}
    if(timer.count===1||(timer.end&&end)||timer.at<=Date.now()){
      sleep(null);return true;
    }
    return false;
  }
  return {timer,sleep,edit,configure,finished,fav,mode,historyKey,last:mode!=="off"&&canStore&&!active?last:null,
    change:v=>{
      remember(key+":opt",v);
      if(v==="off"){remember(key,"null");restore(null)}
      if(v==="song"&&last){restore({...last,offset:0});remember(key,JSON.stringify({...last,offset:0}))}
      choose(v);
    }};
}

export function SongPreferences({session,shelf}){
  const song=session.edit, close=()=>session.configure(null);
  const previous=shelf.data.preferences||[], rest=previous.filter(p=>p.id!==song.id);
  const [draft,set]=useState(()=>previous.find(p=>p.id===song.id)||{id:song.id,volume:null,skip:false,offset:0});
  async function save(reset){
    if(await shelf.save({preferences:reset?rest:[...rest,draft]},"곡별 설정을 반영했습니다."))close();
  }
  return <Sheet title="곡별 설정" close={close}><form className="ds-stack" onSubmit={e=>{e.preventDefault();save(false)}}>
    <strong>{song.title}</strong>
    <label className="ds-line">음량 (%)<input type="number" min="0" max="100" placeholder="기본 음량" value={draft.volume??""}
      onChange={e=>set({...draft,volume:e.target.value===""?null:+e.target.value})}/></label>
    <label className="ds-line">시작 위치 (초)<input type="number" min="0" max="604800" value={draft.offset} onChange={e=>set({...draft,offset:+e.target.value})}/></label>
    <label><input type="checkbox" checked={draft.skip} onChange={e=>set({...draft,skip:e.target.checked})}/> 자동 선곡에서 항상 제외</label>
    <div className="ds-line"><button type="button" onClick={()=>save(true)}>곡 설정 초기화</button><button>설정 저장</button></div>
  </form></Sheet>;
}

function Sleep({session}){
  const {timer,sleep}=session;
  const [time,set]=useState("23:00"), [count,num]=useState(3);
  function until(){
    const at=new Date(),[h,m]=time.split(":").map(Number);
    at.setHours(h,m,0,0);
    if(at.getTime()<=Date.now())at.setDate(at.getDate()+1);
    sleep({at:at.getTime()});
  }
  return <div className="ds-stack">
    <strong>재생 종료 예약</strong>
    {timer?<div className="ds-line"><span>{timer.end?"목록 마지막 곡":timer.at?new Date(timer.at).toLocaleString("ko-KR"):timer.count+"곡 후"}</span><button onClick={()=>sleep(null)}>예약 취소</button></div>:
      <div className="ds-line"><DateField aria-label="종료 시각" type="time" value={time} onChange={e=>set(e.target.value)}/>
      <button disabled={!time} onClick={until}>기기 시간에 맞춰 종료</button>
      <input aria-label="남은 곡 수" type="number" min={1} max={200} value={count} onChange={e=>num(+e.target.value)}/>
      <button disabled={!Number.isInteger(count)||count<1||count>200} onClick={()=>sleep({count})}>곡 수로 종료</button>
      <button onClick={()=>sleep({end:true})}>목록 끝에서 종료</button></div>}
    <small>이 창이 열려 있는 동안 적용됩니다. 곡 수에는 현재 곡이 포함됩니다.</small>
  </div>;
}
function MusicDays({session,start,date}){
  const [day,select]=useState(date);
  const [,tick]=useState(0);
  const rows=safeRead(session.historyKey,[]);
  async function erase(id){
    if(!await ask(day+"의 "+(id?"선택한 곡":"전체 감상 기록")+"을 이 기기에서 지울까요?"))return;
    const monthly=session.historyKey.replace("dock:listen-log:","dock:monthly:");
    remember(session.historyKey,JSON.stringify(safeRead(session.historyKey,[]).filter(e=>e.day!==day||id&&e.track?.id!==id)));
    remember(monthly,JSON.stringify(safeRead(monthly,[]).filter(e=>e.date!==day||id&&e.trackId!==id)));
    tick(i=>i+1);
  }
  const month=day.slice(0,7);
  const songs=clean(rows.filter(e=>e.day===day).map(e=>e.track));
  const first=new Date(month+"-01T12:00Z"),len=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  return <div className="ds-stack">
    <label className="ds-line">감상한 달<DateField type="month" value={month} onChange={e=>{if(e.target.value)select(e.target.value+"-01")}}/></label>
    <div className="ds-days">{[..."일월화수목금토"].map(k=><small key={k}>{k}</small>)}{Array.from({length:len},(_,i)=>{
      const d=month+"-"+String(i+1).padStart(2,"0"),n=rows.filter(e=>e.day===d).length;
      return <button key={d} style={i?{}:{gridColumnStart:first.getUTCDay()+1}} aria-pressed={d===day} onClick={()=>select(d)}>{i+1}<small>{n?n+"곡":"·"}</small></button>
    })}</div>
    <div className="ds-line"><span>{day} · {songs.length}곡</span><button disabled={!songs.length} onClick={()=>start(songs[0],songs)}>이날 곡 듣기</button><button disabled={!songs.length} onClick={()=>erase()}>이날 기록 삭제</button></div>
    <div className="ds-sensors">{songs.map(t=><div className="ds-line" key={t.id}><button onClick={()=>start(t,songs)}>{t.title}</button><button aria-label={t.title+" 감상 기록 삭제"} onClick={()=>erase(t.id)}>삭제</button></div>)}</div>
  </div>;
}


function RoomPlaylist({queue,start}){
  const [picked,pick]=useState([]);
  const h=useCenter(), [open,toggle]=useState(false),[key,select]=useState("");
  const [user,invite]=useState(""), [name,title]=useState("함께 듣기"), [message,notify]=useState(""),[pending,wait]=useState(false);
  const rooms=useQuery({queryKey:["music-rooms",h.owner],enabled:open,queryFn:({signal})=>api("hub/rooms",{signal})});
  const path="hub/room-music/"+key;
  const remote=useQuery({queryKey:["room-music",h.owner,key],queryFn:({signal})=>api(path,{signal}),enabled:open&&!!key,refetchInterval:open&&key?20000:false,retry:false});
  const current=remote.data?.playlist,canEdit=remote.data&&remote.data.role!=="view";
  const list=current?.tracks||[], eligible=clean(queue).filter(t=>validId(t.id)&&!list.some(row=>row.id===t.id));
  async function save(tracks){
    wait(true);notify("");
    try{
      if(tracks){
        await api(path,{method:"PUT",body:JSON.stringify({revision:current?.revision||"",name:current?.name||name,tracks})});
        await remote.refetch();notify("공동 목록을 저장했습니다.");
      }else{
        if(!await ask(user.trim()+" 님에게 새 공유 공간의 편집 권한을 부여할까요?"))return;
        const room=await api("hub/rooms",{method:"POST",body:JSON.stringify({title:name.trim(),members:{[user.trim()]:"edit"}})});
        await rooms.refetch();select(room.owner+"/"+room.key);invite("");
      }
    }catch(e){notify(e.message);if(tracks)await remote.refetch()}
    finally{wait(false)}
  }
  function move(i,d){
    const newList=[...list];
    [newList[i],newList[i+d]]=[newList[i+d],newList[i]];
    save(newList);
  }
  return <details className="dx-group" onToggle={e=>toggle(e.currentTarget.open)}><summary>공동 재생목록</summary>
    <div className="ds-stack"><small>공유 공간당 한 목록입니다. 참여자는 곡 이름과 아티스트, YouTube 링크를 볼 수 있습니다.</small>
      <div className="ds-line">
        <select aria-label="공유 공간 선택" value={key} disabled={pending} onChange={e=>{select(e.target.value);notify("");pick([])}}>
          <option value="">공유 공간 선택</option>
          {rooms.data?.map(r=><option key={r.owner+"/"+r.key} value={r.owner+"/"+r.key}>{r.title} · {r.role==="view"?"읽기":"편집"}</option>)}
        </select>
        <button onClick={()=>key?remote.refetch():rooms.refetch()}>다시 불러오기</button>
      </div>
      {!key&&<div className="ds-line"><input placeholder="새 공간 이름" maxLength={48} value={name} onChange={e=>title(e.target.value)}/>
        <input placeholder="함께 편집할 계정" maxLength={64} value={user} onChange={e=>invite(e.target.value)}/>
        <button disabled={!user.trim()||!name.trim()||pending} onClick={()=>save()}>공간 만들고 초대</button></div>}
      {key&&remote.data&&<>
        <div className="ds-line"><span>{current?.name||"새 공동 목록"} · {list.length}곡</span>
          <button disabled={!list.length} onClick={()=>start(list[0],list)}>함께 만든 목록 듣기</button>
          {canEdit&&!!eligible.length&&<details><summary>공유할 곡 선택</summary><div className="at-list">{eligible.map(t=><label key={t.id}><input type="checkbox" checked={picked.includes(t.id)} onChange={e=>pick(e.target.checked?[...picked,t.id]:picked.filter(id=>id!==t.id))}/>{t.title}</label>)}</div>
            <button disabled={!picked.length||pending||picked.length+list.length>200} onClick={async()=>{
              const selected=eligible.filter(t=>picked.includes(t.id));
              if(selected.length&&await ask(selected.length+"곡을 이 공간에 공유할까요?")){await save([...list,...selected]);pick([])}
            }}>선택한 곡 공유</button></details>}
          {canEdit&&<button disabled={!eligible.length||list.length>=200||pending} onClick={async()=>{if(await ask("이 공간에 현재 재생목록의 YouTube 곡을 공유할까요?"))save([...list,...eligible].slice(0,200))}}>대기열에서 {Math.min(200-list.length,eligible.length)}곡 공유</button>}
        </div>
        <div className="ds-sensors">{list.map((t,i)=><div className="ds-line" key={t.id}><span>{t.title}<small>{t.artist}</small></span>
          {canEdit&&<><button aria-label="공동 목록 위로" disabled={!i||pending} onClick={()=>move(i,-1)}>↑</button>
            <button aria-label="공동 목록 아래로" disabled={i===list.length-1||pending} onClick={()=>move(i,1)}>↓</button>
            <button disabled={pending} onClick={()=>save(list.filter(s=>s.id!==t.id))}>빼기</button></>}
        </div>)}</div>
      </>}
      <small role="status">{message||rooms.error?.message||remote.error?.message}</small>
    </div>
  </details>;
}

export function PlayerTools({shelf,session,active,playlist,single,start,mix,repeat,controls,shuffle,loop,listening}){
  const h=useCenter();
  const [name,title]=useState("");
  if(!shelf.data)return null;
  const tracks=clean(active&&!playlist.some(t=>t.id===active.id)?[active,...playlist]:playlist), sessions=shelf.data.sessions||[];
  async function save(){
    const current=tracks.some(t=>t.id===active?.id)?active.id:"";
    const item={id:uid(),name:name.trim(),current,offset:current?position(controls):0,shuffle,loop,tracks};
    if(await shelf.save({sessions:[item,...sessions]},"대기열을 저장했습니다."))title("");
  }
  const last=session.last;
  return <>
    <details className="dx-group"><summary>대기열 보관함 · {sessions.length}개{session.timer?" · 종료 예약 중":""}</summary>
      <div className="ds-stack">
        <div className="ds-line"><input value={name} maxLength={48} onChange={e=>title(e.target.value)} placeholder="저장할 대기열 이름"/>
          <button disabled={h.busy||!name.trim()||!tracks.length||sessions.length>=30} onClick={save}>대기열 저장</button></div>
        <small>곡 순서, 재생 위치, 반복과 셔플을 함께 저장합니다. 로컬 파일은 제외됩니다.</small>
        <div className="ds-sensors">{sessions.map(s=><div key={s.id} className="ds-line"><span>{s.name}<small>{s.tracks.length}곡 · {s.offset}초</small></span>
          <EditList item={s} session {...{shelf,mix,repeat,start}}/>
          <button disabled={!s.tracks.length} onClick={()=>{mix(s.shuffle);repeat(s.loop);start(s.tracks.find(t=>t.id===s.current)||s.tracks[0],s.tracks,s.offset,true,"session")}}>불러와 재생</button>
          <button onClick={()=>shelf.save({sessions:sessions.filter(a=>a.id!==s.id)})}>보관 해제</button>
        </div>)}</div>
        <label className="ds-line">다음 접속 때 이어 듣기<select value={session.mode} onChange={e=>session.change(e.target.value)}>
          <option value="off">저장 안 함</option><option value="song">마지막 곡</option><option value="time">마지막 곡과 위치</option></select></label>
        {last?.track&&<button onClick={()=>{mix(last.shuffle);repeat(last.loop);start(last.track,mergeTracks([...tracks,last.track]),last.offset,true,"session")}}>이어 듣기 · {last.track.title} · {last.offset}초</button>}
        <label><input type="checkbox" disabled={h.busy} checked={!!shelf.data.radio} onChange={e=>shelf.save({radio:e.target.checked})}/> 목록이 끝나면 취향 라디오 시작</label>
        <small>한 곡 반복을 끄면 보관함과 추천에서 유사한 곡을 이어 재생합니다.</small>
        <Sleep session={session}/>
      </div>
    </details>
    {!single&&<>
      <RoomPlaylist queue={tracks} start={start}/>
      <details className="dx-group"><summary>음악 캘린더</summary>
        {listening.enabled?<MusicDays {...{session,start}} date={listening.date}/>:<small>이 기기의 월별 감상 기록을 켜면 날짜별로 들은 곡을 확인할 수 있습니다.</small>}
      </details>
      <Versions book={shelf} name="music-shelf" title="음악 목록과 설정"/>
    </>}
  </>;
}

