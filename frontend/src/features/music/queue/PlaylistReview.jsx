import {useState} from "react";
import {mergeReview,changesFor} from "../library/musicInsights";
import {WindowRows} from "../../dock/companion/WindowRows";
import {ask} from "../../../shared/core/confirm";
const toggle=(a,v)=>a.includes(v)?a.filter(x=>x!==v):[...a,v];
export function Merge({lists,tracks,append}){
  const [selected,pick]=useState([]),[versions,include]=useState([]);
  if(!lists.length)return null;
  const {results,duplicates}=mergeReview(tracks,lists.filter(p=>selected.includes(p.id)));
  const add=results.filter(r=>!r.other||versions.includes(r.track.id)).map(r=>r.track);
  return <details className="dx-group"><summary>다른 목록과 병합</summary>
    <div className="ds-line">{lists.map(p=><label key={p.id}><input type="checkbox" checked={selected.includes(p.id)} onChange={()=>pick(toggle(selected,p.id))}/>{p.name}</label>)}</div>
    <small>동일한 곡 {duplicates}개 제외 · 다른 버전은 비교 후 선택하세요.</small>
    {results.filter(r=>r.other).map(({track,other,from})=><label key={track.id}><input type="checkbox" checked={versions.includes(track.id)} onChange={()=>include(toggle(versions,track.id))}/>
      {from} · {track.title} ({track.id}) ↔ {other.title} ({other.id})</label>)}
    {add.length+tracks.length>200?<small>병합 후 200곡을 초과합니다.</small>:<button disabled={!add.length} onClick={()=>{append([...tracks,...add]);pick([]);include([])}}>편집 목록에 {add.length}곡 추가</button>}
  </details>
}
export function ListDiff({book,prior}){
  const [id,pick]=useState(""),[chosen,check]=useState([]);
  const old=prior.find(p=>p.id===id),cur=book.data.lists.find(p=>p.id===id);
  const {added,removed}=changesFor(cur?.tracks||[],old?.tracks||[]);
  const changes=[...removed,...added];
  const restore=async()=>{
    const tracks=(cur?.tracks||[]).filter(t=>!chosen.includes(t.id));
    for(const song of removed.filter(t=>chosen.includes(t.id)))tracks.splice(old.tracks.indexOf(song),0,song);
    if(!await ask("선택한 곡의 추가·삭제를 되돌릴까요?"))return;
    const lists=cur?book.data.lists.map(p=>p===cur?{...p,tracks}:p):[...book.data.lists,{...old,folder:"",tracks}];
    if(await book.save({lists},"선택한 변경을 복원했습니다."))check([]);
  };
  return <details className="dx-group"><summary>곡별 변경 비교</summary>
    <select value={id} aria-label="비교할 목록" onChange={e=>{pick(e.target.value);check([])}}><option value="">목록 선택</option>{prior.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
    {old&&<><small>추가 {added.length}곡 · 삭제 {removed.length}곡</small>
      <WindowRows rows={changes}>{t=><label key={t.id}><input type="checkbox" checked={chosen.includes(t.id)} onChange={()=>check(toggle(chosen,t.id))}/>{added.includes(t)?"추가":"삭제"} · {t.title} · {t.artist}</label>}</WindowRows>
      <button disabled={!chosen.length} onClick={restore}>선택 변경 복원</button></>}
  </details>
}
