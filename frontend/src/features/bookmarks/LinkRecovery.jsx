import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookMarked, Check, FolderOpen, History, RefreshCw, Search, Star, X } from "lucide-react";
import { Dialog } from "../../shared/core/forms";
import { api } from "../../shared/lib/api.js";
import { region, tr } from "../../shared/lib/locale.js";
import { recoveryLimit, recoveryMatches, recoveryRows, recoverySelection } from "./linkRecovery.js";
import { selectRange } from "../search/searchSelection.js";
import { updateSelection } from "./collections.js";
import "./linkRecovery.css";

const modes = { deleted:"삭제한 링크", moved:"이동 기록", read:"읽음 처리" };
const blocks = { exists:"이미 복원됨", changed:"이동 후 변경됨", parent:"이전 카테고리 없음", saved:"이미 담김" };
const prompts = {
  deleted:"선택한 링크만 복원합니다. 삭제했던 탭과 카테고리는 휴지통에 남습니다.",
  moved:"선택한 링크를 이동 전 카테고리와 순서로 되돌립니다.",
  read:"선택한 링크를 처음 저장한 순서로 나중에 보기에 다시 담습니다.",
};
const labels = {deleted:"개 복원", moved:"개 이동 취소", read:"개 다시 담기"};
const empty = {rows:[], targets:[]};

