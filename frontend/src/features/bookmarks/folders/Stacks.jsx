import { useState, useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { scheduled } from "../../dock/center/rules";
import { useCenter } from "../../dock/center/useHub";
export function useStackLayout(stored, available, editing) {
  const h = useCenter(),
    [pages, select] = useState({});
  const alarms = editing ? [] : h.probes.filter((p) => p.state.active && !p.state.muted).map((p) => p.config);
  if (!editing)
    for (const rule of h.extra.flows ?? []) {
      const state = h.rules?.[rule.id];
      if (state?.active && !state.paused) alarms.unshift({ preset: rule.preset });
    }
  const preset = alarms.map((a) => h.settings.presets.find((p) => p.name === a.preset)).find(Boolean);
  const name = !editing && (h.routine?.preset || scheduled(h.settings, h.clockTime));
  const timed = name && h.settings.presets.find((p) => p.name === name);
  const screen = !editing && h.settings.presets.find((p) => p.name === h.screen);
  let layout = (!editing && h.temporary ? h.temporary.tiles : null) ?? screen?.tiles ?? preset?.tiles ?? timed?.tiles ?? stored;
  const forced = new Set(alarms.filter((a) => a.show).map((a) => "widget-" + a.show));
  if (!editing)
    for (const rule of h.extra.flows ?? []) {
      const state = h.rules?.[rule.id];
      if (rule.widget && state?.active && !state.paused) forced.add(rule.widget);
    }
  if (!editing)
    for (const r of h.settings.companions ?? []) {
      const enabled =
        r.source === "music" ? h.music?.playing : layout.some((t) => t.i === r.source && available.has(t.i));
      if (enabled) forced.add(r.target);
    }
  for (const i of forced) {
    if (!available.has(i) || layout.some((t) => t.i === i)) continue;
    layout = [{ i, x: 0, y: 0, w: 12, h: 4 }, ...layout.map((t) => ({ ...t, y: t.y + 4 }))];
  }
  const stacks = new Map();
  if (!editing)
    for (const spec of h.settings.stacks) {
      const ids = spec.ids
        .map((id) => "widget-" + id)
        .filter((id) => available.get(id)?.item.enabled && !forced.has(id));
      const anchor = ids.find((id) => layout.some((t) => t.i === id));
      if (!anchor || ids.length < 2) continue;
      const index = ids.includes(pages[anchor]) ? ids.indexOf(pages[anchor]) : 0;
      const change = (d) =>
        select((old) => ({ ...old, [anchor]: ids[(index + ids.length + d) % ids.length] }));
      stacks.set(anchor, { entry: available.get(ids[index]), index, ids, change, every: spec.every });
      layout = layout.filter((t) => !ids.includes(t.i) || t.i === anchor);
    }
  if(!editing){
    for(const deck of new Set(layout.map(t=>t.deck).filter(Boolean))){
      const ids=layout.filter(t=>t.deck===deck&&available.has(t.i)&&!stacks.has(t.i)&&!forced.has(t.i)&&t.priority!=="keep").map(t=>t.i)
      if(ids.length<2)continue
      const anchor=ids[0],index=Math.max(0,ids.indexOf(pages[anchor]))
      const change=d=>select(old=>({...old,[anchor]:ids[(index+ids.length+d)%ids.length]}))
      stacks.set(anchor,{entry:available.get(ids[index]),index,ids,change,every:0})
      layout=layout.filter(t=>!ids.includes(t.i)||t.i===anchor)
    }
  }
  return { layout, stacks, device: h.device };
}
export function StackNav({ stack, pause }) {
  const ref = useRef(null);
  const { ids, index, change, every } = stack;
  const move = useRef(change);
  useEffect(() => {
    move.current = change;
  });
  useEffect(() => {
    const tile = ref.current.closest(".home-tile");
    let start;
    function begin(e) {
      start = e.touches.length === 1 ? e.touches[0] : null;
    }
    function finish(e) {
      if (!start || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - start.clientX,
        dy = e.changedTouches[0].clientY - start.clientY;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) move.current(dx > 0 ? -1 : 1);
      start = null;
    }
    tile.addEventListener("touchstart", begin, { passive: true });
    tile.addEventListener("touchend", finish);
    const id =
      every && !pause
        ? setInterval(() => {
            if (
              !document.hidden &&
              !tile.matches(":hover,:focus-within") &&
              !document.querySelector("dialog[open]")
            )
              move.current(1);
          }, every * 1000)
        : undefined;
    return () => {
      clearInterval(id);
      tile.removeEventListener("touchstart", begin);
      tile.removeEventListener("touchend", finish);
    };
  }, [pause, every]);
  return (
    <span ref={ref} className="hub-stack">
      <button aria-label="스택 이전" onClick={() => change(-1)}>
        <ChevronLeft size={13} />
      </button>
      {index + 1}/{ids.length}
      <button aria-label="스택 다음" onClick={() => change(1)}>
        <ChevronRight size={13} />
      </button>
    </span>
  );
}
