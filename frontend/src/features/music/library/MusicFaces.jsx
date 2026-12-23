import {useEffect, useRef, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Check, X, ListPlus, ListStart, Pause, Play, Bookmark, Search} from "lucide-react";
import {hidden, visuals} from "../../dock/companion/context";
import { MusicVolume } from "../MusicVolume";
import { QueueFace } from "../queue/QueueFace";
import { ImportButton } from "../queue/QueueImport";
import { Moments } from "../../dock/companion/Moments";
import { addQueued, queueLimit } from "../queue/queueTools";
import { tr } from "../../../shared/lib/locale";
import {api} from "../../../shared/lib/api";
import {videoId, tracks, mergeTracks} from "../music";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import {useCenter} from "../../dock/center/useHub";

export function useCoverColor(enabled, id) {
  const [color, set] = useState();
  useEffect(() => {
    set(undefined);
    if (!enabled || !/^[\w-]{11}$/.test(id || "")) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 8;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img,0,0,8,8);
        const data = ctx.getImageData(0,0,8,8).data;
        let best = 0;
        let hue;
        for(let i=0;i<data.length;i+=4) {
          const rgb = [...data.slice(i,i+3)];
          const score = Math.max(...rgb)-Math.min(...rgb);
          if (score > best) { best=score; hue="rgb("+rgb.join(",")+")"; }
        }
        set(hue);
      } catch { /* Use the theme when the thumbnail cannot be sampled. */ }
    };
    img.src="https://i.ytimg.com/vi/"+id+"/mqdefault.jpg";
    return () => {img.onload=null;};
  },[enabled,id]);
  return color;
}

import {norm} from "./musicPrefs";
export function SongSearch({term, catalog, play, queue, active, focus, inputRef, connect=true}){
  const h=useCenter();
  const online=connect&&!h.shield&&!h.forge?.masked;
  const query=term.trim().slice(0,120), id=videoId(query);
  const status=useQuery({queryKey:["youtube",h.owner],queryFn:({signal})=>api("music/youtube",{signal}),enabled:online});
  const match=textMatcher(query);
  const shelf=useQuery({queryKey:["wave","music-shelf",h.owner],queryFn:()=>api("hub/wave/music-shelf"),enabled:!catalog});
  const local=catalog || [...(shelf.data?.lists||[]).flatMap(l=>l.tracks),...(shelf.data?.discover===false?[]:tracks)];
  const q=useQuery({queryKey:["youtube-search",h.owner,norm(query)],
    queryFn:({signal})=>api("music/search",{method:"POST",body:JSON.stringify({query}),signal}),
    enabled:!!query&&!id&&!!status.data?.connected&&online, retry:false, staleTime:300000,refetchOnWindowFocus:false});
  const rows=mergeTracks(id?[local.find(t=>t.id===id)||{id,title:"YouTube · "+id,artist:"링크"}]:
    [...(online&&status.data?.connected?q.data||[]:[]), ...local.filter(t=>match(t.title+" "+t.artist))]).slice(0,25);
  const included=new Set(queue?.rows.map(t=>t.id));
  const full=included.size>=queueLimit;
  const playing=queue?.current;
  return <>
    {online&&q.isFetching&&<small>{tr("검색 중…")}</small>}
    {online&&q.isError&&<small role="alert">{tr("YouTube 검색을 완료하지 못했습니다.")}</small>}
    {full&&<small role="status">{tr("대기열은 최대 200곡입니다. 기존 곡은 유지됩니다.")}</small>}
    {!id&&!connect&&status.data?.connected&&<small>{tr("보관함 결과 · Enter로 YouTube 검색")}</small>}
    {!id&&!status.data?.connected&&<small>{tr("보관함 검색 · YouTube 링크를 직접 입력할 수 있습니다.")}</small>}
    {!rows.length&&!(online&&q.isFetching)&&<small>{tr("일치하는 곡이 없습니다.")}</small>}
    {rows.map((t,i)=><div key={t.id} className="cp-row qf-hit">
      <button type="button" data-song={i} className="cp-song" aria-pressed={active===i} title={t.title+" "+tr("재생")} onClick={()=>play(t)} onKeyDown={e=>{
        if(e.key==="ArrowDown"||e.key==="ArrowUp"){
          e.preventDefault();
          const k=i+(e.key==="ArrowDown"?1:-1);
          if(k<0)inputRef?.current?.focus();
          else e.currentTarget.closest(".cp-results")?.querySelector('[data-song="'+k+'"]')?.focus();
          focus?.(k);
        }
      }}><Play size={13}/><span>{t.title} <small>{t.artist}</small></span></button>
      {queue&&<>
        {playing!==t.id&&<button type="button" title={t.title+" "+tr(included.has(playing)?"다음에 재생":"맨 앞으로")}
          disabled={full&&!included.has(t.id)} onClick={()=>queue.queueNext(t,queue.rows)}><ListStart size={15}/></button>}
        <button type="button" title={t.title+" "+tr(included.has(t.id)?"이미 담김":"대기열에 추가")}
          disabled={full||included.has(t.id)}
          onClick={()=>{
            const rows=addQueued(queue.rows,[t]);
            if(rows&&rows!==queue.rows)queue.commit(rows,"end",queue.rows);
          }}>{included.has(t.id)?<Check size={15}/>:<ListPlus size={15}/>}</button>
      </>}
    </div>)}
  </>;
}

