import {tr} from "../../shared/lib/locale.js";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {StageLink} from "../dock/companion/Companion";
import { QuickSites } from "./sites/Sites"
import {
  ArrowLeft, ArrowUpRight, Bell, BookmarkCheck, CalendarDays, ChevronRight, ClipboardList, Code2,
  Copy, Eraser, FolderInput, Link2, MapPin, Pencil, Search, Sparkles, Star, Trash2, Type, X,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Dialog } from "../../shared/core/forms";
import { bookmarkPlaces, copyFormats, locationMatches } from "./bookmarkContext";
import { hostOf } from "./collections";
import { calendarChoices } from "../calendar/launchCalendar";
import { onDay } from "../apps/math";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";
import "./bookmark-menu.css";
import { useCenter } from "../dock/center/useHub";
import { api } from "../../shared/lib/api.js";
import { recordBookmarkVisit } from "./bookmarkActivity.js";

const Meeting = lazy(()=>import("../calendar/meetings/Meeting").then(m=>({default:m.Meeting})));

export function useBookmarkMenu(page,h) {
  const [menu, open] = useState(null);
  const t=h.desk.tray;
  const press = useRef(null);
  function cancel() {
    clearTimeout(press.current?.timer);
    press.current = null;
  }
  useEffect(() => cancel, []);
  function actions(id, url, onVisit) {
    const shortcut = h.desk.prefs?.utility?.sites?.[id]?.find(r=>r.primary && r.url.includes("{value}"));
    function show(x, y, anchor) {
      const openingPointer=press.current?.pointerId;
      cancel();
      // The shelf and the preview use a routed URL. Always edit the stored bookmark.
      const link = page.tabs
        .flatMap((t) => t.categories)
        .flatMap((g) => g.links)
        .find((l) => l.id === id);
      if (!link || !anchor.isConnected) return;
      const bounds = anchor.getBoundingClientRect();
      open({ link, url, x: x || bounds.left, y: y || bounds.bottom, anchor, openingPointer });
    }
    return {
      "aria-keyshortcuts":"Shift+F10",
      "aria-haspopup": shortcut ? "dialog" : undefined,
      onKeyDown: (e) => {
        if (e.key!=="ContextMenu" && !(e.shiftKey && e.key==="F10")) return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) show(0,0,e.currentTarget);
      },
      onDragOver:e=>{if(e.dataTransfer.types.includes("application/x-dock-bookmark")){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect="copy"}},
      onDrop:e=>{
        const from=e.dataTransfer.getData("application/x-dock-bookmark")
        if(!from||!h.ready)return
        e.stopPropagation();e.preventDefault()
        if(id!==from)t.compare([from,id])
      },
      "data-picked": t.links.includes(id)||undefined,
      onContextMenu: (e) => {
        if (!e.shiftKey) {
          e.preventDefault();
          show(e.clientX, e.clientY, e.currentTarget);
        }
      },
      onPointerDown: (e) => {
        cancel();
        if (e.pointerType === "mouse" || !e.isPrimary || e.button !== 0) return;
        const { clientX: x, clientY: y, currentTarget: anchor } = e;
        press.current = { x, y, pointerId:e.pointerId, timer: setTimeout(() => show(x, y, anchor), h.local.value.press||520) };
      },
      onPointerMove: (e) => {
        const p = press.current;
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > (h.local.value.drag||8)) cancel();
      },
      onPointerUp: cancel,
      onPointerLeave: cancel,
      onPointerCancel: cancel,
      onClick: (e) => {
        if (menu) e.preventDefault();
        else if(!h.forge.masked&&t.links.length){e.preventDefault();t.toggle("links",id)}
        else if (shortcut&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){e.preventDefault();t.open({kind:"visit",row:shortcut})}
        else if (h.ready && (h.extra.inspect || e.altKey) && !e.ctrlKey && !e.metaKey && !e.shiftKey) {e.preventDefault();h.inspect(id);onVisit?.()}
        else {
          recordBookmarkVisit(id, e);
          onVisit?.();
        }
      },
      onAuxClick: (e) => recordBookmarkVisit(id, e),
    };
  }
  return { menu, actions, close: () => open(null) };
}

const formats = {
  stored: ["저장된 주소 복사", Link2],
  clean: ["추적 항목 제외하고 복사", Eraser],
  markdown: ["Markdown 링크 복사", Code2],
  title: ["북마크 이름 복사", Type],
};

