import {itemCount,tr} from "../../shared/lib/locale.js";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../shared/lib/api";
import { calendarChoices } from "../calendar/launchCalendar";
import { useNavigate } from "react-router";
import { apps } from "../apps/catalog";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpRight, Bookmark, Delete, LocateFixed, Pencil, CalendarDays, CheckCircle2, Circle, FilePenLine, FolderPlus, PanelTop, Globe, LayoutGrid, ListPlus, Plus,
  Search, SearchX, Settings2, StickyNote, WrapText, X, type LucideIcon } from "lucide-react";
import { SearchScopes } from "./SearchScopes";
import { useSettingsMatches } from "./useSettingsMatches";
import "./launcher.css";
import { PageSelector } from "../../shared/core/PageSelector";
import { Dialog } from "../../shared/core/forms";
import type { QuickAddTarget } from "../bookmarks/QuickAddDialog";
import type { StartPage } from "../../shared/core/portal";
import type { TodayState } from "../../modules/personal/useToday";
import type { useDashboard } from "../widgets/useDashboard";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { findBookmarks } from "./search.js";
import { defaults, hostFor } from "../bookmarks/bookmarkFilters";
import { recordBookmarkVisit } from "../bookmarks/bookmarkActivity.js";
import { appUrl } from "../../shared/lib/navigation.js";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";

type Choice = {
  kind?:string; key:string; name:string; hint:string; icon:LucideIcon; run:()=>void; keywords?:string;
  bookmark?:{id:string; icon:string; displayColor:string; url:string};
};
export type LaunchStart = { query?:string;filter?:string;origin?:unknown };
type Props = {
  startAt:LaunchStart; locate:(id:string)=>void; edit:(id:string)=>void;
  owner:string; date:string; privateMode:boolean;
  portal:StartPage; board:ReturnType<typeof useDashboard>; today:TodayState;
  close:()=>void; showSearch:(branch?:unknown)=>void; tab:(index:number)=>void; quickAdd:(target:QuickAddTarget)=>void; showWidget:(id:string)=>void;
};

