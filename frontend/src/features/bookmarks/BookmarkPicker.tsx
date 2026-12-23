import {siteName,withinScope,type ShelfScope} from "./shelfScope";
import {ScopeControl,ScopeSummary} from "./ShelfScope";
import {tr} from "../../shared/lib/locale.js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ListChecks, ListOrdered, Plus, Square, SquareCheck, Star, X } from "lucide-react";
import { Dialog } from "../../shared/core/forms";
import type { StartPage } from "../../shared/core/portal";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { bookmarkColor } from "./bookmarkColors.js";
import { selectionLimit } from "./collections.js";
import { readingText } from "./readingQueue.js";
import { useReadingSelection } from "../../modules/personal/useReadingSelection";
import { FavoriteBatch } from "./FavoriteBatch";
import { FavoriteOrder } from "./FavoriteOrder";
import type { Favorites } from "./useFavorite";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";

export function bookmarkChoices(page: StartPage) {
  return page.tabs.flatMap(tab => tab.categories.flatMap(category =>
    category.links.map((link, index) => ({
      ...link, tabId: tab.id, category_id: category.id, site:siteName(link.url),
      tabName:tab.name, categoryName:category.name, displayColor: bookmarkColor(link, index), location: tab.name + " / " + category.name,
    })),
  ));
}

type Props = {
  links: ReturnType<typeof bookmarkChoices>;
  favorite?: Favorites;
  saved?: Set<string>;
  saveMany?: (ids: string[]) => Promise<boolean>;
  busy: boolean;
  error?: string;
  toggle: (id: string) => void;
  close: () => void;
};

