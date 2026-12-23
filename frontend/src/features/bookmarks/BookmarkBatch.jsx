import { useState } from "react";
import { ArrowRight, ChevronDown, Check, Search, Undo2, X } from "lucide-react";
import { useCenter } from "../dock/center/useHub";
import { Sheet } from "../dock/panels/Shared";
import { itemCount, tr } from "../../shared/lib/locale";
import { api } from "../../shared/lib/api";
import { ask } from "../../shared/core/confirm";
import { selectionLimit } from "./collections";
import { BatchTags, TagDiff } from "./BatchTags";
import { movePreview, planTags, planRename } from "./selectionPlan";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import "./bookmark-batch.css";

export default function BookmarkBatch({kind,links}) {
  const h=useCenter(), tray=h.desk.tray;
  const [value,set]=useState("");
  const [query,search]=useState("");
  const [busy,wait]=useState(false);
  const [error,warn]=useState("");
  const [mode,switchMode]=useState("add");
  const [target,rename]=useState("");
  const [keep,stay]=useState(false);
  const [filtered,filter]=useState(false);
  const remove=mode==="remove", editing=mode==="rename";
  const [limit,more]=useState(12);
  const [saved,commit]=useState(false);
  const move=kind==="move";
  const [skipRepeats,skip]=useState(false);
  const [previous,remember]=useState(null);
  const byId=new Map(links.map(row=>[row.id,row]));
  const rows=tray.links.map(id=>byId.get(id)).filter(Boolean);
  const missing=tray.links.length-rows.length;
  const categories=h.raw.tabs.flatMap(tab=>tab.categories.map(c=>({id:c.id,name:tab.name+" / "+c.name,links:c.links})));
  const matches=textMatcher(query);
  const shown=categories.filter(c=>matches(c.name));
  const destination=categories.find(c=>c.id===value);
  const preview=move && destination ? movePreview(rows,destination,skipRepeats) : null;
  const payload=preview?.payload;
  const tags=h.extra.tags || {};
  const plan=move ? null : editing ? planRename(rows,tags,value,target) : planTags(rows,tags,value,remove);
  const changed=move ? new Set(destination ? payload.ids : []) : plan.changed;
  const ready=move ? !!destination : plan.requested.length>0 && (!editing || !!plan.destination);
  const selectable=ready && changed.size>0 && changed.size<rows.length;
  const displayed=selectable && filtered ? rows.filter(row=>changed.has(row.id)) : rows;
  const overflow=move ? changed.size>selectionLimit : plan.invalid || plan.multiple || plan.overflow.size>0 || plan.tooMany;
  const disabled=busy || !ready || !changed.size || !!missing || overflow;
  const action=move ? tr("이동") : editing ? tr("태그 변경") : remove ? tr("태그 해제") : tr("태그 추가");
  function finish() {
    if(keep)tray.close();
    else tray.select([]);
  }
  async function refresh() {
    try {
      await h.reloadPortal();
      finish();
    } catch {
      warn(tr("이동했습니다. 변경된 목록을 다시 불러오세요."));
    }
  }
  async function confirm() {
    if(disabled || saved) return;
    if(remove && !await ask(tr("아래 태그를 선택한 북마크에서 해제할까요?")+"\n"+plan.requested.join(" · ")))return;
    if(editing && !await ask(tr("선택한 북마크에서 태그 이름을 바꿀까요?")+"\n"+plan.requested.join(" · ")+"  →  "+plan.destination))return;
    wait(true);
    warn("");
    try {
      if(move) {
        const result=await api("bookmark-tools/bulk",{method:"POST",body:JSON.stringify(payload)});
        h.rememberMove(result.undo_id);
        commit(true);
        await refresh();
      } else {
        if(!await h.saveExtra({tags:plan.tags}))throw Error(tr("태그를 저장하지 못했습니다. 최신 내용을 확인하세요."));
        h.rememberTags(plan.changes);
        finish();
      }
    } catch(e) { warn(e.message); }
    finally { wait(false); }
  }
  function change(next) {
    set(next);warn("");filter(false);more(12);
    if(move)skip(false);
  }
  function choose(id) {
    change(id);
    if(id)search("");
  }
  function exclude(row) {
    if(rows.length===1)return tray.select([]);
    remember(tray.links);
    tray.toggle("links",row.id);
    warn("");
  }
  return <Sheet title={move ? tr("북마크 이동") : tr("태그로 묶기")} close={tray.close} blocked={busy}>
    <fieldset className="batch-options" disabled={busy||saved}>
      {move ? <>
        {categories.length>6 && <label className="batch-search"><Search size={15}/><input type="search" value={query}
          aria-label={tr("이동 위치 검색")} placeholder={tr("탭 또는 카테고리 검색")}
          onChange={event=>{search(event.target.value);change("");}}
          onKeyDown={event=>{
            if(event.key!=="Enter"||event.nativeEvent.isComposing||event.keyCode===229)return;
            event.preventDefault();
            if(shown.length===1)choose(shown[0].id);
          }}/></label>}
        <label>{tr("이동할 카테고리")}
          <select value={value} onChange={event=>choose(event.target.value)}>
            <option value="">{shown.length ? tr("위치 선택") : tr("검색 결과가 없습니다.")}</option>
            {shown.map(c=><option key={c.id} value={c.id}>{c.name} · {itemCount(c.links.length)}</option>)}
          </select>
        </label>
        {query.trim() && shown.length>0 && shown.length<=3 && <div className="batch-places">
          {shown.map(place=><button key={place.id} type="button" onClick={()=>choose(place.id)}>
            <span>{place.name}</span><small>{itemCount(place.links.length)}</small><ArrowRight size={14}/>
          </button>)}
        </div>}
        {preview && <div className="batch-target">
          <div><span>{tr("이동 후 북마크")}</span><strong>{destination.links.length} → {itemCount(preview.after)}</strong></div>
          {!!preview.duplicates.size && <label>
            <input type="checkbox" checked={skipRepeats} onChange={e=>{skip(e.target.checked);filter(false);}}/>
            {tr("중복 주소는 원래 위치에 두기")} · {preview.duplicates.size}
          </label>}
        </div>}
      </> : <BatchTags {...{rows,tags,plan,mode,value,change,target}} switchMode={key=>{
        switchMode(key);warn("");
      }} rename={next=>{rename(next);warn("");}}/>}
    </fieldset>
    <div className="batch-summary" role="status">
      <strong>{tr("선택")} {rows.length}{ready && " · "+tr("변경")+" "+changed.size}</strong>
      {selectable && <button type="button" aria-pressed={filtered} onClick={()=>filter(!filtered)}>{tr("변경만 보기")}</button>}
      {ready && changed.size<rows.length && <small>{tr("변경 없음")} {rows.length-changed.size}</small>}
    </div>
    {missing>0 && <div className="batch-summary"><small>{tr("목록에서 사라진 북마크")} {missing}</small>
      <button type="button" onClick={()=>{tray.select(rows.map(r=>r.id));if(rows.length)tray.open({kind});}}>{tr("남은 항목만 사용")}</button></div>}
    {overflow && <small role="alert">{move ? tr("이동은 한 번에 500개까지 가능합니다.") :
      plan.multiple ? tr("새 이름은 하나만 입력하세요.") : plan.tooMany ? tr("태그를 지정한 북마크는 최대 2,000개입니다.") : tr("북마크마다 태그는 20개, 태그 이름은 30자까지 가능합니다.")}</small>}
    {previous && !saved && <div className="batch-restore">
      <small>{tr("선택 해제")} · {previous.length-tray.links.length}</small>
      <button type="button" disabled={busy} onClick={()=>{
        tray.select(previous.filter(id=>byId.has(id)));tray.open({kind});remember(null);warn("");
      }}><Undo2 size={14}/>{tr("선택 복원")}</button>
    </div>}
    <div className="hz-scroll batch-list">
      {displayed.slice(0,limit).map(row=><div key={row.id} data-skip={ready && !changed.has(row.id)}>
        <span><strong>{row.name}</strong><small>{row.path}</small>
          {!move && <TagDiff previous={tags[row.id]||[]} next={plan.tags[row.id]||[]}/>}</span>
        {plan?.overflow.has(row.id) ? <small>{tr("한도 초과")}</small> :
          ready && (changed.has(row.id)?<Check size={15}/>:<small>{tr(preview?.duplicates.has(row.id)?"중복 주소":"변경 없음")}</small>)}
        <button type="button" disabled={busy||saved} aria-label={row.name+" "+tr("선택 해제")} onClick={()=>exclude(row)}><X size={14}/></button>
      </div>)}
      {displayed.length>limit && <button type="button" onClick={()=>more(limit+30)}><ChevronDown size={14}/>{tr("더보기")} · {displayed.length-limit}</button>}
    </div>
    <label className="batch-keep"><input type="checkbox" checked={keep} onChange={e=>stay(e.target.checked)}
      disabled={busy||saved}/>{tr("작업 후에도 선택 유지")}</label>
    {saved ? <button type="button" disabled={busy} onClick={async()=>{wait(true);await refresh();wait(false);}}>{tr("목록 다시 불러오기")}</button> :
      <button type="button" className="hz-accent" disabled={disabled} onClick={confirm}>{itemCount(changed.size)} {action}</button>}
    {!move && <button type="button" disabled={!rows.length||busy||!!missing} onClick={()=>{
      tray.add(rows.map(row=>({title:row.name,url:row.url})));
      tray.select([]);
      tray.open({kind:"basket"});
    }}>{tr("보관함으로 보내기")}</button>}
    {error && <output role="alert">{error}</output>}
  </Sheet>;
}
