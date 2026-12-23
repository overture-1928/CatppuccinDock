import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, FolderInput, Search, WrapText, X } from "lucide-react";
import { ask } from "../../shared/core/confirm";
import { api } from "../../shared/lib/api";
import { bookmarkFile, inspectLinkLines, linksFromText } from "./collections";
import { importable, importSummary, selectImports } from "./importSelection";
import { language, tr } from "../../shared/lib/locale";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import "./link-import.css";

const pageSize = 40;

export function PasteEditor({ value, change, busy }) {
  const input = useRef(null);
  const {rows, invalid} = useMemo(() => inspectLinkLines(value), [value]);
  function jump() {
    const lines = value.split("\n");
    const start = lines.slice(0, invalid[0]-1).reduce((n,line)=>n+line.length+1,0);
    const el = input.current;
    el.focus();
    el.setSelectionRange(start, start+lines[invalid[0]-1].length);
    el.scrollTop = Math.max(0, parseFloat(getComputedStyle(el).lineHeight)*(invalid[0]-2));
  }
  return <div className="inbox-paste">
    <label>{tr("링크 목록")}
      <textarea ref={input} aria-label={tr("링크 목록")} value={value} rows={6} maxLength={1100000} spellCheck={false}
        disabled={busy} placeholder={tr("https://example.com 참고 문서")}
        onChange={event=>change(event.target.value)}/>
    </label>
    <small>{tr("한 줄에 주소와 이름 또는 Markdown 링크를 입력하세요. 최대 500개까지 가능합니다.")}</small>
    {value.trim() && <div className="inbox-line" role="status">
      <strong>{tr("유효한 링크")} {rows.length}</strong>
      {invalid.length > 0 && <button type="button" disabled={busy} className="inbox-fix" onClick={jump}>
        {tr("오류")} {invalid.length} · {invalid[0]}{tr("번째 줄 수정")}</button>}
      {rows.length>500 && <span>{tr("500개 이하로 나눠 주세요.")}</span>}
    </div>}
  </div>;
}

export function linkPreview(html) {
  return api("browser-bookmarks/preview",{method:"POST",body:JSON.stringify({html})});
}

