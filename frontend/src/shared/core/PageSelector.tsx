import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { tr } from "../lib/locale.js";
import { usePicker, usePickerPanel, type Picker } from "../hooks/usePicker";
import "./page-selector.css";

type Props = {
  name: string;
  page: number;
  total: number;
  jump: (page: number) => void;
  context?: "카테고리" | "북마크" | "검색 결과";
  preview: (index: number) => { start: number; count: number; labels: string[]; length?: number };
};

function PageMenu({name, page, total, jump, preview, picker}: Props & { picker: Picker }) {
  const {id, close} = picker;
  const menu = usePickerPanel(picker);
  const [active, highlight] = useState(page);
  const [hover, point] = useState<number>();
  const digits = useRef({ value: "", time: 0 });
  const columns = Math.min(total, 5);
  const index = hover ?? active;
  const { start, count, labels, length = labels.length } = preview(index);
  const caption = labels.slice(0, 3).join(" · ");
  const last = start + length;

  useLayoutEffect(() => {
    const button = menu.current?.querySelector<HTMLButtonElement>('[tabindex="0"]');
    button?.focus({preventScroll:true});
    button?.scrollIntoView({block:"nearest"});
  }, [active]);

  function keys(e: KeyboardEvent) {
    if (e.altKey || e.metaKey || e.ctrlKey || e.nativeEvent.isComposing) return;
    const targets: Record<string, number> = {
      ArrowLeft: active - 1, ArrowRight: active + 1, ArrowUp: active - columns,
      ArrowDown: active + columns, Home: 0, End: total - 1,
      PageUp: active - columns * 4, PageDown: active + columns * 4,
    };
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return close(true);
    }
    let next = targets[e.key];
    if (/^\d$/.test(e.key)) {
      const now = performance.now();
      const input = (now - digits.current.time < 850 ? digits.current.value : "") + e.key;
      const value = Number(input) > total ? e.key : input;
      digits.current = { time: now, value };
      next = Number(value) - 1;
    } else {
      if (!Object.hasOwn(targets, e.key)) return;
      digits.current.value = "";
    }
    e.preventDefault();
    e.stopPropagation();
    point(undefined);
    highlight(Math.max(0, Math.min(next, total - 1)));
  }

  return <div id={id} className="dock-picker page-menu" ref={menu} popover="manual" role="group" aria-label={name}
    onKeyDown={keys} onPointerLeave={() => point(undefined)}>
    <div className="page-menu-heading">
      <strong>{name}</strong>
      <span>{start + 1}{last > start + 1 && "–" + last} / {count}</span>
    </div>
    <div className="page-numbers" style={{gridTemplateColumns:"repeat(" + columns + ", minmax(0, 1fr))"}}>
      {Array.from({length: total}, (_, i) =>
        <button key={i} type="button" tabIndex={i === active ? 0 : -1}
          aria-current={i === page ? "page" : undefined}
          aria-describedby={i === index ? id + "-preview" : undefined}
          onPointerMove={e => { if (e.pointerType === "mouse") point(i); }}
          onFocus={() => highlight(i)}
          onClick={() => { close(true); if (page !== i) jump(i); }}>
          {i + 1}
        </button>)}
    </div>
    <div className="page-preview" id={id + "-preview"} title={labels.join(" · ")}>
      <span>{caption}</span>{caption && length > 3 && <small>+{length - 3}</small>}
    </div>
  </div>;
}

export function PageSelector(props: Props) {
  return props.total > 1 ? <Pager {...props}/> : null;
}

function Pager(props: Props) {
  const {name, page, total, jump, context} = props;
  const search = context === "검색 결과";
  const compact = context && !search;
  const picker = usePicker();
  const {open, setOpen, button, id, close} = picker;
  const label = tr(context ? context + " 페이지 선택" : "페이지 선택");
  const arrowLabel = (direction: "이전" | "다음") => tr(direction +
    (search ? " 결과" : context ? " " + context + " 페이지" : " 페이지"));
  return <nav className={compact ? "bookmark-pages" : search ? "page-selector launch-pages" : "page-selector"} aria-label={name}>
    <button type="button" aria-label={arrowLabel("이전")}
      disabled={!page} onClick={() => jump(page - 1)}><ChevronLeft size={16}/></button>
    <button className="page-jump" ref={button} type="button" aria-label={label} title={label} aria-describedby={id + "-value"}
      aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}
      onKeyDown={e => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          const next = page + (e.key === "ArrowRight" ? 1 : -1);
          if (next >= 0 && next < total) jump(next);
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          setOpen(true);
        } else if (open && e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close(true);
        }
      }}>
      <span id={id + "-value"} aria-live="polite"><b>{page + 1}</b> / {total}</span><ChevronDown size={13}/>
    </button>
    {open && <PageMenu key={page + "-" + total} {...props} picker={picker}/>}
    <button type="button" aria-label={arrowLabel("다음")}
      disabled={page + 1 >= total} onClick={() => jump(page + 1)}><ChevronRight size={16}/></button>
  </nav>;
}
