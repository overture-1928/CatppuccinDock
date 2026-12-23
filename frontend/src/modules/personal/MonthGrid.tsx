import {language,tr} from "../../shared/lib/locale"
import { useJournal } from "../../features/workspace/research/Journal";
import { deploymentRows } from "../../features/operations/release/engineering";
import { useCenter } from "../../features/dock/center/useHub";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, CalendarDays, CalendarRange } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { api } from "../../shared/lib/api.js";
import { MonthPicker } from "../../shared/ui/MonthPicker";
import { calendarStep, monthDays } from "../../shared/lib/calendar.js";
import { stored, remember } from "../../shared/core/storage";
import { toggleSection } from "../../shared/hooks/disclosureMotion";
import { onDay } from "../../features/apps/math.js";
import type { TodayState } from "./useToday";

const mobile = matchMedia("(max-width: 760px)");
function subscribe(notify: () => void) {
  mobile.addEventListener("change", notify);
  return () => mobile.removeEventListener("change", notify);
}

type Event = { day: string; title: string; repeat: string; time: string };

export function MonthGrid({ owner, today, date }: { owner: string; today: TodayState; date: string }) {
  const h=useCenter(),journal=useJournal(h)
  const zone=h?.page.clock.timezone
  const windows=h?.forge.masked?null:journal.data?.windows
  const selected = today.selectedDate || date;
  const narrow = useSyncExternalStore(subscribe, () => mobile.matches);
  const preference = "dock:month-view:"+owner;
  const [expanded,expand]=useState(()=>stored(preference)==="month");
  const week = narrow && !expanded;
  const id = useId();
  const month = selected.slice(0, 7);
  const { data } = useQuery<{ records: Event[] }>({
    queryKey: ["workspace", owner, "calendar"],
    queryFn: ({ signal }) => api("workspace/calendar", { signal }),
  });
  const days = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    return monthDays(y, m).map((day) => {
      const events = data?.records.map((row) => onDay(row, day.key)).filter(Boolean) ?? [];
      const tasks = today.tasks.filter((t) => t.due === day.key);
      const overlay=windows?deploymentRows(windows,day.key,zone):[]
      return { ...day, events:[...events,...overlay], tasks, current: day.month === m };
    });
  }, [month, today.tasks, data,windows,zone]);
  const selectedWeek=Math.floor(days.findIndex(t=>t.key===selected)/7);
  const grid = useRef<HTMLDivElement>(null);
  const focusDay = useRef(false);
  useLayoutEffect(() => {
    if (!focusDay.current) return;
    focusDay.current = false;
    grid.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({preventScroll:true});
  }, [selected]);
  function navigate(e: KeyboardEvent<HTMLButtonElement>, key: string) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
    const next = calendarStep(key, e.key, e.shiftKey);
    if (!next) return;
    e.preventDefault();
    if (next === selected) return;
    focusDay.current = true;
    today.selectDate(next);
  }
  const previous = calendarStep(selected, week ? "ArrowUp" : "PageUp");
  const next = calendarStep(selected, week ? "ArrowDown" : "PageDown");
  const toggleLabel = tr(week ? "달력 한 달 펼치기" : "달력 한 주로 접기");
  function toggle() {
    if (!grid.current) return;
    remember(preference, week ? "month" : "week");
    toggleSection(grid.current, () => expand(week));
  }
  return (
    <section className="dock-month" data-expanded={!week} aria-label={tr(week?"주간 일정":"월간 일정")}>
      <div className="month-head">
        <button onClick={() => today.selectDate(previous)} disabled={previous===selected} aria-label={tr(week?"달력 이전 주":"이전 달")}>
          <ChevronLeft size={17} />
        </button>
        <MonthPicker selected={selected} select={today.selectDate}/>
        <button onClick={() => today.selectDate(next)} disabled={next===selected} aria-label={tr(week?"달력 다음 주":"다음 달")}>
          <ChevronRight size={17} />
        </button>
        {narrow && <button className="ds-month-toggle" aria-controls={id} aria-label={toggleLabel}
          aria-expanded={!week} title={toggleLabel} onClick={toggle}>
          {week ? <CalendarDays size={16}/> : <CalendarRange size={16}/>}
        </button>}
        <button onClick={() => today.selectDate("")} title={tr("오늘로 돌아가고 할 일 전체 보기")}>
          {tr("오늘")}
        </button>
      </div>
      <div className="month-days" ref={grid} id={id}>
        {Array.from(language()==="en"?["Su","Mo","Tu","We","Th","Fr","Sa"]:Array.from("일월화수목금토"), (w) => (
          <small key={w}>{w}</small>
        ))}
        {days.map(({ key, day, current, events, tasks }, index) => (
          <button
            key={key}
            aria-label={language()==="en"?key+" · Events "+events.length+" · Tasks "+tasks.length:key + " 일정 " + events.length + "개 · 할 일 " + tasks.length + "개"}
            title={[...events.map((e) => e.time + " " + e.title), ...tasks.map((t) => t.name)].join("\n")}
            aria-pressed={key === selected}
            tabIndex={key === selected ? 0 : -1}
            onKeyDown={e => navigate(e, key)}
            aria-current={key === date ? "date" : undefined}
            data-other={!current}
            data-week={Math.floor(index/7)===selectedWeek}
            disabled={key.startsWith("+") || key.startsWith("0000")}
            onClick={() => today.selectDate(key)}
          >
            {String(day).padStart(2, "0")}
            <span>
              {!!events.length && <i />}
              {!!tasks.length && <i className="task-marker" />}
            </span>
          </button>
        ))}
      </div>
      <div className="month-legend">
        <span>
          <i />
          {tr("일정")}
        </span>
        <span>
          <i />{tr("할 일")}
        </span>
      </div>
    </section>
  );
}
