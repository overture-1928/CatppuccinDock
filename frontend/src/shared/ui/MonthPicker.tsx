import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { usePicker, usePickerPanel, type Picker } from "../hooks/usePicker";
import { language, tr } from "../lib/locale";
import { months } from "../lib/calendar";

type Props = { selected: string; select: (date: string) => void };

type MonthProps = Props & { picker: Picker; min?: string; max?: string };
export function MonthPanel({ selected, select, picker, min = '0001-01', max = '9999-12' }: MonthProps) {
  const panel = usePickerPanel(picker, picker.button, 202);
  const [yearText, setYear] = useState(selected.slice(0, 4));
  const originalYear = Number(selected.slice(0, 4));
  const month = Number(selected.slice(5, 7));
  const [active, setActive] = useState(month);
  const grid = useRef<HTMLDivElement>(null);
  const year = Number(yearText);
  const first = Number(min.slice(0,4)), last = Number(max.slice(0,4));
  const valid = year >= first && year <= last;
  const start = year===first ? Number(min.slice(5)) : 1;
  const end = year===last ? Number(max.slice(5)) : 12;
  const current = Math.min(end, Math.max(start, active));
  const changeYear = (by: number) => setYear(String(Math.max(first, Math.min(last, (year || originalYear) + by))));
  function commit(value: number) {
    if (!valid || value < start || value > end) return;
    picker.close(true);
    select(months(selected, (year - originalYear) * 12 + value - month));
  }
  useLayoutEffect(() => {
    grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({preventScroll: true});
  }, [active]);
  function move(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const keys: Record<string, number> = {
      Home: 1, End: 12, ArrowLeft: active - 1, ArrowRight: active + 1,
      ArrowUp: active - 4, ArrowDown: active + 4,
    };
    if (!Object.hasOwn(keys, e.key)) return;
    e.preventDefault();
    setActive(Math.min(end, Math.max(start, keys[e.key])));
  }
  return <div className="dock-picker month-picker" role="group" aria-label={tr("연월 선택")} id={picker.id}
    popover="manual" ref={panel} onKeyDown={e => {
      e.stopPropagation();
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        picker.close(true);
      } else if (e.key === "PageUp" || e.key === "PageDown") {
        e.preventDefault();
        changeYear(e.key === "PageUp" ? -1 : 1);
      }
    }}>
    <div className="year-step">
      <button type="button" aria-label={tr("이전 연도")} onClick={() => changeYear(-1)} disabled={year === first}>
        <ChevronLeft size={16}/>
      </button>
      <input aria-label={tr("연도")} inputMode="numeric" value={yearText} maxLength={4} autoComplete="off"
        aria-invalid={!valid} onFocus={e => e.target.select()}
        onChange={e => setYear(e.target.value.replace(/\D/g, ""))}
        onKeyDown={e => {
          if (e.key === "Enter") { e.preventDefault(); commit(current); }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            changeYear(e.key === "ArrowUp" ? 1 : -1);
          }
        }}/>
      <button type="button" aria-label={tr("다음 연도")} onClick={() => changeYear(1)} disabled={year === last}>
        <ChevronRight size={16}/>
      </button>
    </div>
    <div className="month-choices" ref={grid} onKeyDown={move}>
      {Array.from({length: 12}, (_, i) =>
        <button type="button" key={i} disabled={!valid || i+1<start || i+1>end} aria-pressed={originalYear === year && month === i + 1}
          tabIndex={current === i + 1 ? 0 : -1} onFocus={() => setActive(i + 1)} onClick={() => commit(i + 1)}>
          {language() === "en" ? new Date(2000, i, 1).toLocaleString("en-US", {month: "short"}) : i + 1 + "월"}
        </button>)}
    </div>
  </div>;
}

export function MonthPicker({ selected, select }: Props) {
  const picker = usePicker();
  const label = language() === "en"
    ? new Date(selected).toLocaleDateString("en-US", {year: "numeric", month: "short", timeZone: "UTC"})
    : selected.slice(0, 4) + "년 " + Number(selected.slice(5, 7)) + "월";
  return <>
    <button className="month-trigger" type="button" ref={picker.button} title={tr("연월 선택")}
      aria-expanded={picker.open} aria-controls={picker.open ? picker.id : undefined}
      onClick={() => picker.setOpen(!picker.open)}>
      {label}<ChevronDown size={13}/>
    </button>
    {picker.open && <MonthPanel selected={selected} select={select} picker={picker}/>}
  </>;
}
