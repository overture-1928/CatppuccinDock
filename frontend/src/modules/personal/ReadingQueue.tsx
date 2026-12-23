import { type KeyboardEvent, useMemo, useState } from "react";
import { useListSearch } from "./useListSearch";
import { ArrowUpRight, BookMarked, BookOpen, BookmarkPlus, Check, ChevronRight, Copy, ListChecks, MapPin, Search, SlidersHorizontal, Square, SquareCheck, Star, Undo2, X } from "lucide-react";
import type { TodayState } from "./useToday";
import type { StartPage } from "../../shared/core/portal";
import { ask } from "../../shared/core/confirm";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";
import { recordBookmarkVisit } from "../../features/bookmarks/bookmarkActivity.js";
import { downloadText, markdownLinks } from "../../features/bookmarks/collections.js";
import { dayAt, daysUntil } from "../../shared/lib/planner.js";
import { readingDetails, withinPeriod, visitMatches } from "../../features/bookmarks/readingQueue.js";
import { itemCount, region, tr } from "../../shared/lib/locale.js";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { useReadingSelection } from "./useReadingSelection";
import { useSavedVisits } from "./useSavedVisits";
import { ReadingPreview, type ReadingRun } from "./ReadingPreview";
import { useCenter } from "../../features/dock/center/useHub";
import "./readingQueue.css";

const readLimit = 100;
const noFilter = { tab: "", site: "", period: "", visits: "", starred: false };

function dayLabel(date: string, today: string) {
  const age = daysUntil(today, date);
  if (age === 0) return tr("오늘");
  if (age === 1) return tr("어제");
  return (date.slice(0,4) === today.slice(0,4) ? date.slice(5) : date).replaceAll("-", ".");
}

type Props = { today: TodayState; page: StartPage; pick: () => void; onLocate: (id:string) => void };

