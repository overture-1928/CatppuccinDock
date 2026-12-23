import {favoriteRows} from "./favoriteShelf";
import {tr} from "../../shared/lib/locale.js"
import { useId, useEffect, useRef, useMemo } from "react";
import { toggleSection } from "../../shared/hooks/disclosureMotion";
import { useFormState, useChange, classes } from "../../shared/core/forms";
import {recommend} from "../dock/insights/features"
import { Sparkles, Tags, Star, Pencil, History, Pause, ChevronLeft, ChevronRight, ChevronDown, ChevronUp } from "lucide-react";
import DockIcon from "../../shared/ui/DockIcon";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";
import ServiceStatus from "../../shared/ui/ServiceStatus";
import { VisitHistory } from "./VisitHistory";
import { stepLink, visibleLinks } from "./visitHistory";
import { BookmarkPicker, bookmarkChoices } from "./BookmarkPicker";
import {SmartButton} from "../dock/panels/Bookmarks"
import { useCenter } from "../dock/center/useHub";
export default function BookmarkShelf(input) {
  const props = {
    statuses: {},
    ...input,
  };
  const { linkActions, extra,setPanel,desk,activeTab,pending,ready } = useCenter();
  const currentOnly = props.mode === "favorites" && extra.favoriteShelf?.current_tab;
  const scope = currentOnly ? "favorites:"+activeTab : props.mode;
  const suggested=props.mode==="recommended"
  const links = useRef(null);
  const positions = useRef(new Map());
  const { state, toggle } = props.favorite;
  const ui = useFormState(() => ({
    canPrevious: false,
    canNext: false,
    position: {
      start: 0,
      end: 0,
      left: 0,
      width: 100,
    },
    managing: false,
    history: false,
  }));
  const runtime = useRef({
    resizeObserver: undefined,
  }).current;
  const all = useMemo(() => bookmarkChoices(props.portal), [props.portal.tabs]);
  const byId = useMemo(() => new Map(all.map(link => [link.id, link])), [all]);
  const recent = (props.portal.recentBookmarks || []).map(id => byId.get(id)).filter(Boolean);
  const derived = {
    all, recent,
    items: suggested ? recommend(all, desk, props.statuses) :
      props.mode === "favorites" ? favoriteRows(all, extra.favoriteShelf?.order, currentOnly ? activeTab : undefined) : recent,
    get iconsOnly() {
      return props.portal.bookmarkShelfDisplay === "icons";
    },
    get overflowing() {
      return ui.canPrevious || ui.canNext;
    },
    get positionLabel() {
      return `${props.mode === "favorites" ? "즐겨찾기" : suggested?"추천":"최근 사용"} ${ui.position.start}–${ui.position.end} / ${derived.items.length}`;
    },

  };
  const stripId = useId();
  function updateOverflow() {
    const element = links.current;
    ui.canPrevious = !!element && element.scrollLeft > 1;
    ui.canNext = !!element && element.scrollWidth - element.clientWidth - element.scrollLeft > 1;
    if (!element) {
      ui.position = {
        start: 0,
        end: 0,
        left: 0,
        width: 100,
      };
      return;
    }
    const bounds = element.getBoundingClientRect();
    ui.position = {
      ...visibleLinks(element.children, bounds),
      left: element.scrollWidth ? (Math.max(0, element.scrollLeft) / element.scrollWidth) * 100 : 0,
      width: element.scrollWidth ? Math.min(100, (element.clientWidth / element.scrollWidth) * 100) : 100,
    };
  }
  function observeStrip() {
    runtime.resizeObserver?.disconnect();
    if (links.current) runtime.resizeObserver?.observe(links.current);
    updateOverflow();
  }
  function scrollStrip(direction) {
    links.current?.scrollBy({
      left: direction * Math.max(24, links.current.clientWidth * 0.75),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }
  useChange([derived.items.map((link) => link.id).join(",")], () => props.onLayoutChange?.());
  useChange(
    [derived.items.map((link) => link.id).join(","), props.collapsed, derived.iconsOnly],
    observeStrip,
  );
  useChange([scope], () => {
    if (links.current) links.current.scrollLeft = positions.current.get(scope) || 0;
    updateOverflow();
  });
  useEffect(() => {
    runtime.resizeObserver = new ResizeObserver(updateOverflow);
    observeStrip();
    return () => {
      runtime.resizeObserver?.disconnect();
    };
  }, []);
  return (
    <section
      aria-label={tr("즐겨찾기와 최근 사용")}
      className={classes("bookmark-shelf", {
        "shelf-collapsed": props.collapsed,
        "shelf-icons-only": derived.iconsOnly,
      })}
    >
      <div className="bookmark-shelf-heading">
        <div className="shelf-modes">
          <button
            aria-label={tr("즐겨찾기")}
            title={tr(currentOnly ? "즐겨찾기 · 현재 탭만" : "즐겨찾기")}
            aria-pressed={props.mode === "favorites"}
            onClick={() => props.onModeChange("favorites")}
          >
            <Star size={13} fill={currentOnly ? "currentColor" : "none"}/>
            {!derived.iconsOnly ? <span>{tr("즐겨찾기")}</span> : null}
          </button>
          <button
            aria-label={tr("최근 사용")}
            title={tr(props.tracking.paused ? "최근 사용 · 이 탭에서 기록 중지됨" : "최근 사용")}
            aria-pressed={props.mode === "recent"}
            onClick={() => props.onModeChange("recent")}
          >
            {props.tracking.paused ? <Pause size={13} aria-label={tr("기록 중지됨")} /> : <DockIcon name="recent" size={13} />}
            {!derived.iconsOnly ? <span>{tr("최근 사용")}</span> : null}
          </button>
          {desk?.prefs&&<button aria-label={tr("추천")} title={tr("사용 빈도와 최근 방문으로 추천")} aria-pressed={suggested} onClick={()=>props.onModeChange("recommended")}><Sparkles size={13}/>{suggested&&!derived.iconsOnly&&<span>{tr("추천")}</span>}</button>}
        </div>
        <div className="shelf-actions"><SmartButton/>
          {!!extra.collections?.length && <button className="shelf-manage" title={tr("스마트 카테고리")} aria-label={tr("스마트 카테고리")} onClick={()=>setPanel("모음")}><Tags size={14}/></button>}
          {derived.overflowing ? (
            <button
              aria-label={tr(props.mode === "favorites" ? "이전 즐겨찾기" : suggested?"이전 추천":"이전 최근 사용")}
              disabled={!ui.canPrevious}
              className="shelf-scroll-button shelf-scroll-prev"
              onClick={() => {
                scrollStrip(-1);
              }}
            >
              <ChevronLeft size={14} />
            </button>
          ) : null}
          {derived.overflowing ? (
            <button
              aria-label={tr(props.mode === "favorites" ? "다음 즐겨찾기" : suggested?"다음 추천":"다음 최근 사용")}
              disabled={!ui.canNext}
              className="shelf-scroll-button shelf-scroll-next"
              onClick={() => {
                scrollStrip(1);
              }}
            >
              <ChevronRight size={14} />
            </button>
          ) : null}
          {props.mode === "favorites" ? (
            <button
              aria-label={tr("즐겨찾기 관리")}
              title={tr("즐겨찾기 관리")}
              className="shelf-manage shelf-manage-icon"
              onClick={() => {
                state.error = "";
                ui.managing = true;
              }}
            >
              <Pencil size={13} />
            </button>
          ) : !suggested ? (
            <button
              aria-label={tr(derived.recent.length ? "기록 지우기" : "최근 사용 관리")}
              title={tr("기록 관리 · 일시중지 및 기록 지우기")}
              className="shelf-manage shelf-clear"
              aria-haspopup="dialog"
              onClick={() => { state.error = ""; ui.history = true; }}
            >
              <History size={14} />
              {!props.collapsed && !derived.iconsOnly && <span>{tr(props.tracking.paused ? "기록 중지됨" : "기록 관리")}</span>}
            </button>
          ) : null}
          <button
            aria-label={tr(props.collapsed ? "즐겨찾기·최근 사용 펼치기" : "즐겨찾기·최근 사용 접기")}
            aria-expanded={!props.collapsed}
            aria-controls={stripId}
            className="shelf-fold-button"
            onClick={(event) =>
              toggleSection(event.currentTarget.closest(".bookmark-shelf"), () =>
                props.onCollapsedChange(!props.collapsed),
              )
            }
          >
            {props.collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </div>
      </div>
      <div id={stripId} className="shelf-strip" data-scrollable={ui.canNext || ui.canPrevious}>
        {derived.items.length ? (
          <div
            ref={links}
            tabIndex={0}
            aria-label={tr(props.mode === "favorites" ? "즐겨찾기 링크 목록" : suggested?"추천 링크 목록":"최근 사용 링크 목록")}
            className="startpage-links shelf-links"
            onScroll={event => {
              positions.current.set(scope, event.currentTarget.scrollLeft);
              updateOverflow();
            }}
            onKeyDown={(event) => {
              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
              const strip = event.currentTarget;
              const index = Array.prototype.indexOf.call(strip.children, event.target);
              const next = stepLink(event.key, index, strip.childElementCount);
              if (next < 0) return;
              event.preventDefault();
              event.stopPropagation();
              const item = strip.children[next];
              item.focus({ preventScroll: true });
              const rect = item.getBoundingClientRect(), view = strip.getBoundingClientRect();
              if (rect.left < view.left) strip.scrollLeft += rect.left - view.left - 4;
              else if (rect.right > view.right) strip.scrollLeft += rect.right - view.right + 4;
            }}
          >
            {derived.items.map((link) => (
              <a
                key={link.id}
                data-bookmark-id={link.id}
                href={link.url}
                title={link.reason?link.name+" · "+link.reason:link.name}
                aria-label={link.name}
                target="_blank"
                rel="noopener noreferrer"
                className="startpage-link"
                {...linkActions(link.id, link.url)}
              >
                <BookmarkIcon
                  name={link.icon}
                  style={{
                    color: link.displayColor,
                  }}
                  className="bookmark-icon"
                />
                {!derived.iconsOnly ? <span>{link.name}</span> : null}
                {props.statuses[link.id] ? <ServiceStatus status={props.statuses[link.id]} /> : null}
              </a>
            ))}
          </div>
        ) : (
          <p className="shelf-empty">
            {props.mode === "favorites"
              ? <button className="shelf-start" aria-haspopup="dialog" onClick={() => { state.error = ""; ui.managing = true; }}>
                  <Star size={14}/> {tr(currentOnly ? "이 탭의 즐겨찾기 관리" : "즐겨찾기 고르기")}
                </button>
              : suggested?"북마크를 사용하면 여기에 추천이 표시됩니다.":"열었던 북마크가 여기에 표시됩니다."}
          </p>
        )}
        {derived.overflowing ? (
          <div
            role="img"
            aria-label={derived.positionLabel}
            title={derived.positionLabel}
            className="shelf-position"
          >
            <span
              style={{
                left: `${ui.position.left}%`,
                width: `${ui.position.width}%`,
              }}
            />
          </div>
        ) : null}
      </div>
      {ui.history && <VisitHistory favorite={props.favorite} links={byId} tracking={props.tracking} onHistory={props.onHistory}
        zone={props.portal.clock.timezone || "Asia/Seoul"} onLocate={props.onLocate}
        close={() => { ui.history = false; }}/>}
      {ui.managing && (
        <BookmarkPicker
          links={derived.all}
          favorite={ready ? props.favorite : undefined}
          busy={!!state.busy || pending}
          error={state.error}
          toggle={toggle}
          close={() => {
            ui.managing = false;
          }}
        />
      )}
    </section>
  );
}
