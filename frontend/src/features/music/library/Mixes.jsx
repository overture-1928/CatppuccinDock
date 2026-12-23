import {ask} from "../../../shared/core/confirm";
import {useEffect,useState} from "react";
import {stored,remember} from "../../../shared/core/storage";
import {uid} from "../../apps/kit";
import {useCenter} from "../../dock/center/useHub";
import {Selection} from "./Listening";
import {sourceKey} from "../../workspace/media/playlist";
import {similarTracks,smartTracks} from "./mixes";

export function useAdded(owner,tracks,ready){
  const key="dock:music:added:"+owner;
  const [added,update]=useState(()=>{
    try{return JSON.parse(stored(key))||{}}catch{return {}}
  });
  useEffect(()=>{
    if(!ready)return;
    const ids=tracks.filter(t=>!t.file).map(t=>t.id);
    if(ids.length===Object.keys(added).length&&ids.every(id=>added[id]))return;
    const now=Date.now();
    const next=Object.fromEntries(ids.map(id=>[id,added[id]||now]));
    update(next);remember(key,JSON.stringify(next));
  },[added,tracks,key,ready]);
  return added;
}
const empty={name:"",liked:false,plays:0,days:0,artist:"",order:"recent"};
export function Mixes({shelf,personal,liked,added,stats,start,library,queue,change,catalog,recent,anchor,playlist}){
  const h=useCenter(), [draft,set]=useState(empty),[skip,mark]=useState([]);
  const [notice,tell]=useState("");
  const [target,pick]=useState("");
  const [prefs,edit]=useState(null);
  if(!shelf.data)return null;
  const {smart=[],rules={hours:0,gap:0,blocked:{}}}=shelf.data;
  const current=prefs||rules;
  const blocked=Object.entries(rules.blocked||{}).filter(([,at])=>at>Date.now());
  const matches=r=>smartTracks(personal,r,liked,stats,added);
  const selections=matches(draft);
  const patch=p=>set({...draft,...p});
  async function save(){
    const next={...draft,id:draft.id||uid(),name:draft.name.trim()};
    if(!next.name)return;
    if(await shelf.save({smart:[...smart.filter(r=>r.id!==next.id),next]},"스마트 목록을 저장했습니다."))set(empty);
  }
  const broken=personal.filter(t=>library.issues[sourceKey(t)]?.count);
  const groups=similarTracks(personal);
  const list=shelf.data.lists.find(v=>v.id===target);
  const source=list?list.tracks:queue;
  const available=new Set(source.map(t=>t.id));
  const selected=skip.filter(id=>available.has(id));
  async function clean(){
    const tracks=source.filter(t=>!selected.includes(t.id));
    if(target){
      if(!list||!await ask("‘"+list.name+"’에서 선택한 "+selected.length+"곡을 제거할까요?"))return;
      const updated={...list,tracks,imported:list.imported?.filter(id=>!selected.includes(id))};
      if(!await shelf.save({lists:shelf.data.lists.map(v=>v.id===target?updated:v)},"목록을 정리했습니다."))return;
      tell(list.name+"에서 "+selected.length+"곡을 제거했습니다.");
    }else{
      change(tracks);
      tell("재생목록에서 되돌릴 수 있습니다.");
    }
    mark([]);
  }
  function member(t){
    return <label key={t.id}><input type="checkbox" disabled={!available.has(t.id)} checked={selected.includes(t.id)}
      onChange={e=>mark(e.target.checked?[...skip,t.id]:skip.filter(id=>id!==t.id))}/>{t.title} · {t.artist}
      <button onClick={()=>start(t,personal.slice(0,200))}>듣기</button></label>;
  }
  return <div className="cx-mixes">
    <details><summary>스마트 재생목록 · {smart.length}</summary>
      {smart.map(r=><div className="cx-mix-row" key={r.id}>
        <button disabled={!matches(r).length} onClick={()=>{const list=matches(r);start(list[0],list)}}>▶ {r.name} · {matches(r).length}곡</button>
        <button onClick={()=>set(r)}>편집</button>
        <button onClick={async()=>{if(await ask(r.name+" 목록을 삭제할까요?"))shelf.save({smart:smart.filter(v=>v.id!==r.id)},"삭제했습니다.")}}>삭제</button>
      </div>)}
      <div className="cx-mix-form">
        <input placeholder="스마트 목록 이름" maxLength={60} value={draft.name} onChange={e=>patch({name:e.target.value})}/>
        <select aria-label="조건 결합" value={draft.match||"all"} onChange={e=>patch({match:e.target.value})}><option value="all">모두 일치 (AND)</option><option value="any">하나 이상 (OR)</option></select>
        <input placeholder="제외할 제목·가수·앨범 (쉼표로 구분)" maxLength={150} value={draft.exclude||""} onChange={e=>patch({exclude:e.target.value})}/>
        <input placeholder="아티스트 포함" maxLength={150} value={draft.artist} onChange={e=>patch({artist:e.target.value})}/>
        <label><input type="checkbox" checked={draft.liked} onChange={e=>patch({liked:e.target.checked})}/>좋아요만</label>
        <label>최소 재생 횟수<input type="number" min="0" max="1000000" value={draft.plays} onChange={e=>patch({plays:Math.max(0,Math.floor(+e.target.value))})}/></label>
        <label>최근 추가 일수<input type="number" min="0" max="3650" value={draft.days} onChange={e=>patch({days:Math.max(0,Math.floor(+e.target.value))})}/></label>
        <select aria-label="스마트 목록 정렬" value={draft.order} onChange={e=>patch({order:e.target.value})}>
          <option value="recent">최근 추가순</option><option value="popular">재생 횟수순</option><option value="title">제목순</option>
        </select>
      </div>
      <small>0은 제한 없음 · 이 기기에서 보관함에 처음 확인된 시각과 재생 기록을 사용합니다. 최대 200곡</small>
      <p>{selections.slice(0,3).map(t=>t.title).join(" · ")||"조건에 맞는 곡이 없습니다."}</p>
      <button disabled={h.busy||!draft.name.trim()} onClick={save}>{selections.length}곡 · 스마트 목록 저장</button>
      {draft.id&&<button onClick={()=>set(empty)}>취소</button>}
    </details>
    <details><summary>자동 선곡 규칙 · 제외 {blocked.length}곡</summary>
      <div className="cx-mix-form">
        <label>최근 재생 제외<select value={current.hours} onChange={e=>edit({...current,hours:+e.target.value})}>
          {[0,1,6,24,72,168,720].map(n=><option key={n} value={n}>{n?n+"시간":"제한 없음"}</option>)}
        </select></label>
        <label>같은 가수 간격<select value={current.gap} onChange={e=>edit({...current,gap:+e.target.value})}>
          {[0,1,2,3,5,10].map(n=><option key={n} value={n}>{n?n+"곡":"제한 없음"}</option>)}
        </select></label>
        <button onClick={async()=>{if(await shelf.save({rules:{...rules,gap:current.gap,hours:current.hours}},"자동 선곡 설정을 저장했습니다."))edit(null)}}>규칙 저장</button>
      </div>
      <small>다음 곡과 자동 재생에 적용됩니다. 곡을 직접 선택하거나 한 곡 반복 시에는 제외 규칙이 적용되지 않습니다.</small>
      <Selection rows={playlist} rules={{...rules,gap:current.gap,hours:current.hours}} {...{recent,stats,anchor}}/>
      {blocked.map(([id,at])=><div className="cx-mix-row" key={id}><span>{catalog.find(t=>t.id===id)?.title||id} · {new Date(at).toLocaleDateString("ko-KR")}까지</span>
        <button onClick={()=>shelf.save({rules:{...rules,blocked:Object.fromEntries(blocked.filter(([k])=>k!==id))}},"제외를 해제했습니다.")}>해제</button></div>)}
    </details>
    <details><summary>보관함 정리 · 유사 곡 {groups.length}묶음 · 재생 오류 {broken.length}곡</summary>
      <small>제목과 아티스트를 비교한 후보입니다. 선택한 목록에 있는 곡만 체크할 수 있습니다. 원본 파일과 외부 음악 서비스는 그대로 유지됩니다.</small>
      <select aria-label="정리할 목록" value={target} onChange={e=>{pick(e.target.value);mark([]);tell("")}}>
        <option value="">현재 대기열</option>
        {shelf.data.lists.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {!groups.length&&!broken.length&&<p>중복 후보나 재생 오류가 없습니다.</p>}
      {groups.map(({tracks,exact})=><div key={tracks[0].id}><b>{exact?"중복 후보":"다른 버전 후보"}</b>{tracks.map(member)}</div>)}
      {broken.map(t=><div key={t.id}>{member(t)}<small>{library.issues[sourceKey(t)].error}</small>
        <button onClick={()=>library.clear(t)}>오류 기록 지우기</button></div>)}
      <button disabled={!selected.length||h.busy||!!target&&!list} onClick={clean}>{target?"저장한 목록":"대기열"}에서 선택 제거 · {selected.length}곡</button>
      {notice&&<small role="status">{notice}</small>}
    </details>
  </div>;
}