export function ReadingQueue({ today, page, pick, onLocate }: Props) {
  const { later, readUndo, restoreRead, write, laterRevision: revision, readingOrder: order, sortReading: sort } = today;
  const compact = today.section === "all";
  const [term, search] = useState("");
  const [filters, filter] = useState(noFilter);
  const [run,start] = useState<ReadingRun>();
  const hub = useCenter();
  const allowVisits = !!today.savedAt && !compact && !hub?.shield && !hub?.forge?.masked;
  const mode = allowVisits ? filters.visits : "";
  const visits = useSavedVisits(today.owner,!!mode);
  const unavailable = !!mode && (visits.isPending || visits.isError);
  const [expanded, expand] = useState(false);
  const [notice, note] = useState("");
  const searchBox = useListSearch();
  const busy = write.isPending || restoreRead.isPending;
  const zone = String(page.clock.timezone || "Asia/Seoul");
  const date = compact ? "" : dayAt(new Date(), zone);
  const details = useMemo(() => compact ? new Map<string,never>() : readingDetails(
    page.tabs, today.savedAt ?? Object.fromEntries(later.map(item => [item.id,null])), zone,
  ), [compact,page.tabs,today.savedAt,later,zone]);
  const tabs = new Set<string>(), sites = new Set<string>();
  for (const row of details.values()) {
    tabs.add(row.tab);
    if (row.site) sites.add(row.site);
  }
  const match = textMatcher(term);
  const matches = compact ? later.slice(0,4) : later.filter(item => {
    const row = details.get(item.id);
    return row && !unavailable && visitMatches(mode,today.savedAt?.[item.id],visits.data?.get(item.id))
      && (!filters.tab || row.tab === filters.tab) && (!filters.site || row.site === filters.site)
      && (!filters.starred || item.favorite) && withinPeriod(row.date,date,filters.period) && match(row.text);
  });
  if (!compact && order === "oldest") matches.reverse();
  if (!compact && order === "name") matches.sort((a,b) => a.name.localeCompare(b.name,region(),{numeric:true}));
  if (!compact && order === "site") matches.sort((a,b) => details.get(a.id).site.localeCompare(details.get(b.id).site));
  const selection = useReadingSelection(later,matches,readLimit,revision,today.savedAt);
  const { choosing, list, ids, active, outside, review } = selection;
  const conditions = Object.values(filters).filter(Boolean).length;
  function preview() {
    if (!today.savedAt || busy) return;
    const keys = choosing ? ids : list.map(item=>item.id);
    if (!keys.length) return;
    write.reset();
    start({ids:keys, savedAt:today.savedAt});
  }
  function reset() {
    filter(noFilter);
    search("");
  }
  function navigate(e: KeyboardEvent<HTMLDivElement>, id: string) {
    if (compact || e.nativeEvent.isComposing || e.keyCode===229) return;
    if ((e.ctrlKey || e.metaKey) && e.key==="Enter" && e.target instanceof HTMLAnchorElement) {
      e.preventDefault();
      onLocate(id);
      return;
    }
    if (!["ArrowDown","ArrowUp","Home","End"].includes(e.key) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    if (e.key==="Home" || e.key==="End") {
      const rows = e.currentTarget.parentElement?.querySelectorAll(".entry.reading");
      const target = e.key==="Home" ? rows?.[0] : rows?.[rows.length-1];
      target?.querySelector<HTMLElement>(choosing ? "input:enabled, a" : "a")?.focus();
      return;
    }
    const up = e.key==="ArrowUp";
    const next = up ? e.currentTarget.previousElementSibling : e.currentTarget.nextElementSibling;
    if (next?.matches(".reading")) {
      next.querySelector<HTMLElement>(choosing ? "input:enabled, a" : "a")?.focus();
    } else if (up) searchBox.current?.focus();
  }
  async function mark(keys: string[]) {
    if (!revision) {
      if (keys.length === 1) today.toggleSaved(keys[0]);
      return;
    }
    if (!review && outside && !await ask(tr("검색 밖 선택")+" "+outside+tr("개를 포함해 총 ")+keys.length+tr("개를 읽음 처리할까요?"))) return;
    write.mutate({ method:"POST",path:"later/read",body:{ids:keys,revision} }, {
      onSuccess: () => {
        if (choosing) selection.toggle();
        if (matches.length && matches.every(item=>keys.includes(item.id))) reset();
      },
    });
  }
  async function copy() {
    try {
      const selected = new Map(later.map(item=>[item.id,item]));
      const text = markdownLinks(ids.map(id=>selected.get(id)));
      try {
        await navigator.clipboard.writeText(text);
        note(tr("Markdown으로 복사했습니다."));
      } catch {
        downloadText(text,"text/markdown;charset=utf-8","reading-list.md");
        note(tr("Markdown 파일로 저장했습니다."));
      }
    } catch { note(tr("링크 주소를 확인하세요.")); }
  }
  return (
    <>
      {compact ? <h2 className="queue-heading">
        <BookMarked />
        <button type="button" className="task-zoom" aria-label={tr("나중에 보기 목록 열기")} onClick={()=>today.open("later")}>
          {tr("나중에 보기")} <ChevronRight size={14} />
        </button>
        <small>{itemCount(later.length)}</small>
      </h2> : <div className="queue-heading" data-choosing={choosing && !review}>
        <span role="status">{(term || conditions || review) ? list.length + " / " : ""}{itemCount(later.length)}</span>
        {revision && !!today.savedAt && (!choosing || review) && !!list.length &&
          <button type="button" aria-label={tr("한 개씩 보기")} title={tr("한 개씩 보기")} className="queue-run" disabled={busy} onClick={preview}>
            <BookOpen/><span>{tr("한 개씩 보기")}</span><span className="queue-short">{tr("한 개씩")}</span>
          </button>}
        {!choosing && <button type="button" className="queue-pick" title={tr("북마크에서 고르기")} aria-label={tr("북마크에서 고르기")} onClick={pick}>
          <BookmarkPlus/><span>{tr("북마크에서 고르기")}</span><span className="queue-short">{tr("담기")}</span>
        </button>}
      </div>}
      {!compact && later.length > 0 && (
        <>
        <div className="queue-controls" data-review={review} data-choosing={choosing}>
          {!review && <>
            <div className="queue-search">
              <Search />
              <input ref={searchBox} type="search" value={term} aria-label={tr("나중에 보기 검색")}
                placeholder={tr("제목, 주소, 탭, 카테고리, 태그")}
                onKeyDown={e=>{
                  if (e.nativeEvent.isComposing || e.keyCode===229) return;
                  if (e.key==="Escape" && term) {e.preventDefault();e.stopPropagation();search("");return;}
                  if (e.key==="ArrowDown" && list.length) {
                    e.preventDefault();
                    e.currentTarget.closest("section")?.querySelector<HTMLElement>(choosing ? ".reading input:enabled, .reading a" : ".reading a")?.focus();
                  }
                }}
                onChange={e => search(e.target.value)}/>
              {term && <button type="button" aria-label={tr("검색어 지우기")} onClick={()=>{search("");searchBox.current?.focus();}}><X/></button>}
            </div>
            <select value={order} aria-label={tr("나중에 보기 정렬")} onChange={e=>sort(e.target.value)}>
              <option value="recent">{tr("최근 저장순")}</option>
              <option value="oldest">{tr("오래된 순")}</option>
              <option value="name">{tr("이름순")}</option>
              <option value="site">{tr("사이트순")}</option>
            </select>
            <button type="button" className="queue-filter-toggle" title={tr("필터")} aria-label={tr("필터")} aria-expanded={expanded} data-active={!!conditions} onClick={()=>expand(!expanded)}>
              <SlidersHorizontal/><span>{tr("필터")}</span>{conditions>0 && " "+conditions}
            </button>
          </>}
          {revision && !review && (
            <button type="button" className="queue-multi" aria-label={tr(choosing?"취소":"여러 개 선택")} disabled={busy} aria-pressed={choosing} onClick={()=>{selection.toggle();note("");if (!choosing) expand(false);}}>
              {choosing ? <><X/>{tr("취소")}</> : <><ListChecks/><span>{tr("여러 개 선택")}</span><span className="queue-short">{tr("선택")}</span></>}
            </button>
          )}
          {expanded && !review && <div className="queue-filters">
            <select value={filters.tab} aria-label={tr("저장한 탭")} onChange={e=>filter({...filters,tab:e.target.value})}>
              <option value="">{tr("모든 탭")}</option>
              {page.tabs.filter(tab=>tabs.has(tab.id)||tab.id===filters.tab).map(tab=><option key={tab.id} value={tab.id}>{tab.name}</option>)}
            </select>
            <select value={filters.site} aria-label={tr("저장한 사이트")} onChange={e=>filter({...filters,site:e.target.value})}>
              <option value="">{tr("모든 사이트")}</option>
              {[...sites].sort().map(site=><option key={site} value={site}>{site}</option>)}
            </select>
            {today.savedAt && <select value={filters.period} aria-label={tr("저장 기간")} onChange={e=>filter({...filters,period:e.target.value})}>
              <option value="">{tr("전체 기간")}</option>
              <option value="week">{tr("최근 7일")}</option>
              <option value="month">{tr("저장한 지 30일 이상")}</option>
            </select>}
            {allowVisits && <select value={mode} aria-label={tr("저장 후 방문 기록")} onChange={e=>filter({...filters,visits:e.target.value})}>
              <option value="">{tr("방문 기록 전체")}</option>
              <option value="opened">{tr("저장 후 열어 봄")}</option>
              <option value="unseen">{tr("저장 후 기록 없음")}</option>
            </select>}
            <button type="button" aria-pressed={filters.starred} onClick={()=>filter({...filters,starred:!filters.starred})}>
              <Star/>{tr("즐겨찾기만")}
            </button>
            <button type="button" disabled={!conditions} onClick={()=>filter(noFilter)}>{tr("필터 초기화")}</button>
            {mode && <small>{tr("저장 시각 이후 독에서 연 기록을 기준으로 합니다. 기록을 일시 중지한 동안에는 반영되지 않습니다.")}</small>}
          </div>}
        </div>
        {!expanded && conditions>0 && !review && <div className="queue-active">
          <span>{[page.tabs.find(tab=>tab.id===filters.tab)?.name,filters.site,
            filters.period && tr(filters.period==="week"?"최근 7일":"저장한 지 30일 이상"),
            mode && tr(mode==="opened"?"저장 후 열어 봄":"저장 후 기록 없음"),
            filters.starred && tr("즐겨찾기만")].filter(Boolean).join(" · ")}</span>
          <button type="button" onClick={()=>filter(noFilter)} aria-label={tr("필터 초기화")}><X/></button>
        </div>}
        {selection.interrupted && <div className="queue-conflict">
          <span role="status">{tr("목록이 바뀌어 선택을 해제했습니다.")}</span>
          {!!selection.recoverable && <button type="button" disabled={busy} onClick={()=>{write.reset();selection.recover();note("");}}>
            <Undo2/>{tr("유지된 선택 확인")} · {itemCount(selection.recoverable)}
          </button>}
        </div>}
        {choosing && <div className="queue-controls queue-selection">
            {review && <button type="button" disabled={busy} onClick={()=>{selection.toggle();note("");}}><X/>{tr("취소")}</button>}
            {!review && <button type="button" className="queue-check-all" aria-pressed={selection.all} title={selection.all ? tr("결과 선택 해제") : tr("결과 전체 선택")} disabled={busy || !list.length} onClick={selection.selectResults}>
              {selection.all ? <SquareCheck/> : <Square/>}<span>{selection.all ? tr("결과 선택 해제") : list.length>readLimit ? tr("앞 100개 선택") : tr("결과 전체 선택")}</span>
            </button>}
            <button type="button" disabled={!ids.length || busy} aria-pressed={review} onClick={selection.preview}>
              {review ? tr("계속 선택") : tr("선택만 보기")}
            </button>
            <button type="button" title={tr("Markdown 복사")} aria-label={tr("Markdown 복사")}
              disabled={!ids.length || busy} onClick={copy}><Copy/></button>
            <button type="button" className="queue-done" disabled={!ids.length || busy} onClick={()=>mark(ids)}>
              <Check/>{ids.length}{tr("개 읽음 처리")}
            </button>
            {!review && outside>0 && <div className="queue-outside">
              <span role="status">{tr("검색 밖 선택")} {outside}</span>
              <button type="button" onClick={selection.clearOutside} disabled={busy}>{tr("검색 밖 선택 해제")}</button>
            </div>}
            {(!!selection.skipped || ids.length===readLimit) && <small role="status">{tr("한 번에 100개까지 읽음 처리할 수 있습니다.")}</small>}
            {notice && <small role="status">{notice}</small>}
          </div>}
        </>
      )}
      {mode && !review && unavailable && (visits.isError ?
        <div className="queue-conflict" role="alert">{tr("방문 기록을 불러오지 못했습니다.")}
          <button type="button" disabled={visits.isFetching} onClick={()=>visits.refetch()}>{tr("다시 시도")}</button>
        </div> : <p role="status">{tr("방문 기록을 확인하고 있어요.")}</p>)}
      {readUndo && (
        <div className="task-undo" role="status">
          {readUndo.count}{tr("개를 읽음 처리했습니다.")}
          <button type="button" aria-label={tr("읽음 처리 실행 취소")} disabled={busy} onClick={()=>restoreRead.mutate(readUndo.id)}>
            <Undo2/>{tr("실행 취소")}
          </button>
          {restoreRead.error && <span role="alert">{restoreRead.error.message}</span>}
        </div>
      )}
      {list.map(item=>{
        const checked = active.has(item.id);
        const row = details.get(item.id);
        return (
          <div className="entry reading" key={item.id} data-bookmark-id={item.id} onKeyDown={e=>navigate(e,item.id)}>
            {choosing && <input type="checkbox" aria-label={item.name+" "+tr("읽음 선택")} checked={checked}
              disabled={busy || (!checked && ids.length>=readLimit)}
              onChange={e=>selection.check(item.id,(e.nativeEvent as MouseEvent).shiftKey)}/>}
            <a href={item.url} title={row ? item.name+" · "+row.location+" · "+item.url : item.url} aria-keyshortcuts={compact ? undefined : "Control+Enter Meta+Enter"} target="_blank" rel="noopener noreferrer"
              onClick={e=>recordBookmarkVisit(item.id,e)} onAuxClick={e=>recordBookmarkVisit(item.id,e)}>
              <BookmarkIcon name={item.icon} style={{color:row?.color}}/>
              <span className="queue-link-info">
                <span className="queue-name">{item.name}
                  {!compact && item.favorite && <Star className="queue-star" aria-label={tr("즐겨찾기")} fill="currentColor"/>}
                </span>
                <small>{row ? [row.site,row.location].filter(Boolean).join(" · ") : item.url.split("/")[2] || item.url}</small>
              </span>
              <ArrowUpRight/>
            </a>
            {row?.date && <time dateTime={row.date} title={tr("저장일")+" "+row.date}>{dayLabel(row.date,date)}</time>}
            {!compact && !choosing && <button type="button" className="queue-locate"
              aria-label={item.name+" "+tr("독에서 위치 보기")} title={tr("독에서 위치 보기")+" · Ctrl/⌘ + Enter"}
              onClick={()=>onLocate(item.id)}><MapPin/></button>}
            {!choosing && <button type="button" disabled={busy} title={tr("읽음으로 표시")}
              aria-label={item.name+" "+tr("나중에 보기에서 빼기")} onClick={()=>mark([item.id])}>
              <Check/>
            </button>}
          </div>
        );
      })}
      {compact && later.length>list.length && <button type="button" className="add" onClick={()=>today.open("later")}>
        {tr("남은")} {later.length-list.length}{tr("개 보기")} <ChevronRight size={13}/>
      </button>}
      {!later.length && !today.pending && !today.error && <p>{tr("나중에 읽을 링크를 북마크에서 골라 보세요.")}</p>}
      {!!later.length && !list.length && !unavailable && <div className="queue-empty">
        <p>{tr("일치하는 링크가 없습니다.")}</p>
        <button className="add" onClick={()=>{reset();searchBox.current?.focus();}}>{tr("검색과 필터 지우기")}</button>
      </div>}
      {run && <ReadingPreview today={today} run={run} details={details} close={()=>start(undefined)}
        marked={()=>{if (choosing) selection.toggle();}}/>}
    </>
  );
}
