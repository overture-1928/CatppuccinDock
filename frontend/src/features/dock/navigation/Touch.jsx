import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { Bell, CalendarDays, Search, PanelTop, Plus, X } from "lucide-react";
import { useCenter } from "../center/useHub";
const constrain = (v, a, b) => Math.max(a, Math.min(b, v));
export function useReach(editing) {
  const h = useCenter(),
    v = h.local.value;
  const [origin, set] = useState(null),
    press = useRef(null),
    block = useRef(false);
  const hand = v.hand,
    enabled = !editing && !h.forge.masked && (hand === "left" || hand === "right");
  function clear() {
    clearTimeout(press.current?.timer);
    press.current = null;
  }
  useEffect(() => {
    const close = () => {
      clear();
      set(null);
    };
    const key = (e) => {
      if (e.key === "Escape" && origin) {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("resize", close);
    window.addEventListener("keydown", key, true);
    return () => {
      clear();
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", key, true);
    };
  }, [origin, enabled]);
  const handlers = !enabled
    ? {}
    : {
        onPointerDownCapture(e) {
          clear();
          block.current = false;
          if (!e.isPrimary || e.button !== 0 || e.target.closest("input,select,textarea,dialog")) return;
          const { clientX: x, clientY: y } = e;
          press.current = {
            x,
            y,
            timer: setTimeout(() => {
              block.current = true;
              set({ x, y });
            }, v.press || 520),
          };
        },
        onContextMenuCapture(e) {
          if (press.current || block.current) e.preventDefault();
        },
        onPointerMoveCapture(e) {
          const p = press.current;
          if (p && Math.hypot(p.x - e.clientX, p.y - e.clientY) > (v.drag || 9)) clear();
        },
        onPointerLeave: clear,
        onPointerUpCapture: clear,
        onPointerCancelCapture: clear,
        onClickCapture(e) {
          if (block.current && e.detail) {
            block.current = false;
            e.preventDefault();
            e.stopPropagation();
          }
        },
      };
  if (!enabled || !origin) return { handlers };
  const sign = hand === "left" ? 1 : -1;
  const x = constrain(origin.x, sign === 1 ? 32 : 163, innerWidth - (sign === 1 ? 163 : 32));
  const above = origin.y > innerHeight / 2,
    y = constrain(origin.y, above ? 160 : 32, innerHeight - (above ? 32 : 160));
  const options = [
    ["검색", Search, () => h.openSearch()],
    ["할 일", Plus, () => h.today.add()],
    ["캘린더", CalendarDays, () => h.switchSurface("today")],
    ["위젯", PanelTop, () => h.switchSurface("widgets")],
    ["알림", Bell, () => h.setPanel("알림")],
  ];
  return {
    handlers,
    menu: createPortal(
      <div
        className="hz-reach"
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) set(null);
        }}
        role="group"
        aria-label="한 손 메뉴"
      >
        <button style={{ left: x, top: y }} aria-label="한 손 메뉴 닫기" onClick={() => set(null)}>
          <X size={17} />
        </button>
        {options.map(([name, Icon, fn], i) => {
          const a = (i * Math.PI) / 8;
          return (
            <button
              key={name}
              aria-label={name}
              style={{ left: x + sign * Math.cos(a) * 131, top: y + (above ? -1 : 1) * Math.sin(a) * 131 }}
              onClick={() => {
                set(null);
                fn();
              }}
            >
              <Icon size={15} />
              {name}
            </button>
          );
        })}
      </div>,
      document.body,
    ),
  };
}
