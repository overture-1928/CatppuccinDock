import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BookMarked, Check, ChevronRight, Copy, Download, FolderInput, FolderPlus, ListChecks, PanelBottom, Search, Star, Tags, Undo2, X } from "lucide-react";
import { FolderChanges, saveFolder } from "../bookmarks/folders/FolderChanges";
import { useCenter } from "../dock/center/useHub";
import { folderSize, planFolder } from "../bookmarks/bookmarkFolders";
import { ask } from "../../shared/core/confirm";
import { bookmarkFile, downloadText, markdownLinks, selectionLimit, updateSelection } from "../bookmarks/collections";
import { refineSelection, reviewSelection, selectRange, selectionRows } from "./searchSelection";
import { tr } from "../../shared/lib/locale";
import { FavoriteBatch } from "../bookmarks/FavoriteBatch";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";
import "./search-selection.css";

export function useSearchSelection(portal, initial) {
  const [draft, set] = useState(()=>initial ? {ids:initial,review:true,original:"",fromTray:true} : null);
  const ids=useMemo(()=>new Set(draft?.ids),[draft?.ids]);
  const rows=useMemo(()=>selectionRows(portal.tabs,ids),[portal.tabs,ids]);
  const change = patch => set(d=>{
    if(!d) return d;
    const previous=patch.ids ? (patch.ids.length<d.ids.length ? d.ids : null) : d.previous;
    return {...d,previous,skipped:0,...patch};
  });
  return {
    draft, ids, rows,
    start(original,filters) { set({ids:[],original,filters,review:false}); },
    end() { set(null); },
    toggle(items,id,shift) {
      change({...selectRange(draft.ids,items,draft.anchor,id,shift),anchor:id});
    },
    range(items,checked) {
      change({...updateSelection(ids,items.map(item=>item.id),checked),anchor:null});
    },
    remove(id) { change({ids:draft.ids.filter(key=>key!==id),anchor:null}); },
    clear() { change({ids:[],anchor:null}); },
    keep(items) { change({ids:refineSelection(draft.ids,items,true),anchor:null}); },
    exclude(items) { change({ids:refineSelection(draft.ids,items,false),anchor:null}); },
    undo() {
      if(draft.previous) change({ids:selectionRows(portal.tabs,draft.previous).map(row=>row.id),anchor:null});
    },
    clearAnchor() { if (draft?.anchor) change({anchor:null}); },
    review(value) { set(d=>d && {...d,review:value}); },
  };
}

export function StartSelection({ start }) {
  return <button type="button" className="pick-start" aria-keyshortcuts="Alt+M"
    title={tr("여러 개 선택")+" · Alt+M"} onClick={start}><ListChecks size={15}/>{tr("여러 개 선택")}</button>;
}

export function PickBar({ pick, matches, finish, focus, review }) {
  const count=matches.reduce((n,row)=>n+Number(pick.ids.has(row.id)),0);
  const all=count>0 && count===matches.length;
  const outside=pick.ids.size-count;
  return <div className="pick-bar">
    <div className="pick-line">
      <button type="button" onClick={finish}><ArrowLeft size={14}/>{tr("선택 종료")}</button>
      <button type="button" disabled={!matches.length} onClick={()=>{pick.range(matches,!all);focus();}}>
        {all ? tr("결과 선택 해제") : tr("결과 전체 선택")}</button>
      <button type="button" className="pick-accent" disabled={!pick.ids.size} onClick={review}>
        {tr("선택 확인")} · {pick.ids.size}<ChevronRight size={15}/></button>
    </div>
    {pick.draft.previous && <div className="pick-hidden"><small role="status">{tr("선택 해제")} · {pick.draft.previous.length-pick.ids.size}</small>
      <button type="button" onClick={()=>{pick.undo();focus();}}><Undo2 size={14}/>{tr("선택 복원")}</button></div>}
    {outside>0 && <div className="pick-hidden"><small role="status">{tr("검색 밖 선택")} {outside}</small>
      <button type="button" onClick={()=>{pick.keep(matches);focus();}}>{tr("검색 밖 선택 해제")}</button>
    </div>}
    {pick.draft.skipped>0 && <small role="status">{tr("한 번에 500개까지 선택합니다.")}</small>}
  </div>;
}

