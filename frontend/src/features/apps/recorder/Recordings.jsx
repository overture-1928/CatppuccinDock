import {edition} from "../../music/library/musicPrefs";
import {Artwork} from "../../music/library/Listening";
import {albumKey,albumTracks} from "../../music/library/musicInsights";
import {Disc3,History,AudioLines,Tags} from "lucide-react";
import {useMemo,useState} from "react";
import {useMutation} from "@tanstack/react-query";
import {api} from "../../../shared/lib/api";
import {useCenter} from "../../dock/center/useHub";
import {sourceKey,mergeSources} from "../../workspace/media/playlist";
import {Sheet} from "../../dock/companion/Sheet";
import {ask} from "../../../shared/core/confirm";

const normalize=text=>String(text||"").normalize("NFKC").toLowerCase().replace(/\s*[-–]\s*topic$/,"").replace(/[^\p{L}\p{N}]/gu,"");
const key=t=>normalize(t.artist)+":"+normalize(t.title);
const label=t=>t.artist+" · "+t.title;
const provider=t=>t.file?"로컬":t.id.startsWith("jf:")?"Jellyfin":t.id.startsWith("koel:")?"Koel":"YouTube";

function AlbumCover({tracks,covers,selected}){
  const release=tracks[0]?.release;
  const [missing,fail]=useState("");
  if(!covers||!release||release===missing)return <Artwork tracks={tracks} selected={selected}/>;
  return <span className="dx-art"><img alt="" loading="lazy" referrerPolicy="no-referrer" src={"https://coverartarchive.org/release/"+release+"/front-250"} onError={()=>fail(release)}/></span>
}

export function Recordings(props){
  const [page,set]=useState("");
  if(!props.shelf.data)return null;
  const covers=[...new Map(props.catalog.filter(t=>t.album).map(t=>[albumKey(t),t])).values()].slice(0,8);
  return <div className="cc-library">
    <div className="ds-line"><button onClick={()=>set("앨범·아티스트")}><Disc3 size={16}/>앨범·아티스트</button>
    <details><summary>보관함 관리</summary>
    <div className="at-catalog">
    {[["MusicBrainz",Tags,"곡 정보 정리"],["ListenBrainz",History,"감상 기록과 추천"],["중복·재생 오류",AudioLines,"대체 음원 연결"]].map(([name,Icon,desc])=>
      <button key={name} aria-label={name} title={desc} onClick={()=>set(name)}><Icon size={17}/><span>{name}<small>{desc}</small></span></button>)}
    </div></details></div>
    {!!covers.length&&<div className="album-rail">{covers.map(t=><button key={albumKey(t)} onClick={()=>set(t)}>
      <AlbumCover tracks={[t]} covers={props.shelf.data.covers}/><span>{t.album}<small>{t.date||t.artist}</small></span></button>)}</div>}
    {page&&<Sheet title={typeof page==="string"?page:"앨범·아티스트"} close={()=>set("")}><Browser {...props} initial={typeof page==="string"?"":albumKey(page)} page={typeof page==="string"?page:"앨범·아티스트"} close={()=>set("")}/></Sheet>}
  </div>
}

