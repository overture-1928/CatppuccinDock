import {useCompanion} from "../dock/companion/context";
import { useId, useRef, useLayoutEffect } from "react";
import { Clock3, Ellipsis, Heart, House, Library, ListMusic, Search, ExternalLink, Play } from "lucide-react";

const display=name=>({"내 목록":"보관함","좋아요":"좋아요한 곡","재생목록":"대기열"})[name]||name;
const tabs = [
  ["홈", House],
  ["내 목록", Library],
  ["좋아요", Heart],
  ["최근 재생", Clock3],
  ["재생목록", ListMusic],
  ["검색", Search],
];

export function MusicBrowser({ section, view, term, count, children }) {
  const {resume}=useCompanion();
  const pane=useRef(null),navigation=useRef(null);
  useLayoutEffect(()=>{
    const nav=navigation.current;
    function hint(){nav.dataset.more=String(nav.scrollWidth>nav.clientWidth+nav.scrollLeft+2)}
    const observer=new ResizeObserver(hint);
    observer.observe(nav);
    nav.addEventListener("scroll",hint,{passive:true});
    hint();
    return ()=>{observer.disconnect();nav.removeEventListener("scroll",hint)};
  },[section,term,count]);
  const key="music:scroll:"+section+(section==="검색"?":"+term:"");
  useLayoutEffect(()=>{
    const el=pane.current;
    if(!el||!resume)return;
    el.scrollTop=resume.get(key)||0;
    return ()=>{resume.set(key,el.scrollTop)};
  },[resume,key]);
  return (
    <div className="music-browse">
      <nav ref={navigation} aria-label="내 음악">
        {tabs.map(([name, Icon]) => {
          if (name === "검색" && !term) return null;
          const badge = name === "재생목록" && count > 0;
          const label = badge ? display(name) + " " + count : display(name);
          return (
            <button
              key={name}
              title={label}
              aria-label={label}
              aria-pressed={section === name}
              onClick={() => view(name)}
            >
              <Icon size={15} />
              <span>{display(name)}</span>
              {badge && <b>{count}</b>}
            </button>
          );
        })}
      </nav>
      <div key={key} ref={pane} className="music-scroll">
        {children}
      </div>
    </div>
  );
}

export function MusicHeading({ section, term, list, start }) {
  const searching = section === "검색";
  const heading = searching ? term : section === "홈" ? "바로 듣기" : display(section);
  return (
    <div className="music-heading">
      <h2 title={heading}>{heading}</h2>
      {!!list.length && <small>{list.length}곡</small>}
      {searching && (
        <a
          href={"https://music.youtube.com/search?q=" + encodeURIComponent(term)}
          target="_blank"
          rel="noreferrer"
          aria-label="YouTube Music에서 검색"
          title="YouTube Music에서 검색"
        >
          <span>YouTube Music</span>
          <ExternalLink size={14} />
        </a>
      )}
      {!!list.length && (
        <button title="전체 재생" aria-label="전체 재생" onClick={() => start(list[0], list)}>
          <Play size={13} fill="currentColor" />
          <span>전체 재생</span>
        </button>
      )}
    </div>
  );
}

// A native popover stays above the scroll pane and handles outside clicks and Escape.
export function TrackMenu({ track, actions }) {
  const id = useId();
  const trigger = useRef(null);
  function position(event) {
    if (event.newState !== "open") return;
    const box = trigger.current.getBoundingClientRect();
    const menu = event.currentTarget;
    const left = Math.max(
      8,
      Math.min(window.innerWidth - menu.offsetWidth - 8, box.right - menu.offsetWidth),
    );
    const top =
      box.bottom + 5 + menu.offsetHeight < window.innerHeight - 8
        ? box.bottom + 5
        : Math.max(8, box.top - menu.offsetHeight - 5);
    menu.style.left = left + "px";
    menu.style.top = top + "px";
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="track-more"
        aria-label={track.title + " 더보기"}
        title="곡 메뉴"
        popoverTarget={id}
      >
        <Ellipsis size={18} />
      </button>
      <div
        id={id}
        className="track-menu"
        popover="auto"
        onToggle={position}
        role="group"
        aria-label="곡 메뉴"
      >
        <strong>{track.title}</strong>
        <small>{track.artist}</small>
        {actions.filter(Boolean).map(([label, Icon, run, disabled]) => (
          <button
            key={label}
            aria-label={track.title + " " + label}
            disabled={disabled}
            onClick={(e) => {
              e.currentTarget.parentElement.hidePopover();
              run();
            }}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>
    </>
  );
}
