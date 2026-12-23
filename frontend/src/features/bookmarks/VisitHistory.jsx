import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, History, LocateFixed, Pause, Play, Search, Star, Trash2, X } from "lucide-react";
import { Dialog } from "../../shared/core/forms";
import { api } from "../../shared/lib/api";
import { loadVisits } from "./bookmarkActivity";
import { matchVisits } from "./visitHistory";
import {ScopeControl,ScopeSummary} from "./ShelfScope";
import {visitDates,withinScope} from "./shelfScope";
import { region, tr } from "../../shared/lib/locale";
import { useCenter } from "../dock/center/useHub";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";
import "./visitHistory.css";

export function VisitHistory({ links, favorite, tracking, onHistory, onLocate, close, zone }) {
  const { owner } = useCenter();
  const client = useQueryClient();
  const dialog = useRef(null);
  const search = useRef(null);
  const list = useRef(null);
  const [query, type] = useState("");
  const [scope, narrow] = useState("any");
  const [order, sort] = useState("recent");
  const [limit, more] = useState(40);
  const [filters,refine]=useState({});
  const [review,preview]=useState("");
  const back=useRef(null);
  const origin=useRef(null);
  const anchor=useRef("");
  const [selection, select] = useState(new Map());
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [selective, setSelective] = useState(false);
  const key = ["bookmark-visits", owner];
  const history = useQuery({
    queryKey: key, queryFn: ({signal}) => loadVisits(signal), retry: false,
    gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const items = history.data?.items || [];
  const filtered = !!query.trim() || scope !== "any" || Object.values(filters).some(Boolean);
  const visited=useMemo(()=>{
    const days=visitDates(items,zone);
    return new Map(items.filter(r=>links.has(r.id)).map(row=>[
      row.id,{...links.get(row.id),visitedDay:days.get(row.id)}
    ]));
  },[items,links,zone]);
  const searched = matchVisits(items,visited,query,scope,order,Date.now()/1000);
  const matches = searched.filter(r=>withinScope(visited.get(r.id),filters));
  const control={links:[...visited.values()],value:filters,zone,apply:refine,
    candidates:searched.map(r=>visited.get(r.id))};
  const target=items.filter(r=>visited.has(r.id) && (review==="all" || selection.has(r.id)));
  const displayed=review?target:matches;
  function reset(){
    type("");narrow("any");refine({});
    search.current?.focus();
  }
  function inspect(){
    origin.current={top:list.current.scrollTop,limit};
    preview(selection.size?"picked":"all");
    more(40);
    warn("");
  }
  useLayoutEffect(()=>{
    if(review){
      back.current?.focus({preventScroll:true});
      if(list.current)list.current.scrollTop=0;
    }else if(origin.current){
      const {limit,top}=origin.current;
      more(limit);
      origin.current=null;
      requestAnimationFrame(()=>{
        if(list.current)list.current.scrollTop=top;
        search.current?.focus({preventScroll:true});
      });
    }
    anchor.current="";
  },[review]);
  const checked = matches.filter(row => selection.has(row.id)).length;
  const allChecked = matches.length > 0 && checked === matches.length;
  const removingAll = !selective && selection.size === 0 && !filtered;
  const time = useMemo(() => new Intl.DateTimeFormat(region(), {
    timeZone: zone, dateStyle: "short", timeStyle: "short",
  }), [zone]);
  useLayoutEffect(() => {
    const el = dialog.current;
    el.showModal();
    search.current.focus();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
    more(40);
    anchor.current="";
  }, [query, scope, order, filters]);
  useEffect(() => {
    if (history.data) onHistory(history.data.items.slice(0, 12).map(row => row.id));
  }, [history.data]);

  function toggle(rows, enabled) {
    setSelective(true);
    const next = new Map(selection);
    for (const {id, at} of rows) {
      if (enabled) next.set(id, at);
      else next.delete(id);
    }
    if (next.size > 500) return warn(tr("한 번에 500개까지 지울 수 있어요. 검색으로 범위를 줄여 주세요."));
    warn(""); select(next);
    if(review==="picked" && !next.size)preview("");
  }

  function check(row,index,e){
    const start=displayed.findIndex(r=>r.id===anchor.current);
    const range=e.nativeEvent.shiftKey && start>=0 ? displayed.slice(Math.min(start,index),Math.max(start,index)+1) : [row];
    toggle(range,e.target.checked);
    anchor.current=row.id;
  }
  async function erase() {
    if (!review || busy || history.isFetching || history.isError || !target.length ||
      (review==="all" ? !removingAll : selection.size!==target.length)) return;
    wait(true); warn("");
    try {
      const result = review==="all"
        ? await api("bookmark-tools/recent?before=" + history.data.as_of, { method: "DELETE" })
        : await api("bookmark-tools/recent/remove", {
            method: "POST", body: JSON.stringify({visits:Object.fromEntries(selection)}),
          });
      const remaining = result.items || [];
      onHistory(remaining.slice(0,12).map(row => row.id));
      for (const id of ["desk", "dock-operations"]) {
        void client.invalidateQueries({queryKey:[id, owner]});
      }
      close();
    } catch (e) {
      warn(e.message);
      if (e.status === 409) {
        preview("");
        setSelective(true);
        select(new Map());
        await history.refetch();
      }
    } finally { wait(false); }
  }

  return <Dialog ref={dialog} className="editor-dialog visit-history" blocked={busy}
    aria-label={tr("최근 사용 기록 지우기")} onCancel={e=>{
      if(review){e.preventDefault();preview("");}else close();
    }}>
    <header className="card-heading">
      <h2><History size={18}/>{tr(review?"삭제할 방문 기록":"최근 사용 기록")}</h2>
      <button type="button" aria-label={tr("닫기")} disabled={busy} onClick={close}><X size={17}/></button>
    </header>
    {!review && <div className="visit-recording">
      <span>{tr(tracking.paused ? "이 탭에서 기록 중지됨" : "이 탭에서 기록 중")}</span>
      <button type="button" disabled={busy} onClick={()=>{
        const stored = tracking.change(!tracking.paused);
        if (!stored) warn(tr("브라우저 저장소에 접근할 수 없어 새로고침하면 설정이 바뀔 수 있어요."));
      }}>
        {tracking.paused ? <><Play size={14}/>{tr("기록 재개")}</> : <><Pause size={14}/>{tr("기록 일시중지")}</>}
      </button>
    </div>}
    <div className="visit-body" aria-busy={busy} inert={busy}>
      {review?<div className="visit-review">
        <button type="button" ref={back} onClick={()=>preview("")}><ArrowLeft size={14}/>{tr("목록으로")}</button>
        <strong aria-live="polite">{tr(review==="all"?"전체 기록":"선택한 기록")} · {target.length}</strong>
      </div>:<>
      <div className="visit-filters">
        <div className="scope-search">
        <label><Search size={15}/><input ref={search} type="search" value={query} maxLength={160}
          aria-label={tr("방문 기록 검색")} placeholder={tr("이름, 주소, 위치, 태그 검색")} onChange={e=>type(e.target.value)}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing || e.keyCode===229)return;
            if(e.key==="Escape" && query){e.preventDefault();e.stopPropagation();type("");}
            if(e.key==="ArrowDown" && matches.length){
              e.preventDefault();list.current?.querySelector("input")?.focus();
            }
          }}/></label>
          <ScopeControl {...control}/>
        </div>
        <select value={scope} aria-label={tr("방문 기록 조건")} onChange={e=>narrow(e.target.value)}>
          <option value="any">{tr("전체 기록")}</option><option value="week">{tr("최근 7일")}</option>
          <option value="older">{tr("30일 이전")}</option><option value="once">{tr("한 번만 방문")}</option>
          <option value="others">{tr("즐겨찾기 제외")}</option>
        </select>
        <select value={order} aria-label={tr("방문 기록 정렬")} onChange={e=>sort(e.target.value)}>
          <option value="recent">{tr("최근순")}</option><option value="often">{tr("자주 본 순")}</option><option value="oldest">{tr("오래된 순")}</option>
        </select>
      </div>
      <ScopeSummary {...control}/>
      </>}
      {history.isError ? <div className="visit-feedback" role="alert">
        <span>{history.error.message}</span><button onClick={()=>history.refetch()}>{tr("다시 시도")}</button>
      </div> : history.isPending ? <p role="status">{tr("기록을 불러오는 중…")}</p> : <>
        {!review && <div className="visit-bulk">
          <span aria-live="polite">{matches.length} / {items.length}{tr("개")}</span>
          {selection.size > 0 && <button onClick={()=>toggle(items,false)}>{tr("선택 초기화")}</button>}
          {filtered && !matches.length ? <button onClick={reset}>{tr("검색 초기화")}</button> :
            <button disabled={!matches.length} onClick={()=>toggle(matches,!allChecked)}>{tr(allChecked ? "결과 해제" : "결과 선택")}</button>}
        </div>}
        <div className="visit-list" ref={list}>
          {!displayed.length && <p>{tr(filtered ? "조건에 맞는 기록이 없습니다." : "최근에 연 북마크가 없습니다.")}</p>}
          {displayed.slice(0,limit).map((row,index)=>{
            const link = links.get(row.id);
            return <div className="visit-row" key={row.id}>
              <label>
                {review!=="all" && <input type="checkbox" aria-label={link.name+" "+tr("기록 선택")} aria-description={[link.location,link.site].filter(Boolean).join(" · ")} checked={selection.has(row.id)}
                  onChange={e=>check(row,index,e)}
                  onKeyDown={e=>{
                    if(!["ArrowUp","ArrowDown","Home","End"].includes(e.key))return;
                    e.preventDefault();e.stopPropagation();
                    const i=e.key==="Home"?0:e.key==="End"?displayed.length-1:index+(e.key==="ArrowDown"?1:-1);
                    if(i<0)return (review?back:search).current?.focus();
                    if(i>=limit)more(Math.ceil((i+1)/40)*40);
                    requestAnimationFrame(()=>list.current?.querySelectorAll("input")[i]?.focus());
                  }}/>}
                <BookmarkIcon name={link.icon} style={{ color:link.displayColor }} className="bookmark-icon"/>
                <span className="visit-name"><strong title={link.name}>{link.name}</strong>
                  <small title={link.location}>{link.location}</small>
                  {link.site && <small className="scope-site" title={link.site}>{link.site}</small>}</span>
                <span className="visit-count">{row.count}{tr("회")}<small>{time.format(row.at*1000)}</small></span>
              </label>
              {!review && <><button className="visit-star" aria-pressed={link.favorite}
                aria-label={link.name+" "+tr(link.favorite ? "즐겨찾기 해제" : "즐겨찾기 추가")}
                title={tr(link.favorite ? "즐겨찾기 해제" : "즐겨찾기 추가")}
                disabled={!!favorite.state.busy} onClick={()=>favorite.toggle(row.id)}>
                <Star size={15} fill={link.favorite ? "currentColor" : "none"}/>
              </button>
              <button title={tr("독에서 위치 보기")} aria-label={link.name+" "+tr("위치 보기")} onClick={()=>{ close(); onLocate(row.id); }}>
                <LocateFixed size={15}/>
              </button></>}
            </div>;
          })}
          {displayed.length > limit && <button className="visit-more" onClick={()=>more(limit+40)}>{tr("더 보기")} · {limit} / {displayed.length}</button>}
        </div>
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {favorite.state.error && <p className="form-error" role="alert">{favorite.state.error}</p>}
      <footer>
        <div>
          {review?<p>{tr(review==="all"?"이 계정의 모든 방문 기록을 지웁니다.":"표시한 방문 기록을 지웁니다.")}
            <br/>{tr("북마크와 즐겨찾기는 유지됩니다.")}</p>:<>
            <p>{selection.size?tr("선택")+" · "+selection.size:
              tr(removingAll && items.length?"삭제 전에 목록을 확인할 수 있습니다.":"지울 기록을 선택하세요.")}</p>
            {checked<selection.size && <button className="visit-outside" onClick={()=>{
              const keep=new Set(matches.map(row=>row.id));
              toggle(items.filter(r=>!keep.has(r.id)),false);
            }}>{tr("숨은 선택 해제")} · {selection.size-checked}</button>}
          </>}
        </div>
        <button className="visit-erase" data-confirm={!!review} onClick={review?e=>{if(e.detail<2)erase();}:inspect}
          disabled={!!favorite.state.busy || !items.length || history.isFetching || history.isError ||
            (!selection.size && !removingAll) || (!!review && !target.length)}>
          <Trash2 size={14}/>{tr(busy?"지우는 중…":review?"삭제 확정":removingAll?"모두 지우기":"선택 지우기")}
        </button>
      </footer>
    </div>
  </Dialog>;
}