export function ImportSelection({ preview, initialCategory = "", mustChoose = false, busy, wait, apply, refresh }) {
  const [stale, expired] = useState(false);
  const [error, warn] = useState("");
  const [message, report] = useState("");
  const [missingTarget, requireTarget] = useState(false);
  const rows = preview.entries;
  const destinations = preview.destinations || [];
  const [selection, select] = useState(()=>selectImports([],rows,true));
  const [destination, setDestination] = useState(()=>destinations.some(d=>d.id===initialCategory) ? initialCategory : "");
  const [query, search] = useState("");
  const [folder, filter] = useState("");
  const [status, show] = useState("all");
  const [page, go] = useState(0);
  const [wrap, setWrap] = useState(false);
  const list = useRef(null);
  const paths = useMemo(()=>[...new Set(rows.map(row=>row.path))], [rows]);
  const counts = useMemo(()=>{
    const map = new Map();
    for(const row of rows) map.set(row.url,(map.get(row.url)||0)+1);
    return map;
  },[rows]);
  const shown = useMemo(()=>{
    const matches = textMatcher(query);
    return rows.filter(row=>
      (!folder || row.path===folder) &&
      (status==="all" || (status==="selected" && selection.get(row.url)===row.id) ||
        (status==="new" && importable(row)) ||
        (status==="duplicates" && (counts.get(row.url)>1 || row.existing))) &&
      (!query.trim() || matches([row.name,row.url,row.path].join(" "))));
  },[rows,folder,status,query,selection,counts]);
  const {hidden,total,count,canAdd} = importSummary(rows,shown,selection);
  const pages = Math.ceil(shown.length / pageSize);
  const current = Math.min(page,Math.max(0,pages-1));
  useLayoutEffect(()=>{list.current.scrollTop=0;},[query,status,folder,current]);
  async function recheck() {
    wait(true);
    try {
      const updated = await refresh();
      // Only restore explicit selections from this exact source, never auto-add new links on retry.
      const retained = selectImports([],updated.entries.filter(row=>selection.get(row.url)===row.id),true);
      select(retained);
      const missing = missingTarget || (destination && !updated.destinations.some(d=>d.id===destination));
      requireTarget(!!missing);
      if(missing) setDestination("");
      report(missing ? tr("저장 위치가 사라졌습니다. 다시 선택하세요.") :
        tr("목록을 갱신했습니다. 유지한 선택")+" "+retained.size+" / "+selection.size);
      warn("");
      expired(false);
    } catch(e) { warn(e.message); }
    finally { wait(false); }
  }
  async function save() {
    if (busy || stale || missingTarget || !selection.size) return;
    if (hidden && !await ask(tr("현재 결과 밖의 선택도 포함합니다.")+" ("+hidden+") "+tr("선택한 링크를 가져올까요?"))) return;
    wait(true);
    warn("");
    report("");
    try {
      const data=await api("browser-bookmarks/import",{method:"POST",body:JSON.stringify({
        preview_id:preview.preview_id, selected_ids:[...selection.values()], category_id:destination||null,
      })});
      await apply(data);
    } catch(e) {
      expired(e.status===409);
      warn(e.message);
    } finally { wait(false); }
  }
  function reset() { search(""); show("all"); filter(""); go(0); }
  return <div className="link-inbox">
    <label className="inbox-destination"><span><FolderInput size={15}/>{tr("저장 위치")}</span>
      <select aria-label={tr("가져올 위치")} disabled={busy} value={missingTarget?"missing":destination} onChange={e=>{setDestination(e.target.value);requireTarget(false);report("");}}>
        {missingTarget && <option value="missing" disabled>{tr("카테고리 선택")}</option>}
        <option value="" disabled={mustChoose}>{mustChoose ? tr("카테고리 선택") : tr("브라우저 북마크에 원래 폴더 유지")}</option>
        {destinations.map(d=><option key={d.id} value={d.id}>{d.tab} / {d.name}</option>)}
      </select>
    </label>
    {mustChoose && !destinations.length && <small>{tr("먼저 카테고리를 만들어 주세요.")}</small>}
    {!mustChoose && destination && <small>{tr("선택한 카테고리에만 추가합니다. 브라우저 비교 기준은 유지됩니다.")}</small>}
    <div className="inbox-line inbox-summary" role="status">
      <strong>{tr("새 주소")} {total}</strong>
      {preview.duplicates>0 && <small>{tr("중복")} {preview.duplicates}</small>}
      {preview.skipped + preview.restricted>0 && <small>{tr("제외")} {preview.skipped + preview.restricted}</small>}
      <b>{language()==="en"?"Selected":tr("선택")} {selection.size}</b>
    </div>
    <div className="inbox-filters">
      <label className="inbox-search"><Search size={15}/><input type="search" value={query}
        aria-label={tr("가져올 북마크 검색")} placeholder={tr("이름, 주소, 폴더 검색")}
        onChange={e=>{search(e.target.value);go(0);}}/></label>
      {paths.length>1 && <select aria-label={tr("원본 폴더")} value={folder} onChange={e=>{filter(e.target.value);go(0);}}>
        <option value="">{tr("모든 폴더")}</option>
        {paths.map(path=><option key={path} value={path}>{path}</option>)}
      </select>}
      <select value={status} aria-label={tr("가져오기 필터")} onChange={e=>{show(e.target.value);go(0);}}>
        <option value="all">{tr("전체")}</option>
        <option value="new">{tr("새 주소")}</option>
        <option value="duplicates">{tr("중복")}</option>
        <option value="selected">{tr("선택한 항목")}</option>
      </select>
    </div>
    <div className="inbox-line inbox-actions">
      <small>{tr("결과")} {shown.length}</small>
      <button className="inbox-wrap" type="button" aria-label={tr("이름과 주소 전체 보기")}
        title={tr("이름과 주소 전체 보기")} aria-pressed={wrap} onClick={()=>setWrap(!wrap)}><WrapText size={16}/></button>
      {canAdd && <button type="button" disabled={busy} onClick={()=>select(selectImports(selection,shown,true))}>{tr("결과 선택")}</button>}
      {count>0 && hidden>0 && <button type="button" disabled={busy} onClick={()=>select(selectImports(selection,shown,false))}>{tr("결과 해제")}</button>}
      {selection.size>0 && <button type="button" disabled={busy} onClick={()=>select(new Map())}>{tr("모두 선택 해제")}</button>}
    </div>
    {hidden>0 && <div className="inbox-line inbox-hidden"><span>{tr("검색 밖 선택")} {hidden}</span>
      <button type="button" disabled={busy} onClick={()=>select(selectImports([],shown.filter(r=>selection.get(r.url)===r.id),true))}>
        {tr("검색 밖 선택 해제")}</button></div>}
    <div className="inbox-list" ref={list} data-wrap={wrap}>
      {!shown.length && <div className="inbox-line"><small>{tr("검색 결과가 없습니다.")}</small>
        <button type="button" onClick={reset}>{tr("필터 초기화")}</button></div>}
      {shown.slice(current*pageSize,(current+1)*pageSize).map(row=>{
        const checked=selection.get(row.url)===row.id;
        const alternative = !checked && selection.has(row.url);
        return <label key={row.id} className="inbox-row" data-checked={checked}>
          <input type="checkbox" checked={checked} disabled={busy || !importable(row)}
            aria-label={row.name+" "+tr("가져오기 선택")}
            onChange={e=>select(selectImports(selection,[row],e.target.checked,true))}/>
          <span><strong dir="auto" title={row.name}>{row.name}</strong>
            <small dir="ltr" title={row.url}>{row.url}</small>
            {paths.length>1 && <small>{row.path}</small>}
          </span>
          {row.existing || row.restricted ? <small>{tr("이미 보관 중")}</small>
            : alternative ? <small>{tr("대신 선택")}</small>
            : checked && counts.get(row.url)>1 ? <small>{tr("이 사본 선택")}</small> : null}
        </label>;
      })}
    </div>
    {pages>1 && <div className="inbox-line inbox-pages">
      <button className="icon-button" type="button" disabled={!current} aria-label={tr("이전 페이지")} onClick={()=>go(current-1)}><ChevronLeft size={15}/></button>
      <small>{current+1} / {pages}</small>
      <button className="icon-button" type="button" disabled={current+1>=pages} aria-label={tr("다음 페이지")} onClick={()=>go(current+1)}><ChevronRight size={15}/></button>
    </div>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {message && <p role="status" className="inbox-updated">{message}</p>}
    <div className="inbox-line inbox-save">
      <small>{tr("같은 주소는 한 번만 가져옵니다.")}</small>
      {stale ? <button type="button" className="primary-button" disabled={busy} onClick={recheck}>{tr("선택 유지하고 다시 비교")}</button> :
        <button type="button" className="primary-button" disabled={busy || missingTarget || !selection.size || (mustChoose && !destination)} onClick={save}>
          <Check size={15}/>{language()==="en" ? "Import "+selection.size+" selected" : "선택한 "+selection.size+"개 가져오기"}</button>}
    </div>
  </div>;
}

export function QuickImport({ initial, change, initialCategory, busy, wait, back, close, done }) {
  const [preview, setPreview] = useState(null);
  const [error, warn] = useState("");
  const root = useRef(null);
  useLayoutEffect(()=>{
    if (busy) return;
    const el = root.current;
    el.closest("dialog").scrollTop = 0;
    el.querySelector(preview ? ".link-inbox :is(select, button, input):not(:disabled)" : "textarea")?.focus({preventScroll:true});
  },[preview,busy]);
  async function inspect() {
    if(busy) return;
    warn("");
    wait(true);
    try {
      await refresh();
    } catch(e) { warn(e.message); }
    finally { wait(false); }
  }
  async function refresh() {
    const data = await linkPreview(bookmarkFile(linksFromText(initial)));
    setPreview(data);
    return data;
  }
  function previous(){
    warn("");
    if(preview)setPreview(null);
    else back();
  }
  return <div ref={root} className="quick-import" onKeyDown={event=>{
    if (event.key!=="Escape" || event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode===229 ||
      event.target.closest("dialog")!==root.current.closest("dialog") || (CSS.supports("selector(select:open)") && event.target.matches("select:open")))return;
    event.preventDefault();
    if(!busy)previous();
  }}>
    <div className="card-heading">
      <button type="button" className="icon-button" disabled={busy} aria-label={tr("이전 단계")}
        onClick={previous}><ArrowLeft size={17}/></button>
      <h2>{preview?tr("가져올 내용 확인"):tr("여러 링크 추가")}</h2>
      <button type="button" disabled={busy} className="icon-button" aria-label={tr("빠른 추가 닫기")} onClick={close}><X size={17}/></button>
    </div>
    {preview ? <ImportSelection preview={preview} initialCategory={initialCategory} mustChoose busy={busy} wait={wait} apply={done} refresh={refresh}/> :
      <form onSubmit={e=>{e.preventDefault();void inspect();}}>
        <PasteEditor value={initial} change={v=>{warn("");change(v);}} busy={busy}/>
        <button type="submit" className="primary-button" disabled={busy||!initial.trim()}>{tr("내용 미리 보기")}</button>
      </form>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