export function PickRow({ row, text, index, count, position, active, checked, choose, hover }) {
  return <button type="button" className={"search-pick-row portal-search-row"+(active?" active":"")}
    id={"dock-search-option-"+index} role="option" aria-selected={checked}
    aria-posinset={position} aria-setsize={count}
    onPointerMove={hover} onClick={event=>choose(event.shiftKey)}>
    <span className="pick-check" aria-hidden="true">{checked && <Check size={13}/>}</span>
    <BookmarkIcon name={row.icon} style={{color:row.displayColor}}/>
    <span><strong>{row.name}</strong>{text}<span className="search-location">{row.tabName} / {row.categoryName}</span></span>
  </button>;
}

function PickFolder({ rows, canSend, cancel, saved }) {
  const h = useCenter();
  const [original, target] = useState(null);
  const [name, rename] = useState("");
  const [failed, error] = useState(false);
  const first = useRef(null);
  useLayoutEffect(() => {first.current.focus();}, []);
  const existing = original?.ids || [];
  const ids = new Set([...existing, ...rows.map(r=>r.id)]);
  const plan = planFolder(h.settings.folders, original, original?.name || name, ids);
  return <div className="pick-tools pick-folder" onKeyDown={event=>{
    if(event.key==="Escape" && !event.nativeEvent.isComposing && event.keyCode!==229) {
      event.preventDefault();
      if(!h.pending) cancel();
    }
  }}>
    <div className="pick-line">
      <select aria-label={tr("담을 폴더")} value={original?.name || ""} disabled={h.pending}
        onChange={e=>{target(h.settings.folders.find(f=>f.name===e.target.value));error(false);}}
        ref={h.settings.folders.length ? first : null}>
        <option value="">{tr("새 폴더")}</option>
        {h.settings.folders.map(f=><option key={f.name} value={f.name}>{f.name} · {f.ids.length}</option>)}
      </select>
      {!original && <input ref={!h.settings.folders.length ? first : null} disabled={h.pending} maxLength={80}
        placeholder={tr("폴더 이름")} aria-label={tr("폴더 이름")} value={name} onChange={e=>rename(e.target.value)}/>}
    </div>
    {plan.unchanged ? <small role="status">{tr("이미 모두 담겨 있습니다.")}</small> :
      (original || name.trim() || ids.size>folderSize) && <FolderChanges plan={plan}/>}
    {failed && h.notice?.error && <small role="alert">{tr(h.notice.message)}</small>}
    <div className="pick-line">
      <small>{tr("추가")} · {ids.size-existing.length}</small>
      <button type="button" disabled={h.pending} onClick={cancel}>{tr("취소")}</button>
      <button type="button" className="pick-accent" disabled={!canSend || h.pending || !!plan.error || plan.unchanged}
        onClick={async()=>{if(await saveFolder(h,plan)) saved(plan.target.name);else error(true);}}>
        <FolderPlus size={15}/>{tr(original ? "폴더에 추가" : "폴더 만들기")}</button>
    </div>
  </div>;
}