// A long press can end over an action that has just appeared. Mobile browsers
// may synthesize a click there without a second pointerdown.
function usePressRelease(anchor, pointerId) {
  useLayoutEffect(()=>{
    if (pointerId == null) return;
    const events = new AbortController();
    const options = {capture:true, signal:events.signal};
    const finish = () => events.abort();
    anchor.addEventListener("touchend", e=>{
      if (e.cancelable) e.preventDefault();
    }, {...options, passive:false, once:true});
    document.addEventListener("pointerdown",finish,options);
    document.addEventListener("click",e=>{
      if (e.pointerId===pointerId || e.sourceCapabilities?.firesTouchEvents) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      finish();
    },options);
    return finish;
  },[anchor,pointerId]);
}

function useMenuPosition(ref, x, y, anchor) {
  useLayoutEffect(() => {
    const el = ref.current;
    const viewport = window.visualViewport;
    let desktopTop;
    const position = () => {
      const w = viewport?.width ?? innerWidth, h = viewport?.height ?? innerHeight;
      const top = viewport?.offsetTop || 0, left = viewport?.offsetLeft || 0;
      el.style.maxHeight = Math.max(1, h - 16) + "px";
      el.style.maxWidth = Math.max(1, w - 16) + "px";
      const narrow = w <= 520;
      el.style.left = left + (narrow ? (w-el.offsetWidth)/2 : Math.max(8, Math.min(w-el.offsetWidth-8, x-left)))+"px";
      // Keep Back and Close in place when a shorter subview opens at the bottom edge.
      const upper = top + 8, lower = top + h - el.offsetHeight - 8;
      desktopTop = narrow ? undefined : Math.max(upper, Math.min(lower, desktopTop ?? y));
      el.style.top = (desktopTop ?? lower) + "px";
    };
    el.showModal();
    position();
    el.focus({preventScroll:true});
    const observer = new ResizeObserver(position);
    observer.observe(el);
    window.addEventListener("resize", position);
    viewport?.addEventListener("resize", position);
    viewport?.addEventListener("scroll", position);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      viewport?.removeEventListener("resize", position);
      viewport?.removeEventListener("scroll", position);
      el.close();
      if (anchor.isConnected && document.activeElement === document.body)
        anchor.focus({preventScroll:true});
    };
  }, [ref, anchor, x, y]);
}

function PlaceSearch({query, search, label, placeholder, onKeyDown}) {
  const field=useRef(null);
  return <div className="quick-lookup">
    <Search/><input type="search" ref={field} autoComplete="off" maxLength={160} value={query}
      placeholder={tr(placeholder)} aria-label={tr(label)} onChange={e=>search(e.target.value)} onKeyDown={onKeyDown}/>
    {query && <button type="button" aria-label={tr("검색어 지우기")} onClick={()=>{search("");field.current?.focus();}}><X/></button>}
  </div>;
}

function PlaceChooser({ targets, alias, place }) {
  const [query, search]=useState("");
  const [id, choose]=useState("");
  const rows=locationMatches(targets,query);
  const options=rows.filter(row=>!alias || !row.hasAlias);
  const selected=options.find(row=>row.id===id) || options[0];
  const list=useRef(null);
  function move(event){
    if(event.nativeEvent.isComposing || event.keyCode===229 || event.altKey || event.metaKey || event.ctrlKey)return;
    const typing=event.target.type==="search";
    const key=event.key;
    if(!selected || !(typing ? ["ArrowDown","Enter"] : ["Home","End","Enter"]).includes(key))return;
    event.preventDefault();
    if(!typing && key==="Enter"){
      event.target.closest(".quick-choices").querySelector(".quick-submit")?.focus();
      return;
    }
    const enabled=list.current.querySelectorAll("input:enabled");
    const radio=typing ? list.current.querySelector("input:checked") : enabled[key==="Home"?0:enabled.length-1];
    radio?.focus();
    if(!typing && radio)choose(radio.value);
  }
  useLayoutEffect(()=>{
    const el=list.current;
    if(el){
      const checked=el.querySelector("input:checked")?.parentElement;
      el.scrollTop=checked ? Math.max(0,checked.offsetTop-el.clientHeight+checked.offsetHeight) : 0;
    }
  },[query]);
  return <div className="quick-choices quick-destination">
    <PlaceSearch query={query} label="대상 카테고리 검색" placeholder="탭, 카테고리 또는 초성"
      search={value=>{search(value);choose("");}} onKeyDown={move}/>
    <div className="quick-caption">{tr(alias?"별칭을 둘 위치":"이동할 위치")} <span>{options.length}{tr("개")}</span></div>
    {rows.length>0 && <div className="quick-places" ref={list} role="radiogroup"
      aria-label={tr(alias?"별칭을 둘 위치":"이동할 위치")} onKeyDown={move}>
      {rows.map(row=><label key={row.id}>
        <input type="radio" name="bookmark-target" value={row.id} checked={selected?.id===row.id}
          disabled={alias&&row.hasAlias} onChange={()=>choose(row.id)}/>
        <span>{row.path}</span>
        <small>{alias&&row.hasAlias?tr("이미 연결됨"):row.count+tr("개")}</small>
      </label>)}
    </div>}
    {!selected && <small role="status">{rows.length ? tr("이미 모두 연결된 위치입니다.") : tr("검색 결과가 없습니다.")}</small>}
    {alias && <small>{tr("별칭은 원본과 주소 변경을 공유합니다.")}</small>}
    <button className="quick-submit" onClick={()=>place(selected.id)} disabled={!selected}>
      {tr(alias?"별칭 추가":"여기로 이동")}
    </button>
  </div>;
}

