import {DateField} from "../../shared/ui/DateField";
import {tr} from "../../shared/lib/locale.js";
import { useLayoutEffect, useRef, useState } from "react";
import { CalendarClock, X } from "lucide-react";
import { Dialog } from "../../shared/core/forms";
import { useApp } from "../apps/kit";
import { changeOccurrence, onDay } from "../apps/math";
import { SchedulePreview } from "./SchedulePreview";

export function OccurrenceEditor({ series, day }) {
  const [open, toggle] = useState(false);
  const { put, busy } = useApp();
  if (series.exceptions?.[day] === null)
    return (
      <button
        type="button"
        disabled={busy}
        aria-label={series.title + " 이날 복원"}
        onClick={() => put(changeOccurrence(series, day, undefined))}
      >
        이날 복원
      </button>
    );
  return (
    <>
      <button
        type="button"
        aria-label={series.title + " 이번 회차 관리"}
        title="이번 회차만 수정·건너뛰기"
        aria-haspopup="dialog"
        onClick={() => toggle(true)}
      >
        <CalendarClock />
      </button>
      {open && <OccurrenceForm series={series} day={day} close={() => toggle(false)} />}
    </>
  );
}

function OccurrenceForm({ series, day, close }) {
  const { put, busy, message } = useApp();
  const [initial] = useState(series);
  const event = onDay(initial, day);
  const ref = useRef(null);
  const [error, setError] = useState("");
  useLayoutEffect(() => {
    const el = ref.current;
    el.showModal();
    el.querySelector("input[name=title]").focus();
    return () => el.close();
  }, []);
  async function update(patch) {
    if (JSON.stringify(series) !== JSON.stringify(initial)) {
      setError("일정이 다른 곳에서 변경됐습니다. 내용을 확인하고 다시 열어 주세요.");
      return;
    }
    if (await put(changeOccurrence(series, day, patch))) close();
  }
  function save(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const patch = {
      title: data.get("title").trim(),
      place: data.get("place").trim(),
      time: data.get("time"),
      minutes: Number(data.get("minutes")),
    };
    if (!patch.title) return setError("일정 이름을 입력하세요.");
    setError("");
    update(Object.keys(patch).every((k) => patch[k] === series[k]) ? undefined : patch);
  }
  return (
    <Dialog
      className="editor-dialog ws-modal occurrence-dialog"
      ref={ref}
      aria-label="이번 회차 관리"
      blocked={busy}
      onCancel={close}
    >
      <header className="card-heading">
        <h2>이번 회차 관리</h2>
        <button disabled={busy} aria-label={tr("닫기")} onClick={close}>
          <X />
        </button>
      </header>
      <form onSubmit={save}>
        <div className="entry-body">
        <input name="day" type="hidden" value={day} />
        <input name="repeat" type="hidden" value="한 번" />
        <p>
          <time dateTime={day}>{day}</time> 일정에만 적용됩니다.
        </p>
        <label>
          일정 이름
          <input required name="title" maxLength={200} defaultValue={event.title} />
        </label>
        <div className="occurrence-time">
          <label>
            시작 시간
            <DateField type="time" required name="time" defaultValue={event.time} />
          </label>
          <label>
            소요 시간 (분)
            <input type="number" min="1" max="1440" required name="minutes" defaultValue={event.minutes} />
          </label>
        </div>
        <label>
          장소
          <input name="place" maxLength={200} defaultValue={event.place} />
        </label>
        <SchedulePreview row={{ id: series.id }} />
        </div>
        <div className="entry-footer">
        {(error || message?.bad) && <p role="alert">{error || message?.text}</p>}
        <div className="occurrence-actions">
          <button type="button" disabled={busy} onClick={() => update(null)}>
            이날 건너뛰기
          </button>
          {initial.exceptions?.[day] && (
            <button type="button" disabled={busy} onClick={() => update(undefined)}>
              원래 일정 복원
            </button>
          )}
          <button className="primary" disabled={busy}>
            이번만 저장
          </button>
        </div>
        </div>
      </form>
    </Dialog>
  );
}
