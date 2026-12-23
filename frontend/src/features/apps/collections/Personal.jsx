import { useState, useLayoutEffect, useEffect } from "react";
import {
  GripVertical,
  ArrowUp,
  ArrowDown,
  X,
  Plus,
  Pin,
  SlidersHorizontal,
  Grid2X2,
  LayoutGrid,
  List,
  History,
  Check,
} from "lucide-react";
import WidgetPanel from "../../statusbar/WidgetPanel";
import { activateWidgetPanel } from "../../widgets/widgetPanels";
import BookmarkIcon from "../../../shared/ui/BookmarkIcon";
import { bookmarkColor } from "../../bookmarks/bookmarkColors";
import { centerCommands } from "../../studio/Commands";
import { useCenter } from "../../dock/center/useHub";
import { apps } from "../catalog";

export function useProperties(dialog, active) {
  useLayoutEffect(() => {
    const el = dialog.current,
      content = document.querySelector(".startpage-content:not([inert]) .startpage-main");
    if (!el || !active || !content) return;
    function place() {
      const rect = content.getBoundingClientRect();
      el.toggleAttribute("data-sheet", innerWidth >= 900 && rect.height >= 340);
      el.style.setProperty("--wv-right", Math.max(12, innerWidth - rect.right + 9) + "px");
      el.style.setProperty("--wv-top", Math.max(12, rect.top + 8) + "px");
      el.style.setProperty("--wv-height", Math.min(innerHeight - 24, rect.height - 16) + "px");
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      el.removeAttribute("data-sheet");
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [dialog, active]);
}
export function PropertyPreview({ ui, original, category }) {
  const hostname = URL.canParse(ui.url) ? new URL(ui.url).hostname : "";
  return (
    <div className="wv-properties">
      {original.kind === "bookmark" ? (
        <BookmarkIcon name={ui.icon} style={{ color: bookmarkColor({ icon_color: ui.color }, 0) }} />
      ) : (
        <Grid2X2 size={20} />
      )}
      <div>
        <strong>{ui.names[original.kind] || "이름 없음"}</strong>
        <small>
          {original.kind === "bookmark"
            ? [category?.name, hostname].filter(Boolean).join(" / ")
            : original.item.links.length + "개 링크"}
        </small>
      </div>
      <small>미리보기</small>
    </div>
  );
}
const views = { standard: ["기본", LayoutGrid], icons: ["아이콘", Grid2X2], list: ["목록", List] };
export function ViewChoice({ group }) {
  const h = useCenter(),
    data = h.wave.data;
  if (!data) return null;
  return (
    <div role="group" aria-label={group.name + " 표시 방식"} className="wv-views">
      {Object.entries(views).map(([key, [name, Icon]]) => (
        <button
          type="button"
          key={key}
          aria-label={group.name + " " + name + " 보기"}
          title={name + " 보기"}
          disabled={h.pending}
          aria-pressed={(data.category_views[group.id] || "standard") === key}
          onClick={() => {
            const category_views = { ...data.category_views };
            if (key === "standard") delete category_views[group.id];
            else category_views[group.id] = key;
            h.wave.save({ category_views }, "");
          }}
        >
          <Icon size={13} />
        </button>
      ))}
    </div>
  );
}
export function BarEditor({ h }) {
  const { favorites, show_favorites, switcher } = h.wave.data,
    save = h.wave.save;
  const [query, type] = useState(""),
    [pick, select] = useState(""),
    items = centerCommands(h);
  function move(i, j) {
    if (i < 0 || i === j || i >= favorites.length) return;
    const order = favorites.slice();
    order.splice(j, 0, ...order.splice(i, 1));
    save({ favorites: order });
  }
  return (
    <>
      <div className="hc-row">
        <label>
          <input
            type="checkbox"
            checked={show_favorites}
            onChange={() => save({ show_favorites: !show_favorites })}
          />
          상단 바로가기 표시
        </label>
        <label>
          <input type="checkbox" checked={switcher} onChange={() => save({ switcher: !switcher })} />
          하단 작업 전환기
        </label>
      </div>
      <small>독 센터 기능을 8개까지 배치할 수 있어요. 드래그하거나 화살표로 순서를 바꾸세요.</small>
      {favorites.map((k, i) => (
        <div
          key={k}
          className="wv-bar-sort"
          draggable
          onDragStart={(e) => e.dataTransfer.setData("application/x-dock-shortcut", k)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            move(favorites.indexOf(e.dataTransfer.getData("application/x-dock-shortcut")), i);
          }}
        >
          <GripVertical size={14} />
          <span>{items.find((v) => v.pin === k)?.label || k}</span>
          <button disabled={!i} aria-label="앞으로" onClick={() => move(i, i - 1)}>
            <ArrowUp size={14} />
          </button>
          <button disabled={i === favorites.length - 1} aria-label="뒤로" onClick={() => move(i, i + 1)}>
            <ArrowDown size={14} />
          </button>
          <button
            aria-label={k + " 상단에서 제거"}
            onClick={() => save({ favorites: favorites.filter((x) => x !== k) })}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      <label>
        기능 필터
        <input
          value={query}
          placeholder="리뷰"
          onChange={(e) => {
            type(e.target.value);
            select("");
          }}
        />
      </label>
      <label>
        상단에 표시할 기능
        <select value={pick} onChange={(e) => select(e.target.value)}>
          <option value="">기능 선택</option>
          {items
            .filter(
              (v) =>
                !favorites.includes(v.pin) &&
                (v.label + " " + v.pin).toLowerCase().includes(query.trim().toLowerCase()),
            )
            .map((v) => (
              <option value={v.pin} key={v.pin}>
                {v.section} · {v.label}
              </option>
            ))}
        </select>
      </label>
      <button
        disabled={!pick || favorites.length === 8}
        onClick={async () => {
          if (await save({ favorites: [...favorites, pick] })) {
            type("");
            select("");
          }
        }}
      >
        <Plus size={15} />
        상단에 추가
      </button>
    </>
  );
}
export function BarPins() {
  const [compact, set] = useState(() => innerWidth <= 900);
  useEffect(() => {
    const change = () => set(innerWidth <= 900);
    window.addEventListener("resize", change);
    return () => window.removeEventListener("resize", change);
  }, []);
  const h = useCenter(),
    d = h.wave.data;
  if (!d || h.forge.masked) return null;
  if (h.editing)
    return (
      <button
        className="wv-bar-edit statusbar-widget"
        aria-label="상단바 편집"
        title="상단바 편집"
        onClick={() => {
          h.forge.setJump({ panel: "배치", section: "상단바와 작업 전환기" });
          h.setPanel("배치");
        }}
      >
        <SlidersHorizontal size={15} />
        <span>상단바 편집</span>
      </button>
    );
  if (!d.show_favorites || !d.favorites.length) return null;
  const list = centerCommands(h),
    pins = d.favorites.map((x) => list.find((v) => v.pin === x)).filter(Boolean);
  return compact ? (
    <WidgetPanel
      label="상단 바로가기"
      className="wv-tasks wv-quick"
      trigger={({ togglePin, open }) => (
        <button
          className="statusbar-widget"
          aria-label="상단 바로가기"
          aria-expanded={open}
          onClick={togglePin}
        >
          <Pin size={14} />
        </button>
      )}
    >
      {pins.map((v) => (
        <button
          key={v.pin}
          onClick={() => {
            activateWidgetPanel(null);
            v.run();
          }}
        >
          {v.label}
          <small>{v.section}</small>
        </button>
      ))}
    </WidgetPanel>
  ) : (
    <div className="wv-pins" role="group" aria-label="상단 바로가기">
      <Pin size={12} />
      {pins.map((v) => (
        <button key={v.pin} title={v.section + " · " + v.label} onClick={v.run}>
          {v.label}
        </button>
      ))}
    </div>
  );
}
function task(h, stored) {
  const { view, target } = h.board,
    key =
      stored ||
      (view === "bookmarks" ? "tab/" + h.activeTab : view === "tools" ? "app/" + (target || "all") : view),
    id = key?.slice(4);
  if (key?.startsWith("tab/")) {
    const i = h.page.tabs.findIndex((x) => x.id === id);
    return i < 0 ? null : { key, title: h.page.tabs[i].name, kind: "북마크", run: () => h.selectTab(i) };
  }
  if (key?.startsWith("app/")) {
    const title = id === "all" ? "전체 앱" : apps.find((x) => x.id === id)?.name;
    return title ? { key, title, kind: "앱", run: () => h.openTool(id) } : null;
  }
  return ["widgets", "today"].includes(key)
    ? { key, title: key === "widgets" ? "위젯" : "캘린더", kind: "화면", run: () => h.switchSurface(key) }
    : null;
}
export function TaskSwitch({configure,editing}) {
  const h = useCenter(),
    current = task(h),
    prefs=h.wave.data,
    enabled = prefs?.switcher && !h.forge.masked;
  const includes=prefs?.recent_types?.includes(current?.kind),limit=prefs?.recent_limit||8;
  const [items, record] = useState([]),
    key = current?.key;
  useEffect(() => {
    if (!enabled) record([]);
    else record(old=>[...(key&&includes?[key]:[]),...old.filter(v=>v!==key&&prefs.recent_types.includes(task(h,v)?.kind))].slice(0,limit+1));
  }, [enabled, key, h.owner,includes,limit,prefs?.recent_types.join(",")]);
  const earlier = items
    .filter((x) => x !== key)
    .map((x) => task(h, x))
    .filter(Boolean);
  if(editing)return <button type="button" className="statusbar-widget" aria-label="최근 작업 설정" onClick={configure}><History size={15}/>최근 작업</button>
  if (!enabled || (!earlier.length&&!prefs.recent_always)) return null;
  return (
    <WidgetPanel
      label="최근 작업"
      className="wv-tasks"
      trigger={({ open, togglePin }) => (
        <button
          className="statusbar-widget"
          aria-label="작업 전환기"
          aria-expanded={open}
          onClick={togglePin}
        >
          <History size={16} />{prefs.recent_caption&&<span>최근 작업 · {Math.min(limit,earlier.length)}</span>}
        </button>
      )}
    >
      <header>
        <strong>최근 작업</strong>
        <button
          onClick={() => {
            record(includes?[key]:[]);
            activateWidgetPanel(null);
          }}
        >
          비우기
        </button>
      </header>
      <small>
        <Check size={13} />
        {current?.title} · 현재 화면
      </small>
      {!earlier.length&&<small>다른 탭이나 앱으로 전환하면 여기에 표시됩니다.</small>}
      {earlier.slice(0,limit).map((x) => (
        <button
          type="button"
          key={x.key}
          onClick={() => {
            activateWidgetPanel(null);
            x.run();
          }}
        >
          <span>{x.title}</span>
          <small>{x.kind}</small>
        </button>
      ))}
    </WidgetPanel>
  );
}
