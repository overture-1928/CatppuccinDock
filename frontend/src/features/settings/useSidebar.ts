import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

const initial = () => window.innerWidth <= 1050 ? 214 : 246;
export function useSidebar(username: string) {
  const key = "catppuccindock:sidebar-width:" + username;
  const [preferred, setPreferred] = useState(() => {
    try {
      const stored = Number(localStorage.getItem(key));
      if (stored >= 200 && stored <= 420) return stored;
    } catch { /* Browser storage may be blocked. */ }
    return initial();
  });
  const [viewport, setViewport] = useState(window.innerWidth);
  const [resizing, setResizing] = useState(false);
  const start = useRef(0);
  const max = Math.max(200, Math.min(420, viewport - 480));
  const clamp = (value: number) => Math.max(200, Math.min(max, value));
  const width = clamp(preferred);
  useEffect(() => {
    function resize() {
      setViewport(window.innerWidth);
      if (window.innerWidth <= 700) setResizing(false);
    }
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  function save(value: number) {
    setPreferred(value);
    try { localStorage.setItem(key, String(value)); } catch { /* In-memory preference. */ }
  }
  function finish() {
    if (resizing) { setResizing(false); save(preferred); }
  }
  const events = {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (!event.isPrimary || event.button !== 0 || viewport <= 700) return;
      event.preventDefault();
      start.current = width - event.clientX;
      setResizing(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent) {
      if (resizing) setPreferred(clamp(start.current + event.clientX));
    },
    onPointerUp: finish, onPointerCancel: finish, onLostPointerCapture: finish,
    onDoubleClick: () => save(initial()),
    onKeyDown(event: KeyboardEvent) {
      const values: Record<string, number> = { Enter: initial(), Home: 200, End: max, ArrowLeft: clamp(width - 16), ArrowRight: clamp(width + 16) };
      if (!Object.hasOwn(values, event.key)) return;
      event.preventDefault();
      save(values[event.key]);
    },
  };
  return { width, max, resizing, events };
}
