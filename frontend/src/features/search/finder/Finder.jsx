import {tr} from "../../../shared/lib/locale.js";
import { ArrowUp, Pin, PinOff, Search, History, LayoutGrid, ListFilter, X, Boxes, CornerDownLeft } from "lucide-react";
import { Fragment, useState, useRef, useLayoutEffect } from "react";
import { useCenter } from "../../dock/center/useHub";
import { centerCommands } from "../../studio/Commands";
import { matchFeature } from "../../dock/insights/features";
import "./finder.css";

// Only stable feature ids, scoped to this account in this browser tab.
function recentKey(owner) { return "dock:feature-history:" + owner; }
function recentIds(owner) {
  try {
    const items = JSON.parse(sessionStorage.getItem(recentKey(owner)) || "[]");
    return Array.isArray(items) ? items.filter(x=>typeof x==="string").slice(0,12) : [];
  } catch { return []; }
}
function launch(owner, item) {
  const next = [item.pin, ...recentIds(owner).filter(id=>id!==item.pin)].slice(0,12);
  try { sessionStorage.setItem(recentKey(owner), JSON.stringify(next)); } catch { /* storage disabled */ }
  item.run();
}

export function FeaturePins({ tile = false }) {
  const h = useCenter();
  const pins = h.desk?.prefs?.feature_pins || [];
  if (!pins.length && !tile) return null;
  const items = centerCommands(h).filter((x) => pins.includes(x.pin));
  if (!items.length) {
    return tile ? (
      <button
        type="button"
        className="or-mini"
        onClick={() => {
          h.forge.setJump({ panel: "배치", finder: true });
          h.setPanel("배치");
        }}
      >
        <Pin size={14} />
        {tr("바로가기 고정")}
      </button>
    ) : null;
  }
  return (
    <div className={tile ? "or-pins or-pins-card" : "or-pins"} aria-label={tr("고정한 기능")} role="group">
      {!tile && <Pin size={14} />}
      {items.map((x) => (
        <button
          type="button"
          key={x.pin}
          disabled={h.pending}
          title={x.section + " · " + x.label}
          onClick={()=>launch(h.owner,x)}
        >
          {x.label}
        </button>
      ))}
    </div>
  );
}

