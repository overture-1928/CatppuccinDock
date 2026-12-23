import {Merge} from "../queue/PlaylistReview";
import {WindowRows} from "../../dock/companion/WindowRows";
import {useState,useRef} from "react";
import {Sheet} from "../../dock/companion/Sheet";
import {useCenter} from "../../dock/center/useHub";
import {ask} from "../../../shared/core/confirm";

export function EditList({item,session=false,shelf,start,mix,repeat}){
  const [open,toggle]=useState(false);
  return <><button onClick={()=>toggle(true)}>{session?"미리보기·편집":"목록 편집"}</button>
    {open&&<TrackEditor {...{item,session,shelf,start,mix,repeat}} close={()=>toggle(false)}/>}</>
}

function TrackEditor({item,session,shelf,start,mix,repeat,close}){
  const h=useCenter(),drag=useRef("");
  const [base]=useState(shelf.data),[draft,set]=useState(item);
  const [picked,select]=useState([]),[target,choose]=useState(""),[message,fail]=useState("");
  const field=session?"sessions":"lists",rows=draft.tracks;
  const targets=base.lists.filter(p=>session||item.id!==p.id);
  function patch(change){set({...draft,...change})}
  function move(from,to){
    if(to<0||to>=rows.length||from<0)return;
    const tracks=[...rows];tracks.splice(to,0,...tracks.splice(from,1));patch({tracks});
  }
  function submit(withMove){
    const next={...draft,name:draft.name.trim(),tracks:rows.filter(t=>!withMove||!picked.includes(t.id))};
    if(session&&!next.tracks.some(t=>t.id===next.current)){next.current="";next.offset=0}
    if(session&&!next.tracks.length)return fail("대기열에는 한 곡 이상 남겨 주세요.");
    const changes={[field]:base[field].map(p=>p.id===item.id?next:p)};
    if(withMove){
      const dest=targets.find(p=>p.id===target);
      if(!dest)return;
      const ids=new Set(dest.tracks.map(t=>t.id));
      const tracks=dest.tracks.concat(rows.filter(t=>picked.includes(t.id)&&!ids.has(t.id)));
      if(tracks.length>200)return fail("이동할 목록이 200곡을 넘습니다.");
      changes.lists=(changes.lists||base.lists).map(p=>p.id===target?{...p,tracks}:p);
    }
    shelf.save(changes,"목록을 저장했습니다.",close,base).then(ok=>{if(!ok)fail("저장하지 못했습니다. 다른 창에서 변경되었는지 확인하세요.")});
  }
  function play(){
    const current=session&&rows.find(s=>s.id===draft.current);
    if(session){mix(draft.shuffle);repeat(draft.loop)}
    start(current||rows[0],rows,current?draft.offset:0,false,session?"session":"pick",session?null:draft);close();
  }
  async function dismiss(event){
    event?.preventDefault();
    if(JSON.stringify(draft)===JSON.stringify(item)||await ask("저장하지 않은 목록 변경을 버릴까요?"))close();
  }
  return <Sheet title={session?"저장된 대기열":"플레이리스트 편집"} close={dismiss}>
    <input aria-label="음악 목록 이름" value={draft.name} maxLength={48} onChange={e=>patch({name:e.target.value})}/>
    <div className="ds-line">{["shuffle","loop",...session?[]:["radio"]].map(k=><label key={k}>
      {{shuffle:"셔플",loop:"반복",radio:"자동 추천"}[k]}
      <select value={draft[k]==null?"":+draft[k]} onChange={e=>patch({[k]:e.target.value===""?null:k==="loop"?+e.target.value:!!+e.target.value})}>
        {!session&&<option value="">공통 설정</option>}<option value="0">끄기</option><option value="1">{k==="loop"?"전체":"켜기"}</option>{k==="loop"&&<option value="2">한 곡</option>}
      </select>
    </label>)}</div>
    <div className="ds-line"><button onClick={()=>select(picked.length===rows.length?[]:rows.map(t=>t.id))}>{picked.length===rows.length?"전체 해제":"전체 선택"}</button>
      <span>{picked.length} / {rows.length}곡</span><button disabled={!picked.length} onClick={async()=>{if(await ask(picked.length+"곡을 편집 목록에서 뺄까요?")){patch({tracks:rows.filter(t=>!picked.includes(t.id))});select([])}}}>선택 제외</button></div>
    {!session&&<Merge lists={targets} tracks={rows} append={tracks=>patch({tracks})}/>}
    <WindowRows rows={rows}>{(t,i)=><div key={t.id} className="ds-line" draggable data-selected={picked.includes(t.id)}
      onDragStart={()=>{drag.current=t.id}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();move(rows.findIndex(r=>r.id===drag.current),i)}} onDragEnd={()=>{drag.current=""}}>
      <input type="checkbox" aria-label={t.title+" 선택"} checked={picked.includes(t.id)} onChange={e=>select(e.target.checked?[...picked,t.id]:picked.filter(id=>id!==t.id))}/>
      <span>{i+1}. {t.title}<small>{t.artist}{t.id===draft.current&&" · "+draft.offset+"초부터"}</small></span>
      <button aria-label={t.title+" 위로"} disabled={!i} onClick={()=>move(i,i-1)}>↑</button>
      <button aria-label={t.title+" 아래로"} disabled={i===rows.length-1} onClick={()=>move(i,i+1)}>↓</button>
    </div>}</WindowRows>
    {!!targets.length&&<div className="ds-line"><select aria-label="곡 이동 대상" value={target} onChange={e=>choose(e.target.value)}><option value="">이동할 목록 선택</option>
      {targets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><button disabled={!picked.length||!target||h.busy||!draft.name.trim()} onClick={()=>submit(true)}>선택 이동 후 저장</button></div>}
    {message&&<small role="alert">{message}</small>}
    <div className="at-actions"><button onClick={dismiss}>취소</button>
      <button disabled={!rows.length} onClick={play}>이 순서로 재생</button>
      <button className="cp-primary" disabled={h.busy||!draft.name.trim()||session&&!rows.length} onClick={()=>submit(false)}>목록 저장</button>
    </div>
  </Sheet>
}
