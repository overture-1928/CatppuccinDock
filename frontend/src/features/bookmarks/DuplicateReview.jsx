import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, Copy, RotateCcw, Search, ShieldCheck, Trash2, X } from "lucide-react";
import { Dialog } from "../../shared/core/forms";
import { api } from "../../shared/lib/api";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { chooseCopies, duplicateExtras, preferLocation, protectedLink, selectionLimit } from "./collections";
import { region, tr } from "../../shared/lib/locale";
import "./duplicate-review.css";

const reasons = {
  favorite: "즐겨찾기", managed: "공개 링크", saved: "나중에 보기",
  alias: "동기화 링크", note: "메모 있음", tags: "태그 있음", workspace:"작업 공간", bound:"서비스 연결",
};
const perPage = 4;

function Group({ group, selected, decide, toggle, readOnly, match }) {
  const [more, expand] = useState(false);
  const {bookmarks} = group;
  const retained = bookmarks.filter(b => !selected.has(b.id)).length;
  const matches = b => match(b.name+" "+b.location);
  const rows = readOnly ? bookmarks.filter(b => selected.has(b.id)) :
    [...bookmarks.filter(matches), ...bookmarks.filter(b => !matches(b))];
  return <section className="copy-group">
    <header>
      <div><strong dir="auto">{group.url}</strong>
        <small>{tr("보관")} {retained} · {tr("정리 대상")} {bookmarks.length-retained}</small></div>
      {!readOnly && <div className="copy-actions">
        <button onClick={() => decide(group, "skip")}>{tr("모두 남기기")}</button>
        <button onClick={() => decide(group, "suggest")}>{tr("추천 선택")}</button>
      </div>}
    </header>
    {rows.slice(0, more ? rows.length : 8).map(row => {
      const marked = selected.has(row.id);
      const locked = protectedLink(row);
      return <div className="copy-row" key={row.id} data-marked={marked}>
        <label>
          {readOnly ? <Trash2 size={15}/> : locked ? <ShieldCheck size={16} aria-label={tr("보호됨")}/> :
            <input type="checkbox" aria-label={row.name+" "+tr("정리 대상으로 선택")}
              checked={marked} disabled={!marked && retained === 1}
              onChange={e => toggle(row.id,e.target.checked)}/>}
          <span>
            <strong>{row.name}</strong>
            <small>{row.location}</small>
            <small>{row.visits ? tr("방문")+" "+row.visits+" · "+new Date(row.last_visit*1000).toLocaleDateString(region()) : tr("방문 기록 없음")}</small>
          </span>
        </label>
        {!readOnly && <div className="copy-state">
          {locked ? row.protected_by.map(key => <small key={key}>{tr(reasons[key] || key)}</small>)
            : marked ? <button onClick={() => decide(group,row.id)} aria-label={row.name+" "+tr("남기기")}>{tr("남기기")}</button>
            : <small>{tr("보관")}</small>}
        </div>}
      </div>;
    })}
    {rows.length > 8 && <button className="copy-more" aria-expanded={more} onClick={() => expand(!more)}>
      {more ? tr("접기") : tr("더보기")+" · "+(rows.length-8)}</button>}
  </section>;
}

