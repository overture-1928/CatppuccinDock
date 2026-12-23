import {feedbackRank} from "./library/musicInsights";
import {sourceKey} from "../workspace/media/playlist";
import {WindowRows} from "../dock/companion/WindowRows";
import {Recordings} from "../apps/recorder/Recordings";
import {PlayerTools,SongPreferences,useSession} from "./library/PlayerTools";
import {recommendation} from "../operations/monitoring/signals";
import {Artist,Highlights,QueueClock,SearchHistory,Selection,useSearchHistory,useListening,HistorySettings} from "./library/Listening";
import {Mixes,useAdded} from "./library/Mixes";
import {eligible,smartTracks} from "./library/mixes";
import {useCompanion, hidden} from "../dock/companion/context";
import {MusicFaces, useCoverColor} from "./library/MusicFaces";
import {createShuffle} from "./library/playback";
import {Sheet} from "../dock/companion/Sheet";
import {Library,AddSong} from "./Playlists"
import {useBook} from "../apps/collections/book"
import {ListMusic, StickyNote} from "lucide-react"
import {FilterRail} from "../apps/records/FilterRail";
import {useTransport} from "./useTransport"
import {ListStart} from "lucide-react"
import { MusicVolume, usePlayerLevel } from "./MusicVolume";
import {Radio} from "./audio/Radio"
import {tr} from "../../shared/lib/locale.js";
import {useHandoff,useWatch} from "../workspace/teams/Rooms"
import {useLibraryTools} from "../workspace/media/Mix"
import {useFade,useStats} from "./audio/media"
import {useTaste} from "./audio/listening"
import {Spectrum} from "./audio/Sound"
import {Listening} from "./Listening"
import {jelly} from "../dock/panels/logic"
import {appUrl} from "../../shared/lib/navigation"
import {SharedQueue} from "./queue/Player"
import {uid} from "../apps/kit"
import {Navidrome} from "../operations/services/Remote"
import { useCenter } from "../dock/center/useHub";
import { useState, useRef, useEffect, useLayoutEffect, useMemo } from "react";
import { useQueries,useQuery } from "@tanstack/react-query";
import {
  Search,
  Disc3,
  Settings2,
  Play,
  Pause,
  Square,
  SkipForward,
  SkipBack,
  Heart,
  Repeat,
  Repeat1,
  Shuffle,
  ExternalLink,
  Plus,
  X,
  Music2,
  FileMusic,
  AudioLines,
  ListPlus,
  Rows3,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { api } from "../../shared/lib/api";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { Dialog } from "../../shared/core/forms";
import { remember, stored } from "../../shared/core/storage";
import { tracks, videoId, validId, nextTrack, mergeTracks } from "./music";
import YouTube from "./YouTube";
import { MusicBrowser, MusicHeading, TrackMenu } from "./MusicLibrary";
import "./music.css";
import "./music-library.css";
import {MusicPrefs,Filters,useLengths,usePlaylistRefresh} from "./library/MusicPrefs";
import {MusicPlans} from "./library/MusicPlans";
import {QueueBatch} from "./queue/QueueBatch";
import {ImportButton,QueueImport} from "./queue/QueueImport";
import {queueAfter,queueLimit} from "./queue/queueTools";
import {norm,tasteRank,preferred,queueHistory,filterTrack} from "./library/musicPrefs";
import "./music-widget.css";

function IconButton({ icon: Icon, name, ...rest }) {
  return (
    <button type="button" title={name} aria-label={name} {...rest}>
      <Icon size={16} />
    </button>
  );
}

function KeySettings({ connected, close }) {
  const dialog = useRef(null);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  async function save(key) {
    wait(true);
    try {
      await api(
        "music/youtube",
        key ? { method: "PUT", body: JSON.stringify({ key }) } : { method: "DELETE" },
      );
      close(true);
    } catch (e) {
      fail(e.message);
      wait(false);
    }
  }
  return (
    <Dialog
      ref={dialog}
      blocked={busy}
      className="editor-dialog widget-editor music-settings"
      aria-label="YouTube 검색 설정"
      onCancel={() => close(false)}
    >
      <div className="card-heading">
        <div>
          <small>{tr("음악 플레이어")}</small>
          <h2>YouTube 검색 설정</h2>
        </div>
        <button className="icon-button" aria-label={tr("닫기")} disabled={busy} onClick={() => close(false)}>
          <X size={16} />
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const key = e.currentTarget.elements.apiKey.value.trim();
          if (key) save(key);
        }}
      >
        <p>
          곡이나 아티스트를 YouTube 전체에서 찾으려면 Google Cloud에서{" "}
          <a
            href="https://console.cloud.google.com/apis/library/youtube.googleapis.com"
            target="_blank"
            rel="noreferrer"
          >
            YouTube Data API v3
          </a>
          를 사용 설정하고{" "}
          <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">
            API 키를 발급
          </a>
          하세요.
        </p>
        <label>
          {connected ? "새 API 키로 교체" : "API 키"}
          <input
            required
            name="apiKey"
            type="password"
            autoComplete="off"
            minLength={20}
            maxLength={120}
            placeholder={connected ? "키 등록됨" : "API 키 입력"}
          />
        </label>
        <small>
          키는 계정별로 암호화해 저장합니다. 키의 사용 범위는 YouTube Data API v3로 제한하세요. 검색어는
          검색할 때만 Google로 전송됩니다.
        </small>
        {error && <p role="alert">{error}</p>}
        <div className="music-save">
          {connected && (
            <button className="secondary-button" type="button" disabled={busy} onClick={() => save(null)}>
              키 삭제
            </button>
          )}
          <button className="primary-button" disabled={busy}>
            {tr("저장")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Cover({ track, covers }) {
  const [missing,fail]=useState("");
  const release=covers&&track.release&&missing!==track.release?track.release:"";
  return (
    <span className="music-cover" data-genre={track.genre}>
      <Disc3 size={26} />
      {release?<img alt="" loading="lazy" referrerPolicy="no-referrer" src={"https://coverartarchive.org/release/"+release+"/front-250"} onError={()=>fail(release)}/>:!track.file && validId(track.id) && (
        <img
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          src={"https://i.ytimg.com/vi/" + track.id + "/mqdefault.jpg"}
          onError={(e) => {
            e.target.hidden = true;
          }}
        />
      )}
    </span>
  );
}

function useLibrary(owner, field) {
  const key = "dock:music:" + field + ":" + owner;
  const [items, set] = useState(() => {
    try {
      return JSON.parse(stored(key)).filter(
        (t) => (validId(t.id)||jelly(t.id)) && typeof t.title === "string" && typeof t.artist === "string" && !t.file,
      );
    } catch {
      return [];
    }
  });
  return [
    items,
    (rows) => {
      const next = mergeTracks(rows).slice(0, queueLimit);
      set(next);
      remember(key, JSON.stringify(next.filter((t) => !t.file)));
    },
  ];
}

function LocalAudio({ auto,offset,track, controls, onPlay, onEnd, onError, volume, level }) {
  const ref = useRef(null);
  const requested=useRef(volume/100);
  // Updating queue or error preferences must never tear down a playing source.
  const errorRef=useRef(onError);
  useLayoutEffect(()=>{errorRef.current=onError},[onError]);
  useEffect(() => {
    const audio = ref.current;
    let localUrl;
    if (jelly(track.id)) {
      const [source, server, song] = track.id.split(":");
      const route = source === "koel" ? "library/koel/" : "audio/";
      audio.src = appUrl("api/hub/desk/" + route + encodeURIComponent(server) + "/" + encodeURIComponent(song));
    } else {
      const file = track.file;
      if (!(file instanceof File) || (file.type && !file.type.startsWith("audio/"))) {
        errorRef.current("오디오 파일을 선택하세요.");
        return;
      }
      localUrl = URL.createObjectURL(file);
      const source = new URL(localUrl);
      if (source.protocol !== "blob:" || source.origin !== window.location.origin) {
        URL.revokeObjectURL(localUrl);
        errorRef.current("이 페이지에서 만든 오디오만 재생할 수 있습니다.");
        return;
      }
      audio.src = "blob:" + source.pathname;
    }
    audio.volume=requested.current;
    controls.current = {
      play: () => audio.play().catch(() => errorRef.current("오디오에서 재생 버튼을 눌러주세요.")),
      pause: () => audio.pause(),
      volume: value=>{
        requested.current=value/100;
        if(value>0)audio.muted=false;
        if(!audio.muted)audio.volume=requested.current;
      },
      position: () => audio.currentTime,
      sink:audio.setSinkId?value=>audio.setSinkId(value):null,
      length: () => audio.duration,
      seek: (n) => {
        audio.currentTime = n;
      },
    };
    return () => {
      audio.pause();
      controls.current = null;
      if(localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [track.file, track.id, controls]);
  return (
    <div className="music-local">
      <Spectrum audio={ref}/>
      <audio
        aria-label={track.title}
        ref={ref}
        controls
        autoPlay={auto}
        onLoadedMetadata={e=>{if(offset>0&&offset<e.target.duration)e.target.currentTime=offset}}
        onVolumeChange={e=>{
          const audio=e.currentTarget;
          const actual=audio.muted?0:audio.volume;
          if(Math.abs(actual-requested.current)>0.0001)level(actual*100);
        }}
        onPlay={() => onPlay(true)}
        onPause={() => onPlay(false)}
        onEnded={onEnd}
        onError={() => onError("오디오를 재생할 수 없어요.")}
      />
    </div>
  );
}

function SongSource({ track, list, offset }) {
  const source = track.file ? "내 파일"
    : validId(track.id) ? "YouTube"
    : track.id.startsWith("koel:") ? "Koel" : "Jellyfin";
  const detail = offset ? time(offset) + "부터 이어 듣기" : list || String(track.genre || "");
  return (
    <div className="music-source">
      <AudioLines size={14} />
      <span>{detail && !detail.startsWith(source) ? source + " · " + detail : detail || source}</span>
    </div>
  );
}

function UpNext({ playlist, anchor, shuffle, next, start, upNext }) {
  const {openFace}=useCompanion();
  if (playlist.length < 2) return null;
  const index = playlist.findIndex(t => t.id === anchor?.id);
  const rows = shuffle
    ? [null]
    : upNext ? upNext.slice(0,3) : Array.from(
        { length: Math.min(3, playlist.length - 1) },
        (_, i) => playlist[(index + i + 1) % playlist.length],
      );
  return (
    <div className="music-lineup" data-list={rows.length > 1}>
      <div className="lineup-heading">
        <ListMusic size={15} />
        <button type="button" className="cp-open-queue" title="대기열 편집" aria-label="대기열 편집" onClick={()=>openFace("대기열")}>다음 곡</button>
        <small>총 {playlist.length}곡</small>
      </div>
      {rows.map((row, i) => (
        <button
          key={row?.id ?? "shuffle"}
          type="button"
          title={row ? "재생 · " + row.title : "무작위로 다음 곡 재생"}
          onClick={i === 0 ? next : () => start(row, playlist)}
        >
          {row && <Cover track={row} />}
          <span className="track-copy">
            <strong>{row?.title ?? "무작위 재생"}</strong>
            {row?.artist && <small>{row.artist}</small>}
          </span>
        </button>
      ))}
    </div>
  );
}

function time(n) {
  return Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0");
}
function Progress({ controls }) {
  const [value, set] = useState([0, 0]);
  useEffect(() => {
    function read() {
      const duration = controls.current?.length();
      const position = controls.current?.position();
      const length = Number.isFinite(duration) ? duration : 0;
      const elapsed = Number.isFinite(position) ? position : 0;
      set((old) => (old[0] === elapsed && old[1] === length ? old : [elapsed, length]));
    }
    read();
    const timer = setInterval(read, 400);
    return () => clearInterval(timer);
  }, [controls]);
  const [hover,point]=useState(null);
  const [elapsed, length] = value;
  return (
    <div className="song-time">
      {hover&&length>0&&<output style={{left:hover.left}}>{time(hover.fraction*length)}</output>}
      <span>{time(elapsed)}</span>
      <input
        type="range"
        aria-label="재생 위치"
        onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();point({left:e.clientX-e.currentTarget.parentNode.getBoundingClientRect().left,fraction:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))})}}
        onPointerLeave={()=>point(null)}
        aria-valuetext={time(elapsed) + " / " + time(length)}
        disabled={!length}
        min={0}
        max={length || 1}
        step={0.1}
        style={{ "--played": (length ? Math.min(100, (elapsed / length) * 100) : 0) + "%" }}
        value={Math.min(length, elapsed)}
        onChange={(e) => {
          const n = +e.currentTarget.value;
          controls.current?.seek(n);
          set([n, length]);
        }}
      />
      <span>{time(length)}</span>
    </div>
  );
}

export default function Music({ owner, compact, suspended, widget, limited, sizeAction }) {
  const center = useCenter();
  const cp = useCompanion();
  const rule = cp.tile("music",!compact?"expanded":widget?"home":"rail");
  const [panel, showPanel] = useState("");
  const drafts=useRef(new Map());
  const [importing,openImport]=useState(null);
  const [wide, setWide] = useState(false);
  const [levelHost,setLevelHost]=useState(null);
  const [mixer,mountLevel]=useState(null);
  const root = useRef(null);
  const [original, setOriginal] = useState(null);
  const [order] = useState(createShuffle);
  const carryKey="dock:temporary:"+owner;
  const [carry,recover]=useState(()=>{
    try{const p=JSON.parse(stored(carryKey));return p?.temporary===true?p:null}catch{return null}
  });
  const [manual, setManual] = useState(()=>!!carry||false);
  const [auto,autoStart]=useState(true);
  const [filters,setFilters]=useState({});
  useLayoutEffect(() => {
    const el=root.current;
    if(!el)return;
    const resize=()=>{
      setWide(el.clientWidth>=500);
      // When the frame needs the whole slot, use the existing header for sound.
      const slot=widget && el.closest(".music-slot");
      const tight=slot && (limited || slot.clientWidth<430 && (slot.clientWidth>=375 || slot.clientHeight<350));
      setLevelHost(tight ? slot.closest(".home-tile")?.querySelector(":scope > header") : null);
    };
    const observer=new ResizeObserver(resize);
    observer.observe(el);resize();
    return ()=>observer.disconnect();
  },[compact,limited,widget]);
  useEffect(()=>{showPanel("")},[compact,widget]);
  useEffect(()=>{
    if(!cp.face)return;
    showPanel(p=>p===cp.face?"":cp.face);
    cp.openFace("");
  },[cp.face,cp.openFace]);
  const setMusic = center?.setMusic;
  const actions = useRef(null);
  const last=cp.resume?.get('music:library');
  const [query, type] = useState(last?.query||"");
  const [settings, configure] = useState(false);
  const status = useQuery({
    queryKey: ["youtube", owner],
    queryFn: ({ signal }) => api("music/youtube", { signal }),
  });
  const connected = status.data?.connected;
  const shelf=useBook(owner,!!center?.ready,center?.perform,"music-shelf")
  const [selected,view]=useState(last?.selected||"")
  const section=selected||shelf.data?.start||"홈"
  const [saving,saveSong]=useState(null)
  const [topic,updateTopic]=useState(()=>stored("dock:topic:"+owner)||"")
  const [radioQuery,newRadio]=useState("")
  const discovered=useQuery({
    queryKey:["youtube-search",owner,norm(radioQuery)],
    enabled:!!connected&&!!radioQuery&&shelf.data?.discover!==false,
    retry:false,refetchOnWindowFocus:false,refetchOnReconnect:false,staleTime:5*60*1000,
    queryFn:({signal})=>api("music/search",{method:"POST",body:JSON.stringify({query:radioQuery}),signal})
  })
  const [rotation,rotate]=useState(()=>Math.floor(Date.now()/86400000))
  const saved=shelf.data?.lists||[]
  const primary=saved.find(v=>v.id===shelf.data?.selected)
  const suggestions=tasteRank(feedbackRank(shelf.data?.discover===false?[]:connected&&discovered.data?.length?
   discovered.data.map(t=>({...t,genre:"YouTube 추천"})):[...tracks.slice(rotation%tracks.length),...tracks.slice(0,rotation%tracks.length)],shelf.data?.preferences||[]),shelf.data?.tastes)
  const [genre, filter] = useState(last?.genre||"전체");
  const [term, search] = useState(last?.term||"");
  const [liked, like] = useLibrary(owner, "liked");
  const [recent, visit] = useLibrary(owner, "recent");
  const [mainQueue, persistQueue] = useLibrary(owner, "queue");
  const [temp,setTemp]=useState(null);
  const queue=temp?.rows||mainQueue;
  const saveQueue=rows=>temp?setTemp({...temp,rows:mergeTracks(rows).slice(0,queueLimit)}):persistQueue(rows);
  const [edits,edit]=useState({past:[],future:[]})
  function backup(current){edit(old=>queueHistory(old,current,current?"edit":"reset"))}
  function travel(mode){
    const to=mode==="undo"?edits.past:edits.future;
    if(!to.length)return;
    const rows=to.at(-1);
    setManual(true);
    if(original)setOriginal({...original,list:rows});
    saveQueue(rows);edit(queueHistory(edits,queue,mode));filterSongs("");
  }
  const [filterQueue,filterSongs]=useState(last?.filterQueue||"")
  useEffect(()=>{cp.resume?.set("music:library",{selected,genre,query,term,filterQueue})},[cp.resume,selected,genre,query,term,filterQueue]);
  const [queuedTitle,queued]=useState("")
  useEffect(()=>{if(queuedTitle){const t=setTimeout(()=>queued(""),2200);return ()=>clearTimeout(t)}},[queuedTitle])
  const dragSong=useRef("")
  function enque(rows){
    if(rows.length>queueLimit&&mergeTracks(rows).length>queueLimit){
      queued(tr("대기열은 최대 200곡입니다. 기존 곡은 유지됩니다."));
      return;
    }
    backup(queue);
    setManual(true);
    saveQueue(rows);
  }
  function queueNext(t,rows=queue){
    const nextRows=queueAfter(rows,currentSong,t);
    if(!nextRows){
      queued(tr("대기열은 최대 200곡입니다. 기존 곡은 유지됩니다."));
      return;
    }
    if(nextRows!==rows)batch(nextRows,"next",rows);
    else mix(false);
    queued(tr("다음에 재생")+" · "+t.title);
  }
  useLayoutEffect(()=>{
    const receive=e=>{
      if(e.detail?.owner!==owner||!Array.isArray(e.detail.list))return
      const next=e.detail.list.filter(r=>jelly(r.id)&&r.id.startsWith("koel:"))
      if(!next.length)return
      enque(mergeTracks([...queue,...next]))
      e.preventDefault()
    }
    window.addEventListener("dock:koel",receive)
    return ()=>window.removeEventListener("dock:koel",receive)
  },[owner,queue])
  const [active, select] = useState(null);
  const prefKey="dock:youtube-view:"+owner
  const [viewMode, mode] = useState(() => stored(prefKey) === "external" ? "external" : "inline");
  const videoMode = widget ? "inline" : viewMode;
  const tile = widget && !limited;
  const [showSizeHint, setSizeHint] = useState(false);
  const [closed,hide]=useState(false)
  function closeVideo(){
    const time=controls.current?.position?.()
    if(Number.isFinite(time))resume(Math.floor(time))
    controls.current?.pause?.()
    playingNow(false)
    fail("")
    hide(true)
  }
  function switchVideo(v) {
    if (v === "external" && validId(active?.id) && !closed) closeVideo();
    mode(v);
    remember(prefKey, v);
  }
  function outside(t,at=0){
    window.open("https://www.youtube.com/watch?v="+encodeURIComponent(t.id)+"&t="+Math.floor(at)+"s","_blank","noopener,noreferrer")
  }
  const personal=mergeTracks([...(primary?.tracks||[]),...recent,...liked,...saved.flatMap(p=>p.tracks),...queue])
  const added=useAdded(owner,personal,!!shelf.data);
  const playlist = manual ? queue : !active&&primary?.tracks.length?primary.tracks:queue.length ? queue : personal.length ? personal.slice(0,queueLimit) : suggestions;
  const volumePref=shelf.data?.preferences?.find(p=>p.id===active?.id)?.volume;
  const {volume,level,mute,resetLevel}=usePlayerLevel(owner,volumePref);
  const [shuffle, mix] = useState(carry?.shuffle??false);
  const [loop, repeat] = useState(carry?.loop??1);
  const [listRadio,setListRadio]=useState(null);
  const radioEnabled=listRadio??shelf.data?.radio;
  const [playing, playingNow] = useState(false);
  const [error, fail] = useState("");
  const [version, restart] = useState(0);
  const files = useRef(null);
  const controls = useRef(null);
  useEffect(()=>{controls.current?.volume?.(volume)},[volume,version])
  const [offset,resume]=useState(0)
  const sync=center?.extra?.playback
  const handoff=useQuery({queryKey:["handoff",owner],queryFn:()=>api("hub/personal/music"),enabled:!!sync&&!playing,refetchOnWindowFocus:true,refetchInterval:30000})
  useEffect(()=>{
    if(!sync||!playing||!active||active.file||!validId(active.id))return
    let device=stored("dock:reader")
    if(!device){device=uid();remember("dock:reader",device)}
    const store=()=>{
      const seconds=Math.floor(controls.current?.position()||0)
      if(seconds>0)api("hub/personal/music",{method:"PUT",keepalive:true,body:JSON.stringify({device,id:active.id,title:active.title,artist:active.artist||"",offset:seconds})}).catch(()=>{})
    }
    const timer=setInterval(store,12000)
    window.addEventListener("pagehide",store)
    return ()=>{clearInterval(timer);window.removeEventListener("pagehide",store);store()}
  },[active,sync,playing])

  const paused=!center?.plus?.ready||center.plus.prefs.paused_media?.includes(jelly(active?.id)?"audio":"youtube")
  const playlistStatus=usePlaylistRefresh(owner,shelf,!!connected&&!compact&&!paused&&!center?.shield&&!center?.forge.masked);
  useStats(center?.desk?.prefs?.utility?.listen&&!paused,active,playing,version)
  useFade(center?.desk?.sleep,controls,volume)
  const taste=useTaste(owner,active,playing,version,center?.clockTime||"00:00",controls,sync,paused,center?.local.value.alternates)
  const transfer=useRef("")
  const library=useLibraryTools(active,error,playing,version,controls)
  const speaker=useHandoff(active,version,controls)
  const watch=useWatch({active,playing,start,controls})
  const listening=useListening({owner,active,playing,version,controls,shelf,compact});
  const session=useSession({owner,active,playing,version,controls,listening,shuffle,loop});
  const metadata=useMemo(()=>new Map((shelf.data?.catalog||[]).map(t=>[t.id,t])),[shelf.data?.catalog]);
  const enrich=t=>t&&metadata.has(t.id)?{...t,...metadata.get(t.id),genre:metadata.get(t.id).genre||t.genre}:t;
  const track = enrich(active || session.last?.track || (compact ? playlist[0] : null));
  const anchor=playlist.find(t=>track&&library.same(t,track))||track
  const currentSong=active ? (original?.track.id??anchor?.id) : undefined;
  const tint=useCoverColor((!compact&&rule.tint!==false)||rule.tint,track?.id);
  const [artist,inspect]=useState("");
  const [modeFilter,filterResults]=useState("전체");
  const [sortResults,sortBy]=useState("");
  const history=useSearchHistory(owner);
  const [issue,warn]=useState("");
  const failed=useRef(new Set());
  const [skipped,report]=useState("");
  function find(text){
    if(!paused&&!center?.shield&&!center?.forge.masked)history.add(text);
    search(text);type(text);view("검색");inspect("");
  }
  function playbackError(message){
    fail(message);
    if(message)warn(String(message));
  }
  function temporary(rows,timed=false){
    if(!rows.length)return;
    if(limited&&validId(rows[0].id))return setSizeHint(true);
    const previous=temp?.previous||{active,playing,edits,filterQueue,offset:controls.current?.position?.()||0,shuffle,loop,listRadio,manual};
    const persist=stored("dock:continue:"+owner+":opt");
    remember(carryKey,JSON.stringify({temporary:true,shuffle:previous.shuffle,loop:previous.loop,
      ...(persist&&persist!=="off"&&previous.active&&!previous.active.file&&!paused&&!center.shield&&!center.forge.masked?
       {track:{id:previous.active.id,title:previous.active.title,artist:previous.active.artist},offset:persist==="time"?previous.offset:0}:{})}));
    setTemp({previous,rows,timed});
    setManual(true);mix(false);repeat(0);setListRadio(false);backup(null);filterSongs("");
    start(rows[0],queue,0,true,"temp");
  }
  function restoreQueue(finished=false){
    if(!temp)return;
    const p=temp.previous;
    remember(carryKey,"");recover(null);
    setTemp(null);setManual(p.manual);mix(p.shuffle);repeat(p.loop);setListRadio(p.listRadio);edit(p.edits);filterSongs(p.filterQueue);
    if(p.active){start(p.active,queue,p.offset,true,"resume");autoStart(!!p.playing&&!(finished===true&&temp.timed))}
    else {controls.current?.pause?.();select(null);playingNow(false);hide(false)}
  }
  function returnToSong() {
    if (original) start(original.track, original.list, original.at, true, "resume");
  }
  function once(t) {
    if(active?.id===t.id && !closed){togglePlayback();return;}
    if (!active || external || closed) {
      start(t,mergeTracks([t,...queue]));
      return;
    }
    if (limited && validId(t.id)) return setSizeHint(true);
    setOriginal(original || {track:active, at:Math.floor(controls.current?.position?.() || 0), list:playlist});
    start(t,queue,0,false,"once");
  }
  const baseRules=shelf.data?.rules||{};
  const rules={...baseRules,blocked:{...baseRules.blocked,...Object.fromEntries((shelf.data?.preferences||[]).filter(p=>p.skip).map(p=>[p.id,Number.MAX_SAFE_INTEGER]))}};
  const guided=!!(rules.hours||rules.gap||Object.values(rules.blocked||{}).some(at=>at>Date.now()));
  function candidates(){
    const index=playlist.findIndex(t=>t.id===anchor?.id);
    const ordered=[...playlist.slice(index+1),...playlist.slice(0,index+1)];
    return eligible(ordered,anchor,rules,recent,taste.items);
  }
  const upNext=guided?candidates().filter(t=>t.id!==anchor?.id):null;
  function remaining(){
    if(shuffle)return order.remaining(playlist,anchor,upNext||playlist);
    const pos=playlist.findIndex(t=>t.id===anchor?.id);
    const tail=playlist.slice(pos+1);
    return guided?eligible(tail,anchor,rules,recent,taste.items):tail;
  }
  function step(direction=1, auto=false) {
    if(original) return returnToSong();
    if(direction>0&&temp&&!remaining().length)return restoreQueue(true);
    const allowed=guided&&direction>0?candidates().filter(t=>t.id!==anchor?.id||playlist.length===1):playlist;
    if(!allowed.length){if(auto)playingNow(false);return warn("선곡 조건에 맞는 곡이 없습니다.")}
    let t=shuffle ? order.select(playlist,anchor,direction,!auto||loop!==0,allowed) :
      guided&&direction>0?allowed[0]:nextTrack(playlist,anchor,false,direction);
    if(auto&&!shuffle&&!loop&&playlist.indexOf(t)<=playlist.indexOf(anchor))t=null;
    if (!t) return playingNow(false);
    if (direction<0 && t===anchor) return controls.current?.seek(0);
    start(t,playlist,0,false,"step");
  }
  const previous = () => step(-1);
  const next = () => {taste.skip();step()};
  function togglePlayback() {
    if (limited && validId(track?.id)) return setSizeHint(true);
    if(!active&&session.last?.track){
      mix(session.last.shuffle);repeat(session.last.loop);
      return start(session.last.track,mergeTracks([session.last.track,...playlist]),session.last.offset,true,"session");
    }
    if (!active) return start(track, playlist);
    if(closed&&validId(active.id)){
      if(videoMode==="external")return outside(active,offset)
      hide(false);restart(i=>i+1);return
    }
    if (!controls.current) return fail("영상에서 직접 재생 버튼을 눌러주세요.");
    if (playing) controls.current.pause();
    else controls.current.play();
  }
  useLayoutEffect(() => {
    actions.current = { previous, next, togglePlayback,mute,louder:()=>level(volume+5),quieter:()=>level(volume-5),play:()=>controls.current?.play(), pause:()=>controls.current?.pause() };
  });
  useTransport(active,playing,actions,controls,closed||suspended)
  const cue=center?.desk?.cue
  useEffect(()=>{
    if(!cue)return
    center.desk.setCue(null)
    if(cue.received&&Date.now()-cue.received>30000)return
    if(cue.action==="single"&&cue.track)once(cue.track)
    else if(cue.action==="jam")start(cue.list[0],cue.list)
    else if(cue.action==="cue"&&cue.track){
      const t={...cue.track,genre:"멀티룸"}
      start(t,mergeTracks([t,...queue]),cue.offset,true);transfer.current=cue.transfer||""
    }else if(cue.action==="volume")level(cue.volume)
    else if(cue.action==="play")controls.current?.play()
    else if(cue.action==="pause")controls.current?.pause()
    else actions.current[cue.action]?.()
  },[cue])
  useEffect(() => {
    if (!track || !setMusic) return;
    setMusic({ mountLevel, position:()=>controls.current?.position?.()||0, publicId:active&&!active.file?active.id:"",transfer:transfer.current,output:speaker.output,cover:validId(track.id)?track.id:"",title: track.title, artist:track.artist, playing, active:!!active, command: (action) => actions.current[action]() });
    return () => setMusic(null);
  }, [track?.id, track?.title, track?.artist, playing, setMusic, active,version,speaker.output]);
  useLayoutEffect(() => {
    if (!limited) {
      setSizeHint(false);
    } else if (validId(active?.id) && !closed) {
      closeVideo();
      setSizeHint(true);
    }
  }, [limited, active, closed]);
  useEffect(() => {
    if (suspended && playing && validId(active?.id)) controls.current?.pause();
  }, [suspended, playing, active]);
  const catalog = mergeTracks([...suggestions, ...personal,...queue]).map(enrich);
  const matches = textMatcher(term);
  const local = catalog.filter((t) => matches([t.title, t.artist, t.genre].join(" ")));
  const remote = useQuery({
    queryKey: ["youtube-search", owner, norm(term)],
    enabled: !!connected && !!term && section === "검색" && !compact && !center?.shield && !center?.forge.masked,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: 5 * 60 * 1000,
    queryFn: ({ signal }) =>
      api("music/search", { method: "POST", body: JSON.stringify({ query: term }), signal }),
  });
  const servers=(center?.services||[]).filter(s=>["koel","jellyfin"].includes(s.provider));
  const audio=useQueries({queries:servers.map(s=>({
    queryKey:["audio-search",owner,s.id,norm(term)],
    enabled:!!term&&section==="검색"&&!compact&&!paused&&!center?.shield&&!center?.forge.masked,
    staleTime:120000,retry:false,refetchOnWindowFocus:false,
    queryFn:({signal})=>api("hub/desk/"+(s.provider==="koel"?"koel/":"audio/")+s.id,{method:"POST",body:JSON.stringify({query:term.slice(0,100)}),signal})
  }))});
  const results=mergeTracks([...local,...audio.flatMap(r=>r.data||[]),...(connected?remote.data||[]:[])]);
  const lengths=useLengths(owner,remote.data||[],connected&&section==="검색"&&filters.time);
  const services=new Map(servers.map(s=>[s.id,s]));
  function unavailable(t){
    const service=jelly(t.id)&&services.get(t.id.split(":")[1]);
    return library.issues[sourceKey(t)]?"최근 재생 오류":jelly(t.id)&&(!service||service.error)?"연결 확인":"";
  }
  function hint(t){
    const issue=unavailable(t),provider=t.id.startsWith("jf:")?"Jellyfin":t.id.startsWith("koel:")?"Koel":t.file?"로컬":"YouTube";
    const other=issue&&[...results,...personal].find(r=>r.id!==t.id&&!unavailable(r)&&(library.same(t,r)||t.title===r.title&&t.artist===r.artist));
    return [section==="검색"&&provider,issue,other&&("대체 가능 · "+(other.genre||other.artist)),t.artist].filter(Boolean).join(" · ");
  }
  const pool=mergeTracks([...personal,...suggestions])
  const genres = Array.from(new Set(["전체", ...(personal.length ? ["내 음악"] : []), ...pool.map(t => t.genre).filter(Boolean)]));
  const currentGenre = genres.includes(genre) ? genre : "전체";
  const home = currentGenre === "전체" ? pool : currentGenre === "내 음악" ? personal : pool.filter(t => t.genre === currentGenre);
  const lists = {
    홈: home, "내 목록":[],
    좋아요: liked.filter((t,i)=>!liked.slice(0,i).some(r=>library.same(t,r))),
    "최근 재생": recent.filter((t,i)=>!recent.slice(0,i).some(r=>library.same(t,r))),
    재생목록: filterQueue?queue.filter(t=>textMatcher(filterQueue)([t.title,t.artist].join(" "))):queue,
    검색: results,
  };
  const list = (section==="검색"?lists[section].map(enrich).filter(t=>filterTrack(t,filters,t.duration||library.durations[sourceKey(t)]||lengths.data?.[t.id])).filter(t=>modeFilter==="전체"||(modeFilter==="좋아요"?lovedSong(t):personal.some(p=>p.id===t.id)))
    .sort((a,b)=>sortResults==="title"?a.title.localeCompare(b.title,"ko"):sortResults==="artist"?a.artist.localeCompare(b.artist,"ko"):sortResults==="plays"?(taste.items[b.id]?.plays||0)-(taste.items[a.id]?.plays||0):0):lists[section]).map(enrich);
  function lovedSong(t){return liked.some(r=>library.same(t,r))}
  const alternate=issue&&track?catalog.find(t=>t.id!==track.id&&!failed.current.has(t.id)&&library.same(t,track)&&!shelf.data?.preferences?.some(p=>p.id===t.id&&p.skip)):null;
  const replacement=alternate||(issue&&track?catalog.find(t=>t.id!==track.id&&!failed.current.has(t.id)&&t.artist&&t.artist===track.artist):null);
  useEffect(()=>{
    if(playing&&!error)failed.current.clear();
    if(!active||!error||issue!==error||!shelf.data?.skip_errors||closed)return;
    failed.current.add(active.id);
    if(failed.current.size>=3)return;
    const next=alternate||candidates().find(t=>!failed.current.has(t.id));
    if(!next)return;
    const timer=setTimeout(()=>{report(active.title);start(next,playlist,0,!!alternate,"step")},2200);
    return ()=>clearTimeout(timer);
  },[error,issue,version,playing,shelf.data?.skip_errors,closed,active]);
  const has = (rows, t) => rows.some((r) => r.id === t.id);
  const remove = (rows, t) => rows.filter((r) => r.id !== t.id);
  const loved=t=>liked.some(r=>library.same(t,r))
  const toggle = (t) => {
    const available=catalog.find(v=>!v.file&&library.same(v,t))||t
    like(loved(t) ? liked.filter(v=>!library.same(v,t)) : [available,...liked])
  }
  function start(t, next = queue, position=0,force=false,kind="pick",source=null) {
    if (!t) return;
    warn("");
    if(kind==="pick"||kind==="queue"){failed.current.clear();report("")}
    if(!force)t=preferred(library.resolve(t,catalog),[...catalog,...results],shelf.data?.sources,library.same,v=>!!unavailable(v)||shelf.data?.preferences?.some(p=>p.id===v.id&&p.skip))
    autoStart(true);
    if(carry&&kind!=="temp"){remember(carryKey,"");recover(null)}
    if(!position&&["pick","queue","step","once"].includes(kind))position=shelf.data?.preferences?.find(p=>p.id===t.id)?.offset||0;
    resetLevel();
    if (limited && validId(t.id)) return setSizeHint(true);
    if(kind==="pick"||kind==="session"){
      setListRadio(source?.radio??null);
      if(source?.loop!=null)repeat(source.loop);
      if(source?.shuffle!=null)mix(source.shuffle);
    }
    if(kind!=="once")setOriginal(null);
    if(kind==="pick"||kind==="session"||kind==="queue")order.reset();
    if(kind!=="queue"&&kind!=="step"&&!(kind==="resume"&&original))showPanel("");
    if(validId(t.id)&&videoMode==="external"){
      controls.current?.pause?.()
      select(t);hide(true);resume(position);playingNow(false);fail("")
      if(next!==queue)enque(next)
      if(navigator.userActivation?.isActive)outside(t,position)
      return
    }
    hide(false)
    transfer.current=""
    resume(position)
    if (next !== queue) enque(next);
    fail("");
    playingNow(false);
    select(t);
    restart((v) => v + 1);
    const historyItem=t.file?catalog.find(v=>!v.file&&library.same(v,t)):t
    if(historyItem)visit([historyItem,...recent.filter(v=>!library.same(v,historyItem))]);
  }
  function finish() {
    const end=!original&&!remaining().length;
    if(temp&&end)return restoreQueue(true);
    if(session.finished(end)){playingNow(false);return;}
    if(original)return returnToSong();
    if (loop === 2) return start(track,queue,0,true,"step");
    if(radioEnabled&&end){
      const source=eligible(pool,anchor,rules,recent,taste.items);
      const ranked=tasteRank(feedbackRank(recommendation(source,anchor,taste.items),shelf.data?.preferences||[]),shelf.data?.tastes).filter(t=>!library.same(t,anchor));
      const fresh=ranked.filter(t=>!playlist.some(r=>r.id===t.id));
      const radio=(fresh.length?fresh:ranked).slice(0,20);
      if(radio.length){order.reset();return start(radio[0],radio,0,false,"step")}
    }
    if(shuffle)return step(1,true);
    if (loop === 0 && queue.at(-1)?.id === anchor?.id) {
      playingNow(false);
      return;
    }
    step(1,true);
  }
  function submit(e) {
    e.preventDefault();
    const text = query.trim();
    if (!text) return;
    const id = videoId(text);
    if (id) {
      const t = catalog.find((r) => r.id === id) || { id, title: "YouTube · " + id, artist: "링크로 추가" };
      start(t, [t, ...queue]);
      type("");
      view("재생목록");
      return;
    }
    find(text);
  }
  function discard(t) {
    const rest = remove(queue, t);
    enque(rest);
    if (track?.id === t.id) {
      setOriginal(null);
      select(null);
      playingNow(false);
      fail("");
    }
  }
  function shift(index, direction) {
    const next = queue.slice();
    next.splice(index + direction, 0, ...next.splice(index, 1));
    enque(next);
  }
  const inlineVideo = validId(active?.id) && !closed && !limited;
  const external = closed && videoMode === "external";
  const repeatLabel = ["반복 안 함", "목록 반복", "한 곡 반복"][loop];
  function change(rows){
    if(rows.length>queueLimit)return fail("대기열은 200곡까지 담을 수 있습니다.");
    setManual(true);
    enque(rows);
    if(original)setOriginal({...original,list:rows});
    if(active&&!rows.some(t=>t.id===anchor?.id)&&!original){
      select(null);playingNow(false);hide(false);
    }
  }
  function batch(rows,action,previous){
    backup(previous);
    setManual(true);
    saveQueue(rows);
    if(action==="next")mix(false);
    if(original)setOriginal({...original,list:rows});
    filterSongs("");
  }
  const planning=<MusicPlans lookup={connected&&!paused&&!center?.shield&&!center?.forge.masked} lists={saved} lengths={lengths.data} compare={section==="내 목록"} {...{temporary,queue,library,personal,liked,shelf}}/>;
  const faceQueue={rows:playlist,current:currentSong,playing:playing&&!original,toggle:original?returnToSong:togglePlayback,
    play:t=>start(t,playlist,0,false,"queue"),commit:batch,travel,edits,queueNext,
    openImport:(text,onInsert)=>openImport({text,onInsert,widget:true})};
  const faces=panel && <MusicFaces tab={panel}
    playback={{active,playing,toggle:togglePlayback,sound:{volume,level,mute}}} choose={showPanel} queue={faceQueue} drafts={drafts}
    {...{track,saved,liked,recent,catalog,controls,start,once,original,rule}}
    smart={(shelf.data?.smart||[]).map(r=>({...r,tracks:smartTracks(personal,r,liked,taste.items,added)}))}
    close={()=>showPanel("")} back={returnToSong}
    jump={at=>{if(controls.current)controls.current.seek(at);else start(track,playlist,at);}}/>;
  const inlineFace=tile&&wide&&track&&faces;
  if (limited && showSizeHint) {
    return (
      <div className="music-size-hint" data-tool="music">
        <span role="status">{tr("YouTube 영상은 200 × 200px 이상의 공간이 필요합니다.")}</span>
        <div>
          <button onClick={() => setSizeHint(false)}>{tr("돌아가기")}</button>
          {sizeAction?.run && <button onClick={sizeAction.run}>{tr(sizeAction.label)}</button>}
        </div>
      </div>
    );
  }
  return (
    <div ref={root} data-playing={playing} className="music" data-tool="music" data-compact={compact} data-active={!!active} data-tile-player={tile}
      data-omit={rule.hide?.join(" ")}
      style={tint ? {"--album":tint} : undefined}>
      {mixer && <MusicVolume volume={volume} level={level} mute={mute} host={mixer}/>}
      {session.edit&&shelf.data&&<SongPreferences shelf={shelf} session={{...session,configure:v=>{session.configure(v);resetLevel()}}}/>}
      {artist&&<Sheet title={artist} close={()=>inspect("")}><Artist name={artist} tracks={mergeTracks([...catalog,...list])} liked={liked} find={find} stats={taste.items} start={(t,rows)=>{inspect("");start(t,rows)}}/></Sheet>}
      {importing&&<QueueImport catalog={catalog} current={currentSong} initial={importing.text}
        rows={importing.widget?playlist:queue} close={()=>openImport(null)}
        commit={(rows,action,before,id)=>{
          batch(rows,action,before);
          importing.onInsert?.(id);
          if(importing.widget)showPanel("대기열");
          else view("재생목록");
        }}/>}
      {faces&&!inlineFace&&<Sheet title="음악" close={()=>showPanel("")}>{faces}</Sheet>}
      <div className="music-top" hidden={!!compact} style={compact?{display:"none"}:undefined}>
        {!compact&&<Radio h={center} catalog={catalog} liked={liked} recent={recent} start={start}/>}
        <Listening handoff={speaker} watch={watch} library={library} toggle={toggle} catalog={catalog} liked={liked} taste={taste} compact={compact} queue={queue} start={start} enque={enque} track={active} controls={controls}/>
        {!compact && <>
          <form onSubmit={submit}>
            <Search size={16} />
            <input
              type="search"
              aria-label="YouTube 음악 검색"
              onPaste={e=>{
                const text=e.clipboardData.getData("text/plain").trim();
                if(text.includes("\n")&&/youtu(?:\.be|be\.com)\//i.test(text)){
                  e.preventDefault();openImport({text,widget:false});
                }
              }}
              placeholder={tr("곡, 가수, YouTube 링크")}
              value={query}
              onChange={(e) => type(e.target.value)}
              maxLength={500}
            />
            <button aria-label="음악 찾기">
              <Search size={16} />
            </button>
          </form>
          <input
            type="file"
            ref={files}
            hidden
            multiple
            accept="audio/*"
            aria-label="음악 추가"
            onChange={(e) => {
              const added = [...e.target.files].map((file) => ({
                id: "local-" + crypto.getRandomValues(new Uint32Array(2)).join("-"),
                file,
                title: file.name,
                artist: "내 파일",
              }));
              e.target.value = "";
              if (!added.length) return;
              const next = mergeTracks([...queue, ...added]);
              if(next.length>queueLimit){
                queued(tr("대기열은 최대 200곡입니다. 기존 곡은 유지됩니다."));
                return;
              }
              if (!active) start(added[0], next);
              else enque(next);
              view("재생목록");
            }}
          />
          {sync&&validId(handoff.data?.id)&&!playing&&<button type="button" title={handoff.data.title} onClick={()=>{
            const {id,title,artist,offset}=handoff.data
            const row={id,title,artist,genre:"YouTube"}
            start(row,mergeTracks([row,...queue]),offset)
          }}>이어 듣기 · {time(handoff.data.offset)}</button>}
          <SharedQueue owner={owner} active={validId(active?.id)?active:null} queue={queue.filter(t=>validId(t.id))} controls={controls} start={start}/>
          <Navidrome play={t=>{start(t,[t,...queue]);view("재생목록")}}/>
          <IconButton icon={FileMusic} name="내 파일 열기" onClick={() => files.current.click()} />
          <label className="video-setting">영상
          <select aria-label="YouTube 영상 표시" value={videoMode} onChange={e=>switchVideo(e.target.value)}>
            <option value="inline">{tr("높이 맞춤")}</option>
            <option value="external">YouTube에서 열기</option>
          </select></label>
          <IconButton className="music-search-options" icon={Settings2} name="YouTube 검색 설정" onClick={() => configure(true)} />
        </>}
      </div>
      {settings && !compact && (
        <KeySettings
          connected={connected}
          close={(changed) => {
            configure(false);
            if (changed) {
              status.refetch();
              search("");
              type("");
              view("홈");
            }
          }}
        />
      )}
      {saving&&<AddSong shelf={shelf} song={saving} close={()=>saveSong(null)}/>}
      <div className="music-body">
        {compact && !track && (
          <button className="music-empty" onClick={() => center.openTool("music")}>
            <Disc3 size={30} />
            <span>내 음악 열기</span>
            {tile && <small>곡을 검색하거나 재생목록을 선택하세요</small>}
          </button>
        )}
        {track && (
          <section
            className={tile ? "music-widget" : "music-now"}
            data-external={external}
            tabIndex={0}
            aria-label={active ? "현재 재생" : "재생할 곡"}
          >
            {active &&
              (track.file || jelly(track.id) ? (
                <LocalAudio auto={auto} offset={offset} volume={volume} level={level}
                  key={version}
                  track={track}
                  controls={controls}
                  onEnd={finish}
                  onPlay={playingNow}
                  onError={playbackError}
                />
              ) : (
                inlineVideo && <YouTube auto={auto} volume={volume}
                  offset={offset}
                  key={version}
                  track={track}
                  controls={controls}
                  onEnd={finish}
                  onPlay={playingNow}
                  onError={playbackError}
                />
              ))}
            {tile && !inlineVideo && (
              <div className="music-sleeve" aria-hidden="true">
                <Cover key={track.id} covers={shelf.data?.covers} track={track} />
              </div>
            )}
            {inlineFace || <div className="music-deck">
              {temp&&<button className="cp-return" onClick={restoreQueue}>임시 재생 종료 · 기존 대기열로</button>}
              {original&&<button className="cp-return" title={original.track.title} onClick={returnToSong}>원래 곡 이어 듣기</button>}
              {error && <p role="alert">{error}</p>}
              {issue&&<div className="dx-alert">
                {!error&&<small>{issue}</small>}
                {replacement&&error&&<button title={replacement.title} onClick={()=>start(replacement,mergeTracks([replacement,...playlist]),0,true)}>대체 후보 재생</button>}
                {error&&track?.artist&&<button onClick={()=>{if(compact)center.openTool("music");find(track.artist+" "+track.title)}}>대체곡 검색</button>}
                {!error&&playlist.length>1&&<button onClick={()=>start(nextTrack(playlist,anchor,false,1),playlist)}>이번만 규칙 해제</button>}
              </div>}
              {listening.status&&<button className="dx-alert" onClick={()=>{listening.notify(null);if(!playing)togglePlayback()}}>{listening.status.resume?"일정 종료 · 이어 듣기":"일정으로 일시정지 · "+listening.status.title}</button>}
              <div className="track-title" title={[track.title,track.artist].filter(Boolean).join(" · ")}>
                {compact && !tile && !inlineVideo && <Cover key={track.id} covers={shelf.data?.covers} track={track} />}
                <div className="track-copy" title={track.title + " · " + track.artist}>
                  {tile ? <button className="cp-swap" title="목록 전환" aria-label="빠른 목록 전환" onClick={()=>showPanel("목록")}><strong>{track.title}</strong><ChevronDown size={13}/></button> :
                    <strong>{track.title}</strong>}
                  <small>{track.artist}</small>
                </div>
                {(!compact || tile) && validId(track.id) && (
                  <>
                    <a
                      href={"https://www.youtube.com/watch?v=" + track.id}
                      target="_blank"
                      rel="noreferrer"
                      title="YouTube에서 열기"
                      aria-label="YouTube에서 열기"
                    >
                      <ExternalLink size={15} />
                    </a>
                    <IconButton
                      name="현재 곡 좋아요"
                      aria-pressed={loved(track)}
                      icon={Heart}
                      onClick={() => toggle(track)}
                    />
                  </>
                )}
                {(!compact || active) && (
                  <IconButton
                    icon={tile ? Square : X}
                    name="재생 종료"
                    onClick={() => {
                      setOriginal(null);
                      select(null);
                      hide(false);
                      fail("");
                      playingNow(false);
                    }}
                  />
                )}
              </div>
              <div className="music-controls">
                <div className="nx-music-side">
                  <IconButton icon={Shuffle} name="셔플" aria-pressed={shuffle} onClick={() => {order.reset();mix(!shuffle)}} />
                </div>
                <IconButton icon={SkipBack} name="이전 곡" onClick={previous} />
                <IconButton
                  className="music-play"
                  icon={playing ? Pause : Play}
                  name={external ? "YouTube에서 재생" : playing ? "일시정지" : "재생"}
                  onClick={togglePlayback}
                />
                <IconButton icon={SkipForward} name="다음 곡" onClick={next} />
                <div className="nx-music-side">
                  <IconButton
                    icon={loop === 2 ? Repeat1 : Repeat}
                    name={repeatLabel}
                    aria-pressed={!!loop}
                    onClick={() => repeat((loop + 1) % 3)}
                  />
                </div>
                {!hidden(rule,"level") && <MusicVolume volume={volume} level={level} mute={mute} host={widget?levelHost:null}/>}
              </div>
              {active && !closed ? (
                <Progress key={"progress-" + version} controls={controls} />
              ) : tile && (
                <SongSource track={track} list={playlist === primary?.tracks ? primary.name : null}
                  offset={closed ? offset : session.last?.offset||0} />
              )}
              {tile && !error && !original && !hidden(rule,"next") && (
                !active&&session.fav&&!session.last?<button className="music-upnext" onClick={()=>start(session.fav,mergeTracks([session.fav,...playlist]))}>이 시간에 자주 듣는 곡 · {session.fav.title}</button>:<UpNext upNext={upNext} playlist={playlist} anchor={anchor} shuffle={shuffle} next={next} start={start} />
              )}
              {!compact&&<div className="music-upnext">
               <button className="music-mark" aria-label="시점 메모" title="시점 메모" onClick={()=>showPanel("메모")}><StickyNote size={14}/><span>시점 메모</span></button>
               {queue.length>1&&!shuffle&&(!guided||upNext?.length>0)&&<button title={"다음 곡 · "+(upNext?.[0]||nextTrack(queue,anchor,false))?.title} onClick={()=>{filterSongs("");view("재생목록")}}>다음 곡 · {(upNext?.[0]||nextTrack(queue,anchor,false))?.title}</button>}
               <details><summary>단축키</summary>현재 재생 영역에서 스페이스로 재생과 일시정지, ← → 로 10초 이동, N · P로 다음과 이전 곡, ↑ ↓ 로 음량 조절, M으로 음소거</details>
              </div>}
            </div>}
          </section>
        )}
        {!compact && (
          <MusicBrowser section={section} view={view} term={term} count={queue.length}>
            {carry&&!temp&&<div className="music-queue-tools"><small>임시 재생 전 대기열을 복원했습니다.</small>
              {carry.track&&(validId(carry.track.id)||jelly(carry.track.id))&&<button onClick={()=>start(carry.track,queue,carry.offset,true,"resume")}>이전 곡 이어 듣기</button>}
              <button onClick={()=>{remember(carryKey,"");recover(null)}}>확인</button></div>}
            {section==="내 목록"&&playlistStatus&&<small>{playlistStatus}</small>}
            {temp&&!track&&<button className="cp-return" onClick={restoreQueue}>임시 재생 종료 · 기존 대기열로</button>}
            {queuedTitle&&<small role="status">{queuedTitle}</small>}
            {section==="내 목록"&&center?.notice?.error&&<small role="alert">{center.notice.message}</small>}
            {skipped&&<button onClick={()=>report("")}>재생 오류로 건너뜀 · {skipped} ×</button>}
            {section==="내 목록"&&!center?.shield&&!center?.forge.masked&&<Recordings {...{shelf,catalog,library,start,find}} stats={taste.items}/>}
            {section==="내 목록"&&<Library {...{shelf,queue,liked,enque,start,view,active,temporary,owner,planning}}/>}
            {section==="내 목록"&&<MusicPrefs shelf={shelf} rows={catalog}/>}
            {section==="내 목록"&&<Mixes {...{shelf,personal,liked,added,catalog,library,queue,start,change,recent,anchor,playlist}} stats={taste.items}/>}
            {["내 목록","재생목록"].includes(section)&&<PlayerTools single={section==="재생목록"} {...{shelf,session,active,playlist,start,mix,repeat,controls,shuffle,loop,listening}}/>}
            {section==="내 목록"&&<HistorySettings state={listening} shelf={shelf}/>}
            {section==="홈"&&connected&&shelf.data?.discover!==false&&<details className="music-discover"><summary>취향으로 음악 찾기</summary>
            <form className="music-queue-tools" onSubmit={e=>{e.preventDefault();const t=topic.trim()
            if(!t)return
            remember("dock:topic:"+owner,t)
            if(t===radioQuery)discovered.refetch()
            else newRadio(t)
            filter("전체")
            }}>
            <input maxLength={120} value={topic} onChange={e=>updateTopic(e.target.value)} placeholder="분위기, 장르, 가수 · 예: 밤 드라이브 시티팝" />
            <button disabled={!topic.trim()||discovered.isFetching}>YouTube에서 추천 찾기</button>
            {radioQuery&&<button type="button" onClick={()=>{newRadio("");filter("전체")}}>내장 추천으로</button>}
            </form>
            {discovered.isError&&<small role="alert">{discovered.error.message}</small>}
            {discovered.data?.length===0&&<small>검색 결과가 없어서 기존 추천을 유지합니다.</small>}
            </details>}
            {section==="홈"&&<Highlights recent={recent} liked={liked} pool={pool} stats={taste.items} start={start} added={added} artist={inspect}/>}
            {section === "홈" && (
              <FilterRail className="music-filters" active={currentGenre} name="음악 분류">
                {!!suggestions.length&&!discovered.data?.length&&<button onClick={()=>{rotate(rotation+5);filter("전체")}}>추천 바꾸기</button>}
                {genres.map((g) => (
                  <button key={g} aria-pressed={currentGenre === g} onClick={() => filter(g)}>
                    {g}
                  </button>
                ))}
              </FilterRail>
            )}
            {track&&!track.file&&shelf.data&&["홈","재생목록"].includes(section)&&<div className="music-queue-tools"><label>현재 곡 추천 의견
              <select aria-label="현재 곡 추천 의견" value={shelf.data.preferences.find(p=>p.id===track.id)?.feedback||""} onChange={e=>{
                const prefs=shelf.data.preferences,old=prefs.find(p=>p.id===track.id);
                shelf.save({preferences:[...prefs.filter(p=>p.id!==track.id),{...old,id:track.id,artist:(track.artist||"").slice(0,160),feedback:e.target.value}]},"다음 추천에 반영합니다.");
              }}>{Object.entries({"":"기본",more:"이런 곡 더 듣기",repeat:"너무 자주 들었어요",less:"이 곡 줄이기",artist:"이 아티스트 줄이기"}).map(([v,k])=><option key={v} value={v}>{k}</option>)}</select></label></div>}
            {section==="재생목록"&&<><QueueClock {...{owner,active,controls,playing,shuffle,loop,guided}} radio={radioEnabled} rows={active?[active,...remaining()]:playlist}/><Selection rows={playlist} {...{rules,recent,anchor}} stats={taste.items}/></>}
            {["홈","검색"].includes(section)&&<SearchHistory history={history} find={find}/>}
            {section==="검색"&&<><Filters value={filters} set={setFilters}/>{filters.time&&lengths.isError&&<small>길이를 확인할 수 없는 곡은 미확인 필터에서 볼 수 있습니다.</small>}</>}
            {section==="검색"&&<div className="music-queue-tools">
              <select aria-label="음악 검색 필터" value={modeFilter} onChange={e=>filterResults(e.target.value)}>{["전체","보관함","좋아요"].map(v=><option key={v}>{v}</option>)}</select>
              <select aria-label="검색 결과 정렬" value={sortResults} onChange={e=>sortBy(e.target.value)}><option value="">관련도순</option><option value="title">제목순</option><option value="artist">가수순</option><option value="plays">많이 들은 순</option></select>
            </div>}
            {section==="재생목록"&&<div className="music-queue-tools">
             <input placeholder="재생목록에서 찾기" value={filterQueue} onChange={e=>filterSongs(e.target.value)}/>
             <select aria-label="대기열 정렬" value="" onChange={e=>{const key=e.target.value;if(key)enque([...queue].sort((a,b)=>(a[key]||"").localeCompare(b[key]||"","ko")))}}>
             <option value="">정렬</option><option value="title">곡 이름순</option><option value="artist">아티스트순</option></select>
             {planning}
             <ImportButton open={text=>openImport({text,widget:false})}/>
             <QueueBatch rows={queue} current={currentSong} filter={filterQueue} commit={batch}/>
             <button disabled={!queue.length} onClick={()=>{batch([],"remove",queue)}}>목록 비우기</button>
             <button disabled={!edits.past.length} onClick={()=>travel("undo")}>되돌리기</button>
             <button disabled={!edits.future.length} onClick={()=>travel("redo")}>다시 실행</button>
            </div>}
            {section !== "내 목록" && <MusicHeading {...{ section, term, list, start }} />}
            {section === "검색" && (
              <>
                {audio.map((q,i)=><small key={servers[i].id}>{servers[i].name} · {q.isFetching?"검색 중":q.isError?"검색 실패":(q.data?.length||0)+"곡"} </small>)}
                {remote.isFetching && <p role="status">YouTube에서 검색 중…</p>}
                {remote.isError && (
                  <p role="alert">
                    {remote.error.message} <button onClick={() => remote.refetch()}>다시 검색</button>
                  </p>
                )}
                {!connected && (
                  <p>
                    추천곡과 보관함에서 찾았어요.{" "}
                    <button onClick={() => configure(true)}>YouTube 검색 연결</button>
                  </p>
                )}
              </>
            )}
            {section === "홈" && !track && currentGenre === "전체" && (
              <div className="music-picks">
                {list.slice(0, 4).map((t) => {
                  const songs = t.genre?list.filter((song) => song.genre === t.genre):list;
                  return (
                    <button key={t.id} onClick={() => start(t, songs)}>
                      <Cover covers={shelf.data?.covers} track={t} />
                      <span className="track-copy">
                        <strong>{t.genre?t.genre+" 믹스":t.title}</strong>
                        <small>{songs.map((song) => song.artist).join(" · ")}</small>
                      </span>
                      <Play size={14} />
                    </button>
                  );
                })}
              </div>
            )}
            <WindowRows className="music-list" key={section + genre + term} rows={list}>
              {(t, n) => {
                const description = hint(t);
                const action = playing && track?.id === t.id ? "일시정지" : "재생";
                return <div className="music-row" key={t.id} data-current={t.id === track?.id}
                 draggable={section==="재생목록"&&!filterQueue}
                 onDragStart={e=>{dragSong.current=t.id;e.dataTransfer.effectAllowed="move"}}
                 onDragOver={e=>{if(dragSong.current)e.preventDefault()}}
                 onDragEnd={()=>{dragSong.current=""}}
                 onDrop={e=>{e.preventDefault();const from=queue.findIndex(v=>v.id===dragSong.current);if(from!==-1&&!filterQueue&&section==="재생목록"&&from!==n)shift(from,n-from);dragSong.current=""}}>
                  <button
                    className="track-open"
                    aria-current={t.id === track?.id || undefined}
                    title={t.title + " · " + t.artist}
                    onClick={() => {
                      if (active?.id === t.id) togglePlayback();
                      else start(t, section === "재생목록" ? queue : !queue.length ? list : [t, ...queue]);
                    }}
                  >
                    <span className="control-name">{action} · </span>
                    <span className="track-art">
                      <Cover covers={shelf.data?.covers} track={t} />
                      <span className="track-play">
                        {playing && t.id === track?.id ? <AudioLines size={18} /> : <Play size={16} fill="currentColor" />}
                      </span>
                    </span>
                    <span className="track-copy">
                      <strong>{t.title}</strong>{" "}
                      <small title={description}>{description}</small>
                    </span>
                  </button>
                  {!t.file && (
                    <IconButton
                      icon={Heart}
                      aria-pressed={loved(t)}
                      name={t.title + " 좋아요"}
                      onClick={() => toggle(t)}
                    />
                  )}
                  <TrackMenu
                    track={t}
                    actions={[
                      t.artist&&["아티스트 상세",Disc3,()=>inspect(t.artist)],
                      !t.file&&shelf.data&&["곡별 설정",Disc3,()=>session.configure(t)],
                      !t.file && shelf.data && [baseRules.blocked?.[t.id]>Date.now()?"자동 선곡 제외 해제":"7일간 자동 선곡에서 제외", X, ()=>{
                        const now=Date.now(),blocked=Object.fromEntries(Object.entries(baseRules.blocked||{}).filter(([,until])=>until>now));
                        if(blocked[t.id])delete blocked[t.id];else blocked[t.id]=now+7*86400000;
                        shelf.save({rules:{...rules,blocked}},"자동 선곡 제외 설정을 변경했습니다.");
                      }],
                      active && t.id!==anchor?.id && !external && ["한 곡만 듣고 복귀",Play,()=>once(t)],
                      t.id !== anchor?.id && ["다음에 재생", ListStart, () => queueNext(t)],
                      !t.file && shelf.data && ["내 목록에 저장", ListMusic, () => saveSong(t)],
                      section === "재생목록" && !filterQueue && ["위로", ChevronUp, () => shift(n, -1), n === 0],
                      section === "재생목록" && !filterQueue && ["아래로", ChevronDown, () => shift(n, 1), n === list.length - 1],
                      section === "재생목록" ? ["재생목록에서 제거", X, () => discard(t)]
                        : has(queue, t) ? ["재생목록 보기", Rows3, () => view("재생목록")]
                        : ["재생목록에 추가", ListPlus, () => enque([...queue, t])],
                    ]}
                  />
                </div>;
              }}
            </WindowRows>
            {section!=="내 목록"&&!list.length && !remote.isFetching && (
              <div className="music-empty">
                <Disc3 size={28} />
                <Music2 size={26} />
                <p>
                  {
                    {
                      홈:"내 목록을 만들거나 검색으로 음악을 추가하세요.",좋아요: "하트를 누른 곡이 여기에 모여요.",
                      "최근 재생": "최근에 들은 YouTube 음악이 여기에 모여요.",
                      재생목록: filterQueue?"일치하는 곡이 없습니다.":"곡 옆의 더보기에서 재생목록에 추가하세요.",
                      검색: "일치하는 곡이 없어요. YouTube 링크도 붙여넣을 수 있어요.",
                    }[section]
                  }
                </p>
              </div>
            )}
            {section === "최근 재생" && recent.length > 0 && (
              <button onClick={() => visit([])}>최근 재생 지우기</button>
            )}
            {section === "재생목록" && (
              <button onClick={() => files.current.click()}>
                <Plus size={14} />내 파일 추가
              </button>
            )}
          </MusicBrowser>
        )}
      </div>
    </div>
  );
}