function Locations({ locations, current, locate }) {
  const [query, search]=useState("");
  const rows=locationMatches(locations,query);
  return <div className="quick-choices">
    {locations.length>5 && <PlaceSearch query={query} search={search} label="저장 위치 검색" placeholder="이름, 탭 또는 카테고리"/>}
    {!rows.length && <small role="status">{tr("검색 결과가 없습니다.")}</small>}
    {rows.map(row=><button key={row.id} onClick={()=>locate(row.id)}>
      {row.alias?<Link2/>:<MapPin/>}
      <span className="quick-name">{row.path}
        <small>{tr(row.id===current?"현재 북마크":row.alias?"별칭":"같은 주소")} · {row.name}</small>
      </span>
      <ChevronRight/>
    </button>)}
  </div>;
}

function RelatedEvents({ ids }) {
  const h=useCenter();
  const [active, inspect]=useState(null);
  const query=useQuery({queryKey:["workspace",h.owner,"calendar"],queryFn:()=>api("workspace/calendar")});
  const records=(query.data?.records || []).filter(row=>ids.includes(row.id));
  const rows=calendarChoices(records,h.date,"");
  if (query.isPending) return <small role="status">{tr("불러오는 중")}</small>;
  if (query.isError) return <button onClick={()=>query.refetch()}>{tr("다시 불러오기")}</button>;
  return <div className="quick-choices">
    {!rows.length && <small>{tr("연결된 일정을 찾을 수 없습니다.")}</small>}
    {rows.map(row=><button key={row.id} onClick={()=>inspect({
      event:onDay(records.find(r=>r.id===row.id),row.date),day:row.date,
    })}>
      <CalendarDays/><span className="quick-name">{row.title}<small>{row.date} · {row.time}</small></span>
      <ChevronRight/>
    </button>)}
    {active && <Suspense fallback={<small>{tr("불러오는 중")}</small>}>
      <Meeting {...active} close={()=>inspect(null)}/>
    </Suspense>}
  </div>;
}

function Command({ icon:Icon, title, label, pressed, ...props }) {
  return <button {...props} title={tr(title)} aria-label={tr(title)} aria-pressed={pressed}>
    <Icon/><span>{tr(label)}</span>
  </button>;
}

