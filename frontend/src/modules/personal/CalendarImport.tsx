import {tr} from "../../shared/lib/locale.js";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarPlus, FileUp, Star, X } from "lucide-react";
import { Dialog, useChange } from "../../shared/core/forms";
import { calendarBytes, parseCalendar, uniqueTasks } from "../../features/calendar/calendarImport";
import { planEvents } from "../../features/calendar/eventImport";
import type { TodayState } from "./useToday";
import "./calendarImport.css";

type Row = {
  name: string;
  due: string;
  important?: boolean;
  timed?: boolean;
  time?: string;
  minutes?: number;
  assumed?: boolean;
};
type Scheduled = { title: string; day: string; time: string; minutes: number; repeat: string };
type Props = {
  today?: TodayState;
  zone: string;
  onImported?: () => void;
  events?: Scheduled[];
  saving?: boolean;
  onEvents?: (rows: Row[]) => Promise<boolean>;
};
type Parsed = { rows: Row[]; skipped: Record<string, number> };

export function CalendarImport(props: Props) {
  const [open, set] = useState(false);
  const label = props.events ? "캘린더 일정 가져오기" : tr("일정 가져오기");
  return (
    <>
      <button
        type="button"
        className="import-calendar"
        disabled={props.saving || props.today?.write.isPending || props.today?.pending}
        aria-label={props.events ? "캘린더 일정 · .ics 가져오기" : label}
        title={label}
        onClick={() => {
          props.today?.write.reset();
          set(true);
        }}
      >
        {props.events ? ".ics 가져오기" : <><FileUp size={15}/><span>{label}</span></>}
      </button>
      {open &&
        createPortal(<ImportDialog {...props} label={label} close={() => set(false)} />, document.body)}
    </>
  );
}
function ImportDialog({
  today,
  zone,
  onImported,
  close,
  label,
  events,
  onEvents,
  saving,
}: Props & { close: () => void; label: string }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Parsed | null>(null);
  const [picked, setPicked] = useState<Set<Row>>(new Set());
  const [error, setError] = useState("");
  const [reading, wait] = useState(false);
  const [filter, search] = useState("");
  const [fileName, nameFile] = useState("");
  const [limit, setLimit] = useState(40);
  const write = today?.write;
  const tasks = today?.tasks;
  const remaining = Math.max(0, events ? 1000 - events.length : 200 - (tasks?.length || 0));
  const { available, conflicts }: { available: Row[]; conflicts: Set<Row> } = useMemo(
    () =>
      events
        ? planEvents(data?.rows || [], events)
        : { available: uniqueTasks(data?.rows || [], tasks ?? []), conflicts: new Set<Row>() },
    [data, events, tasks],
  );
  useChange([events], () => {
    if (!events || !data) return;
    setPicked((current) => new Set(available.filter((row) => current.has(row) && !conflicts.has(row))));
    setError("캘린더가 바뀌어 시간 겹침을 다시 확인했습니다. 선택 항목을 검토하세요.");
  });
  const selected = available.filter((row) => picked.has(row));
  const visible = available.filter((row) =>
    (row.due + " " + row.name).toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  );
  const all = visible.length > 0 && visible.every((row) => picked.has(row));
  const busy = !!(saving || write?.isPending || reading);
  useLayoutEffect(() => {
    const node = modal.current!;
    node.showModal();
    return () => node.close();
  }, []);
  async function read(file: File) {
    wait(true);
    nameFile(file.name);
    setError("");
    setData(null);
    search("");
    setLimit(40);
    write?.reset();
    try {
      if (file.size > calendarBytes) throw Error("1MiB 이하의 .ics 파일을 선택하세요.");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      const result = parseCalendar(text, zone, !!events) as Parsed;
      setData(result);
      const candidates = events ? planEvents(result.rows, events) : null;
      const rows = candidates
        ? candidates.available.filter((r: Row) => !candidates.conflicts.has(r))
        : uniqueTasks(result.rows, tasks ?? []);
      setPicked(new Set(rows.length > remaining ? [] : rows));
    } catch (err) {
      setError(err instanceof TypeError ? "UTF-8 형식의 파일을 선택하세요." : (err as Error).message);
    } finally {
      wait(false);
    }
  }
  function toggle(rows: Row[], on: boolean) {
    const next = new Set(picked);
    for (const row of rows)
      if (on) next.add(row);
      else next.delete(row);
    setPicked(next);
  }
  async function submit() {
    if (busy || !selected.length || selected.length > remaining) return;
    if (onEvents) {
      setError("");
      if (await onEvents(selected)) close();
      else setError("저장하지 못했습니다. 다른 화면의 변경과 선택한 항목을 확인하세요.");
      return;
    }
    write?.mutate(
      {
        method: "POST",
        path: "tasks/import",
        body: { tasks: selected.map(({ due, name, important }) => ({ due, name, important })) },
      },
      {
        onSuccess: () => {
          onImported?.();
          close();
        },
      },
    );
  }
  return (
    <Dialog
      ref={modal}
      className="editor-dialog calendar-import"
      blocked={busy}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="card-heading">
        <h2>{label}</h2>
        <button className="icon-button" disabled={busy} aria-label="가져오기 닫기" onClick={close}>
          <X size={17} />
        </button>
      </div>
      <small>
        {events
          ? "시작 시간이 있는 일정의 제목과 날짜, 시각, 소요 시간을 저장합니다. 시간대는 " +
            zone +
            " 기준입니다."
          : "기기에서 .ics 파일을 읽습니다. 선택한 제목·기한·중요 표시만 할 일로 저장합니다."}
      </small>
      <label className="calendar-file">
        <FileUp size={17} />
        <span>{reading ? "파일 읽는 중…" : fileName || "캘린더 파일 선택 · .ics"}</span>
        <input
          type="file"
          aria-label="캘린더 파일 선택"
          disabled={busy}
          accept=".ics,text/calendar"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void read(file);
          }}
        />
      </label>
      {data && (
        <>
          <div role="status">
            <strong>새 일정 {available.length}{tr("개")}</strong> · 중복 {data.rows.length - available.length}{tr("개")}
            {Object.entries(data.skipped).map(([label, count]) => (
              <small key={label}>
                {" "}
                · {label} {count}개 제외
              </small>
            ))}
          </div>
          {!!conflicts.size && (
            <small className="calendar-warning">
              기존 일정 또는 파일 안에서 시간이 겹치는 {conflicts.size}개는 처음에 선택하지 않습니다.
            </small>
          )}
          {!events && available.some((row) => row.timed) && (
            <small>
              시각이 있는 일정은 {zone} 기준 날짜만 남깁니다. 시간대를 지정하지 않은 일정은 파일의 날짜를
              따릅니다.
            </small>
          )}
          {!!available.length && (
            <>
              <div className="calendar-choose">
                <input
                  type="search"
                  aria-label="가져올 일정 검색"
                  placeholder="제목이나 날짜 검색"
                  value={filter}
                  disabled={busy}
                  onChange={(e) => {
                    search(e.target.value);
                    setLimit(40);
                  }}
                />
                <button
                  className="secondary-button"
                  disabled={busy || !visible.length}
                  onClick={() => toggle(visible, !all)}
                >
                  {all ? "선택 해제" : "모두 선택"} · {visible.length}
                </button>
              </div>
              <div className="calendar-candidates">
                {visible.slice(0, limit).map((row) => (
                  <label key={row.due + (row.time || "") + row.name}>
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={picked.has(row)}
                      onChange={(e) => toggle([row], e.target.checked)}
                    />
                    <span>
                      {row.name}
                      {row.time && (
                        <small className="calendar-duration">
                          {row.time} · {row.minutes}{tr("분")}{row.assumed ? " (기본값)" : ""}
                        </small>
                      )}
                      {conflicts.has(row) && <small className="calendar-warning">시간 겹침</small>}
                      {row.important && <Star size={13} aria-label={tr("중요")} />}
                    </span>
                    <time>{row.due}</time>
                  </label>
                ))}
                {visible.length > limit && (
                  <button className="secondary-button" onClick={() => setLimit(limit + 40)}>
                    {tr("더 보기")}
                  </button>
                )}
                {!visible.length && <small>일치하는 일정이 없습니다.</small>}
              </div>
              <small>
                {tr("선택")} {selected.length}개 · 추가 가능 {remaining}{tr("개")}
                {filter && " · 검색 전에 고른 일정도 포함합니다."}
              </small>
              {selected.length > remaining && (
                <p role="alert">선택한 일정을 {selected.length - remaining}개 줄여 주세요.</p>
              )}
            </>
          )}
        </>
      )}
      {(error || write?.error) && <p role="alert">{error || write?.error?.message}</p>}
      <button
        className="primary-button"
        disabled={busy || !selected.length || selected.length > remaining}
        onClick={submit}
      >
        <CalendarPlus size={15} />
        {saving || write?.isPending ? "저장 중…" : selected.length + "개 가져오기"}
      </button>
    </Dialog>
  );
}
