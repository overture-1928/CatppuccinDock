import {Adaptive,Control,controls} from "../../integrations/bindings/Adaptive"
import { useLayoutEffect, useRef, useState } from "react";
import {
  Cpu,
  HardDrive,
  Cloud,
  Star,
  StickyNote,
  MemoryStick,
  Zap,
  ChartSpline,
  Clock,
  Heart,
  Server,
} from "lucide-react";
import { derive } from "../../../modules/custom/formula";
import { useCenter } from "../../dock/center/useHub";
import { drag, kinds, press } from "../../dock/editor/layout";
import "./free.css";
export const glyphs = {
  cpu: Cpu,
  disk: HardDrive,
  cloud: Cloud,
  star: Star,
  note: StickyNote,
  memory: MemoryStick,
  energy: Zap,
  chart: ChartSpline,
  clock: Clock,
  heart: Heart,
  server: Server,
};
function Graph({ series }) {
  const a = series.filter(Number.isFinite);
  if (!a.length) return <span className="wf-empty">표본 없음</span>;
  if (a.length === 1) a.push(a[0]);
  const min = Math.min(...a),
    range = Math.max(...a) - min;
  const pts = a
    .map((v, i) => (100 * i) / (a.length - 1) + "," + (range ? 46 - (42 * (v - min)) / range : 25))
    .join(" ");
  return (
    <svg
      className="wf-chart"
      viewBox="0 0 100 50"
      preserveAspectRatio="none"
      role="img"
      aria-label={"추이 " + a.join(", ")}
    >
      <polygon points={"0,50 " + pts + " 100,50"} fill="currentColor" opacity=".12" />
      <polyline
        points={pts}
        fill="none"
        strokeWidth="2"
        stroke="currentColor"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
function Face({ p, v, block, n, alarm }) {
  const Icon = glyphs[alarm ? "energy" : p.symbol] || Star;
  switch (p.kind) {
    case "chart":
      return <Graph series={p.series?.length ? p.series : v?.samples || [n]} />;
    case "bar":
      return (
        <span
          role="meter"
          aria-valuenow={n}
          aria-valuemin={0}
          aria-valuemax={p.maxValue}
          aria-label={p.label || block?.label || "값"}
          className="wf-bar"
        >
          <i
            style={{
              width: (Number.isFinite(n) ? Math.min(100, Math.max(0, (n / p.maxValue) * 100)) : 0) + "%",
            }}
          />
        </span>
      );
    case "image":
      return p.image ? (
        <img draggable={false} alt={p.label || "위젯 이미지"} src={"data:image/jpeg;base64," + p.image} />
      ) : (
        <span>사진 선택</span>
      );
    case "icon":
      return <Icon size="1em" />;
    case "value": {
      const text = v?.error
        ? "—"
        : n != null
          ? Number(n).toLocaleString(undefined, { maximumFractionDigits: block?.decimals ?? 2 })
          : (v?.text ?? (block?.kind === "text" ? block.content : "—"));
      return (
        <strong title={v?.error || block?.label} key={String(text)}>
          {p.label}
          {text}
          {n != null && <small>{block?.unit || v?.unit}</small>}
        </strong>
      );
    }
    default:
      return <span>{p.label || kinds[p.kind]}</span>;
  }
}
export function FreeCard(props) {
  if(!props.editor&&(props.design.sizes||props.design.rule||props.design.repeat!=null))return <Adaptive render={Frame} {...props}/>
  return <Frame {...props}/>
}
function Frame({ design, card, values, editor = null, mini = false,startPage=0 }) {
  const h = useCenter(),
    palette = h?.wave?.data?.palettes?.[design.palette];
  const data = derive(card, values);
  const ref = useRef(),
    moving = useRef(),
    swipe = useRef();
  const [scale, setScale] = useState(1),
    [draft, draw] = useState(null);
  const [state, run] = useState({ page: startPage, hidden: {}, indices: {} });
  const page = Math.min(editor?.page ?? state.page, design.pages.length - 1);
  const layout = draft || design;
  useLayoutEffect(() => {
    const el = ref.current;
    const update = () => {
      if (el.clientWidth) setScale(Math.min(el.clientWidth / design.width, mini ? 0.6 : editor ? 1.6 : 1));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [design.width, mini, !!editor]);
  function step(n) {
    const dest = (n + design.pages.length) % design.pages.length;
    if (editor) editor.navigate(dest);
    else run({ ...state, page: dest });
  }
  function start(e, p) {
    if (e.button !== 0 || !editor) return;
    e.preventDefault();
    e.stopPropagation();
    editor.select(p.id);
    if (p.locked) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    moving.current = {
      design,
      p,
      x: e.clientX,
      y: e.clientY,
      resize: e.target.dataset.resize === "yes",
      id: e.pointerId,
    };
  }
  function move(e, stop) {
    const from = moving.current;
    if (!from || from.id !== e.pointerId) return;
    const dx = (e.clientX - from.x) / scale,
      dy = (e.clientY - from.y) / scale;
    const next = drag(from.design, from.p, dx, dy, from.resize);
    if (!stop) {
      draw(next);
      return;
    }
    if (dx || dy) editor.update(next);
    moving.current = null;
    draw(null);
  }
  function activate(p) {
    if (editor) {
      editor.select(p.id);
      return;
    }
    if (p.action === "refresh") h?.board?.refresh();
    else if (p.action) run(press(design, state, p));
  }
  return (
    <div className="wf-root" data-edit={!!editor} ref={ref}>
      <div
        className="wf-board"
        style={{
          width: layout.width * scale,
          height: layout.height * scale,
          touchAction: editor ? "none" : "pan-y",
        }}
        onPointerDown={(e) => {
          if (!editor && design.pages.length > 1) {
            e.stopPropagation();
            swipe.current = { x: e.clientX, y: e.clientY };
            if (!e.target.closest("button")) e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerUp={(e) => {
          if (swipe.current) {
            const dx = e.clientX - swipe.current.x,
              dy = e.clientY - swipe.current.y;
            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) step(page + (dx > 0 ? -1 : 1));
            swipe.current = null;
          }
        }}
        onPointerCancel={() => {
          moving.current = null;
          draw(null);
          swipe.current = null;
        }}
      >
        <div
          key={page}
          className="wf-sheet"
          style={{
            width: layout.width,
            height: layout.height,
            transform: "scale(" + scale + ")",
            fontFamily: palette?.font || "inherit",
          }}
        >
          {layout.parts.map((p) => {
            if (p.page !== page || (!editor && (state.hidden[p.id] ?? p.hidden))) return null;
            const index = editor ? p.index : (state.indices[p.id] ?? p.index);
            const block = card.blocks[index],
              v = data[index];
            const n = block?.kind === "number" ? block.amount : v?.value;
            const alarm = p.limit != null && n != null && n >= p.limit && !v?.stale;
            let color = alarm ? p.highlight : p.color;
            if (color === "shared") color = palette?.color || "accent";
            const Tag = !mini && (editor || p.action&&!controls.includes(p.kind)) ? "button" : "div";
            return (
              <Tag
                key={p.id}
                type={Tag === "button" ? "button" : undefined}
                className="wf-layer"
                aria-label={
                  Tag === "button" ? (editor ? "레이어 " : "") + (p.label || kinds[p.kind]) : undefined
                }
                data-hot={!!alarm}
                data-selected={editor?.id === p.id}
                data-dim={!!editor && p.hidden}
                data-kind={p.kind}
                data-locked={!!p.locked}
                style={{
                  left: p.x,
                  top: p.y,
                  width: p.w,
                  height: p.h,
                  fontSize: p.size || palette?.size || 18,
                  color: "var(--" + color + ")",
                  "--wf-pad": (palette?.gap ?? 5) + "px",
                }}
                onClick={mini ? undefined : () => activate(p)}
                onPointerDown={(e) => start(e, p)}
                onPointerMove={(e) => move(e, false)}
                onPointerUp={(e) => move(e, true)}
                onKeyDown={(e) => {
                  if (!editor || !e.key.startsWith("Arrow") || p.locked) return;
                  e.stopPropagation();
                  e.preventDefault();
                  const d = e.shiftKey ? 10 : 1;
                  editor.update(
                    drag(
                      design,
                      p,
                      e.key === "ArrowRight" ? d : e.key === "ArrowLeft" ? -d : 0,
                      e.key === "ArrowDown" ? d : e.key === "ArrowUp" ? -d : 0,
                      e.altKey,
                    ),
                  );
                }}
              >
                {!editor&&!mini&&controls.includes(p.kind)?<Control p={p} block={block}/>:<Face p={p} v={v} block={block} alarm={alarm} n={n} />}
                {editor && editor.id === p.id && !p.locked && <i data-resize="yes" />}
              </Tag>
            );
          })}
        </div>
      </div>
      {!mini && design.pages.length > 1 && (
        <div className="wf-pages" role="group" aria-label="위젯 내부 페이지">
          {design.pages.map((label, i) => (
            <button key={i} type="button" aria-pressed={i === page} onClick={() => step(i)}>
              {label || i + 1}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
