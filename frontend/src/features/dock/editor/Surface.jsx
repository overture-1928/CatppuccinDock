import { Folder, PanelRightOpen, MousePointer2, Pin, PinOff } from "lucide-react";
import { useEffect, useState, useRef } from "react";
import { useCenter } from "../center/useHub";
import { ancestry, byCategory, embeddedUrl } from "./tree";
import { apps } from "../../apps/catalog";
import { centerCommands } from "../../studio/Commands";
import { createPortal } from "react-dom";
import "./wave.css";

export function styleDock(h) {
  const s = h.skinTrial === undefined ? h.wave.data?.skin : h.skinTrial;
  if (!s) return {};
  return {
    "data-wv-style": s.hover,
    style: {
      "--wv-border": s.border + "px",
      "--wv-radius": s.radius + "px",
      "--wv-shadow": s.shadow + "px",
      "--wv-opacity": s.opacity + "%",
      "--wv-space": s.spacing + "px",
    },
  };
}
export function branchButton(h, group, link) {
  const folders = h.wave.data?.folders;
  if (!folders?.length || h.forge.masked) return undefined;
  const index = byCategory(folders, group, h.settings.folders),
    root = index.get(link.id);
  if (!root) return undefined;
  const children = group.links.filter((l) => index.get(l.id) === root);
  if (link !== children[0]) return null;
  return (
    <button
      key={root.id}
      type="button"
      className="startpage-link hub-folder"
      data-page-label={root.title}
      data-folder-links={children.map((l) => l.id).join(" ")}
      onClick={() => h.plus.show({ type: "branch", branch: root.id })}
    >
      <Folder size={16} />
      <span>{root.title}</span>
      <small>{children.length}</small>
    </button>
  );
}
export function FrameButton({ link }) {
  const h = useCenter();
  if (h.forge.masked || !h.wave.data?.frames.includes(link.id) || !embeddedUrl(link.url, location.origin))
    return null;
  return (
    <button
      className="wv-web"
      aria-label={link.name + " 독 안에서 열기"}
      onClick={() => h.plus.show({ type: "web", site: link.id })}
    >
      <PanelRightOpen size={14} />
    </button>
  );
}
export function InnerPane({ pane }) {
  const h = useCenter(),
    data = h.wave.data;
  if (!data || h.forge.masked) return null;
  const groups = h.page.tabs.flatMap((t) => t.categories);
  if (pane.type === "web") {
    const link = groups.flatMap((g) => g.links).find((l) => l.id === pane.site);
    const src = link && data.frames.includes(link.id) && embeddedUrl(link.url, location.origin);
    if (!src) return <p>링크를 사용할 수 없습니다.</p>;
    return (
      <>
        <div className="hc-row">
          <b>{link.name}</b>
          <small>{new URL(src).hostname} · 사이트가 표시되지 않으면 새 탭에서 열어 주세요.</small>
          <a href={src} rel="noopener noreferrer" target="_blank">
            새 탭 ↗
          </a>
        </div>
        <iframe
          className="wv-frame"
          title={link.name}
          src={src}
          sandbox="allow-scripts allow-forms"
          referrerPolicy="no-referrer"
        />
      </>
    );
  }
  const path = ancestry(data.folders, pane.branch),
    node = path.at(-1);
  const group = groups.find((g) => g.id === node?.category);
  if (!group) return <small>폴더를 찾을 수 없습니다.</small>;
  const show = (branch) => h.plus.show({ type: "branch", branch });
  const links = group.links.filter((l) => !h.settings.folders.some((f) => f.ids.includes(l.id)));
  const used = new Set(
    data.folders
      .filter((f) => f.category === group.id && f.links.some((id) => links.some((l) => l.id === id)))
      .flatMap((f) => ancestry(data.folders, f.id)),
  );
  return (
    <>
      <nav className="hc-row" aria-label="폴더 경로">
        <button onClick={() => h.plus.show(null)}>{group.name}</button>
        {path.map((n) => (
          <button key={n.id} aria-current={n === node ? "location" : undefined} onClick={() => show(n.id)}>
            › {n.title}
          </button>
        ))}
      </nav>
      <div className="pd-overview" key={node.id}>
        {data.folders
          .filter((f) => f.parent === node.id && used.has(f))
          .map((f) => (
            <button key={f.id} onClick={() => show(f.id)}>
              <Folder size={16} />
              {f.title}
            </button>
          ))}
        {links
          .filter((l) => node.links.includes(l.id))
          .map((l) => (
            <div key={l.id}>
              <a href={l.url} target="_blank" rel="noreferrer" {...h.linkActions(l.id, l.url)}>
                {l.name}
              </a>
              <FrameButton link={l} />
            </div>
          ))}
      </div>
    </>
  );
}

