import {arrangeTiles,conflicts,editGrid,initialGrid,recoverGrid} from "./gridEditor";
import {Undo2,Redo2,LayoutGrid} from "lucide-react";
import {useRef,useState,useReducer,useEffect} from "react";
import {stored,remember} from "../../../shared/core/storage";
import {useCenter} from "../../dock/center/useHub";
import {useCompanion} from "../../dock/companion/context";
import {arrangement} from "../../dock/companion/changes";
import {LayoutDiff} from "./Widgets";
import {localList,slide} from "./canvas";
import {SummaryCard} from "../../dock/companion/Rail";

export function CopyApp({row,done}){
  const h=useCenter(),board=h.board.bookmarks,layout=board.query.data;
  const [mode,select]=useState("status"),[title,name]=useState((row.name+" 2").slice(0,80));
  return <div className="ds-line"><input aria-label="앱 위젯 이름" value={title} maxLength={80} onChange={e=>name(e.target.value)}/>
    <select aria-label="주요 정보" value={mode} onChange={e=>select(e.target.value)}>
      <option value="status">현재 상태</option><option value="count">저장 건수</option><option value="updated">최근 변경</option></select>
    <button disabled={!layout||!title.trim()||board.update.isPending} onClick={()=>board.update.mutate({revision:layout.revision,
      tiles:[...layout.tiles,{i:"new-widget",x:0,y:Math.max(0,...layout.tiles.map(t=>t.y+t.h)),w:6,h:3,side:false}],
      create:{widget_type:"personal.app",title:title.trim(),enabled:true,config:{target_app:row.tool.id,display_mode:mode,summary_fields:[mode]},layout:{x:0,y:0,w:6,h:3}}},{onSuccess:done})}>별도 위젯 추가</button>
  </div>
}

