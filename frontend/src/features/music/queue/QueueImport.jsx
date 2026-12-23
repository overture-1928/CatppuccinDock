import { useMemo, useState } from "react";
import { Link2, ListEnd, ListStart } from "lucide-react";
import { tr } from "../../../shared/lib/locale";
import { Sheet } from "../../dock/companion/Sheet";
import { addQueued, parseSongLinks, queueLimit } from "./queueTools";
import "./queueFace.css";

export function QueueImport({catalog,rows,current,commit,initial="",close}) {
  const [text,set]=useState(initial);
  const [excluded,exclude]=useState(new Set());
  const [limit,more]=useState(24);
  const {songs,repeats,existing,rejected}=useMemo(()=>parseSongLinks(text.length<=65536?text:"",catalog,rows),[text,catalog,rows]);
  const chosen=songs.filter(t=>!excluded.has(t.id));
  const room=Math.max(0,queueLimit-rows.length);
  const ready=chosen.length>0 && chosen.length<=room && text.length<=65536;
  const hasCurrent=rows.some(t=>t.id===current);
  function apply(next){
    const list=addQueued(rows,chosen,current,next);
    if(!ready||!list||list===rows)return;
    commit(list,next?"next":"end",rows,chosen[0].id);
    close();
  }
  return <Sheet title={tr("여러 곡 추가")} close={close}>
    <div className="qf-import">
      <label>{tr("YouTube 링크를 한 줄에 하나씩 입력하세요.")}
        <textarea rows={4} value={text} spellCheck={false} aria-label={tr("음악 링크 목록")}
          placeholder={"https://youtu.be/…  "+tr("곡 제목 (선택)")}
          onChange={e=>{set(e.target.value);more(24);}}/>
      </label>
      <div className="qf-stats" role="status">
        <b>{tr("선택")} {chosen.length} / {songs.length}</b>
        <small>{tr("남은 자리")} {room}</small>
        {existing>0&&<small>{tr("이미 담김")} {existing}</small>}
        {repeats>0&&<small>{tr("중복")} {repeats}</small>}
      </div>
      {rejected.length>0&&<small role="alert">{tr("확인할 줄")} {rejected.slice(0,10).join(", ")}{rejected.length>10?" …":""}</small>}
      {text.length>65536&&<small role="alert">{tr("링크를 나누어 입력하세요.")}</small>}
      {!!songs.length&&<>
        <div className="qf-stats">
          <button type="button" onClick={()=>exclude(chosen.length?new Set(songs.map(t=>t.id)):new Set())}>
            {tr(chosen.length?"선택 초기화":"전체 선택")}</button>
          {songs.length>room&&<button type="button" onClick={()=>exclude(new Set(songs.slice(room).map(t=>t.id)))}>{tr("남은 자리만큼 선택")}</button>}
        </div>
        <div className="qf-import-list">
          {songs.slice(0,limit).map(t=><label key={t.id}>
            <input type="checkbox" checked={!excluded.has(t.id)} aria-label={t.title+" "+tr("선택")}
              onChange={e=>{
                const next=new Set(excluded);
                if(e.target.checked)next.delete(t.id);else next.add(t.id);
                exclude(next);
              }}/>
            <span><b>{t.title}</b><small>{t.artist} · {t.id}</small></span>
          </label>)}
          {songs.length>limit&&<button onClick={()=>more(limit+24)}>{tr("더보기")} · {songs.length-limit}</button>}
        </div>
      </>}
      {chosen.length>room&&<small role="alert">{tr("대기열은 최대 200곡입니다. 기존 곡은 유지됩니다.")}</small>}
      <div className="qf-actions">
        <button type="button" disabled={!ready} onClick={()=>apply(true)}><ListStart size={15}/>{tr(hasCurrent?"다음에 재생":"맨 앞으로")}</button>
        <button type="button" className="cp-primary" disabled={!ready} onClick={()=>apply(false)}><ListEnd size={15}/>{tr("끝에 추가")} · {chosen.length}</button>
      </div>
    </div>
  </Sheet>;
}

export function ImportButton({open,compact=false}){
  const label=tr("여러 곡 추가");
  return <button type="button" title={label} aria-label={label} onClick={()=>open("")}>
    <Link2 size={15}/>{!compact&&label}
  </button>;
}