export function BookmarkMenu({ state, edit, remove, favorite, saved, notice, onLocate }) {
  const {
    menu: { link, url, x, y, anchor },
    close,
  } = state;
  const h=useCenter(), ref=useRef(null), opener=useRef(null);
  const [action, select]=useState(""), [busy, setBusy]=useState(false), [error, fail]=useState("");
  const hidden=h.shield||h.forge.masked;
  const target={kind:"bookmark", item:link};
  const {locations,targets}=bookmarkPlaces(h.raw.tabs,link,h.settings.aliases);
  const ids=hidden ? [] : Object.entries(h.desk.prefs?.meetings||{}).filter(([,m])=>m.links?.includes(link.id)).map(([id])=>id);
  const later=h.today.saved.has(link.id);
  const host=hostOf(url);
  const titles={move:"다른 카테고리로 이동", alias:"다른 위치에 별칭 만들기", copy:"복사 옵션", locations:"저장 위치", meetings:"관련 회의 준비"};
  usePressRelease(anchor,state.menu.openingPointer);
  useMenuPosition(ref,x,y,anchor);
  useLayoutEffect(()=>{
    const el=ref.current;
    el.scrollTop=0;
    if(action) {
      const search=el.querySelector('input[type="search"]');
      if(search && window.innerWidth>520) search.focus({preventScroll:true});
      else el.focus({preventScroll:true});
    } else if(opener.current) {
      el.querySelector('[data-open="'+opener.current+'"]')?.focus();
    }
  },[action]);
  function go(next) {
    if(next) opener.current=next;
    select(next);
    fail("");
  }
  function keydown(e) {
    if(e.nativeEvent.isComposing || e.keyCode===229 || !ref.current.contains(e.target))return;
    if(e.key==="Escape" && action) {
      e.preventDefault();
      if(!busy) go("");
      return;
    }
    if(e.target.closest("select,input,textarea") || e.altKey || e.ctrlKey || e.metaKey)return;
    if(!["ArrowDown","ArrowUp","Home","End","ArrowRight","ArrowLeft"].includes(e.key))return;
    e.preventDefault();
    const buttons=Array.from(ref.current.querySelectorAll("button:enabled"));
    const i=buttons.indexOf(e.target), n=buttons.length;
    const previous=e.key==="ArrowUp"||e.key==="ArrowLeft";
    const index=e.key==="Home"?0:e.key==="End"?n-1:i<0?(previous?n-1:0):(i+(previous?-1:1)+n)%n;
    buttons[index]?.focus();
  }
  async function run(fn) {
    if(busy) return;
    setBusy(true);
    fail("");
    try {
      await fn();
      close();
    } catch (e) {
      fail(e.message || tr("작업을 완료하지 못했습니다."));
      setBusy(false);
    }
  }
  function copy(text, message) {
    return run(async()=>{
      try { await navigator.clipboard.writeText(text); }
      catch { throw Error(tr("클립보드 권한을 확인하세요.")); }
      notice(tr(message));
    });
  }
  function place(id) {
    return run(async () => {
      if (action === "alias") {
        const item = await api("bookmarks/" + link.id + "/aliases", {
          method: "POST", body: JSON.stringify({ category_id: id }),
        });
        saved({ kind: "bookmark", item }, false);
        await h.refreshSettings();
      } else {
        const group = h.raw.tabs.flatMap(t=>t.categories).find(g=>g.id===id);
        if (!group) throw Error(tr("카테고리를 다시 선택하세요."));
        const data = await api("bookmark-tools/bulk", {
          method: "POST", body: JSON.stringify({ action: "move", ids: [link.id], category_id: id }),
        });
        const item = {
          ...link, category_id: id,
          position: Math.min(10000, Math.max(-1, ...group.links.map(l=>l.position)) + 1),
        };
        saved({ kind: "bookmark", item }, false, true, data.undo_id);
      }
    });
  }
  function next(name, Icon, count) {
    return <button data-open={name} onClick={()=>go(name)}
      disabled={(name==="move"||name==="alias")&&!targets.length}>
      <Icon/><span>{tr(titles[name])}</span>{count>0 && <b>{count}</b>}<ChevronRight/>
    </button>;
  }
  function locate(id) {
    close();
    onLocate(id);
  }
  return createPortal(
    <Dialog ref={ref} blocked={busy} className="link-popover bookmark-menu"
      aria-label={tr("북마크 빠른 메뉴")} tabIndex={-1} onCancel={close} onKeyDown={keydown}>
      <header>
        {action?<button disabled={busy} aria-label={tr("뒤로")} onClick={()=>go("")}><ArrowLeft/></button>:
          <BookmarkIcon name={link.icon}/>}
        <span className="quick-name"><strong>{action?tr(titles[action]):link.name}</strong>
          <small>{action ? link.name : host}</small>
        </span>
        <button disabled={busy} aria-label={tr("닫기")} onClick={close}><X/></button>
      </header>
      <fieldset disabled={busy}>
        {action==="move" || action==="alias" ? <PlaceChooser targets={targets} alias={action==="alias"} place={place}/> :
         action==="copy" ? <>
           {link.url!==url && <small>{tr("현재 주소")} · {host}</small>}
           {copyFormats(link,url).map(({kind,text,count})=>{
             const [label,Icon]=formats[kind];
             return <button key={kind} onClick={()=>copy(text,"선택한 형식으로 복사했습니다.")}>
               <Icon/><span>{tr(label)}{kind==="stored" && <small>{hostOf(text)}</small>}</span>{count && <b>{count}</b>}
             </button>;
           })}
           <small>{tr("복사해도 저장된 북마크는 바뀌지 않습니다.")}</small>
         </> :
         action==="locations" ? <Locations locations={locations} current={link.id} locate={locate}/> :
         action==="meetings" ? !hidden && <RelatedEvents ids={ids}/> : <>
          {locations[0] && <button className="quick-location" title={locations[0].path} data-open="locations"
            onClick={()=>locations.length>1?go("locations"):locate(link.id)}
            aria-label={tr(locations.length>1?"저장 위치":"독에서 위치 보기")} aria-description={locations[0].path}>
            <MapPin/><span>{locations[0].path}</span>
            {locations.length>1 && <b>+{locations.length-1}</b>}<ChevronRight/>
          </button>}
          <div className="quick-commands">
            <Command icon={Star} title={link.favorite?"즐겨찾기 해제":"즐겨찾기 추가"} label="즐겨찾기"
              pressed={!!link.favorite} disabled={!!favorite.state.busy} onClick={()=>run(async()=>{
                await favorite.toggle(link.id);
                if (favorite.state.error) throw Error(favorite.state.error);
              })}/>
            {h.today.enabled && <Command icon={BookmarkCheck} title={later?"나중에 보기에서 빼기":"나중에 보기에 저장"} label="나중에 보기"
              pressed={later} disabled={h.today.pending||h.today.write.isPending||!h.today.laterRevision}
              onClick={()=>run(async()=>{
                await h.today.toggleSavedAsync(link.id);
                notice(tr(later?"나중에 보기에서 뺐습니다.":"나중에 보기에 저장했습니다."));
              })}/>}
            <Command icon={Copy} title="주소 복사" label="주소 복사" onClick={()=>copy(url,"주소를 복사했어요.")}/>
            <Command icon={Pencil} title="수정" label="수정" onClick={()=>{close();edit(target);}}/>
          </div>
          <div className="quick-section">
            {next("copy",ClipboardList)}
            {next("move",FolderInput)}
            {!link.managed && h.ready && next("alias",Link2)}
            {ids.length>0 && next("meetings",CalendarDays,ids.length)}
          </div>
          <div className="quick-section quick-extras">
            {h.ready&&!hidden&&<StageLink id={link.id} close={close}/>}
            {h.ready&&!hidden&&<QuickSites link={link} close={close}/>}
            {h.desk?.prefs&&<button onClick={()=>{close();h.desk.show({mode:"리마인더",link});}}><Bell/>{tr("리마인더 예약")}</button>}
            {h.ready&&<button onClick={()=>{close();h.inspect(link.id);}}><ArrowUpRight/>{tr("서비스 상세 · 태그")}</button>}
            {h.ready && !hidden && h.services.some(s=>["ollama","openwebui","openai","gemini","claude"].includes(s.provider)) &&
              <button onClick={()=>{close();h.askAI({question:link.name+" 페이지를 요약하고 분류해 줘",focus:link.id,scopes:["bookmarks","pages"],url:link.url});}}><Sparkles/>{tr("AI 요약 · 분류")}</button>}
          </div>
          <button className="danger" onClick={()=>{close();remove(target);}}><Trash2/>{tr("삭제")}</button>
        </>}
      </fieldset>
      {error && <small role="alert">{error}</small>}
    </Dialog>, document.body,
  );
}

