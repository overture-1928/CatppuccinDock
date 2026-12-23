import {tr} from "../../shared/lib/locale.js";
import {useCenter} from "../dock/center/useHub";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { StartPage } from "../../shared/core/portal";

type Props = {
  tabs: StartPage["tabs"]; active: number; editing: boolean; select: (index: number) => void;
};

export default function BookmarkTabs({tabs, active, editing, select}: Props) {
  const h=useCenter();
  const id = useId();
  const tooltip = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const current = tabs[active]?.id;
  useLayoutEffect(() => {
    const strip = track.current;
    if (!strip) return;
    const selected = strip.querySelector<HTMLElement>('[aria-current="page"]');
    if (!selected) return;
    function reveal() {
      if (!strip || !selected || strip.scrollWidth <= strip.clientWidth) return;
      const bounds = strip.getBoundingClientRect();
      const item = selected.getBoundingClientRect();
      if (item.left < bounds.left) strip.scrollLeft += item.left - bounds.left;
      else if (item.right > bounds.right) strip.scrollLeft += item.right - bounds.right;
    }
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    observer.observe(selected);
    return () => observer.disconnect();
  }, [current,active,editing,tabs.length]);
  const [preview, setPreview] = useState<{tab: string; anchor: HTMLButtonElement} | null>(null);
  const tab = !editing && preview ? tabs.find(t => t.id === preview.tab) : undefined;
  useLayoutEffect(() => {
    const panel = tooltip.current;
    if (!panel || !preview) return;
    panel.showPopover?.();
    const box = preview.anchor.getBoundingClientRect();
    const left = box.left + (box.width - panel.offsetWidth) / 2;
    panel.style.left = Math.max(8, Math.min(left, innerWidth - panel.offsetWidth - 8)) + "px";
    panel.style.top = Math.max(8, box.top - panel.offsetHeight - 10) + "px";
    return () => panel.hidePopover?.();
  }, [preview, tab]);
  useEffect(() => {
    if (!preview) return;
    const close = () => setPreview(null);
    function key(event: KeyboardEvent) { if (event.key === "Escape") close(); }
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", key);
    };
  }, [preview]);
  return <div ref={track} role="group" aria-label="탭 선택" className="statusbar-tabs">
    {tabs.map((item, index) => (
      <button key={item.id}
        onDragOver={e=>{if(!editing&&e.dataTransfer.types.includes("application/x-dock-bookmark")){e.preventDefault();e.dataTransfer.dropEffect="move";e.currentTarget.dataset.drop="true"}}}
        onDragLeave={e=>delete e.currentTarget.dataset.drop}
        onDrop={e=>{delete e.currentTarget.dataset.drop;const link=e.dataTransfer.getData("application/x-dock-bookmark");if(link&&!editing){e.preventDefault();setPreview(null);h?.plus.show({type:"drop",link,tab:item.id})}}}
        aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
        aria-current={index === active ? "page" : undefined}
        aria-label={item.name + " 탭"} aria-describedby={item.id === tab?.id ? id : undefined}
        className={index === active ? "active" : undefined}
        onPointerEnter={e => {
          if (!editing && e.pointerType !== "touch") setPreview({tab: item.id, anchor:e.currentTarget});
        }}
        onPointerLeave={() => setPreview(null)}
        onFocus={e => {
          if (!editing && e.currentTarget.matches(":focus-visible")) setPreview({tab:item.id, anchor:e.currentTarget});
        }}
        onBlur={() => setPreview(null)}
        onClick={() => { setPreview(null); select(index); }}
      >{item.name}</button>
    ))}
    {tab && <div id={id} ref={tooltip} popover="manual" role="tooltip" className="tab-preview">
      <strong>{tab.name}</strong>
      <span>{tr("카테고리")} {tab.categories.length}개 · 북마크 {tab.categories.reduce((n, c) => n + c.links.length, 0)}{tr("개")}</span>
      {tab.categories.slice(0, 4).map(category =>
        <div key={category.id}><span>{category.name}</span><b>{category.links.length}</b></div>)}
      {tab.categories.length > 4 && <small>외 {tab.categories.length - 4}{tr("개")}</small>}
    </div>}
  </div>;
}