function Wheel({ h, spot, close }) {
  const ref = useRef(null);
  const commands = centerCommands(h),
    links = h.page.tabs.flatMap((t) => t.categories.flatMap((c) => c.links));
  useEffect(() => {
    const prev = document.activeElement;
    const outside = (e) => {
      if (!ref.current?.contains(e.target)) close(null);
    };
    document.addEventListener("pointerdown", outside, true);
    ref.current.querySelector("button:not([disabled])")?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      if (ref.current?.contains(document.activeElement)) prev?.focus?.({ preventScroll: true });
    };
  }, [close]);
  function key(e) {
    if (e.key === "Escape") {
      e.stopPropagation();
      close(null);
      return;
    }
    if (!e.key.startsWith("Arrow") && e.key !== "Tab") return;
    e.stopPropagation();
    e.preventDefault();
    const nodes = [...ref.current.querySelectorAll("button:not([disabled])")],
      n = nodes.length;
    nodes[
      (nodes.indexOf(document.activeElement) +
        n +
        (e.shiftKey || ["ArrowLeft", "ArrowUp"].includes(e.key) ? -1 : 1)) %
        n
    ]?.focus();
  }
  const actions = h.wave.data.wheel;
  return createPortal(
    <div
      className="wv-wheel"
      ref={ref}
      role="group"
      aria-label="원형 퀵 메뉴"
      onKeyDown={key}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: spot.x, top: spot.y }}
    >
      {actions.map((v, i) => {
        const id = v.slice(v.indexOf("/") + 1);
        const app = apps.find((a) => a.id === id),
          link = links.find((l) => l.id === id);
        const { label, run } =
          v === "search"
            ? { label: "검색", run: () => h.openSearch() }
            : v.startsWith("link/") && link
              ? { label: link.name, run: () => window.open(link.url, "_blank", "noopener,noreferrer") }
              : v.startsWith("app/") && app
                ? { label: app.name, run: () => h.openTool(id) }
                : (v.startsWith("center/") && commands.find((c) => c.pin === id)) || {};
        const a = (i / actions.length) * Math.PI * 2;
        return (
          <button
            key={v}
            title={label}
            disabled={!run}
            style={{ left: 50 + 35 * Math.sin(a) + "%", top: 50 - 35 * Math.cos(a) + "%" }}
            onClick={() => {
              close(null);
              run();
            }}
          >
            {label || "—"}
          </button>
        );
      })}
      <button aria-label="퀵 메뉴 닫기" onClick={() => close(null)}>
        <MousePointer2 size={18} />
      </button>
    </div>,
    document.body,
  );
}
export function QuickWheel() {
  const h = useCenter(),
    [spot, open] = useState(null);
  const trigger =
    h.editing || h.panel || h.forge.masked || !h.wave.data?.wheel.length ? "" : h.wave.data.trigger;
  useEffect(() => {
    if (!trigger) {
      open(null);
      return;
    }
    function show(e) {
      if (document.querySelector("dialog[open]")) return;
      const keyboard = e.type === "keydown";
      if (keyboard) {
        if (!e.altKey || e.code !== "KeyQ" || e.repeat) return;
      } else if (
        !e.target.closest(".startpage-panel") ||
        e.target.closest("button,a,input,textarea,select,iframe,[contenteditable=true]") ||
        !(
          (trigger === "middle" && e.type === "mousedown" && e.button === 1) ||
          (trigger === "right" && e.type === "contextmenu" && !e.shiftKey)
        )
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      const r = Math.min(158, innerWidth * 0.49, innerHeight * 0.49);
      open({
        x: keyboard ? innerWidth / 2 : Math.min(innerWidth - r, Math.max(r, e.clientX)),
        y: keyboard ? innerHeight / 2 : Math.min(innerHeight - r, Math.max(r, e.clientY)),
      });
    }
    const on = ["keydown", "mousedown", "contextmenu"];
    on.forEach((k) => window.addEventListener(k, show, true));
    return () => on.forEach((k) => window.removeEventListener(k, show, true));
  }, [trigger]);
  return spot && trigger ? <Wheel h={h} close={open} spot={spot} /> : null;
}

export function useReaction(h, active, available, disabled) {
  const data = h.wave.data,
    slot = data?.slot;
  const [keep, set] = useState(null),
    [linger, rest] = useState(null);
  const hover = h.hover?.link;
  const on = !disabled && !h.forge.masked && slot && active.some((t) => t.i === slot);
  const focus = on && data.previews[hover] ? hover : null;
  useEffect(() => {
    if (focus) {
      rest(focus);
      return;
    }
    const id = setTimeout(() => rest(null), 650);
    return () => clearTimeout(id);
  }, [focus]);
  const key = keep?.link || focus || linger;
  const target = on && key && available.get(data.previews[key]);
  const valid =
    target &&
    target.id !== slot &&
    target.item?.enabled !== false &&
    h.page.tabs.some((t) => t.categories.some((c) => c.links.some((l) => l.id === key)));
  if (!valid) return {};
  return {
    slot,
    entry: target,
    control: (
      <button
        className="wv-pin"
        aria-label={keep ? "미리보기 고정 해제" : "미리보기 고정"}
        title={keep ? "미리보기 고정 해제" : "미리보기 고정"}
        onClick={() => {
          rest(null);
          set(keep ? null : { link: key });
        }}
      >
        {keep ? <PinOff size={14} /> : <Pin size={14} />}
      </button>
    ),
  };
}