export default function LinkRecovery({ initialEntry = "", onClose, onRestored }) {
  const dialog = useRef(null), search = useRef(null), list = useRef(null);
  const [data, setData] = useState(empty);
  const [loading, load] = useState(true);
  const [attempt, retry] = useState(0);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [mode, switchMode] = useState("deleted");
  const [entry, scope] = useState(initialEntry);
  const [query, type] = useState("");
  const [filter, narrow] = useState("");
  const [target, choose] = useState("");
  const [review, preview] = useState(false);
  const [selections, set] = useState({});
  const [limit, more] = useState(50);
  const [notice, note] = useState("");
  const anchor = useRef("");
  const rows = useMemo(()=>recoveryRows(data.rows),[data]);
  const now = Date.now()/1000;
  const selected = recoverySelection(rows,selections[mode] || []);
  const keys = selected.map(r=>r.id);
  const chosen = new Set(keys);
  const matches = recoveryMatches(rows,{query,filter,entry,mode},now);
  const eligible = matches.filter(row=>!row.blocked);
  const inside = eligible.filter(r=>chosen.has(r.id)).length;
  const outside = selected.length-inside;
  const all = inside>0 && (inside===eligible.length || keys.length===recoveryLimit);
  const visible = review ? selected : matches;
  const missing = mode==="deleted" && selected.some(r=>!r.original);
  const destination = data.targets.find(t=>t.id===target);
  const date = useMemo(()=>new Intl.DateTimeFormat(region(),{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}),[]);

  useLayoutEffect(()=>{dialog.current.showModal();},[]);
  useEffect(()=>{
    const controller = new AbortController();
    load(true);
    fail("");
    api("trash/links",{signal:controller.signal}).then(result=>{
      if (controller.signal.aborted) return;
      setData(result);
      const first = result.rows.find(row=>row.entry===initialEntry) ?? result.rows[0];
      if (!attempt && first) switchMode(first.mode);
      if (!attempt && initialEntry && !result.rows.some(row=>row.entry===initialEntry)) {
        scope("");
        note(tr("이 기록에서 복구할 링크가 없어 전체 기록을 표시합니다."));
      }
    }).catch(e=>{if (!controller.signal.aborted) fail(e.message);})
      .finally(()=>{if (!controller.signal.aborted) load(false);});
    return ()=>controller.abort();
  },[attempt,initialEntry]);
  useLayoutEffect(()=>{
    if (loading) return;
    if (!review && matchMedia("(pointer: fine)").matches) search.current?.focus();
    if (review) dialog.current.querySelector("select, .recovery-back")?.focus();
  },[review,loading,mode]);
  useLayoutEffect(()=>{
    list.current?.scrollTo(0,0);
    more(50);
    anchor.current="";
  },[query,mode,filter,entry,review,attempt]);

  function update(result) {
    const next = recoverySelection(rows,result.ids);
    set({...selections,[mode]:next.map(r=>r.id)});
    note(result.skipped ? tr("한 번에 100개까지 선택할 수 있습니다.") : "");
    if (!next.length) preview(false);
  }
  function refresh() {
    preview(false);
    scope("");
    choose("");
    note("");
    retry(n=>n+1);
  }
  function reset() {
    type("");
    narrow("");
    scope("");
    note("");
    search.current?.focus();
  }
  async function restore() {
    if (busy || error || !review || !selected.length || (missing && !destination)) return;
    const picks = selected.map(r=>({entry:r.entry,id:r.bookmark}));
    wait(true);
    try {
      const result = await api("trash/links/restore",{method:"POST",body:JSON.stringify({
        mode, picks, category_id:mode==="deleted" ? destination?.id : undefined,
      })});
      await onRestored({...result, mode, entries:[...new Set(picks.map(p=>p.entry))]});
    } catch (e) {
      fail(e.message);
      wait(false);
    }
  }
  return <Dialog ref={dialog} blocked={busy} onClose={onClose} aria-label={tr("북마크 복구")}
    className="editor-dialog link-recovery">
    <div className="card-heading">
      <h2><History size={20}/>{review ? tr("복구 전 확인") : tr("북마크 복구")}</h2>
      <div>
        {!review && <button type="button" className="icon-button" title={tr("기록 새로고침")}
          aria-label={tr("기록 새로고침")} onClick={refresh} disabled={loading}><RefreshCw size={15}/></button>}
        <button type="button" className="icon-button" aria-label={tr("북마크 복구 닫기")} disabled={busy}
          onClick={()=>dialog.current.close()}><X size={18}/></button>
      </div>
    </div>
    {error ? <p className="form-error" role="alert">{error}
      <button type="button" className="secondary-button" onClick={refresh}>{tr("다시 불러오기")}</button>
    </p> : loading ? <p className="recovery-empty" role="status">{tr("불러오는 중…")}</p> : <>
      {review ? <div className="recovery-target">
        <p>{tr(prompts[mode])}</p>
        {mode==="deleted" && <label><FolderOpen size={16}/>{tr("복원 위치")}
          <select aria-label={tr("복원 위치")} value={target} disabled={busy} onChange={e=>choose(e.target.value)}>
            <option value="">{tr("각 링크의 원래 위치")}</option>
            {data.targets.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>}
        {missing && !destination && <small role="status">{data.targets.length ?
          tr("삭제된 카테고리가 있습니다. 복원할 위치를 선택하세요.") :
          tr("카테고리를 먼저 만들거나 설정의 휴지통에서 상위 항목을 복원하세요.")}</small>}
      </div> : <>
        <div className="recovery-modes" role="group" aria-label={tr("복구할 작업")}>
          {Object.entries(modes).map(([id,label])=><button key={id} type="button" aria-pressed={mode===id}
            onClick={()=>{if (mode!==id) {switchMode(id);scope("");narrow("");note("");}}}>
            {tr(label)}<small>{rows.filter(r=>r.mode===id).length}</small></button>)}
        </div>
        <div className="recovery-fields">
          <label><Search size={15}/><input ref={search} type="search" maxLength={160} value={query}
            aria-label={tr("복구할 북마크 검색")} placeholder={tr("이름, 사이트, 탭, 카테고리")}
            onChange={e=>type(e.target.value)}
            onKeyDown={e=>{
              if(e.key==="ArrowDown" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                list.current?.querySelector("input:enabled")?.focus();
              }
            }}/></label>
          <select aria-label={tr("복구 조건")} value={filter} onChange={e=>narrow(e.target.value)}>
            <option value="">{tr("모든 항목")}</option>
            <option value="available">{tr("복구 가능")}</option>
            <option value="expiry">{tr("7일 내 만료")}</option>
            <option value="favorite">{tr("즐겨찾기")}</option>
            {mode==="deleted" && <option value="saved">{tr("나중에 보기")}</option>}
            {mode==="deleted" && <option value="orphan">{tr("원래 위치 없음")}</option>}
          </select>
        </div>
        <div className="recovery-meta">
          {entry ? <button type="button" onClick={()=>scope("")}>{tr("이 기록만")} <X size={13}/></button> :
            <span>{matches.length}{tr("개")}</span>}
          {!!outside && <span>{tr("검색 밖 선택")} {outside}</span>}
          {(query || filter) && <button type="button" onClick={reset}>{tr("필터 초기화")}</button>}
          <button type="button" disabled={!eligible.length} onClick={()=>{
            anchor.current="";
            update(updateSelection(keys,eligible.map(r=>r.id),!all,recoveryLimit));
          }}>{all ? tr("결과 선택 해제") : tr("결과 전체 선택")}</button>
        </div>
      </>}
      {notice && <small role="status">{notice}</small>}
      <div className="recovery-list" ref={list}>
        {visible.slice(0,limit).map(row=>{
          const remaining = Math.max(1,Math.ceil((row.expires-now)/86400));
          const source = row.location || tr("원래 위치 없음");
          const path = mode==="moved" ? [row.current,source] : review && mode==="deleted" && destination ?
            [source,destination.name] : [source];
          return <label key={row.id} className="recovery-link" data-blocked={!!row.blocked}>
            <input type="checkbox" aria-label={row.name+" "+tr("복구 선택")}
              disabled={busy || !!row.blocked} checked={chosen.has(row.id)}
              onChange={e=>{
                update(selectRange(keys,review?selected:eligible,anchor.current,row.id,e.nativeEvent.shiftKey,recoveryLimit));
                anchor.current=row.id;
              }}/>
            <span className="recovery-info">
              <strong>{row.name}
                {row.favorite && <Star aria-label={tr("즐겨찾기")} size={12} fill="currentColor"/>}
                {row.saved && mode==="deleted" && <BookMarked aria-label={tr("나중에 보기")} size={13}/>}
                {row.site && <small dir="ltr">{row.site}</small>}
                {row.managed && <small className="recovery-shared">{tr("공개 링크")}</small>}
              </strong>
              <span>{path[0]}{path.length>1 && <><ArrowRight size={13}/><b>{path[1]}</b></>}</span>
            </span>
            <span className="recovery-stamp">
              <time dateTime={new Date(row.created*1000).toISOString()}>{date.format(row.created*1000)}</time>
              <small data-soon={!!row.blocked || remaining<=7}>
                {row.blocked ? tr(blocks[row.blocked]) : !row.original && !(review && destination) ? tr("위치 지정 필요") :
                  remaining+tr("일 남음")}
              </small>
            </span>
          </label>;
        })}
        {!visible.length && <div className="recovery-empty"><History size={26}/><p>
          {query || filter ? tr("조건과 일치하는 링크가 없습니다.") : tr("이 작업에서 복구할 링크가 없습니다.")}
        </p></div>}
        {visible.length>limit && <button type="button" className="secondary-button" onClick={()=>more(limit+50)}>
          {tr("더 보기")} · {visible.length-limit}
        </button>}
      </div>
      <div className="recovery-footer">
        {review ? <>
          <button type="button" className="secondary-button recovery-back" disabled={busy}
            onClick={()=>{choose("");preview(false);}}><ArrowLeft size={15}/>{tr("계속 선택")}</button>
          <button type="button" className="primary-button" disabled={busy || (missing && !destination)}
            onClick={restore}><Check size={16}/>{selected.length}{tr(labels[mode])}</button>
        </> : <>
          {selected.length ? <button type="button" className="secondary-button" onClick={()=>update({ids:[]})}>
            {tr("선택 해제")}</button> : <small>{tr("최근 30일 · 최대 100건")}</small>}
          <button type="button" className="primary-button" disabled={!selected.length}
            onClick={()=>{preview(true);note("");}}>{tr("선택 검토")} · {selected.length}<ArrowRight size={15}/></button>
        </>}
      </div>
    </>}
  </Dialog>;
}