export function HiddenLinks({ anchor, container, leave, enter }) {
  const { linkActions } = useCenter();
  const rect = anchor.getBoundingClientRect();
  const rows = Array.from(container.querySelector(".startpage-links").children)
    .filter((n) => n.inert)
    .map((n) => (n.matches("a,button") ? n : n.querySelector("a,button")))
    .filter(Boolean);
  const below = rect.bottom < innerHeight / 2;
  return createPortal(
    <div
      className="link-popover"
      role="group"
      aria-label={tr("숨겨진 북마크")}
      onPointerEnter={enter}
      onPointerLeave={leave}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) leave();
      }}
      style={{
        left: Math.max(8, Math.min(rect.right - 236, innerWidth - 244)),
        maxHeight: "43dvh",
        ...(below ? { top: rect.bottom + 3 } : { bottom: innerHeight - rect.top + 3 }),
      }}
    >
      {rows.map((n, i) =>
        n.tagName === "A" ? (
          <a
            key={i}
            href={n.href}
            target="_blank"
            rel="noreferrer noopener"
            {...linkActions(n.closest("[data-bookmark-id]")?.dataset.bookmarkId, n.href, leave)}
          >
            {n.title || n.textContent}
            <ArrowUpRight />
          </a>
        ) : (
          <button
            key={i}
            onClick={() => {
              n.click();
              leave();
            }}
          >
            {n.textContent}
            <ArrowUpRight />
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