function Browser({shelf,catalog,start,find,library,page,close,initial,stats}){
  const h=useCenter();
  const [q,type]=useState(""),[choice,select]=useState(""),[filter,change]=useState("앨범"),[group,pick]=useState(initial);
  const [result,notify]=useState("");
  const query=useMutation({mutationFn:args=>api("music/metadata",{method:"POST",body:JSON.stringify(args)})});
  const publicLog=page==="ListenBrainz";
  const index=useMemo(()=>new Map(catalog.map(t=>[key(t),t])),[catalog]);
  const filtered=catalog.filter(t=>label(t).toLowerCase().includes(q.trim().toLowerCase()));
  function play(rows){if(rows.length){start(rows[0],rows);close()}}
  function search(t){close();find([t.artist,t.title].join(" ").slice(0,120))}
  if(page==="앨범·아티스트"){
    const by=new Map();
    for(const t of catalog){
      const name=filter==="앨범"?albumKey(t):t.artist;
      if(!name)continue;
      if(!by.has(name))by.set(name,[]);
      by.get(name).push(t);
    }
    const album=filter==="앨범",songs=albumTracks(by.get(group)||[]);
    const title=rows=>album?rows[0].album+" · "+(rows[0].date||rows[0].artist):rows[0].artist;
    const albums=new Map(songs.filter(t=>t.album).map(t=>[albumKey(t),t]));
    const related=new Set(catalog.filter(t=>t.artist&&t.artist!==group&&albums.has(albumKey(t))).map(t=>t.artist));
    const popular=songs.slice().sort((a,b)=>(stats?.[b.id]?.plays||0)-(stats?.[a.id]?.plays||0)).slice(0,5);
    const matches=[...by].filter(([,rows])=>title(rows).toLowerCase().includes(q.trim().toLowerCase()));
    return <>
      <div className="cp-tabs">{["앨범","아티스트"].map(k=><button key={k} aria-pressed={filter===k} onClick={()=>{change(k);pick("")}}>{k}</button>)}</div>
      <input placeholder={filter+" 검색"} value={q} onChange={e=>type(e.target.value)}/>
      {!matches.length&&<small>일치하는 {filter} 정보가 없습니다. MusicBrainz에서 곡 정보를 연결할 수 있습니다.</small>}
      <div className="at-list">{matches.map(([k,rows])=><button key={k} aria-pressed={group===k} onClick={()=>pick(k)}>{title(rows)} · {rows.length}곡</button>)}</div>
      {!!songs.length&&<><header className="cc-release"><AlbumCover tracks={songs} covers={shelf.data.covers} selected={album?songs[0].id:""}/>
          <div><strong>{album?songs[0].album:group}</strong>{album&&<small>{[edition(songs[0]),songs[0].edition].filter(Boolean).join(" · ")}</small>}<small>{album?[songs[0].date,[...new Set(songs.map(t=>t.artist))].join(", ")].filter(Boolean).join(" · "):"보관함 음반 "+albums.size+"개"}</small></div></header>
        {!album&&<>
          <h4>대표곡</h4><div className="ds-line">{popular.map(t=><button key={t.id} onClick={()=>play([t])}>{t.title}</button>)}</div>
          <div className="ds-line">{[...albums].map(([id,t])=><button key={id} onClick={()=>{change("앨범");pick(id);type("")}}>{t.album}</button>)}</div>
          {!!related.size&&<div className="ds-line">함께 참여한 아티스트 {[...related].map(name=><button key={name} onClick={()=>{pick(name);type("")}}>{name}</button>)}</div>}
        </>}
        <small>보관함 수록곡</small>
        <button className="cp-primary" onClick={()=>play(songs)}>전체 재생 · {songs.length}곡</button>
        <div className="at-list">{songs.map((t,i)=><button key={t.id} onClick={()=>{start(t,songs);close()}}>{t.disc>1?t.disc+"-":""}{t.number||i+1} · {t.title} · {t.artist}</button>)}</div></>}
    </>
  }
  if(page==="중복·재생 오류"){
    const groups=new Map();
    for(const t of catalog){
      if(!groups.has(key(t)))groups.set(key(t),[]);
      groups.get(key(t)).push(t);
    }
    const dup=[...groups.values()].filter(rows=>rows.some(t=>!library.same(t,rows[0])));
    const errors=Object.entries(library.issues);
    function merge(ids,preferred){
      h.local.change({alternates:ids.reduce((groups,id)=>mergeSources(groups,id,preferred,preferred),library.groups)});
      notify("이 기기에서 우선 재생할 음원을 연결했습니다.");
    }
    return <>
      <strong>같은 곡 후보 · {dup.length}</strong><small>묶을 곡의 우선 재생 출처를 선택하세요. 원본은 모두 유지됩니다.</small>
      <div className="at-list">{dup.map(rows=><div key={key(rows[0])} className="ds-line"><span>{label(rows[0])}</span>
        {rows.map(t=><button key={t.id} title={t.id} onClick={()=>merge(rows.map(sourceKey),sourceKey(t))}>{provider(t)}</button>)}</div>)}</div>
      <strong>재생에 실패한 곡 · {errors.length}</strong>
      <div className="at-list">{errors.map(([id,e])=><button key={id} aria-pressed={choice===id} onClick={()=>select(id)}>{e.title} · {e.count}회 · {e.error}</button>)}</div>
      {choice&&<><input value={q} onChange={e=>type(e.target.value)} placeholder="연결할 대체 음원 검색"/>
        <div className="at-list">{filtered.filter(t=>sourceKey(t)!==choice).map(t=><button key={t.id} onClick={async()=>{
          if(!await ask(label(t)+" 곡을 대신 재생하도록 지정할까요?"))return;
          merge([choice],sourceKey(t));library.clear({id:choice});select("");
        }}>{provider(t)} · {label(t)}</button>)}</div></>}
      <small role="status">{result}</small>
    </>
  }
  const listens=query.data?.tracks||[];
  const weights=new Map();
  for(const t of listens)weights.set(normalize(t.artist),(weights.get(normalize(t.artist))||0)+1);
  const played=new Set(listens.map(key));
  const picks=catalog.filter(t=>t.artist&&weights.has(normalize(t.artist))&&!played.has(key(t))).sort((a,b)=>weights.get(normalize(b.artist))-weights.get(normalize(a.artist))).slice(0,12);
  const target=catalog.find(t=>t.id===choice);
  async function save(t){
    const row={id:choice,title:t.title,artist:t.artist,album:t.album,edition:t.edition||"",release:t.release,date:t.date,number:t.number,disc:t.disc};
    const lists=shelf.data.lists.map(p=>({...p,tracks:p.tracks.map(s=>s.id===choice?{...s,title:t.title,artist:t.artist}:s)}));
    if(await shelf.save({lists,catalog:[row,...shelf.data.catalog.filter(s=>s.id!==choice)].slice(0,1500)}))notify("저장했습니다. "+t.title);
    else notify("정보를 저장하지 못했습니다.");
  }
  return <>
    <small>{publicLog?"공개 사용자 이름으로 최근 100곡을 읽어 이 기기의 음원과 비교합니다. 감상 기록을 전송하지 않습니다.":"입력한 검색어만 MusicBrainz에 전송합니다. 적용하면 보관함과 개인 목록의 곡 정보를 수정합니다."}</small>
    {!publicLog&&<select aria-label="곡 정보 수정 대상" value={choice} onChange={e=>{select(e.target.value);type(label(catalog.find(t=>t.id===e.target.value)||{artist:"",title:""}).replace(" · "," ").slice(0,260));query.reset()}}>
      <option value="">수정할 보관함 음원</option>{catalog.filter(t=>!t.file).map(t=><option key={t.id} value={t.id}>{label(t)}</option>)}</select>}
    <form className="ds-line" onSubmit={e=>{e.preventDefault();notify("");query.mutate({[publicLog?"username":"query"]:q.trim()})}}>
      <input maxLength={publicLog?64:260} value={q} onChange={e=>type(e.target.value)} placeholder={publicLog?"ListenBrainz 공개 사용자 이름":"곡명 또는 아티스트"}/>
      <button disabled={!q.trim()||query.isPending}>{query.isPending?"불러오는 중…":publicLog?"기록 불러오기":"곡 정보 검색"}</button></form>
    {query.error&&<small role="alert">{query.error.message}</small>}{result&&<small role="status">{result}</small>}
    {query.isSuccess&&!listens.length&&<small>결과 없음</small>}
    {publicLog&&!!listens.length&&<>
      <strong>감상 기록 기반 추천</strong>
      {picks.length?<button onClick={()=>play(picks)}>추천 {picks.length}곡 재생 · {picks[0].title}</button>:<small>보관함에 같은 아티스트의 다른 곡이 없습니다.</small>}
      <strong>최근 감상</strong></>}
    <div className="at-list">{listens.map((t,i)=>{
      const matched=index.get(key(t));
      return <div key={i} className="ds-line"><span>{label(t)}<small>{t.album} {!publicLog&&[edition(t),t.edition].filter(Boolean).join(" · ")} {t.date} {t.number?"#"+t.number:""} {t.at?new Date(t.at*1000).toLocaleString():""}</small></span>
        {publicLog?(matched?<button onClick={()=>play([matched])}>재생</button>:<button onClick={()=>search(t)}>음원 검색</button>):
          <button disabled={!target||h.busy} onClick={()=>save(t)}>정보 적용</button>}</div>
    })}</div>
  </>
}
