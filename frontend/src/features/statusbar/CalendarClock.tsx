import {tr,language} from "../../shared/lib/locale.js"
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { classes } from "../../shared/core/forms";
import { ChevronLeft, ChevronRight } from "lucide-react";
import DockIcon from "../../shared/ui/DockIcon";
import WidgetPanel from "./WidgetPanel";
import ThemeSelect from "../../shared/ui/ThemeSelect";
import { formatClock, formatDate } from "../../shared/lib/clock.js";
import { calendarDate, calendarStep, monthDays, months } from "../../shared/lib/calendar.js";

type ClockProps = { onChoose?:(day:string)=>void; now: Date; clock: { timezone?: string }; inert?: boolean };
export default function CalendarClock(props: ClockProps) {
  const clockText = formatClock(props.now, props.clock);
  const today = calendarDate(props.now, props.clock.timezone);
  const [selection, select] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const focusDate = useRef(false);
  const current = new Date(Date.UTC(today.year, today.month - 1, today.day)).toISOString().slice(0, 10);
  const selected = selection ?? current;
  const [year, month, date] = selected.split("-").map(Number);
  const days = monthDays(year, month);
  useLayoutEffect(() => {
    if (!focusDate.current) return;
    focusDate.current = false;
    grid.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
  }, [selected]);
  function navigate(e: KeyboardEvent<HTMLButtonElement>, key: string) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
    const next = calendarStep(key, e.key, e.shiftKey);
    if (!next) return;
    e.preventDefault();
    if (next === selected || next < "1900-01-01" || next > "2200-12-31") return;
    focusDate.current = true;
    select(next);
  }
  const years = Array.from(
    {
      length: 301,
    },
    (_, index) => ({
      value: 1900 + index,
      label: language()==="en"? String(1900+index) : `${1900 + index}년`,
    }),
  );
  const monthOptions = Array.from(
    {
      length: 12,
    },
    (_, index) => ({
      value: index + 1,
      label: language()==="en"? new Date(2000,index,1).toLocaleString("en-US",{month:"long"}) : `${index + 1}월`,
    }),
  );
  function move(delta: number) {
    select(months(selected, delta));
  }
  return (
    <WidgetPanel
      label={tr("달력")}
      inert={props.inert}
      trigger={({ open, pinned, togglePin }) => (
        <button
          aria-expanded={open}
          aria-pressed={pinned}
          aria-haspopup="dialog"
          aria-label={tr("시계 · 달력 열기") + " · " + clockText}
          className="statusbar-widget clock-widget"
          onClick={togglePin}
        >
          <DockIcon name="calendar" size={14} />
          <time>{clockText}</time>
        </button>
      )}
    >
      {dismiss => <>
      <div className="widget-panel-heading">
        <strong>{tr("달력")}</strong>
        <small>{props.clock.timezone || "Asia/Seoul"}</small>
      </div>
      <p className="calendar-today">{formatDate(props.now, props.clock)}</p>
      <div className="calendar-navigation">
        <button
          aria-label={tr("이전 달")}
          disabled={year === 1900 && month === 1}
          onClick={() => {
            move(-1);
          }}
        >
          <ChevronLeft size={16} />
        </button>
        <ThemeSelect
          value={year}
          onValueChange={next => move((next - year) * 12)}
          label={tr("달력 연도")}
          options={years}
        />
        <ThemeSelect
          value={month}
          onValueChange={next => move(next - month)}
          label={tr("달력 월")}
          options={monthOptions}
        />
        <button
          aria-label={tr("다음 달")}
          disabled={year === 2200 && month === 12}
          onClick={() => {
            move(1);
          }}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div ref={grid} className="calendar-grid">
        {(language()==="en"?["Su","Mo","Tu","We","Th","Fr","Sa"]:["일", "월", "화", "수", "목", "금", "토"]).map((name) => (
          <span key={name} className="calendar-weekday">
            {name}
          </span>
        ))}
        {days.map((day) => (
          <button
            key={day.key}
            aria-label={language()==="en"?day.key:`${day.year}년 ${day.month}월 ${day.day}일`}
            aria-current={day.key === current ? "date" : undefined}
            aria-pressed={day.key === selected}
            tabIndex={day.key === selected ? 0 : -1}
            disabled={day.year < 1900 || day.year > 2200}
            className={classes({
              "other-month": day.month !== month,
              today: day.key === current,
              selected: selected === day.key,
            })}
            onKeyDown={event => navigate(event, day.key)}
            onClick={() => select(day.key)}
          >
            {day.day}
          </button>
        ))}
      </div>
      <div className="calendar-actions">
        <button type="button" className="calendar-reset" onClick={() => select(null)}>
          {tr("오늘로 돌아가기")}
        </button>
        {props.onChoose && <button type="button" className="calendar-reset calendar-go"
          aria-label={tr("선택한 날 일정 보기")} aria-description={selected}
          onClick={() => {
            dismiss();
            props.onChoose?.(selected);
          }}>
          {language() === "en" ? "Schedule · " + month + "/" + date : month + "월 " + date + "일 일정"}
        </button>}
      </div>
      </>}
    </WidgetPanel>
  );
}