export function Finder({ close, pages }) {
  const h = useCenter(),
    d = h.desk;
  const [query, type] = useState(""),
    [active, select] = useState(0);
  const pins = d.prefs?.feature_pins || [];
  const list = centerCommands(h);
  const [scope, filter] = useState("all");
  const [recent, setRecent] = useState(()=>recentIds(h.owner));
  const [browsing, browse] = useState(false);
  const terms = query.trim().split(/\s+/);
  const found = list.filter(x=>matchFeature(x, query) || terms.every(t=>matchFeature(x,t)));
  const groups = new Map();
  for (const x of list) if (!groups.has(x.section)) groups.set(x.section, pages[x.pin.split("/")[0]]?.[0] || Boxes);
  const counts = new Map();
  for (const x of found) counts.set(x.section,(counts.get(x.section)||0)+1);
  const pinned = found.filter(x=>pins.includes(x.pin));
  const history = recent.map(id=>found.find(x=>x.pin===id)).filter(Boolean);
  const scopes = [["all",tr("전체"),LayoutGrid,found.length],["pinned",tr("고정"),Pin,pinned.length],
    ["recent",tr("최근 사용"),History,history.length],
    ...[...groups].map(([label,Icon])=>[label,label,Icon,counts.get(label)||0])];
  const matches = scope==="all" ? found : scope==="pinned" ? pinned : scope==="recent" ? history :
    found.filter(x=>x.section===scope);
  if(query.trim()) matches.sort((a, b) => Number(b.label === query.trim()) - Number(a.label === query.trim()));
  const cursor = Math.min(active, matches.length - 1);
  const sectionOf = x => scope==="recent" || scope==="pinned" || query.trim()
    ? "" : pins.includes(x.pin) ? tr("고정한 기능") : x.section;
  const scroll = useRef(null),
    input = useRef(null);
  useLayoutEffect(() => {
    if (!cursor && scroll.current) scroll.current.scrollTop = 0;
    else scroll.current?.querySelector("[data-active=true]")?.scrollIntoView({ block: "nearest" });
  }, [cursor, query, scope, browsing, pins.join("|")]);
  function choose(id) {
    filter(id); select(0); browse(false);
    input.current?.focus({preventScroll:true});
  }
  function reset() { type(""); choose("all"); }
  function clearHistory() {
    try { sessionStorage.removeItem(recentKey(h.owner)); } catch { /* storage disabled */ }
    setRecent([]); choose("recent");
  }
  function open(x) {
    if (!x || h.pending) return;
    close();
    launch(h.owner, x);
  }
  function key(e) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (browsing) {
      if(e.key==="ArrowDown") {
        e.preventDefault();
        scroll.current.previousElementSibling.querySelector("[aria-pressed=true]")?.focus();
      }
      return;
    }
    if (e.key === "Enter") open(matches[cursor]);
    else if(e.key==="PageUp"||e.key==="PageDown") {
      const rows=Math.max(1,Math.floor(scroll.current.clientHeight / 44));
      select(Math.max(0,Math.min(matches.length-1,cursor+(e.key==="PageDown"?rows:-rows))));
    }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp")
      select(
        matches.length ? (cursor + matches.length + (e.key === "ArrowDown" ? 1 : -1)) % matches.length : 0,
      );
    else return;
    e.preventDefault();
  }
  function save(arr) {
    input.current?.focus({ preventScroll: true });
    return d.save({ feature_pins: arr });
  }
  const stale = pins.filter((p) => !list.some((x) => x.pin === p));
  return (
    <div className="or-find" data-browsing={browsing} onKeyDown={e=>{
      if (e.key==="Escape" && browsing && !e.nativeEvent.isComposing) {
        e.preventDefault();e.stopPropagation();browse(false);input.current?.focus();
      }
    }}>
      <label>
        <Search size={16} />
        <input
          ref={input}
          autoFocus
          value={query}
          aria-label={tr("독 센터 기능 찾기")}
          placeholder={tr("기능 이름 또는 초성 검색")}
          onKeyDown={key}
          onChange={(e) => {
            browse(false);
            type(e.target.value);
            select(0);
          }}
        />
        {query && <button aria-label={tr("검색어 지우기")} onClick={()=>{type("");choose(scope);}}><X size={15}/></button>}
      </label>
      <div className="or-find-count">
        <button className="or-filter-toggle" aria-label={tr("기능 분류 선택")} aria-expanded={browsing}
          onClick={()=>browse(!browsing)}><ListFilter size={14}/>{scopes.find(row=>row[0]===scope)?.[1]}</button>
        <small role="status">{tr("검색 결과")} {matches.length}{tr("개")}
          {matches[cursor] && <span className="or-reader"> · {cursor+1} · {matches[cursor].section} · {matches[cursor].label}</span>}
        </small>
        {scope==="recent" && recent.length ? <button className="or-clear" onClick={clearHistory}>{tr("기록 지우기")}</button> :
          <small>{tr("고정")} {pins.length} / 8</small>}
      </div>
      {d.issue && <small role="alert">{d.issue}</small>}
      {!!stale.length && (
        <button disabled={d.saving} onClick={() => save(pins.filter((p) => !stale.includes(p)))}>
          사용할 수 없는 바로가기 {stale.length}개 해제
        </button>
      )}
      <div className="or-finder-body">
      <div className="or-scopes" role="group" aria-label={tr("기능 분류")}>
        {scopes.map(([id,label,Icon,count])=><button key={id} aria-pressed={scope===id}
          aria-label={label+" "+tr("기능만 보기")} onClick={()=>choose(id)}>
          <Icon size={15}/><span>{label}</span><small>{count}</small>
        </button>)}
      </div>
      <div className="or-found" ref={scroll}>
        {!matches.length && <section className="or-nothing">
          <Search size={22}/>
          <strong>{tr(!query && scope==="recent" ? "최근에 연 기능이 없습니다." : !query && scope==="pinned" ?
            "고정한 기능이 없습니다." : "일치하는 기능이 없습니다.")}</strong>
          <small>{tr(scope==="recent"?"이 탭에서 검색하거나 고정 목록에서 연 기능이 표시됩니다.":
            scope==="pinned"?"검색 결과 오른쪽의 핀을 눌러 바로가기를 추가하세요.":"메뉴 이름이나 초성으로도 찾을 수 있습니다.")}</small>
          <button onClick={reset}>{tr("전체 기능 보기")}</button>
        </section>}
        {matches.map((x, i) => {
          const pos = pins.indexOf(x.pin),
            pinned = pos >= 0;
          const title = x.label + " "+tr(pinned ? "고정 해제" : "고정");
          const group = sectionOf(x);
          return (
            <Fragment key={x.pin}>
            {group && (!i || sectionOf(matches[i-1])!==group) && <h3>{group}</h3>}
            <div data-active={cursor === i} data-pinned={pinned}>
              <button onClick={() => open(x)} disabled={h.pending}>
                <small className={group===x.section || x.section===x.label ? "or-reader":""}>{x.section}</small>
                <span>{x.section===x.label ? x.label+" "+tr("메뉴 열기") : x.label}</span>
                {cursor===i && <CornerDownLeft aria-hidden="true" size={13}/>}
              </button>
              {pos > 0 && (
                <button
                  aria-label={x.label + " "+tr("앞으로 이동")}
                  title={tr("앞으로 이동")}
                  disabled={d.saving}
                  onClick={() => {
                    const next = pins.slice();
                    next.splice(pos - 1, 2, pins[pos], pins[pos - 1]);
                    save(next);
                  }}
                >
                  <ArrowUp size={15} />
                </button>
              )}
              <button
                aria-label={title}
                title={title}
                aria-pressed={pinned}
                disabled={!d.prefs || d.saving || (!pinned && pins.length >= 8)}
                onClick={() => save(pinned ? pins.filter((p) => p !== x.pin) : [...pins, x.pin])}
              >
                {pinned ? <PinOff size={15} /> : <Pin size={15} />}
              </button>
            </div>
            </Fragment>
          );
        })}
      </div>
      </div>
    </div>
  );
}