export default function DuplicateReview({ close, onApplied, transfer }) {
  const dialog = useRef(null), list = useRef(null);
  const [groups, setGroups] = useState(null);
  const [selected, select] = useState(new Set());
  const [query, search] = useState("");
  const [checking, review] = useState(false);
  const [page, go] = useState(0);
  const [error, fail] = useState("");
  const [stale, conflict] = useState(false);
  const [saving, save] = useState(false);
  const [cycle, reload] = useState(0);
  const [limited, limit] = useState(false);
  useLayoutEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    const stop = new AbortController();
    setGroups(null);
    select(new Set());
    conflict(false);
    fail("");
    limit(false);
    go(0);
    review(false);
    api("bookmark-tools/duplicates", {signal:stop.signal}).then(data => {
      if (stop.signal.aborted) return;
      const suggested = duplicateExtras(data);
      select(new Set(suggested.slice(0, selectionLimit)));
      limit(suggested.length > selectionLimit);
      setGroups(data);
    }).catch(cause => { if (!stop.signal.aborted) fail(cause.message); });
    return () => stop.abort();
  }, [cycle]);

  const match = useMemo(() => textMatcher(query), [query]);
  const plans = useMemo(() => (groups || []).filter(group => group.bookmarks.some(b => selected.has(b.id))), [groups, selected]);
  const shown = useMemo(() => checking ? plans : (groups || []).filter(group =>
    !query.trim() || group.bookmarks.some(b => match([b.name,b.location,group.url].join(" ")))
  ), [checking, plans, groups, query, match]);
  const locations = useMemo(() => {
    const labels = new Map();
    for (const group of shown) for (const item of group.bookmarks) {
      if (item.location) labels.set(item.category_id,item.location);
    }
    return [...labels].sort((a,b) => a[1].localeCompare(b[1],region()));
  },[shown]);
  const pages = Math.ceil(shown.length / perPage);
  const start = Math.min(page,Math.max(pages-1,0));
  useLayoutEffect(() => { list.current.scrollTop = 0; }, [start, checking, query, cycle]);
  const outside = query && !checking ? selected.size - shown.reduce((sum,g) =>
    sum + g.bookmarks.filter(row => selected.has(row.id)).length,0) : 0;
  function decide(group, keep) {
    const result = chooseCopies(selected, group, keep);
    select(new Set(result.ids));
    limit(!!result.skipped);
  }
  function toggle(id, checked) {
    if (checked && selected.size >= selectionLimit) { limit(true); return; }
    const next = new Set(selected);
    if (checked) next.add(id); else next.delete(id);
    select(next);
    limit(false);
  }
  async function apply() {
    if (!checking || saving || !selected.size || stale) return;
    const expected = {};
    for (const group of plans) for (const row of group.bookmarks)
      if (selected.has(row.id)) expected[row.id] = group.revision;
    save(true);
    fail("");
    try {
      const result = await api("bookmark-tools/bulk", {
        method:"POST", body: JSON.stringify({action:"delete",ids:[...selected],expected_duplicates:expected}),
      });
      close();
      onApplied(result);
    } catch (cause) {
      conflict(cause.status === 409);
      fail(cause.message);
      save(false);
    }
  }
  const title = checking ? tr("휴지통 이동 확인") : tr("중복 주소 비교");
  return createPortal(<Dialog ref={dialog} className="editor-dialog copy-review" aria-label={title} blocked={saving}
      onCancel={e=>{e.preventDefault();close();}}>
    <div className="card-heading">
      <h2><Copy size={18}/>{title}</h2>
      <button className="icon-button" aria-label={tr("중복 비교 닫기")} onClick={close} disabled={saving}><X size={17}/></button>
    </div>
    {groups?.length > 0 && <>
      <div className="copy-toolbar">
        {checking ? <button className="secondary-button" disabled={saving} onClick={()=>{review(false);go(0);}}>
          <ArrowLeft size={14}/>{tr("선택 수정")}</button> :
          <label><Search size={16}/><input type="search" aria-label={tr("중복 그룹 검색")}
            placeholder={tr("이름, 주소, 탭, 카테고리 검색")} value={query}
            onChange={e=>{search(e.target.value);go(0);}}/></label>}
        <strong role="status">{tr("주소")} {shown.length} · {tr("선택")} {selected.size}</strong>
      </div>
      {!checking && locations.length > 1 && <label className="copy-location">
        <span>{tr("위치별로 남기기")}</span>
        <select value="" onChange={e=>{
          const result = preferLocation(selected, shown, e.target.value);
          select(new Set(result.ids));
          limit(!!result.skipped);
          go(0);
        }}>
          <option value="" disabled>{tr("우선 보관할 카테고리")}</option>
          {locations.map(([id,label])=><option key={id} value={id}>{label}</option>)}
        </select>
      </label>}
      <p className="copy-hint">{checking ? tr("아래 링크만 휴지통으로 옮깁니다. 링크를 복원해도 방문 기록은 복원되지 않습니다.") :
        tr("방패 표시가 있는 링크는 항상 남깁니다. 기본 추천은 방문 횟수와 최근 방문 순입니다.")}</p>
    </>}
    {outside > 0 && <div className="copy-warning">
      <span>{tr("검색 밖 선택")} {outside}{tr("개")}</span>
      <button onClick={()=>{
        select(new Set(shown.flatMap(g=>g.bookmarks.filter(b=>selected.has(b.id)).map(b=>b.id))));
        limit(false);
      }}>{tr("검색 밖 선택 해제")}</button>
    </div>}
    {limited && <small role="status">{tr("한 번에 500개까지 선택합니다. 남은 항목은 다음 정리에서 선택하세요.")}</small>}
    <div className="copy-body" ref={list}>
      {!error && !groups && <p role="status">{tr("불러오는 중…")}</p>}
      {groups && !shown.length && <p role="status">{groups.length ? tr("검색 결과가 없습니다.") : tr("중복된 주소가 없습니다.")}</p>}
      {shown.slice(start*perPage,(start+1)*perPage).map(group =>
        <Group key={group.revision + checking} group={group} match={match} selected={selected}
          decide={decide} toggle={toggle} readOnly={checking}/>)}
    </div>
    {pages > 1 && <div className="copy-pages">
      <button className="icon-button" aria-label={tr("이전 페이지")} disabled={!start} onClick={()=>go(start-1)}><ChevronLeft size={15}/></button>
      <small aria-live="polite">{start+1} / {pages}</small>
      <button className="icon-button" aria-label={tr("다음 페이지")} disabled={start+1>=pages} onClick={()=>go(start+1)}><ChevronRight size={15}/></button>
    </div>}
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="copy-footer">
      {stale || (!groups && error) ? <button className="secondary-button" onClick={()=>reload(cycle+1)}>
        <RotateCcw size={14}/>{tr("다시 비교")}</button> : !checking && !!groups?.length && <>
        <button className="secondary-button" disabled={!selected.size} onClick={()=>{select(new Set());limit(false);}}>
          {tr("모두 선택 해제")}</button>
        {transfer && <button className="secondary-button" disabled={!selected.size}
          onClick={()=>transfer(groups,[...selected])}>{tr("일괄 편집으로")}</button>}
      </>}
      {!groups?.length ? <button className="primary-button" onClick={close}>{tr("닫기")}</button> :
        checking ? <button className="primary-button" data-remove="true" disabled={saving || stale || !selected.size} onClick={apply}>
          <Trash2 size={15}/>{selected.size}{tr("개 휴지통으로 이동")}</button> :
        <button className="primary-button" disabled={!selected.size||stale} onClick={()=>{review(true);go(0);}}>
          {tr("정리 대상 확인")} · {selected.size}</button>}
    </div>
  </Dialog>,document.body);
}