export function MusicFaces({track, queue, playback, smart=[], saved, liked, recent, catalog, controls, start, once, original, back, close, jump, rule, tab, choose, drafts}){
  const [query,type]=useState(""), [term,submit]=useState("");
  const [filter,search]=useState("");
  const pending=useRef(null);
  const openImport=text=>queue.openImport(text,id=>{search("");pending.current=id;});
  const input=useRef(null);
  const [composing,compose]=useState(false);
  const options=["대기열","목록","검색",...(track?["메모",...(hidden(rule,"lyrics")?[]:["가사"])]:[])];
  const action=tr(playback.playing?"현재 곡 일시정지":"현재 곡 재생");
  return <section className="cp-faces" style={visuals(rule)} aria-label={tr("음악 위젯 뒷면")}>
    <div className="cp-tabs">
      {options.map(t=><button key={t} aria-pressed={t===tab} onClick={()=>choose(t)}>{tr(t)}</button>)}
      {playback.active&&<>
        <button className="qf-playback" title={track.title+" · "+action} aria-label={action} type="button" onClick={playback.toggle}>
          {playback.playing?<Pause size={13}/>:<Play size={13}/>}<span>{track.title}</span>
        </button>
        {!hidden(rule,"level")&&<MusicVolume {...playback.sound}/>}
      </>}
      <button className="qf-close" aria-label={tr("재생 화면으로")} onClick={close}><X size={14}/></button>
    </div>
    {original&&<button className="qf-return" onClick={back}>{tr("원래 곡 이어 듣기")} · {original.track.title}</button>}
    {tab==="대기열"&&<QueueFace {...queue} pending={pending} openImport={openImport} filter={filter} search={search}/>}
    {tab!=="대기열"&&<div className="cp-results cp-enter" key={tab}>
      {tab==="목록"&&[...smart,...saved,{name:tr("좋아요"),tracks:liked},{name:tr("최근 재생"),tracks:recent}].map(l=>
        <button key={l.id||l.name} disabled={!l.tracks.length} onClick={()=>start(l.tracks[0],l.tracks)}>
          <Bookmark size={13}/>{l.name} · {l.tracks.length}{tr("곡")}</button>)}
      {tab==="검색"&&<>
        <form className="qf-find" onSubmit={e=>{e.preventDefault();if(!composing)submit(query.trim());}}>
          <input type="search" ref={input} aria-label={tr("위젯 음악 검색")} maxLength={120} autoComplete="off"
            placeholder={tr("곡, 가수 또는 YouTube 링크")} value={query} onChange={e=>{type(e.target.value);submit("");}}
            onCompositionStart={()=>compose(true)} onCompositionEnd={()=>compose(false)}
            onPaste={e=>{
              const text=e.clipboardData.getData("text/plain").trim();
              if(text.includes("\n")&&/youtu(?:\.be|be\.com)\//i.test(text)){
                e.preventDefault();openImport(text);
              }
            }}
            onKeyDown={e=>{
              if(e.key!=="ArrowDown"||e.nativeEvent.isComposing||composing)return;
              e.preventDefault();e.currentTarget.closest(".cp-results")?.querySelector("[data-song]")?.focus();
            }}/>
          <button type="submit" aria-label={tr("곡 찾기")}><Search size={14}/></button>
          <ImportButton compact open={openImport}/>
        </form>
        {query.trim()&&!composing&&<SongSearch term={query} inputRef={input} catalog={catalog}
          play={once} queue={queue} connect={term===query.trim()}/>}
      </>}
      {track&&["메모","가사"].includes(tab)&&<Moments key={track.id} track={track} controls={controls} jump={jump} lyric={tab==="가사"} drafts={drafts}/>}
    </div>}
  </section>
}
