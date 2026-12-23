import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, Clock3, ChevronDown, RotateCcw } from "lucide-react";
import { calendarReview } from "./calendarSlots";
import { useCenter } from "../dock/center/useHub";
import { useApp } from "../apps/kit";
import { CalendarBookmark } from "./CalendarBookmark";
import "./schedulePreview.css";

export function SchedulePreview({ row }) {
  const { rows, schedule, busy, today } = useApp();
  const hub = useCenter();
  const root = useRef(null);
  const [draft, set] = useState(null);
  const [buffer, pad] = useState(0);
  const [open, toggle] = useState(false);
  const [undo, remember] = useState("");
  useLayoutEffect(() => {
    const form = root.current.closest("form");
    const read = (e) => {
      if (e && !["time", "day", "repeat", "minutes"].includes(e.target.name)) return;
      const { time, day, repeat, minutes } = form.elements;
      set({ day: day.value, time: time.value, repeat: repeat.value, minutes: Number(minutes.value) });
      remember("");
    };
    read();
    form.addEventListener("input", read);
    form.addEventListener("change", read);
    return () => {
      form.removeEventListener("input", read);
      form.removeEventListener("change", read);
    };
  }, []);
  const selected = row && schedule?.selectedDate;
  const now = hub?.clockTime;
  const review = useMemo(
    () =>
      draft &&
      calendarReview(
        rows,
        { ...draft, exceptions: row?.exceptions },
        { omitId: row?.id, selected, buffer, today, now },
      ),
    [draft, rows, row?.id, row?.exceptions, buffer, selected, today, now],
  );
  const clashes = review?.conflicts.length || 0;
  function pick(time) {
    const input=root.current.closest("form").elements.time;
    input.value = time;
    input.dispatchEvent(new Event("input",{bubbles:true}));
    remember(time === undo ? "" : undo || draft.time);
    set({ ...draft, time });
    toggle(true);
  }
  const show = !!clashes || open;
  const overlaps = review?.conflicts.some((c) => c.overlap);
  return (
    <><CalendarBookmark/>
    <section ref={root} className="schedule-preview" hidden={!review} aria-label="시간 겹침 확인">
      {review && (
        <>
          <div className="schedule-line">
            <span role="status" data-warning={!!clashes}>
              <CalendarClock size={14} />
              {clashes ? (overlaps ? "시간 겹침 " : "여유 시간 부족 ") + clashes + "건" : "겹치는 일정 없음"}
            </span>
            {!clashes && (
              <button type="button" aria-expanded={show} onClick={() => toggle(!open)}>
                빈 시간 찾기 <ChevronDown size={13} />
              </button>
            )}
          </div>
          {draft.repeat !== "한 번" && (
            <small>
              {review.days[0]}부터 {review.days.length}회 확인 · 별도 수정·건너뛴 날짜는 제외합니다.
            </small>
          )}
          {!!clashes && (
            <ul>
              {review.conflicts.map(({ day, sourceDay, event, overlap }) => (
                <li key={day + event.id}>
                  <time>
                    {sourceDay.slice(5)} · {event.time}
                  </time>
                  <span>
                    {event.title}
                    {!overlap && " · 여유 시간 부족"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {show && (
            <>
              <div className="schedule-line">
                <strong>
                  <Clock3 size={13} /> 가능한 시작 시간
                </strong>
                <select
                  aria-label="일정 사이 여유 시간"
                  value={buffer}
                  disabled={busy}
                  onChange={(e) => pad(Number(e.target.value))}
                >
                  {[0, 5, 10, 15, 30].map((n) => (
                    <option value={n} key={n}>
                      {n ? "앞뒤 " + n + "분" : "여유 없이"}
                    </option>
                  ))}
                </select>
              </div>
              <div className="schedule-times">
                {review.slots.map((time) => (
                  <button
                    type="button"
                    key={time}
                    disabled={busy}
                    aria-label={time + "로 변경"}
                    onClick={() => pick(time)}
                  >
                    {time}
                  </button>
                ))}
                {!review.slots.length && (
                  <small>같은 날에 다른 시간이 없습니다. 날짜나 소요 시간을 조정하세요.</small>
                )}
                {undo && (
                  <button type="button" disabled={busy} onClick={() => pick(undo)}>
                    <RotateCcw size={12} />
                    원래 시간 {undo}
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section></>
  );
}