export default function Launcher({startAt,locate,edit,owner,date,privateMode,portal,board,today,close,showSearch,tab,quickAdd,showWidget}: Props) {
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query,setQuery] = useState(startAt.query??"");
  const [filter,setFilter] = useState(startAt.filter==="app"&&!today.enabled ? "all" : startAt.filter==="service" ? "settings" : startAt.filter??"all");
  const [active,setActive] = useState(0);
  const [expanded,expand] = useState(false);
  const [servicesOnly,restrict] = useState(startAt.filter==="service");
  const [picked,mark] = useState<string | null>(null);
  const pageSize = 32;
  const [composing,setComposing]=useState(false);
  const includeEvents=today.enabled&&!privateMode&&(filter==="event"||filter==="all"&&!!query.trim());
  const events=useQuery<{records:unknown[]}>({
    queryKey:["workspace",owner,"calendar"],enabled:includeEvents&&!composing,
    queryFn:({signal})=>api("workspace/calendar",{signal}),staleTime:5000,retry:false,
  });
  const pendingIndex=useRef<number|null>(null);
  const isNote = (type:string) => type==="personal.note";
  const matches=textMatcher(query);
  const options:Choice[] = [];
  const groups:Record<string,string> = {all:"전체", go:"바로가기", link:"북마크", widget:"위젯"};
  if (today.enabled) {
    groups.app="앱";
    if(!privateMode){groups.event="일정";groups.note="메모";groups.task="할 일";}
  }
  groups.settings="설정";
  const searchingSettings = !composing && (filter==="settings" || (filter==="all" && !!query.trim()));
  const directory=useSettingsMatches(owner,query,searchingSettings,!privateMode,servicesOnly);
  const searchingCalendar=includeEvents && !composing;
  const loading=directory.loading || (searchingCalendar && events.isFetching);
  function add(group:string, choice:Choice) {
    if (filter!=="all" && filter!==group) return;
    const name = group==="app" || (group==="go" && !choice.key.startsWith("tab")) ? tr(choice.name) : choice.name;
    const hint = group==="app" || group==="go" ? tr(choice.hint) : choice.hint;
    if (matches([name,hint,choice.name,choice.hint,choice.keywords].join(" "))) options.push({...choice,name,hint,kind:group});
  }
  add("go",{key:"add",name:"북마크 추가",hint:"N",icon:Plus,run:()=>quickAdd({kind:"bookmark"})});
  add("go",{key:"add-category",name:"카테고리 추가",hint:"북마크",icon:FolderPlus,run:()=>quickAdd({kind:"category"})});
  add("go",{key:"add-tab",name:"탭 추가",hint:"북마크",icon:PanelTop,run:()=>quickAdd({kind:"tab"})});
  if (today.enabled) {
    add("go",{key:"task",name:"할 일 추가",hint:"캘린더",icon:ListPlus,run:()=>today.add()});
    if (board.count < 48) add("go",{key:"note",name:"메모 작성",hint:"새 메모",icon:FilePenLine,run:()=>board.setIntent({action:"note"})});
    add("go",{key:"today",name:"캘린더",hint:"일정 · 할 일 · 나중에 보기",keywords:"오늘 달력",icon:CalendarDays,run:()=>today.open()});
    add("go",{key:"later",name:"나중에 보기",hint:itemCount(today.later.length),icon:Bookmark,run:()=>today.open("later")});
    if (today.monitoring) add("go",{key:"issues",name:"서비스 상태",hint:tr("점검")+" "+itemCount(today.issues.length),icon:Globe,run:()=>today.open("issues")});
  }
  add("go",{key:"widgets",name:"위젯 열기",hint:itemCount(board.count),icon:LayoutGrid,run:()=>board.showWidgets(true)});
  add("go",{key:"settings",name:"설정",hint:"계정 및 서비스 관리",icon:Settings2,run:()=>location.assign(appUrl("admin/"))});
  portal.tabs.forEach((item,index)=>add("go",{key:"tab"+item.id, name:item.name,hint:"북마크 탭",
    icon:Bookmark,run:()=>tab(index)}));
  if (today.enabled) {
    add("go",{key:"apps", name:"앱", hint:"전체 앱", icon:LayoutGrid,run:()=>navigate("?app=all")});
    if(query.trim() || filter==="app") for(const app of apps) {
      if(app.id==="calendar" && filter!=="app") continue;
      add("app",{key:"app-"+app.id, name:app.name, hint:app.description, icon:app.icon,
        keywords:app.id, run:()=>navigate("?app="+app.id)});
    }
  }
  for (const item of board.dashboard.data?.widgets ?? []) {
    const spec = board.catalog.data?.[item.widget_type];
    if (!item.id || !item.enabled || !spec) continue;
    const note = isNote(item.widget_type);
    if(note&&privateMode)continue;
    const body = note ? String(item.config.text) : "";
    const target=item.widget_type==="personal.app" ? apps.find(a=>a.id===item.config.target_app) : undefined;
    add(note?"note":"widget", {key:"widget"+item.id, name:item.title || target?.name || spec.name,
      hint:note ? body.trim().split("\n")[0] : spec.module_name+" · "+spec.name,
      icon:note ? StickyNote : target?.icon || LayoutGrid, keywords:body, run:()=>showWidget(item.id!)});
  }
  if(!privateMode)for (const task of today.tasks) add("task", {key:"task"+task.id, name:task.name, icon:task.done ? CheckCircle2 : Circle,
    hint:[task.done?"완료":"할 일",task.important && "중요",task.due].filter(Boolean).join(" · "), run:()=>today.edit(task)});
  const withLinks=filter==="all" || filter==="link";
  const links=useMemo(()=>withLinks ? findBookmarks(portal.tabs,query) : [],[portal.tabs,query,withLinks]);
  for (const link of links) {
    options.push({key:"link"+link.id, name:link.name, icon:Bookmark, bookmark:link, hint:link.tabName+" / "+link.categoryName,
      run:()=>{recordBookmarkVisit(link.id);window.open(link.url,"_blank","noopener,noreferrer");}});
  }
  if(includeEvents&&!composing)for(const event of calendarChoices(events.data?.records||[],date,query)){
    options.push({kind:"event",key:"event-"+event.id,name:event.title,icon:CalendarDays,
      hint:[event.date,event.time,event.changed&&"이번만 변경",event.place].filter(Boolean).join(" · "),
      run:()=>{
        if(today.active&&today.section!=="all")today.open();
        today.selectDate(event.date);
        navigate("?"+new URLSearchParams({app:"calendar",day:event.date,record:event.id}));
      }});
  }
  for(const row of directory.rows) options.push({...row, key:"setting-"+row.key});
  const kept=picked ? options.findIndex(option=>option.key===picked) : -1;
  const selected = kept>=0 ? kept : Math.min(active, options.length-1);
  const start = Math.floor(Math.max(selected,0) / pageSize) * pageSize;
  const limit = start + pageSize;
  const visible = options.slice(start,limit);
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    input.current?.focus();
    return ()=>el.close();
  },[]);
  useEffect(()=>{
    if(pendingIndex.current==null)return;
    dialog.current?.querySelector("#launch-"+pendingIndex.current)?.scrollIntoView({block:"nearest"});
    pendingIndex.current=null;
  },[active,start]);
  useEffect(()=>{
    if (picked && selected>=0) dialog.current?.querySelector("#launch-"+selected)?.scrollIntoView({block:"nearest"});
  },[picked,selected,expanded]);
  function move(index:number){
    mark(options[index]?.key ?? null);
    pendingIndex.current=index;
    setActive(index);
    input.current?.focus({preventScroll:true});
  }
  function switchGroup(group:string) {
    setFilter(group);
    restrict(false);
    reset();
    input.current?.focus({preventScroll:true});
  }
  function reset() {
    mark(null);
    pendingIndex.current=null;
    setActive(0);
    dialog.current?.querySelector(".portal-search-results")?.scrollTo(0,0);
  }
  function choose(item:Choice) {
    close();
    item.run();
  }
  // The launcher also searches private content. Only a deliberate change of
  // scope in portal search can send new text to an external provider.
  function switchSearch(){
    if(!composing)showSearch(startAt.origin ?? (query.trim() ? {query,filters:{...defaults}} : undefined));
  }
  function keyDown(event:KeyboardEvent<HTMLInputElement>) {
    if (composing || event.nativeEvent.isComposing || event.keyCode===229) return;
    if(event.altKey && /^[1-9]$/.test(event.key)) {
      const group=Object.keys(groups)[Number(event.key)-1];
      if(group){
        event.preventDefault();
        switchGroup(group);
      }
      return;
    }
    if(!visible.length)return;
    if (event.key==="Enter") {
      event.preventDefault();
      const choice=options[selected];
      if(event.altKey && choice.bookmark)locate(choice.bookmark.id);
      else choose(choice);
    }
    if (event.key==="ArrowDown" || event.key==="ArrowUp") {
      event.preventDefault();
      move((selected+(event.key==="ArrowDown"?1:-1)+options.length)%options.length);
    }else if(event.key==="PageDown"||event.key==="PageUp"){
      event.preventDefault();
      move(Math.min(options.length-1,Math.max(0,selected+(event.key==="PageDown"?8:-8))));
    }
  }
  return <Dialog className="portal-search launcher" data-expanded={expanded} ref={dialog} blocked={false} aria-label={tr("빠른 실행")} onCancel={close}
    onKeyDown={event=>{
      if(event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode===229 || event.altKey ||
         (event.target as Element).closest("dialog")!==event.currentTarget) return;
      if((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==="k"){
        event.preventDefault();
        if(!event.repeat)switchSearch();
      }
    }}>
    <div className="portal-search-header">
      <Search size={20}/>
      <input ref={input} autoComplete="off" spellCheck={false} maxLength={200}
        role="combobox" aria-expanded="true" aria-controls="launch-results" aria-label={tr("독에서 찾기")}
        aria-activedescendant={selected>=0 ? "launch-"+selected : undefined}
        placeholder={tr("독에서 찾기")} value={query}
        onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)}
        onChange={e=>{setQuery(e.currentTarget.value);reset();}} onKeyDown={keyDown}/>
      {query && <button type="button" className="query-clear" aria-label={tr("검색어 지우기")}
        title={tr("검색어 지우기")} onClick={() => {setQuery(""); reset(); input.current?.focus();}}>
        <Delete size={17}/>
      </button>}
      <button type="button" className="launch-wrap" aria-label={tr("전체 이름과 위치 표시")}
        title={tr("전체 이름과 위치 표시")} aria-pressed={expanded}
        onClick={()=>{expand(!expanded);input.current?.focus({preventScroll:true});}}>
        <WrapText size={17}/>
      </button>
      <button className="search-close" aria-label={tr("빠른 실행 닫기")} onClick={close}><X size={18}/></button>
    </div>
    <SearchScopes groups={groups} active={filter} select={switchGroup} launcher/>
    {servicesOnly && <div className="launch-warning">{tr("서비스 연동")}<button onClick={()=>switchGroup("settings")}>{tr("전체 설정 보기")}</button></div>}
    {directory.error && <div className="launch-warning" role="alert">{tr("설정이나 연결 목록을 불러오지 못했습니다.")}
      <button type="button" onClick={()=>{input.current?.focus();directory.retry();}}>{tr("다시 시도")}</button></div>}
    {includeEvents&&events.isError&&<div className="launch-warning" role="alert">{tr("일정을 불러오지 못했습니다.")}<button onClick={()=>{input.current?.focus();void events.refetch();}}>{tr("일정 다시 조회")}</button></div>}
    <div className="portal-search-results" id="launch-results" role="listbox" aria-label={tr("실행 목록")} aria-busy={loading}>
      {visible.map((item,i)=>{
        const link=item.bookmark;
        const current=selected===start+i;
        const host=link && hostFor(link);
        const hint=host ? <>{host}<span className="launch-context"> · {item.hint}</span></> : item.hint;
        const row=<button role="option" title={[item.name,host,item.hint].filter(Boolean).join(" · ")} tabIndex={-1} key={item.key} id={"launch-"+(start+i)}
        data-kind={item.kind} aria-posinset={start+i+1} aria-setsize={options.length} aria-selected={selected===start+i}
        className={"portal-search-row"+(selected===start+i?" active":"")} onClick={()=>choose(item)}>
        {item.bookmark ? <BookmarkIcon name={item.bookmark.icon} style={{color:item.bookmark.displayColor}}/> : <span className="launch-icon"><item.icon size={16}/></span>}
        <span><strong>{item.name}</strong><small>{hint}</small></span>
        {!link && <ArrowUpRight size={14}/>}
      </button>;
        if(!link)return row;
        return <div key={item.key} className={"search-bookmark"+(current?" active":"")}>
          {row}
          {!privateMode&&<button aria-label={item.name+" "+tr("북마크 수정")} title={tr("북마크 수정")}
            tabIndex={current?0:-1} onClick={()=>{mark(item.key);setActive(start+i);edit(link.id);}}><Pencil size={15}/></button>}
          <button aria-label={item.name+" "+tr("독에서 보기")} title={tr("독에서 보기")+" · Alt+Enter"}
            tabIndex={current?0:-1} onClick={()=>locate(link.id)}><LocateFixed size={16}/></button>
        </div>;
      })}
      {!options.length && !(filter==="event"&&events.isError) && !(filter==="settings"&&directory.error) &&
        <div className="launch-empty" role="status">
          <SearchX size={22}/>
          <strong>{tr(loading?"검색 중…":query.trim()?"일치하는 항목이 없습니다.":"표시할 항목이 없습니다.")}</strong>
          {!loading && !composing && <>
            {filter==="event" && <small>{tr("일정 제목, 장소 또는 날짜(YYYY-MM-DD)로 찾아보세요.")}</small>}
            {filter!=="all" && <button type="button" onClick={()=>switchGroup("all")}>{tr("전체에서 찾기")}</button>}
          </>}
        </div>}
    </div>
    <PageSelector context="검색 결과" name={tr("검색 결과 페이지")}
      page={start/pageSize} total={Math.ceil(options.length/pageSize)} jump={page=>move(page*pageSize)}
      preview={page=>({start:page*pageSize,count:options.length,
        labels:options.slice(page*pageSize,(page+1)*pageSize).map(item=>item.name)})}/>
    <footer className="portal-search-footer"><small><span role="status">{options.length ? (selected+1)+" / "+options.length : tr("결과 없음")}</span>
      <span className="launch-hint"> · {tr(options[selected]?.bookmark?"↑↓ 선택 · Enter 열기 · Alt+Enter 위치":"↑↓ 선택 · Enter 실행")}</span></small>
      <button className="switch-search" onClick={switchSearch} title="Ctrl / ⌘ K" aria-keyshortcuts="Control+k Meta+k">
        {tr(startAt.origin?"검색으로 돌아가기":query.trim()?"북마크에서 검색":"웹 검색으로 이동")}
      </button>
    </footer>
  </Dialog>;
}