export function PickReview({ favorite, today, pick, tray, back, close }) {
  const hub = useCenter();
  const [stars, manage] = useState(false);
  const starButton = useRef(null);
  const done = useRef(null);
  useLayoutEffect(()=>{ if (stars) done.current?.focus(); },[stars]);
  function finishStars() {
    manage(false);
    requestAnimationFrame(()=>starButton.current?.focus());
  }
  const [folder, showFolder] = useState(false);
  const folderButton = useRef(null);
  function dismissFolder() {
    showFolder(false);
    requestAnimationFrame(()=>folderButton.current?.focus());
  }
  const [format, setFormat]=useState("url");
  const [status, note]=useState("");
  const [working, wait]=useState(false);
  const busy=working || hub.pending || !!favorite.state.busy;
  const [limit, more]=useState(30);
  const first=useRef(null);
  const {rows}=pick;
  const [query,search]=useState("");
  const [duplicates,showDuplicates]=useState(false);
  const [expanded,expand]=useState(null);
  const finder=useRef(null);
  const list=useRef(null);
  const {shown,copies,groups}=useMemo(()=>reviewSelection(rows,query,duplicates),[rows,query,duplicates]);
  const filtering=!!query.trim() || duplicates;
  const findable=!folder&&!stars&&(rows.length>=6 || !!query || groups>0 || duplicates || !!pick.draft.previous);
  useLayoutEffect(()=>{
    expand(null);more(30);
    if(list.current)list.current.scrollTop=0;
  },[query,duplicates]);
  function resetView() {
    expand(null);
    search("");showDuplicates(false);note("");
    requestAnimationFrame(()=>first.current?.focus({preventScroll:true}));
  }
  function refine(mode) {
    if(busy||!shown.length)return;
    if(mode==="copies")pick.exclude(shown.filter(row=>copies.has(row.id)));
    else if(mode==="only")pick.keep(shown);
    else pick.exclude(shown);
    resetView();
  }
  const unsaved=rows.filter(row=>!today.saved.has(row.id));
  async function saveLater() {
    if (!canSend || !unsaved.length) return;
    expand(null);
    wait(true);
    note("");
    const ok=await today.saveLaterMany(unsaved.map(row=>row.id));
    note(ok ? tr("나중에 보기에 담았습니다.")+" · "+unsaved.length : tr("목록을 확인하고 다시 시도하세요."));
    wait(false);
  }
  const missing=pick.ids.size-rows.length;
  const canSend=rows.length>0 && !busy && !missing;
  const changedTray=!pick.draft.fromTray && (tray.widgets.length || tray.links.some(id=>!pick.ids.has(id)));
  useLayoutEffect(()=>{first.current?.focus({preventScroll:true});},[]);
  useLayoutEffect(()=>{
    if (stars && !busy && document.activeElement===document.body) done.current?.focus({preventScroll:true});
  },[stars,busy]);
  async function exportPicked(address) {
    if (!canSend) return;
    if(!address)expand(null);
    wait(true);
    try {
      if (address) {
        await navigator.clipboard.writeText(address);
        note(tr("클립보드에 복사했습니다."));
      } else if (format==="html") {
        downloadText(bookmarkFile(rows),"text/html;charset=utf-8","bookmarks.html");
        note(tr("북마크 HTML을 저장했습니다."));
      } else {
        await navigator.clipboard.writeText(format==="md" ? markdownLinks(rows) : rows.map(row=>row.url).join("\n"));
        note(tr("클립보드에 복사했습니다."));
      }
    } catch { note(tr("저장할 수 없습니다. 주소와 클립보드 권한을 확인하세요.")); }
    finally { wait(false); }
  }
  async function send(kind) {
    if(!canSend || (kind==="move" && rows.length>selectionLimit))return;
    if(changedTray && !await ask(tr("기존 하단바 선택을 지금 고른 북마크로 바꿀까요?")))return;
    tray.select(rows.map(row=>row.id));
    if(kind) tray.open({kind});
    close();
  }
  return <section className="pick-review" data-many={rows.length>=6} aria-label={tr("선택한 북마크")} onKeyDown={event=>{
    if(event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode===229)return;
    if(!busy && !stars && !folder && !filtering && pick.draft.previous && !event.target.closest("input,select,textarea") &&
        (event.ctrlKey||event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase()==="z"){
      event.preventDefault();pick.undo();note("");first.current?.focus();return;
    }
    if(findable && (event.ctrlKey||event.metaKey) && event.key.toLowerCase()==="f"){
      event.preventDefault();finder.current?.select();return;
    }
    if(event.key==="Escape" && expanded){
      event.preventDefault();
      list.current?.querySelector(".pick-entry[aria-expanded=true]")?.focus();
      expand(null);return;
    }
    if(event.key==="Escape" && (query || duplicates)){
      event.preventDefault();
      if(query)search("");else resetView();
      return;
    }
    if (stars && event.key==="Escape") {
      event.preventDefault();
      if(!busy) finishStars();
    }
  }}>
    <div className="pick-review-head">
      <button ref={first} type="button" disabled={busy} onClick={back} aria-label={tr("계속 선택")} title={tr("계속 선택")}><ArrowLeft size={17}/></button>
      <strong>{tr("선택한 북마크")} · {rows.length}</strong>
      <button type="button" disabled={busy || !pick.ids.size || filtering} onClick={()=>{pick.clear();back();}}>{tr("모두 선택 해제")}</button>
      <button type="button" disabled={busy} onClick={close} aria-label={tr("검색 닫기")}><X size={16}/></button>
    </div>
    {missing>0 && <div className="pick-hidden"><small role="alert">{tr("목록에서 사라진 북마크")} {missing}</small>
      <button type="button" onClick={()=>pick.keep(rows)}>{tr("남은 항목만 사용")}</button></div>}
    {findable && <div className="pick-find">
      <div className="pick-query">
        <Search aria-hidden="true" size={15}/>
        <input ref={finder} type="search" autoComplete="off" value={query} disabled={busy}
          placeholder={tr("선택 안에서 검색")} aria-label={tr("선택 안에서 검색")} aria-keyshortcuts="Control+f Meta+f"
          onChange={e=>{search(e.target.value);note("");}}/>
        {query && <button type="button" aria-label={tr("검색어 지우기")} onClick={()=>{search("");finder.current?.focus();}}><X size={14}/></button>}
      </div>
      {(groups>0||duplicates)&&<button type="button" disabled={busy} aria-pressed={duplicates}
        onClick={()=>{showDuplicates(!duplicates);note("");}}>{tr("중복 주소")} · {groups}</button>}
    </div>}
    {findable && pick.draft.previous && !filtering && <div className="pick-undo">
      <small role="status">{tr("선택 해제")} · {pick.draft.previous.length-pick.ids.size}</small>
      <button type="button" disabled={busy} aria-keyshortcuts="Control+z Meta+z" onClick={()=>{pick.undo();note("");first.current?.focus();}}>
        <Undo2 size={14}/>{tr("선택 복원")}
      </button>
    </div>}
    <div className="pick-list" ref={list}>
      {!shown.length && <p role="status">{tr("검색 결과가 없습니다.")}</p>}
      {shown.slice(0,limit).map(row=><div key={row.id} data-copy={duplicates?copies.has(row.id):undefined}>
        <BookmarkIcon name={row.icon}/>
        <span>
          <button type="button" className="pick-entry" aria-expanded={expanded===row.id}
            onClick={()=>{expand(expanded===row.id ? null : row.id);note("");}}>
            <strong dir="auto" title={row.name}>{row.name}</strong>
            <small dir="ltr" title={row.url}>{row.url}</small><small>{row.location}</small>
          </button>
          {expanded===row.id && <span className="pick-row-tools">
            <button type="button" disabled={busy} onClick={()=>exportPicked(row.url)}>
              <Copy size={13}/>{tr("주소 복사")}
            </button>
            {duplicates && <button type="button" disabled={busy} onClick={()=>{
              pick.exclude(rows.filter(other=>other.id!==row.id && other.url.trim()===row.url.trim()));
              resetView();
            }}>{tr("이 항목만 유지")}</button>}
            {status && <small role="status">{status}</small>}
          </span>}
        </span>
        {duplicates && <small className="pick-copy-label">{tr(copies.has(row.id)?"중복":"첫 선택")}</small>}
        {stars && row.favorite && <Star size={15} fill="currentColor" className="favorite-mark" aria-label={tr("즐겨찾기")}/>}
        <button type="button" disabled={busy} aria-label={row.name+" "+tr("선택 해제")}
          onClick={()=>{note("");expand(null);pick.remove(row.id);
            if(pick.ids.size===1)back();
            else if(shown.length===1 || (duplicates && shown.length===2))resetView();
          }}><X size={15}/></button>
      </div>)}
      {shown.length>limit && <button type="button" onClick={()=>more(limit+30)}>{tr("더보기")} · {shown.length-limit}</button>}
    </div>
    {filtering ? <div className="pick-tools pick-refine">
      <div className="pick-line">
        <small role="status">{tr("검색 결과")} · {shown.length} / {rows.length}</small>
        <button type="button" onClick={resetView}>{tr("전체 목록")}</button>
      </div>
      {duplicates ? <>
        <small>{tr("주소가 같은 항목 중 먼저 선택한 하나씩만 남깁니다. 원본 북마크는 유지됩니다.")}</small>
        <div className="pick-line"><button type="button" className="pick-accent" disabled={busy||!copies.size}
          onClick={()=>refine("copies")}>{tr("중복 선택 해제")} · {copies.size}</button></div>
      </> : <div className="pick-line">
        <button type="button" disabled={busy||!shown.length||shown.length===rows.length}
          onClick={()=>refine("exclude")}>{tr("결과 제외")}</button>
        <button type="button" className="pick-accent" disabled={busy||!shown.length||shown.length===rows.length}
          onClick={()=>refine("only")}>{tr("결과만 남기기")}</button>
      </div>}
    </div> : stars ? <div className="pick-tools pick-stars">
      <div className="pick-line"><strong>{tr("즐겨찾기 일괄 편집")}</strong>
        <button ref={done} type="button" disabled={busy} onClick={finishStars}>{tr("완료")}</button></div>
      <FavoriteBatch favorite={favorite} rows={rows} disabled={!canSend}/>
    </div> : folder ? <PickFolder rows={rows} canSend={canSend} cancel={dismissFolder} saved={name=>{
      note(tr("폴더에 담았습니다.")+" · "+name);
      dismissFolder();
    }}/> : <div className="pick-tools">
      <div className="pick-line pick-exports">
        <select value={format} aria-label={tr("내보내기 형식")} onChange={e=>{note("");setFormat(e.target.value);}}>
          <option value="url">{tr("주소 목록")}</option><option value="md">Markdown</option>
          <option value="html">{tr("북마크 HTML")}</option>
        </select>
        <button type="button" disabled={!canSend} onClick={()=>exportPicked()}>
          {format==="html"?<><Download size={15}/>{tr("HTML 저장")}</>:<><Copy size={15}/>{tr("복사")}</>}</button>
        <button ref={starButton} type="button" disabled={!canSend} onClick={()=>{
          favorite.state.conflict=false;favorite.state.error="";note("");expand(null);manage(true);
        }}><Star size={15}/>{tr("즐겨찾기")}</button>
        {today.enabled && today.laterRevision && <button type="button" className="pick-later"
          disabled={!canSend || today.write.isPending}
          onClick={unsaved.length ? saveLater : ()=>{close();today.open("later");}}>
          <BookMarked size={15}/>{unsaved.length ? tr("나중에 보기")+" · "+unsaved.length : tr("나중에 보기 열기")}
        </button>}
      </div>
      {status && !expanded ? <small role="status">{status}</small> : today.enabled && today.laterRevision && unsaved.length<rows.length &&
        <small>{tr("이미 담은 북마크")} {rows.length-unsaved.length}{tr("개")}</small>}
      <div className="pick-line pick-send">
        <button ref={folderButton} type="button" onClick={()=>{note("");expand(null);showFolder(true);}} disabled={!canSend}>
          <FolderPlus size={15}/>{tr("폴더에 담기")}</button>
        <button type="button" onClick={()=>send("move")} disabled={!canSend || rows.length>selectionLimit}><FolderInput size={15}/>{tr("이동")}</button>
        <button type="button" onClick={()=>send("group")} disabled={!canSend}><Tags size={15}/>{tr("태그")}</button>
        <button type="button" className="pick-accent" onClick={()=>send(null)} disabled={!canSend}><PanelBottom size={15}/>{tr("하단바에 두기")}</button>
      </div>
    </div>}
  </section>;
}
