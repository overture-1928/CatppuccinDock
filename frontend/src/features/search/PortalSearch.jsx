import { SearchScopes } from "./SearchScopes";
import { useSettingsMatches } from "./useSettingsMatches";
import {itemCount,language,tr} from "../../shared/lib/locale.js"
import {parseLens} from "../widgets/templates/lenses"
import {Natural} from "../widgets/templates/Lenses"
import {keepBranch, SaveBranch} from "../operations/release/Branch"
import {Refine, ResultActions, GridPreview} from "../dock/navigation/Search"
import {ranked, intersect, readGrid, preferred} from "../workspace/research/query"
import {featureResults,safeRead} from "../dock/companion/changes";
import {remember} from "../../shared/core/storage";
import {useCompanion} from "../dock/companion/context";
import {useCommands} from "../studio/Commands"
import {QuickCommand} from "../calendar/meetings/Planning"
import {parseCommand} from "../dock/panels/logic"
import { useMemo, useState } from "react";
import { CornerLeftUp, Delete, Pencil, SlidersHorizontal } from "lucide-react";
import { PickBar, PickReview, PickRow, StartSelection, useSearchSelection } from "./SearchSelection";
import { extendWindow, firstPage, stepResult } from "./searchSelection";
import { BookmarkFilters } from "./BookmarkFilters";
import { defaults, filterLinks } from "../bookmarks/bookmarkFilters";
import {runtime as performanceStore} from "../dock/navigation/runtime"
import {SearchLink} from "../integrations/bindings/Connections"
import { Universal } from "../dock/center/Bridge";
import {pin} from "../studio/core"
import { useCenter } from "../dock/center/useHub";
import { useEffect, useLayoutEffect, useRef, Fragment } from "react";
import { useFormState, useChange, afterRender, classes, Dialog } from "../../shared/core/forms";
import { ArrowUpRight, Folder, Globe2, LocateFixed, Search, Star, X } from "lucide-react";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";
import { api } from "../../shared/lib/api.js";
import {SongSearch} from "../music/library/MusicFaces";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { findBookmarks, noteExcerpt, isUrl, parseQuery, suggestionProvider, webUrl } from "./search.js";
import { recordBookmarkVisit } from "../bookmarks/bookmarkActivity.js";
function NoteMatch({note,query}) {
  if (!note) return null;
  const {before,match,after} = noteExcerpt(note,query);
  return <small className="search-note-match">{before}{match && <mark>{match}</mark>}{after}</small>;
}
export default function PortalSearch(props) {
  const [filters,setFilters]=useState(()=>props.branch?.filters??(props.initialTab?{...defaults,tab:props.initialTab}:null));
  const [source,freeze]=useState(props.branch?.source??null),[subtract,remove]=useState(!!props.branch?.subtract),[target,act]=useState(null),[table,grid]=useState(null)
  function back(){act(null);grid(null);input.current?.focus()}
  const hub=useCenter(), companion=useCompanion();
  const canPick=!!hub?.ready && !!hub.desk?.prefs && !hub.forge.masked && !hub.shield;
  const pick=useSearchSelection(props.portal,canPick ? props.branch?.selectLinks : null);
  const picking=canPick && !!pick.draft;
  const reviewing=picking && pick.draft.review;
  const privateMode = filters !== null || !!pick.draft;
  const noteMode = filters?.scope === "notes";
  const dialog = useRef(null);
  const input = useRef(null);
  const { state, toggle } = props.favorite;
  const ui = useFormState(() => ({
    query: props.branch?.query||"",
    active: -1,
    start: 0,
    limit: firstPage,
    suggestions: [],
    composing: false,
  }));
  const runtime = useRef({
    timer: undefined,
    request: undefined,
    generation: 0,
    cache: new Map(),
  }).current;
  function switchScope(){
    freeze(null);remove(false);back()
    if (privateMode && !picking) ui.query="";
    else if (!privateMode && scope==="북마크") ui.query=term;
    ui.active=-1;
    ui.suggestions=[];
    setFilters(filters?null:{...defaults});
    input.current?.focus();
  }
  function startPick(){
    pick.start(ui.query, filters);
    if (!privateMode && scope==="북마크") ui.query=term;
    ui.suggestions=[];
    ui.active=-1;
    input.current?.focus();
  }
  function showReview() {
    runtime.resultOffset=dialog.current?.querySelector(".portal-search-results")?.scrollTop||0;
    pick.review(true);
  }
  function continuePicking() {
    pick.review(false);
    afterRender(()=>{
      input.current?.focus({preventScroll:true});
      const list=dialog.current?.querySelector(".portal-search-results");
      if(list)list.scrollTop=runtime.resultOffset||0;
    });
  }
  function finishPick() {
    // Never pass terms typed during local selection to a suggestion provider.
    setFilters(pick.draft.filters??null);
    ui.query=pick.draft.original;
    ui.active=-1;
    pick.end();
    input.current?.focus();
  }
  const scopes=["전체","북마크","앱","설정","서비스","음악"];
  const aliases={features:"기능",apps:"앱",settings:"설정",services:"서비스",bookmarks:"북마크",music:"음악"};
  const reserved=key=>Object.hasOwn(props.portal.search.engines,key)||hub?.extra?.engines?.some(engine=>engine.key===key);
  const bang=ui.query.match(/^!(기능|앱|설정|서비스|북마크|음악|features|apps|settings|services|bookmarks|music)(?:\s+|$)/);
  const key=bang?.[1];
  const useScope=!!key && (!Object.hasOwn(aliases,key) || !reserved(key));
  const scope=privateMode?"":useScope?(aliases[key]||key):"전체";
  const rawTerm=scope && useScope ? ui.query.slice(bang[0].length) : ui.query;
  const term=rawTerm.trim();
  const onlyFeatures=["기능","앱","설정","서비스"].includes(scope);
  function launch(){
    if (ui.composing || pick.draft || table || target) return;
    props.launch({
      query:rawTerm,
      filter:privateMode || scope==="북마크" ? "link" : scope==="앱" ? "app" : scope==="설정" ? "settings" : scope==="서비스" ? "service" : "all",
      origin:{query:ui.query,filters,source,subtract},
    });
  }
  function changeScope(name){
    const alias=language()==="en" && Object.keys(aliases).find(key=>aliases[key]===name&&!reserved(key));
    ui.query=(name==="전체"?"":"!"+(alias||name)+" ")+term;
    ui.active=-1;ui.suggestions=[];act(null);grid(null);searchSongs("");input.current?.focus();
  }
  const showCommands=!privateMode && !ui.composing && scope!=="서비스" && scope!=="설정";
  const commands=useCommands(showCommands&&(!ui.query.startsWith("!")||onlyFeatures)?term:"",showCommands&&onlyFeatures,scope);
  const directoryOn=!privateMode && !ui.composing && !!hub?.ready &&
    (scope==="서비스" || scope==="설정" || !!term && (scope==="기능" || scope==="전체" && !ui.query.startsWith("!")));
  const directory=useSettingsMatches(hub?.owner,term,directoryOn,
    (scope==="서비스"||scope==="설정") && !hub?.shield && !hub?.forge?.masked,scope==="서비스");
  const directoryLimit=scope==="전체" ? 3 : 12;
  const settingActions=directory.rows.slice(0,directoryLimit).map(row=>({
    type:"feature",key:"settings:"+row.key,label:row.name,section:row.hint,run:row.run,icon:row.icon,
    group:onlyFeatures ? tr(row.kind==="connection"?"저장한 연결":row.kind==="service"?"서비스 연동":"설정") : undefined,
  }));
  const servers=!privateMode&&hub?.ready&&companion.show&&!hub.forge.masked&&!hub.shield&&!ui.composing&&
    (scope==="서비스"||scope==="전체"&&term&&!ui.query.startsWith("!"))?
    hub.services.filter(s=>textMatcher(term)(s.name+" "+s.provider)).map(s=>({
      type:"feature",label:s.name,section:tr("서비스")+" · "+s.provider,key:"service-"+s.id,group:scope==="서비스"?tr("서비스 상태"):undefined,
      run:()=>companion.show({tab:"서비스 분석",server:s.id})
    })):[];
  const folders = useMemo(() => {
    if (!canPick || privateMode || ui.composing || !term ||
        !(scope==="북마크" || (scope==="전체" && !ui.query.startsWith("!")))) return [];
    const match = textMatcher(term);
    return hub.settings.folders.filter(folder=>match(folder.name)).map(folder=>({
      type:"folder", key:"folder-"+folder.name, folder,
    }));
  },[canPick,privateMode,scope,term,ui.query,ui.composing,hub?.settings?.folders]);
  const track=companion.visits?.enabled&&!privateMode&&!hub?.shield&&!hub?.forge?.masked;
  useEffect(()=>{
    if(companion.receive)companion.receive(!privateMode&&!hub?.shield&&!hub?.forge?.masked&&!ui.composing?{query:ui.query.slice(0,180)}:null);
  },[ui.query,ui.composing,privateMode,hub?.shield,hub?.forge?.masked,companion.receive]);
  const frequencyKey=companion.visits?.key+":commands";
  const counts=track&&onlyFeatures?safeRead(frequencyKey,{}):{};
  const favorites=[...(hub?.desk?.prefs?.feature_pins||[]),...(companion.data?.tiles||[]).filter(t=>t.favorite).map(t=>"app:"+t.id)];
  const features=scope==="서비스"?[...servers,...settingActions]:privateMode||scope==="북마크"?[]:
    onlyFeatures?featureResults(commands,settingActions,term,counts,favorites):[...commands,...servers.slice(0,3),...settingActions];
  let matches;
  const derived = {
    get webTarget() {
      return props.portal.search.openMode === "new_tab" ? "_blank" : "_self";
    },
    get parsed() {
      if (privateMode) return {query:ui.query.trim(),explicit:false,engine:null};
      return parseQuery(ui.query, engines, props.portal.search.default || "d");
    },
    get provider() {
      return suggestionProvider(derived.parsed.engine);
    },
    get matches() {
      if (matches) return matches;
      let found=baseMatches;
      if (!onlyFeatures&&!derived.parsed.explicit&&!noteMode&&!hub?.forge?.masked)
        found=ranked(found,()=>findBookmarks(props.portal.tabs,""),scope==="북마크"?term:derived.parsed.query,hub?.desk?.prefs?.utility,props.portal.recentBookmarks)
      matches=filters?filterLinks(found,filters,{
        saved:hub?.today?.enabled && hub.today.laterRevision && !hub.shield && !hub.forge.masked ? hub.today.saved : null,
        recent:props.portal.recentBookmarks||[],statuses:hub?.statuses,monitors:hub?.monitors,
        bindings:{...hub?.extra?.bindings,...hub?.studio?.data?.bindings},
      }):found;
      matches=intersect(matches,source,subtract,!!ui.query.trim()||Object.entries(defaults).some(([k,v])=>filters&&filters[k]!==v))
      if(term&&hub?.ready&&!privateMode&&!hub.shield&&!hub.forge.masked&&!ui.composing&&scope==="전체"){
        const related=new Set((hub.linkup?.data?.profiles||[]).filter(p=>p.servers.includes(companion.server)).map(p=>p.link));
        const date=hub.board.view==="today"?hub.today.selectedDate:"";
        const song=hub.music?.playing?hub.music:null;
        const hints=[date,song?.artist,song?.title].filter(Boolean).map(s=>s.toLowerCase());
        const rank=item=>Number(related.has(item.id))*3+Number(hints.some(t=>[item.name,item.url,item.categoryName,...(item.tags||[])].join(" ").toLowerCase().includes(t)));
        if(hints.length||related.size)matches=matches.map(row=>({row,rank:rank(row)})).sort((a,b)=>Number(b.row.score===5)-Number(a.row.score===5)||b.rank-a.rank).map(v=>v.row);
      }
      return matches;
    },
    get bookmarks() {
      return derived.matches.slice(ui.start, ui.limit);
    },
    get validQuery() {
      return scope==="전체" && !onlyFeatures && !privateMode && !/^!ai(?:\s|$)/i.test(ui.query) && !!derived.parsed.query;
    },
    get directUrl() {
      return !derived.parsed.explicit && isUrl(derived.parsed.query)
        ? /^https?:\/\//i.test(derived.parsed.query)
          ? derived.parsed.query
          : "https://" + derived.parsed.query
        : "";
    },
    get actions() {
      return [
        ...derived.bookmarks.map((item) => ({
          type: "bookmark",
          key: item.id,
          url: item.url,
          ...item,
        })),
        ...folders,
        ...features,
        ...(derived.validQuery
          ? [
              {
                type: "web",
                key: "web",
                url: derived.directUrl || webUrl(engines, derived.parsed.engine, derived.parsed.query),
              },
            ]
          : []),
        ...(privateMode?[]:ui.suggestions).map((text, index) => ({
          type: "suggestion",
          key: `suggestion-${index}`,
          text,
          url: webUrl(engines, derived.provider, text),
        })),
      ];
    },
    get webIndex() {
      return derived.bookmarks.length+folders.length+features.length;
    },
    get firstSuggestionIndex() {
      return derived.webIndex + (derived.validQuery ? 1 : 0);
    },
  };
  function updateQuery(event) {
    act(null);grid(null);searchSongs("")
    if(hub?.owner&&event.target.value)performanceStore(hub.owner).start("search")
    ui.query = event.target.value;
  }
  function finishComposition(event) {
    ui.composing = false;
    updateQuery(event);
  }
  const musicMode=!privateMode && hub?.ready && !hub?.forge?.masked && !hub?.shield && scope==="음악";
  const [songQuery,searchSongs]=useState("");
  useChange([canPick],()=>{ if (!canPick && pick.draft) close(); });
  function playSong(track){
    close();
    hub.desk.setCue({action:"single",track});
    if(!document.querySelector('.music[data-tool="music"]')||document.querySelector('.home-layout[data-folded="true"] .music'))hub.openTool("music");
  }
  useEffect(()=>{if(hub?.owner&&!ui.composing&&ui.query)performanceStore(hub.owner).paint("search")},[ui.query,ui.composing,hub?.owner])
  const buttonRef=useRef(null)
  const command=!privateMode&&hub?.desk?.prefs&&parseCommand(ui.query,hub.date)
  const [ordinary,dismiss]=useState(null)
  const lens=!privateMode&&!ui.composing&&!command&&hub?.ready&&!hub.forge.masked&&!hub.shield&&ordinary!==ui.query&&parseLens(ui.query,hub.date,hub.page.clock.timezone||"Asia/Seoul")
  const extra = hub?.extra;
  const hidden = hub?.forge?.masked && hub.forge.desk?.mask?.includes("notes");
  const notes = hidden ? {} : extra?.notes || {};
  function edit(id) {
    const item = hub.raw.tabs.flatMap(t=>t.categories).flatMap(c=>c.links).find(l=>l.id===id);
    if (item) hub.quickAdd({kind:"bookmark", item});
  }
  const engines = { ...props.portal.search.engines,yt:["https://www.youtube.com/results?search_query=","YouTube"],gh:["https://github.com/search?q=","GitHub"],...Object.fromEntries((extra?.engines??[]).map(e=>[e.key,[e.url,e.name]])) };
  const searchTerm=scope==="북마크"?term:derived.parsed.query;
  const skipBookmarks=onlyFeatures||derived.parsed.explicit;
  const noteSource=noteMode?notes:null;
  const baseMatches=useMemo(()=>skipBookmarks ? [] : findBookmarks(props.portal.tabs,searchTerm,noteSource),
    [skipBookmarks,props.portal.tabs,searchTerm,noteSource]);
  const opener = useRef(document.activeElement);
  function close() {
    props.onClose?.();
  }
  function canComplete(text) {
    return (
      text.length >= 2 &&
      text.length <= 120 &&
      // eslint-disable-next-line no-control-regex -- Never send control characters to suggestion providers.
      !/[./:@?#\\\x00-\x1f]/.test(text) &&
      !text.toLowerCase().startsWith("localhost")
    );
  }
  function navigate(action) {
    if (!action) return;
    if (action.type==="folder") { close(); hub.setFolder(action.folder); return; }
    if (action.type==="feature"){
      const key=action.identity||action.pin;
      if(key&&track){
        const usage=safeRead(frequencyKey,{});
        remember(frequencyKey,JSON.stringify({...usage,[key]:(Number(usage[key])||0)+1}));
      }
      keepBranch(hub,ui.query,filters);close();action.run();return}
    if (action.type === "bookmark") recordBookmarkVisit(action.id);
    const newTab =
      action.type === "bookmark" ||
      (derived.webTarget === "_blank" && !(action.type === "web" && derived.directUrl));
    if (newTab) window.open(action.url, "_blank", "noopener,noreferrer");
    else window.location.assign(action.url);
  }
  function submit() {
    if (ui.active<0&&command&&buttonRef.current) return buttonRef.current.click()
    navigate(
      ui.active >= 0 ? derived.actions[ui.active] : privateMode||onlyFeatures||scope==="북마크" ? derived.actions[0] : derived.actions.find((item) => item.type === "web"),
    );
  }
  function acceptSuggestion(text) {
    const {explicit,engine}=derived.parsed;
    ui.query=((explicit?"!"+engine+" ":"")+text).slice(0,200);
    ui.active=-1;
    input.current?.focus();
    afterRender(()=>input.current?.setSelectionRange(ui.query.length,ui.query.length));
  }
  function revealActive() {
    afterRender(()=>dialog.current?.querySelector("#dock-search-option-"+ui.active)
      ?.scrollIntoView({block:"nearest",inline:"nearest"}));
  }
  function keydown(event) {
    if (event.nativeEvent.isComposing || ui.composing || event.keyCode === 229) return;
    if(event.altKey && event.key.toLowerCase()==="m" && canPick && !picking && !target && !table && !onlyFeatures && !musicMode && !derived.parsed.explicit) {
      event.preventDefault();
      startPick();
      return;
    }
    if(event.altKey&&!privateMode&&/^[1-6]$/.test(event.key)){event.preventDefault();changeScope(scopes[+event.key-1]);return;}
    if(musicMode){
      if(event.key==="Enter"){
        event.preventDefault();
        const query=term.slice(0,120);
        if(query===songQuery)dialog.current.querySelector("[data-song]")?.click();
        else searchSongs(query);
      }
      if(event.key==="ArrowDown"){event.preventDefault();dialog.current.querySelector("[data-song]")?.focus();}
      return;
    }
    if (!target && !table && !privateMode && ui.suggestions.length && derived.validQuery) {
      if (event.altKey && event.key==="ArrowDown") {
        event.preventDefault();
        ui.active=derived.firstSuggestionIndex;
        revealActive();
        return;
      }
      const completion=ui.suggestions[ui.active-derived.firstSuggestionIndex];
      if (event.key==="Tab" && !event.shiftKey && completion) {
        event.preventDefault();
        acceptSuggestion(completion);
        return;
      }
    }
    if(!picking&&!event.shiftKey&&event.key==="Tab"&&ui.active>=0&&hub?.desk?.prefs&&!hub.forge.masked){
      const row=derived.actions[ui.active]
      if(["bookmark","feature"].includes(row?.type)){event.preventDefault();act(row);return}
    }
    if(target||table){if(event.key==="Enter")event.preventDefault();return}
    if (["ArrowDown","ArrowUp","PageDown","PageUp"].includes(event.key)) {
      event.preventDefault();
      const next = stepResult({
        start:ui.start,end:ui.limit,total:derived.matches.length,
        active:ui.active,extras:derived.actions.length-derived.bookmarks.length,
      },event.key);
      ui.start=next.start;
      ui.limit=next.end;
      ui.active=next.active;
      revealActive();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (picking) {
        if ((event.ctrlKey || event.metaKey) && pick.ids.size) showReview();
        else {
          const row=derived.bookmarks[Math.max(ui.active,0)];
          if (row) {
            if(ui.active<0) ui.active=0;
            pick.toggle(derived.matches,row.id,event.shiftKey);
          }
        }
        return;
      }
      if(lens&&ui.active<0){dialog.current?.querySelector(".hz-natural input")?.focus();return}
      if (event.ctrlKey || event.metaKey) {
        const link = derived.bookmarks[Math.max(ui.active, 0)];
        if (link) props.onLocate(link.id);
        return;
      }
      submit();
    }
  }
  function loadMore(direction) {
    const next=extendWindow(ui.start,ui.limit,derived.matches.length,direction);
    const list=dialog.current?.querySelector(".portal-search-results");
    const anchor=direction>0 ? ui.limit : ui.start-1;
    ui.start=next.start;
    ui.limit=next.end;
    ui.active=-1;
    afterRender(()=>list?.querySelector("#dock-search-option-"+(anchor-next.start))?.scrollIntoView({block:"nearest"}));
  }
  useChange([ui.query, derived.provider, ui.composing,filters,picking,source,subtract], () => {
    ui.active = -1;
    ui.start = 0;
    ui.limit = firstPage;
    pick.clearAnchor();
    const list=dialog.current?.querySelector(".portal-search-results");
    if(list)list.scrollTop=0;
    ui.suggestions = [];
    clearTimeout(runtime.timer);
    runtime.request?.abort();
    runtime.generation++;
    const text = derived.parsed.query;
    const engine = derived.provider;
    if (scope!=="전체"||musicMode||lens||preferred(hub?.desk?.prefs?.utility?.calls,text)||preferred(hub?.desk?.prefs?.utility?.keywords,text)||onlyFeatures || command || privateMode || ui.composing || /^!ai(?:\s|$)/i.test(ui.query) || !engine || !canComplete(text)) return;
    const revision = runtime.generation;
    const now = Date.now();
    const folded = text.toLocaleLowerCase();
    const key = engine + ":" + folded;
    for (const [k,entry] of runtime.cache) if(entry.expires <= now) runtime.cache.delete(k);
    const exact = runtime.cache.get(key);
    if(exact) { ui.suggestions = exact.rows; return; }
    // Reuse only matching completions in this dialog and from this engine.
    for (let i=folded.length-1; i>=2; i--) {
      const hit = runtime.cache.get(engine+":"+folded.slice(0,i));
      if (!hit) continue;
      ui.suggestions = hit.rows.filter(v=>v.toLocaleLowerCase().startsWith(folded)&&v.toLocaleLowerCase()!==folded);
      if(ui.suggestions.length) break;
    }
    runtime.timer = setTimeout(async () => {
      runtime.request = new AbortController();
      try {
        const data = await api("search/suggestions", {
          method: "POST",
          body: JSON.stringify({
            query: text,
            provider: engine,
          }),
          signal: runtime.request.signal,
        });
        if (revision !== runtime.generation) return;
        if(!data.available)return;
        const rows=data.suggestions.filter(item=>item.toLocaleLowerCase()!==folded);
        runtime.cache.set(key,{rows,expires:Date.now()+60000});
        if(runtime.cache.size>48)runtime.cache.delete(runtime.cache.keys().next().value);
        // Do not replace a completion under the keyboard or pointer.
        if(ui.active<derived.firstSuggestionIndex)ui.suggestions=rows;
      } catch {
        /* Suggestions are optional; bookmark and web search remain available. */
      }
    }, 110);
  });
  useEffect(() => {
    const element = dialog.current;
    state.error = "";
    element.showModal();
    const focusFrame = requestAnimationFrame(() => input.current?.focus());
    return () => {
      cancelAnimationFrame(focusFrame);
      clearTimeout(runtime.timer);
      runtime.request?.abort();
      runtime.generation++;
      element.close();
      opener.current?.focus();
    };
  }, []);
  // Loading saved connections can insert rows before a keyboard selection.
  // Preserve the destination instead of leaving Enter on a different action.
  const cursor=useRef(null);
  useLayoutEffect(()=>{
    const prev=cursor.current;
    if(ui.active<0){cursor.current=null;return;}
    const actions=derived.actions;
    if(prev && prev.index===ui.active && prev.query===ui.query && prev.rows!==directory.rows){
      const next=actions.findIndex(row=>row.type===prev.type && row.key===prev.key);
      if(next!==ui.active){
        ui.active=next;
        if(next>=0)revealActive();
      }
    }
    const row=actions[ui.active];
    cursor.current=row ? {index:ui.active,type:row.type,key:row.key,query:ui.query,rows:directory.rows} : null;
  });
  const suggestionsVisible=!privateMode&&!target&&!table&&!musicMode&&!ui.composing&&derived.validQuery&&!!derived.provider&&ui.suggestions.length>0;
  const preview=!picking&&!table&&!target&&!musicMode&&ui.active>=0?derived.actions[ui.active]:null;
  return (
    <Dialog
      ref={dialog}
      blocked={reviewing && (hub.pending || !!state.busy)}
      aria-label={tr("북마크·웹 통합 검색")}
      className="portal-search"
      data-picking={picking}
      data-review={reviewing}
      onKeyDown={event=>{
        if (event.defaultPrevented || event.nativeEvent.isComposing || ui.composing || event.keyCode===229 ||
            event.target.closest("dialog")!==event.currentTarget) return;
        if ((event.ctrlKey||event.metaKey) && !event.altKey && event.key.toLowerCase()==="k") {
          event.preventDefault();
          if (!event.repeat) launch();
          return;
        }
        if (event.key!=="Escape") return;
        event.preventDefault();
        if (reviewing && (hub.pending || state.busy)) return;
        if (reviewing) continuePicking();
        else if(picking) finishPick();
        else if(target||table) back();
        else close();
      }}
      onCancel={(event) => {
        event.preventDefault();
        if(target||table)back();else close(event);
      }}
    >
      {reviewing ? <PickReview favorite={props.favorite} today={hub.today} pick={pick} tray={hub.desk.tray} back={continuePicking} close={close}/> : <>
      <div className="portal-search-header">
        <Search size={21} />
        <input
          ref={input}
          value={ui.query}
          type="search"
          role="combobox"
          spellCheck="false"
          autoComplete="off"
          maxLength={200}
          placeholder={musicMode?tr("!음악 곡명 또는 가수"):noteMode?tr("북마크 메모에서 찾기"):privateMode?tr("내 북마크에서 찾기"):tr("북마크·앱 기록·웹 검색 또는 !ai 질문")}
          aria-label={tr("검색어")}
          aria-autocomplete="list"
          aria-controls="dock-search-results"
          aria-expanded="true"
          aria-activedescendant={ui.active >= 0 ? `dock-search-option-${ui.active}` : undefined}
          onPaste={e=>{
            if(picking||!hub?.desk?.prefs||hub.forge.masked)return
            const raw=e.clipboardData.getData("text/plain")
            if(!/[\r\n]/.test(raw.trim())||!/[\t,;]/.test(raw))return
            e.preventDefault()
            const parsed=readGrid(raw)
            ui.query="";act(null);grid(parsed||{error:true})
          }}
          onChange={updateQuery}
          onCompositionStart={() => {
            ui.composing = true;
          }}
          onCompositionEnd={finishComposition}
          onKeyDown={keydown}
        />
        {ui.query && (
          <button
            type="button"
            aria-label={tr("검색어 지우기")}
            title={tr("검색어 지우기")}
            className="query-clear clear-term"
            onClick={() => {
              ui.query = "";
              input.current.focus();
            }}
          >
            <Delete size={16}/><span>{tr("지우기")}</span>
          </button>
        )}
        <button type="button" className="query-clear scope-toggle" aria-label={tr("북마크 필터")} title={tr("북마크 필터")} aria-pressed={!!filters} onClick={switchScope}>
          <SlidersHorizontal size={16}/>
        </button>
        <button type="button" aria-label={tr("검색 닫기")} className="search-close" onClick={close}>
          <X size={19} />
        </button>
      </div>
      {!privateMode&&hub?.ready&&!table&&!target&&<SearchScopes
        groups={Object.fromEntries(scopes.map(name=>[name,name]))} active={scope} select={changeScope}/>}
      {onlyFeatures && directory.error && <div className="launch-warning" role="alert">
        {tr("설정이나 연결 목록을 불러오지 못했습니다.")}
        <button type="button" onClick={()=>{input.current?.focus();directory.retry();}}>{tr("다시 시도")}</button>
      </div>}
      {suggestionsVisible && <div className="search-completions" aria-label={tr("자동완성")} role="group">
        <small title={engines[derived.provider]?.[1]}>{tr("자동완성")}</small>
        <div key={ui.query} className="completion-strip">
          {ui.suggestions.map((text,i)=>{
            const index=derived.firstSuggestionIndex+i;
            return <div className="completion-choice" key={text} data-current={ui.active===index}>
              <a id={"dock-search-option-"+index} role="option" aria-selected={ui.active===index}
                title={text} href={webUrl(engines,derived.provider,text)} target={derived.webTarget}
                rel={derived.webTarget==="_blank"?"noopener noreferrer":undefined}
                onPointerMove={e=>{if(e.pointerType==="mouse")ui.active=index;}}>{text}</a>
              <button type="button" aria-label={text+" "+tr("검색창에 입력")} title={tr("검색창에 입력")+" · Tab"}
                onClick={()=>acceptSuggestion(text)}><CornerLeftUp size={14}/></button>
            </div>;
          })}
        </div>
      </div>}
      {musicMode?<div className="cp-results cp-song-search" id="dock-search-results">
        <small>{tr("!음악 · Enter로 검색하고 ↓ 키로 선택하세요.")}</small>
        {songQuery&&<SongSearch inputRef={input} term={songQuery} play={playSong}/>}
      </div>:table?(table.error?<div className="hz-actions dk-body"><small>열 이름을 포함해 최대 2,000행, 40열, 25만 자까지 붙여 넣을 수 있습니다. 구분자와 따옴표를 확인하세요.</small><button type="button" onClick={back}>결과로</button></div>:<GridPreview table={table} back={back} close={close}/>):target?<ResultActions target={target} back={back} close={close} navigate={navigate} query={derived.parsed.query}/>:<>
      {filters&&<BookmarkFilters selecting={picking} portal={props.portal} hub={hub} filters={filters} set={setFilters} exit={switchScope} focus={()=>input.current?.focus()}/>}
      {filters&&!picking&&hub?.desk?.prefs&&!hub.forge.masked&&<Refine source={source} subtract={subtract} remove={remove} reset={()=>{freeze(null);remove(false)}} rows={derived.matches} freeze={()=>{freeze(derived.matches);remove(false);setFilters({...defaults});ui.query="";input.current?.focus()}} choose={()=>{hub.desk.tray.select(derived.matches.map(l=>l.id));close()}}/>}
      {picking && <PickBar pick={pick} review={showReview} matches={derived.matches} finish={finishPick} focus={()=>input.current?.focus()}/>}
      <QuickCommand command={command} buttonRef={buttonRef} close={close}/>
      <div className="cp-search-body">
      <div id="dock-search-results" role="listbox" aria-multiselectable={picking||undefined}
        aria-owns={suggestionsVisible?ui.suggestions.map((_,i)=>"dock-search-option-"+(i+derived.firstSuggestionIndex)).join(" "):undefined}
        aria-label={tr("검색 결과")} className="portal-search-results">
        {lens&&<Natural key={ui.query} query={ui.query} initial={lens} close={close} onDismiss={()=>dismiss(ui.query)}/>}
        <div className="portal-search-section search-result-heading">
          <span>{onlyFeatures?scope==="기능"?tr("독 센터 기능"):tr(scope):noteMode?tr("관련 메모"):privateMode||derived.parsed.query ? tr("내 북마크") : tr("빠른 북마크")}</span>
          <small>
            {itemCount(onlyFeatures ? features.length+(directory.rows.length-settingActions.length) : derived.matches.length)}
            {derived.matches.length > derived.bookmarks.length ? " · "+(ui.start+1)+"–"+(ui.start+derived.bookmarks.length) : ""}
          </small>
          {canPick && !picking && !onlyFeatures && !derived.parsed.explicit && !!derived.matches.length &&
            <StartSelection start={startPick}/>}
        </div>
        {ui.start>0 && <button type="button" className="search-more" onClick={()=>loadMore(-1)}>{tr("이전 북마크 보기")}</button>}
        {derived.bookmarks.map((link, index) => picking ?
          <PickRow key={link.id} row={link} index={index} checked={pick.ids.has(link.id)} active={ui.active===index}
            count={derived.matches.length} position={ui.start+index+1}
            hover={e=>{if(e.pointerType==="mouse")ui.active=index;}}
            choose={shift=>{ui.active=index;pick.toggle(derived.matches,link.id,shift);}}
            text={noteMode ? <NoteMatch note={notes[link.id]} query={ui.query}/> : <small>{link.url}</small>}/> : (
          <div className="search-bookmark" key={link.id}>
            <a
              id={`dock-search-option-${index}`}
              role="option"
              aria-selected={ui.active === index}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className={classes("portal-search-row", {
                active: ui.active === index,
              })}
              onPointerMove={() => {
                ui.active = index;
              }}
              onClick={(event) => {
                recordBookmarkVisit(link.id, event);
              }}
              onAuxClick={(event) => {
                recordBookmarkVisit(link.id, event);
              }}
            >
              <BookmarkIcon
                name={link.icon}
                style={{
                  color: link.displayColor,
                }}
              />
              <span>
                <strong>{link.name}</strong>
                {noteMode ? <NoteMatch note={notes[link.id]} query={ui.query}/> : <small>{link.url}</small>}
                <span className="search-location">
                  {link.tabName}
                  {" / "}
                  {link.categoryName}{link.because&&" · "+link.because}
                </span>
              </span>
              <ArrowUpRight size={14} />
            </a>
            {privateMode && !hidden && hub.ready && (
              <button type="button" title={tr("태그·메모 수정")} aria-label={link.name+" 태그·메모 수정"} onClick={()=>edit(link.id)}>
                <Pencil size={15}/>
              </button>
            )}
            <button
              type="button"
              className="search-favorite"
              disabled={!!state.busy}
              title={link.favorite ? tr("즐겨찾기 해제") : tr("즐겨찾기 추가")}
              aria-pressed={link.favorite}
              aria-label={link.name + (link.favorite ? " 즐겨찾기 해제" : " 즐겨찾기 추가")}
              onClick={() => toggle(link.id)}
            >
              <Star size={15} fill={link.favorite ? "currentColor" : "none"} />
            </button>
            <button
              type="button"
              title={tr("독에서 위치 보기")}
              aria-label={link.name + " 독에서 위치 보기"}
              onClick={() => props.onLocate(link.id)}
            >
              <LocateFixed size={16} />
              <span>{tr("위치")}</span>
            </button>
          </div>
        ))}
        {!derived.matches.length && !folders.length && !(onlyFeatures&&features.length) ? (
          <p className="search-empty">{onlyFeatures?tr(directory.loading?"검색 중…":"일치하는 결과가 없습니다."):noteMode && hidden ? "화면 가리기를 사용 중이라 메모를 표시하지 않습니다." : noteMode ? "조건에 맞는 메모가 없어요. 검색어나 필터를 바꿔 보세요." : scope==="북마크"||privateMode?tr("조건과 일치하는 북마크가 없어요. 필터를 바꿔 보세요."):tr("일치하는 북마크가 없어요. 아래에서 웹으로 검색할 수 있습니다.")}</p>
        ) : null}
        {derived.matches.length > ui.limit ? (
          <button
            type="button"
            className="search-more"
            onClick={()=>loadMore(1)}
          >
            {tr("북마크 더 보기")}
          </button>
        ) : null}
        {folders.length>0 && <div className="portal-search-section"><span>{tr("북마크 폴더")}</span><small>{itemCount(folders.length)}</small></div>}
        {folders.map((v,i)=>{
          const index=derived.bookmarks.length+i;
          return <button type="button" key={v.key} role="option" aria-selected={ui.active===index}
            id={"dock-search-option-"+index} className={classes("portal-search-row",{active:ui.active===index})}
            onPointerMove={()=>{ui.active=index;}} onClick={()=>navigate(v)}>
            <Folder size={16}/><span><strong>{v.folder.name}</strong><small>{tr("북마크")} · {v.folder.ids.length}</small></span>
          </button>;
        })}
        {features.length>0&& !onlyFeatures&&<div className="portal-search-section"><span>{tr("기능 바로가기")}</span><small>{tr("!기능 으로 검색")}</small></div>}
        {features.map((v,i)=>{const index=i+derived.bookmarks.length+folders.length;const Icon=v.icon||ArrowUpRight;
          return <Fragment key={v.key}>{v.group&&v.group!==(i===0?tr(scope):features[i-1]?.group)&&<div className="portal-search-section"><span>{v.group}</span></div>}<button type="button" role="option" aria-selected={ui.active===index} id={"dock-search-option-"+index} className={classes("portal-search-row",{active:ui.active===index})} onPointerMove={()=>{ui.active=index}} onClick={()=>navigate(v)}><Icon size={16}/><span><strong>{v.label}</strong><small>{v.section}{!v.icon && " "+tr("바로가기")}</small></span></button>
          {onlyFeatures && v===settingActions.at(-1) && directory.rows.length>directoryLimit &&
            <button type="button" className="search-more" onClick={launch}>{tr("빠른 실행에서 모두 보기")} · {directory.rows.length}</button>}
          </Fragment>
        })}
        {scope==="전체" && !privateMode && !ui.composing && <><Universal query={ui.query} close={close}/><SearchLink query={ui.query}/></>}
        {derived.validQuery ? (
          <Fragment>
            <div className="portal-search-section">
              <span>{tr("웹 검색")}</span>
              {ui.active < 0 ? <small>{tr("Enter로 검색")}</small> : null}
            </div>
            <a
              id={`dock-search-option-${derived.webIndex}`}
              role="option"
              aria-selected={ui.active === derived.webIndex}
              href={derived.directUrl || webUrl(engines, derived.parsed.engine, derived.parsed.query)}
              target={derived.directUrl ? "_self" : derived.webTarget}
              rel={!derived.directUrl && derived.webTarget === "_blank" ? "noopener noreferrer" : undefined}
              className={classes("portal-search-row search-web-action", {
                active: ui.active === derived.webIndex,
              })}
              onPointerMove={() => {
                ui.active = derived.webIndex;
              }}
            >
              <Globe2 size={19} />
              <span>
                <strong>
                  {derived.directUrl ? "주소로 이동" : `${engines[derived.parsed.engine][1]}에서 검색`}
                </strong>
                <small>{derived.parsed.query}</small>
              </span>
              <ArrowUpRight size={14} />
            </a>
            <div className="search-engine-shortcuts">
              {Object.entries(engines).map(([key, engine]) => (
                <a
                  key={key}
                  href={webUrl(engines, key, derived.parsed.query)}
                  target={derived.webTarget}
                  rel={derived.webTarget === "_blank" ? "noopener noreferrer" : undefined}
                >
                  {engine[1]}
                  <small>!{key}</small>
                </a>
              ))}
            </div>
          </Fragment>
        ) : null}

      </div>
      {preview && preview.type!=="suggestion" && <aside className="cp-preview" aria-label="검색 결과 미리보기">
        <small>{preview.tabName ? preview.tabName+" / "+preview.categoryName : preview.section||"웹 검색"}</small>
        <strong>{preview.name||preview.label||preview.text||derived.parsed.query}</strong>
        <span>{preview.url}</span>
        {preview.tags?.length>0&&<small>{preview.tags.map(tag=>"#"+tag).join(" ")}</small>}
        {preview.id&&!hidden&&!hub?.shield&&notes[preview.id]&&<p>{String(notes[preview.id]).slice(0,300)}</p>}
        <small>Enter로 열기</small>
      </aside>}
      </div>
      </>}
      {state.error && (
        <p role="alert" className="form-error">
          {state.error}
        </p>
      )}
      {picking ? <footer className="pick-hint">{tr("↑↓ 이동 · Enter 선택 · Shift 범위 선택 · Ctrl/⌘ Enter 확인")}</footer> : <footer className="portal-search-footer">
        <button type="button" className="switch-search" onClick={launch} disabled={!!(target||table)}>
          {tr("빠른 실행")} <kbd>Ctrl / ⌘ K</kbd>
        </button>
        {ui.query.trim() && <div className="search-save-actions">
          <SaveBranch filters={filters} query={ui.query} close={close}/>
          {!lens&&!privateMode&&hub?.ready&&!derived.parsed.explicit&&<button type="button" className="query-clear" onClick={()=>{close();pin(hub,ui.query.trim())}}>{tr("위젯 저장")}</button>}
        </div>}
        <span className="search-keyboard-hint">{tr("↑↓ 선택 · Tab 다음 동작 · Enter 실행 · Esc 닫기")}</span>
      </footer>}
      </>}
    </Dialog>
  );
}