export default function Canvas({rows,layout}){
  const h=useCenter(),c=useCompanion(),board=h.board.bookmarks;
  const key="dock:canvas:"+h.owner+":"+h.device;
  const draftKey="dock:grid-draft:"+h.owner+":"+h.device;
  const [recovered]=useState(()=>{
    try{return recoverGrid(sessionStorage.getItem(draftKey),layout,new Set(rows.map(r=>r.id)))}catch{return null}
  });
  const [state,dispatch]=useReducer(editGrid,layout.tiles,tiles=>
    recovered?editGrid(initialGrid(tiles),{type:"set",tiles:recovered}):initialGrid(tiles));
  const [preview,showMove]=useState(null);
  const draft=preview?.tiles||state.present;
  const [history,record]=useState(()=>localList(key,stored)),[id,pick]=useState(draft[0]?.i||"");
  const [snapshot,choose]=useState(""),[selected,set]=useState([]),[msg,report]=useState(recovered?"이 탭에서 작업하던 배치를 복구했습니다.":"");
  const drag=useRef(null),current=draft.find(t=>t.i===id),target=rows.find(r=>r.id===id);
  const count=preview?.count||Math.max(8,...draft.map(t=>t.y+t.h+3));
  const tab=h.page.tabs?.find(t=>t.id===h.activeTab)||h.page.tabs?.[0];
  const byId=new Map(rows.map(r=>[r.id,r]));
  const original=useRef(layout);
  const changed=original.current.revision!==layout.revision||original.current.base_revision!==layout.base_revision;
  const dirty=JSON.stringify(state.present)!==JSON.stringify(layout.tiles);
  const [storageIssue,warn]=useState(false);
  useEffect(()=>{
    if(changed)return;
    try{
      if(dirty)sessionStorage.setItem(draftKey,JSON.stringify({revision:layout.revision,base:layout.base_revision,tiles:state.present}));
      else sessionStorage.removeItem(draftKey);
      warn(false);
    }catch{warn(true)}
  },[draftKey,dirty,state.present,layout.revision,layout.base_revision,changed]);
  function reset(){original.current=layout;dispatch({type:"reset",tiles:layout.tiles});report("");choose("");set([])}
  const bad=conflicts(draft);
  const collision=bad.size>0;
  const change=action=>{if(!board.update.isPending&&!drag.current){dispatch(action);report("")}};
  const edit=tiles=>change({type:"set",tiles});
  const patch=(id,patch)=>change({type:"move",id,patch});
  function shortcut(e){
    if(!(e.ctrlKey||e.metaKey)||e.altKey||e.target.matches("input,textarea,select"))return;
    const key=e.key.toLowerCase();
    if(key!=="z"&&key!=="y")return;
    e.preventDefault();e.stopPropagation();
    change({type:key==="y"||e.shiftKey?"redo":"undo"});
  }
  function stopDrag(e,commit=false){
    const d=drag.current;
    if(!d||d.pointer!==e.pointerId)return;
    drag.current=null;showMove(null);
    if(commit&&d.next)edit(d.next);
  }
  const saved=history.find(s=>s.at===+snapshot)?.tiles;
  function save(){
    const list=[{at:Date.now(),tiles:layout.tiles},...history].slice(0,12);
    board.update.mutate({revision:layout.revision,tiles:draft},{onSuccess:result=>{
      original.current=result;dispatch({type:"reset",tiles:result.tiles});
      remember(key,JSON.stringify(list));record(list);choose("");set([]);
      report(stored(key)===JSON.stringify(list)?"저장했습니다. 이전 배치는 이 기기에 보관합니다.":"배치를 저장했지만 기기 보관 공간이 부족합니다.")
    }});
  }
  return <div className="ds-stack ca-editor" onKeyDown={shortcut}>
    <div className="ds-line ca-toolbar">
      <button aria-label="실행 취소" title="실행 취소 (Ctrl + Z)" disabled={!state.past.length||board.update.isPending} onClick={()=>change({type:"undo"})}><Undo2 size={15}/></button>
      <button aria-label="다시 실행" title="다시 실행 (Ctrl + Shift + Z)" disabled={!state.future.length||board.update.isPending} onClick={()=>change({type:"redo"})}><Redo2 size={15}/></button>
      <button onClick={()=>edit(arrangeTiles(draft,true))} disabled={!draft.some(t=>!t.layer&&!t.locked)||board.update.isPending}><LayoutGrid size={14}/> 빈칸 정리</button>
      <small>{dirty?(storageIssue?"이 탭에 임시 저장할 수 없습니다":"이 탭에 임시 저장됨"):"현재 배치"}</small>
    </div>
    <small>드래그 또는 방향키로 이동 · Shift + 방향키로 크기 조절</small>
    {collision&&<div className="ds-line ca-conflict" role="alert">
      <span>겹침 {bad.size}개 · {[...bad].map(i=>byId.get(i)?.name||i).join(", ")}</span>
      {draft.some(t=>bad.has(t.i)&&!t.locked)?<button onClick={()=>edit(arrangeTiles(draft,false,id))}>겹침 풀기</button>:<small>잠긴 카드의 잠금을 먼저 해제하세요.</small>}
    </div>}
    <div className="ca-shell">
      <aside><span>{tab?.name}</span></aside>
      <section><div className="ca-links"><b>{tab?.name}</b><span>{draft.length}개 위젯</span></div>
      <div className="ca-grid" style={{height:Math.min(720,count*23),backgroundSize:"calc(100% / 12) "+100/count+"%"}}>
        {draft.map(t=><button key={t.i} aria-label={byId.get(t.i)?.name||t.i} aria-pressed={id===t.i} data-conflict={bad.has(t.i)} data-fixed={!!t.locked} style={{left:t.x*100/12+"%",width:t.w*100/12+"%",top:t.y*100/count+"%",height:t.h*100/count+"%"}}
          onClick={()=>pick(t.i)}
          onKeyDown={e=>{const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,1],ArrowUp:[0,-1]}[e.key];if(d){e.preventDefault();patch(t.i,e.shiftKey?{w:t.w+d[0],h:t.h+d[1]}:{x:t.x+d[0],y:t.y+d[1]})}}}
          onPointerDown={e=>{if(e.button!==0||drag.current||board.update.isPending)return;pick(t.i);if(t.locked)return;e.currentTarget.setPointerCapture(e.pointerId);
            drag.current={t,pointer:e.pointerId,rows:state.present,x:e.clientX,y:e.clientY,rect:e.currentTarget.parentElement.getBoundingClientRect(),count}}}
          onPointerMove={e=>{const d=drag.current;if(!d||!e.currentTarget.hasPointerCapture(e.pointerId))return;
            d.next=slide(d.rows,t.i,{x:d.t.x+Math.round((e.clientX-d.x)*12/d.rect.width),
              y:Math.min(d.count-d.t.h,d.t.y+Math.round((e.clientY-d.y)*d.count/d.rect.height))});
            showMove({tiles:d.next,count:d.count})}}
          onPointerUp={e=>stopDrag(e,true)} onPointerCancel={e=>stopDrag(e)}
          onLostPointerCapture={e=>stopDrag(e)}><b>{byId.get(t.i)?.name||t.i}</b><small>{t.locked?"잠금":t.w+" × "+t.h}</small></button>)}
      </div><div className="ca-bookmarks">{tab?.categories.slice(0,3).map(g=><div key={g.id}><b>{g.name}</b>{g.links.slice(0,3).map(l=><small key={l.id}>{l.name}</small>)}</div>)}</div></section>
    </div>
    <div className="ds-line"><select aria-label="배치 대상" value={id} onChange={e=>pick(e.target.value)}><option value="">위젯 선택</option>{rows.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>
      {current?<> {["w","h"].map((k,i)=><label key={k}>{i?"높이":"폭"}<input type="number" min={3} max={i?16:12} value={current[k]} disabled={current.locked} onChange={e=>patch(id,{[k]:+e.target.value})}/></label>)}
      <button disabled={current.locked} onClick={()=>edit(draft.filter(t=>t.i!==id))}>배치 해제</button></>:<button disabled={!target} onClick={()=>edit([...draft,{i:id,x:0,y:Math.max(0,...draft.map(t=>t.y+t.h)),w:6,h:id==="music"?5:3,side:false}])}>추가</button>}
    </div>
    {target&&<div className="ca-live"><b>{target.name}</b><SummaryCard row={target} rule={c.tile(id)}/></div>}
    <select aria-label="과거 배치" value={snapshot} onChange={e=>{choose(e.target.value);set([])}}><option value="">이 기기에서 변경 전 배치 비교</option>{history.map(s=><option value={s.at} key={s.at}>{new Date(s.at).toLocaleString()}</option>)}</select>
    {saved&&<><LayoutDiff before={draft} after={saved}/><div className="ds-line">{saved.map(s=><label key={s.i}><input type="checkbox" disabled={!rows.some(r=>r.id===s.i)||draft.some(t=>t.i===s.i&&t.locked)} checked={selected.includes(s.i)} onChange={e=>set(e.target.checked?[...selected,s.i]:selected.filter(i=>i!==s.i))}/>{rows.find(r=>r.id===s.i)?.name||s.i}</label>)}
    <button disabled={!selected.length} onClick={()=>{edit(arrangement(draft,saved,selected));choose("")}}>선택 위치 복원</button></div></>}
    {changed&&<small role="alert">다른 곳에서 배치가 변경되었습니다. 최신 배치를 불러온 뒤 다시 편집하세요.</small>}
    <div className="ds-line ca-apply"><button disabled={board.update.isPending} onClick={reset}>{changed?"최신 배치 불러오기":"변경 취소"}</button><button className="cp-primary" onClick={save} disabled={changed||collision||board.update.isPending||!!c.mode||!dirty||!!preview}>배치 적용</button>{c.mode&&<small>자동 화면을 해제하면 적용할 수 있습니다.</small>}<small role="status">{msg}</small></div>
  </div>
}
