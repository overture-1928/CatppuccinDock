import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { BookmarkPlus, Link2, Star, Undo2 } from "lucide-react";
import {ScopeControl,ScopeSummary} from "../bookmarks/ShelfScope";
import {withinScope} from "../bookmarks/shelfScope";
import { bookmarkChoices } from "../bookmarks/BookmarkPicker";
import { useCenter } from "../dock/center/useHub";
import { placeWithLink } from "./agenda";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { tr } from "../../shared/lib/locale";
import "./calendarBookmark.css";

// The existing place field stores a plain URL. No extra bookmark metadata is
// sent, and undo must leave later manual edits to either field intact.
export function CalendarBookmark({apply}) {
  const h=useCenter();
  const [open,show]=useState(false);
  const [query,type]=useState("");
  const [limit,more]=useState(12);
  const [previous,remember]=useState(null);
  const [error,warn]=useState("");
  const host=useRef(null),field=useRef(null),list=useRef(null),toggle=useRef(null);
  const links=useMemo(()=>open?bookmarkChoices(h.page).map(row=>({
    ...row,tags:h.extra?.tags?.[row.id]??row.tags
  })):[],[open,h.page,h.extra?.tags]);
  const [filters,refine]=useState({});
  const searched=useMemo(()=>{
    const match=textMatcher(query);
    return links.filter(r=>match([r.name,r.url,r.location,Array.isArray(r.tags)?r.tags.join(" "):""].join(" ")))
      .sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite));
  },[query,links]);
  const matches=searched.filter(r=>withinScope(r,filters));
  const control={links,candidates:searched,value:filters,apply:value=>{refine(value);more(12);}};
  useLayoutEffect(()=>{if(open)field.current.focus();},[open]);
  useLayoutEffect(()=>{if(list.current)list.current.scrollTop=0;},[query,filters]);
  function close(){
    show(false);warn("");toggle.current.focus();
  }
  function inputs(){
    const {title,place}=host.current.closest("form").elements;
    return {title:title.value,place:place.value};
  }
  function update(values){
    if(apply)return apply(values);
    const form=host.current.closest("form");
    for(const [key,value] of Object.entries(values)){
      const el=form.elements.namedItem(key);
      el.value=value;
      el.dispatchEvent(new Event("input",{bubbles:true}));
    }
  }
  function choose(link){
    const old=inputs();
    const place=placeWithLink(old.place,link.url);
    if(place===null)return warn(tr("HTTP 또는 HTTPS 주소만 추가할 수 있습니다. 장소와 주소는 합쳐서 200자까지입니다."));
    if(place===old.place.trim())return warn(tr("이미 장소에 있는 링크입니다."));
    const title=old.title.trim()?old.title:link.name.slice(0,200);
    update({title,place});
    remember({old,title,place,name:link.name});
    close();
  }
  function undo(){
    const now=inputs();
    if(now.place!==previous.place){
      warn(tr("장소가 변경되어 직접 수정해야 합니다."));remember(null);return;
    }
    update({title:now.title===previous.title?previous.old.title:now.title,place:previous.old.place});
    remember(null);warn("");
  }
  if(h.shield||h.forge?.masked||!h.page?.tabs)return null;
  return <div ref={host} className="ag-bookmark" onKeyDown={e=>{
    if(!open||e.nativeEvent.isComposing)return;
    if(e.key==="Escape"){e.preventDefault();e.stopPropagation();close();}
    if(e.target===field.current&&e.key==="Enter"){e.preventDefault();if(matches[0])choose(matches[0]);}
    if(e.key!=="ArrowDown"&&e.key!=="ArrowUp")return;
    const buttons=[field.current,...list.current.querySelectorAll("button")];
    const index=buttons.indexOf(e.target);
    if(index<0)return;
    e.preventDefault();e.stopPropagation();buttons[index+(e.key==="ArrowDown"?1:-1)]?.focus();
  }}>
    <div>
      <button ref={toggle} type="button" aria-expanded={open} onClick={()=>{warn("");show(!open);}}><BookmarkPlus size={14}/>{tr("북마크 연결")}</button>
      {previous&&!open&&<><small role="status">{previous.name}</small>
        <button type="button" onClick={undo}><Undo2 size={13}/>{tr("되돌리기")}</button></>}
    </div>
    {error&&<small role="alert">{error}</small>}
    {open&&<>
      <small>{tr("선택한 주소를 장소에 붙이고 비어 있는 일정 이름을 채웁니다.")}</small>
      <div className="scope-search">
      <input type="search" ref={field} value={query} maxLength={200} autoComplete="off"
        aria-label={tr("일정에 연결할 북마크 검색")} placeholder={tr("이름, 주소, 탭 또는 카테고리")}
        onChange={e=>{warn("");type(e.target.value);more(12);}}/>
      <ScopeControl {...control}/>
      </div>
      <ScopeSummary {...control}/>
      <div className="ag-links" ref={list}>
        {matches.slice(0,limit).map(link=><button key={link.id} type="button" title={link.url} onClick={()=>choose(link)}>
          {link.favorite?<Star size={14}/>:<Link2 size={14}/>}
          <span><b>{link.name}</b><small>{link.location} · {link.url}</small></span>
        </button>)}
        {matches.length>limit&&<button type="button" onClick={()=>more(limit+12)}>{tr("더보기")} · {matches.length-limit}</button>}
        {!matches.length&&<small>{tr("일치하는 북마크가 없어요.")}</small>}
      </div>
    </>}
  </div>;
}