export function BookmarkPicker({ links, favorite, saved, saveMany, busy, error, toggle, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [ordering, order] = useState(false);
  const [scope,setScope] = useState("전체");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(60);
  const matchesTerm = textMatcher(query);
  const picked = (link: Props["links"][number]) => saved ? saved.has(link.id) : !!link.favorite;
  const [filters,refine]=useState<ShelfScope>({});
  const narrowed=Object.values(filters).some(Boolean);
  const searched = links.filter(link => matchesTerm(readingText(link, link.location)));
  const results = searched.filter(link=>withinScope(link,filters));
  const count = results.filter(picked).length;
  const groups = [["전체", results.length], ["저장됨", count], ["미저장", results.length-count]] as const;
  const filtered = scope === "전체" ? results : results.filter(link => picked(link) === (scope === "저장됨"));
  const batch = useReadingSelection(saveMany ? links.filter(link=>!picked(link)) : links,
    saveMany ? results.filter(link=>!picked(link)) : filtered,selectionLimit);
  const matches = batch.choosing ? batch.list : filtered;
  const control={links,value:filters,disabled:busy,
    apply:(value:ShelfScope)=>{refine(value);setLimit(60);}};
  const candidates=searched.filter(link=>batch.choosing && saveMany ? !picked(link) :
    scope==="전체" || picked(link)===(scope==="저장됨"));
  function reset(){
    refine({});setScope("전체");setQuery("");setLimit(60);
    requestAnimationFrame(()=>search.current?.focus());
  }
  const reviewFavorites = !!favorite && batch.review;
  function leaveOrder() {
    order(false);
    requestAnimationFrame(()=>dialog.current?.querySelector<HTMLButtonElement>(".favorite-customize")?.focus());
  }
  const title = saved ? "나중에 보기" : "즐겨찾기 관리";

  useEffect(() => {
    dialog.current?.showModal();
    if (matchMedia("(pointer: fine)").matches) search.current?.focus();
  }, []);
  useLayoutEffect(() => { list.current?.scrollTo(0,0); }, [query,scope,filters,batch.choosing,batch.review]);

  // A completed batch may disable or remove the button that had focus.
  // Keep keyboard navigation inside the current step of the native dialog.
  useLayoutEffect(() => {
    const node = dialog.current;
    if (busy || !node?.open || node.contains(document.activeElement)) return;
    if (batch.review) node.querySelector<HTMLButtonElement>(".picker-batch button")?.focus({preventScroll:true});
    else node.focus({preventScroll:true});
  }, [favorite, busy, ordering, batch.choosing, batch.review]);

  return <Dialog ref={dialog} blocked={busy} aria-label={tr(title)} className="shelf-dialog editor-dialog"
    data-later={!!saved} data-ordering={ordering} onClose={close}
    onKeyDown={e=>{
      if (e.key!=="Escape" || e.nativeEvent.isComposing || e.keyCode===229) return;
      if (ordering || batch.choosing) {
        e.preventDefault();
        if (!busy) {
          if (ordering) leaveOrder();
          else if (batch.review) batch.preview();
          else batch.toggle();
        }
      }
    }}>
    <div className="card-heading">
      <h2>{tr(ordering ? "즐겨찾기 순서와 표시" : title)}</h2>
      <button aria-label={tr(title + " 닫기")} disabled={busy} className="icon-button" onClick={() => dialog.current?.close()}>
        <X size={18}/>
      </button>
    </div>
    {ordering ? <FavoriteOrder links={links} back={leaveOrder} close={()=>dialog.current?.close()}/> : <>
    {!batch.review && <>
    <div className="scope-search">
      <label className="shelf-search-label">{tr("북마크 검색")}
      <input ref={search} value={query} type="search"
        onKeyDown={e=>{
          if (e.nativeEvent.isComposing || e.keyCode===229) return;
          if (e.key==="Escape" && query) {
            e.preventDefault();e.stopPropagation();setQuery("");setLimit(60);
          }
          if (e.key==="ArrowDown" && matches.length) {
            e.preventDefault();
            list.current?.querySelector("button")?.focus();
          }
        }} maxLength={120} placeholder={tr("이름, 주소, 탭, 카테고리, 태그")}
        onChange={event => { setQuery(event.currentTarget.value); setLimit(60); }}/>
      </label>
      <ScopeControl {...control} candidates={candidates}/>
    </div>
    <ScopeSummary {...control}/>
    </>}
    {batch.choosing ? <div className="picker-filters picker-batch" role="group" aria-label={tr(favorite ? "여러 개 선택" : "여러 개 담기")}>
      {!batch.review && <button disabled={busy || !matches.length} onClick={batch.selectResults}>
        {batch.all ? tr("결과 선택 해제") : tr("결과 전체 선택")}
      </button>}
      <button disabled={busy || !batch.ids.length} aria-pressed={batch.review} onClick={()=>{batch.preview();setLimit(60);}}>
        {batch.review ? tr("계속 선택") : tr(favorite ? "선택 확인" : "선택만 보기")}
      </button>
      <button disabled={busy} onClick={()=>{batch.toggle();setLimit(60);}}>{tr("취소")}</button>
      {saveMany && <button className="picker-commit" disabled={busy || !batch.ids.length} onClick={async ()=>{
        if (await saveMany?.(batch.ids)) dialog.current?.close();
      }}><Check size={14}/>{batch.ids.length}{tr("개 담기")}</button>}
      {favorite && <small>{scope !== "전체" && !batch.review ? tr(scope)+" · " : ""}{tr("선택")} · {batch.ids.length} / {selectionLimit}</small>}
      {!batch.review && batch.outside>0 && <small role="status">{tr("검색 밖 선택")} {batch.outside}</small>}
      {!batch.review && batch.outside>0 && <button disabled={busy} onClick={batch.clearOutside}>{tr("검색 밖 선택 해제")}</button>}
      {!!batch.skipped && <small role="status">{tr("한 번에 500개까지 선택합니다.")}</small>}
    </div> : <div className="picker-filters" role="group" aria-label={tr("저장 여부")}>
      {groups.map(([name,total])=><button key={name} aria-pressed={scope===name}
        onClick={()=>{setScope(name);setLimit(60);}}>{tr(name)} <small>{total}</small></button>)}
      {favorite && <>
        <button className="favorite-customize" disabled={busy} onClick={()=>order(true)}>
          <ListOrdered size={15}/>{tr("순서와 표시")}</button>
        <button className="picker-multiple" disabled={busy || !filtered.length} onClick={()=>{
          favorite.state.conflict=false;favorite.state.error="";batch.toggle();setLimit(60);
        }}><ListChecks size={15}/>{tr("여러 개 선택")}</button>
      </>}
      {saveMany && <button disabled={busy || saved?.size===links.length} className="picker-multiple"
        onClick={()=>{batch.toggle();setLimit(60);}}><ListChecks size={15}/>{tr("여러 개 담기")}</button>}
    </div>}
    {favorite && reviewFavorites && <FavoriteBatch favorite={favorite} rows={batch.list}/>}
    {error && !reviewFavorites && <p role="alert" className="form-error">{error}</p>}
    <div ref={list} className="shelf-candidates">
      {matches.slice(0, limit).map((link, index) => {
        const selected = batch.choosing ? batch.active.has(link.id) : picked(link);
        const action = batch.choosing ? tr(favorite ? "선택" : "담기 선택") : saved ? (selected ? "나중에 보기에서 빼기" : "나중에 보기에 추가")
          : (selected ? "즐겨찾기 해제" : "즐겨찾기 추가");
        return <button key={link.id} aria-disabled={busy} className="shelf-candidate"
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing || e.keyCode===229 || e.ctrlKey || e.metaKey || e.altKey)return;
            if (!["Home","End","ArrowUp","ArrowDown"].includes(e.key)) return;
            e.preventDefault();e.stopPropagation();
            const i=e.key==="Home"?0:e.key==="End"?matches.length-1:index+(e.key==="ArrowDown"?1:-1);
            if (i < 0) search.current?.focus();
            else if (i < matches.length) {
              if (i >= limit) setLimit(Math.ceil((i+1)/60)*60);
              requestAnimationFrame(()=>list.current?.querySelectorAll("button")[i]?.focus());
            }
          }}
          aria-label={link.name + " " + tr(action)} aria-description={[link.location,link.site].filter(Boolean).join(" · ")} aria-pressed={selected} onClick={e => {
            if (busy) return;
            if (batch.choosing) { batch.check(link.id, e.shiftKey); return; }
            if (scope !== "전체" && matchMedia("(pointer: fine)").matches) search.current?.focus({preventScroll:true});
            toggle(link.id);
          }}>
          <BookmarkIcon name={link.icon} style={{color:link.displayColor}}/>
          <span title={[link.name,link.location,link.site].filter(Boolean).join(" · ")}>
            <strong>{link.name}</strong><small>{link.location}</small>
            {link.site && <small className="scope-site">{link.site}</small>}
          </span>
          {batch.choosing && favorite && picked(link) && <Star size={14} fill="currentColor" aria-label={tr("즐겨찾기")}/>}
          {batch.choosing ? (selected ? <SquareCheck size={17}/> : <Square size={17}/>) :
            saved ? (selected ? <Check size={17}/> : <Plus size={17}/>)
            : <Star size={16} fill={selected ? "currentColor" : "none"}/>}
        </button>;
      })}
    </div>
    {matches.length > limit && <button className="secondary-button shelf-more" onClick={() => setLimit(limit + 60)}>{tr("더 보기")} · {limit} / {matches.length}</button>}
    {!matches.length && <div className="scope-empty" role="status">
      <span>{tr(!links.length?"등록한 북마크가 없습니다.":query||narrowed?"검색 결과가 없습니다.":
        scope==="저장됨" && !(saveMany && batch.choosing)?"저장한 북마크가 없습니다.":"모든 북마크를 저장했습니다.")}</span>
      {(narrowed || query || scope!=="전체") && <button className="secondary-button" onClick={reset}>{tr("검색 초기화")}</button>}
    </div>}
    </>}
  </Dialog>;
}
