import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCenter } from "../center/useHub";
import { Pin, X, Minus } from "lucide-react";
const Compare = lazy(() => import("./Pair"));
const Widget = lazy(() => import("../layout/HomeLayout").then((m) => ({ default: m.PinnedWidget })));

function WidgetBody({ id, temporary }) {
  const h = useCenter(),
    item = h.board.dashboard.data?.widgets.find((v) => v.id === id),
    spec = h.board.catalog.data?.[item?.widget_type];
  const [open, set] = useState(null),
    [fold, toggle] = useState(false);
  if (!item || !spec)
    return (
      <button type="button" onClick={() => h.desk.tray.pin(null)}>
        위젯이 없습니다 · 닫기
      </button>
    );
  const name = item.title || spec.name;
  return (
    <>
      <header>
        <strong>{name}</strong>
        {temporary ? (
          <small>스페이스 키를 놓으면 돌아갑니다</small>
        ) : (
          <>
            <button aria-label={fold ? "고정 화면 펼치기" : "고정 화면 접기"} onClick={() => toggle(!fold)}>
              {fold ? <Pin size={15} /> : <Minus size={15} />}
            </button>
            <button aria-label="상세 고정 해제" onClick={() => h.desk.tray.pin(null)}>
              <X size={16} />
            </button>
          </>
        )}
      </header>
      {!fold && (
        <div className="hz-pin-body">
          <Suspense fallback={null}>
            <Widget
              entry={{ item, spec, name, id: "widget-" + id }}
              owner={h.owner}
              zone={h.page.clock.timezone}
              full
              open={open}
              setOpen={set}
            />
          </Suspense>
        </div>
      )}
    </>
  );
}
function Cover({ children }) {
  const ref = useRef(null);
  useEffect(() => {
    const panel = document.querySelector(".startpage-main");
    if (!panel) return;
    function position() {
      const { left, top, width, height } = panel.getBoundingClientRect();
      if (ref.current)
        Object.assign(ref.current.style, {
          left: left + "px",
          top: top + "px",
          width: width + "px",
          height: height + "px",
        });
    }
    position();
    const resize = new ResizeObserver(position);
    resize.observe(panel);
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    return () => {
      resize.disconnect();
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
    };
  }, []);
  return createPortal(
    <aside className="hz-cover" ref={ref}>
      {children}
    </aside>,
    document.body,
  );
}
export function FocusOverlay() {
  const h = useCenter(),
    t = h.desk.tray,
    [peek, set] = useState(null);
  const active = h.board.view === "bookmarks" && !h.editing && !h.panel && !h.forge.masked;
  useEffect(() => {
    if (!active) {
      set(null);
      return;
    }
    let saved = null;
    function release() {
      if (!saved) return;
      saved.focus?.({ preventScroll: true });
      saved = null;
      set(null);
    }
    function press(e) {
      if (
        document.querySelector("dialog[open]") ||
        e.target.closest("input,select,textarea,[contenteditable=true]")
      )
        return;
      if (e.key === "Escape" && t.pair) {
        e.preventDefault();
        e.stopPropagation();
        t.compare(null);
        return;
      }
      if (e.code !== "Space" || e.altKey || e.metaKey || e.ctrlKey || t.pair) return;
      const card =
        e.target.closest("[data-peek]") ||
        (!e.target.closest("button,a") && document.querySelector("[data-peek]:hover"));
      if (!card || e.target.closest("button,input,a")) return;
      e.preventDefault();
      e.stopPropagation();
      if (!saved && !e.repeat) {
        saved = document.activeElement;
        set(card.dataset.peek);
      }
    }
    function up(e) {
      if (e.code === "Space") release();
    }
    window.addEventListener("keydown", press, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", press, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", release);
    };
  }, [active, t.pair]);
  if (h.forge.masked) return null;
  if (active && (t.pair || peek))
    return (
      <Cover>
        {t.pair ? (
          <Suspense fallback={null}>
            <Compare key={t.pair.join()} ids={t.pair} />
          </Suspense>
        ) : (
          <WidgetBody id={peek} temporary />
        )}
      </Cover>
    );
  return t.pinned
    ? createPortal(
        <aside className="hz-side">
          <WidgetBody id={t.pinned} key={t.pinned} />
        </aside>,
        document.body,
      )
    : null;
}
