import {DateField} from "../../../shared/ui/DateField";
import {tr} from "../../../shared/lib/locale.js";
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { GitMerge, CalendarPlus } from "lucide-react";
import { useCenter } from "../../dock/center/useHub";
import { newKey } from "../../studio/core";
import { api } from "../../../shared/lib/api";
import { calendarReview, clockAt } from "../calendarSlots";
import { Sheet, Pick } from "../../dock/panels/Shared";
import { stamp, waiting } from "../../dock/panels/logic";

function useBlock() {
  const h = useCenter(),
    cache = useQueryClient(),
    lock = useRef(false),
    [message, say] = useState("");
  async function add(draft) {
    if (lock.current) return;
    lock.current = true;
    try {
      const path = "workspace/calendar",
        doc = await api(path);
      const review = calendarReview(doc.records, draft);
      if (!review) throw Error("날짜와 시간을 확인하세요.");
      if (review.conflicts.length)
        throw Error(
          "겹치는 일정 · " +
            review.conflicts[0].event.title +
            (review.slots.length ? " / 추천 " + review.slots[0] : ""),
        );
      const next = await api(path, {
        method: "PUT",
        body: JSON.stringify({
          revision: doc.revision,
          records: [...doc.records, { id: newKey(), ...draft }],
        }),
      });
      cache.setQueryData(["workspace", h.owner, "calendar"], next);
      cache.invalidateQueries({ queryKey: ["orbit", h.owner, "calendar"] });
      say(draft.day + " " + draft.time + " · " + draft.title + " 등록됨");
      return true;
    } catch (e) {
      say(e.message);
      return false;
    } finally {
      lock.current = false;
    }
  }
  return { add, message };
}
export function QuickCommand({ command, buttonRef, close }) {
  const h = useCenter(),
    { add, message } = useBlock();
  if (!command || !h?.desk?.prefs) return null;
  const line = command.at
    ? stamp(command.at) + " · " + command.label
    : command.day + " " + command.time + " · " + command.title;
  return (
    <div className="dk-body dk-command">
      <button
        ref={buttonRef}
        type="button"
        onClick={async () => {
          const ok = command.at ? await h.desk.put("reminders", newKey(), command) : await add(command);
          if (ok) close();
        }}
      >
        <CalendarPlus size={15} /> {command.at ? "리마인더 예약" : "일정 추가"} · {line} ↵
      </button>
      {(message || h.desk.issue) && <small role="status">{message || h.desk.issue}</small>}
    </div>
  );
}
export const dragType = "application/x-dock-task";
export function TimeBlocks() {
  const h = useCenter(),
    { add, message } = useBlock();
  const [chosen, pick] = useState(""),
    [at, time] = useState("09:00"),
    [minutes, duration] = useState(60),
    [date, day] = useState("");
  if (!h?.desk?.prefs) return null;
  const tasks = h.today.tasks.filter((t) => !t.done && !waiting(h.desk.prefs, t, h.today.tasks).length);
  if (!tasks.length) return null;
  const selected = date || h.today.selectedDate || h.date;
  const id = tasks.find((t) => t.id === chosen)?.id || tasks[0].id;
  function block(key, start) {
    const row = tasks.find((t) => t.id === key);
    if (!row || !start) return;
    pick(key);
    time(start);
    add({ day: selected, time: start, minutes, repeat: "한 번", title: row.name });
  }
  return (
    <details className="dk-block">
      <summary>{tr("시간 블록 배치")}</summary>
      <div className="dk-body">
        <Pick label={tr("할 일")} items={tasks} value={id} set={pick} />
        <div className="dk-row">
          <DateField type="date" aria-label={tr("블록 날짜")} value={selected} onChange={(e) => day(e.target.value)} />
          <DateField type="time" aria-label={tr("시작 시각")} value={at} onChange={(e) => time(e.target.value)} />
          <select aria-label={tr("블록 길이")} value={minutes} onChange={(e) => duration(+e.target.value)}>
            {[15, 30, 45, 60, 90, 120, 180].map((m) => (
              <option key={m} value={m}>
                {m}{tr("분")}
              </option>
            ))}
          </select>
          <button onClick={() => block(id, at)}>시간 블록 추가</button>
        </div>
        <small>할 일을 시간 칸에 놓거나 선택한 할 일의 시작 시각을 누르세요.</small>
        <div className="dk-hours">
          {Array.from({ length: 24 }, (_, i) => clockAt(i * 60)).map((t) => (
            <button
              key={t}
              onClick={() => block(id, t)}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes(dragType)) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                block(e.dataTransfer.getData(dragType), t);
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <small role="status">{message}</small>
      </div>
    </details>
  );
}
function Checklist({ items, ids, set }) {
  return (
    <div className="dk-list">
      {items.map((t) => (
        <label key={t.id}>
          <input
            type="checkbox"
            checked={ids.includes(t.id)}
            onChange={(e) => set(e.target.checked ? [...ids, t.id] : ids.filter((k) => k !== t.id))}
          />
          {t.name || t.title}
          {t.done ? " · 완료" : ""}
        </label>
      ))}
    </div>
  );
}
export function RuleButton({ task }) {
  const h = useCenter(),
    [open, toggle] = useState(false);
  if (!h?.desk?.prefs || task.done) return null;
  const plan = h.desk.prefs.plans[task.id],
    lock = waiting(h.desk.prefs, task, h.today.tasks).length;
  const title = task.name + " "+tr("반복 · 선행 작업");
  return (
    <>
      <button
        title={lock ? "선행 작업 " + lock + "개 대기" : title}
        aria-label={title}
        style={{ color: lock ? "var(--peach)" : plan ? "var(--green)" : "" }}
        onClick={() => toggle(true)}
      >
        <GitMerge />
      </button>
      {open && (
        <Sheet title={title} close={() => toggle(false)}>
          <TaskRules task={task} plan={plan} close={() => toggle(false)} />
        </Sheet>
      )}
    </>
  );
}
function TaskRules({ task, plan, close }) {
  const h = useCenter(),
    [rule, change] = useState(plan || { after: [], cycle: "once", every: 1, weekday: 0, monthday: 1 });
  const patch = (v) => change({ ...rule, ...v });
  async function save(next) {
    if (await h.desk.put("plans", task.id, next)) close();
  }
  return (
    <form
      className="dk-body"
      onSubmit={(e) => {
        e.preventDefault();
        save(rule);
      }}
    >
      <label>
        반복 주기
        <select value={rule.cycle} onChange={(e) => patch({ cycle: e.target.value })}>
          {Object.entries({
            once: "반복 안 함",
            week: "매주",
            month: "매월",
            after: "완료 후 일정 간격",
          }).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {rule.cycle === "week" && (
        <label>
          {tr("요일")}
          <select value={rule.weekday} onChange={(e) => patch({ weekday: +e.target.value })}>
            {[..."월화수목금토일"].map((s, i) => (
              <option key={s} value={i}>
                {s}{tr("요일")}
              </option>
            ))}
          </select>
        </label>
      )}
      {rule.cycle === "month" && (
        <label>
          매월 며칠 · 없는 날짜는 말일로 조정
          <input
            type="number"
            required
            min="1"
            max="31"
            value={rule.monthday}
            onChange={(e) => patch({ monthday: +e.target.value })}
          />
        </label>
      )}
      {rule.cycle === "after" && (
        <label>
          완료 후 며칠 뒤
          <input
            type="number"
            required
            min="1"
            max="365"
            value={rule.every}
            onChange={(e) => patch({ every: +e.target.value })}
          />
        </label>
      )}
      <small>이번 회차에 먼저 완료할 할 일을 고르세요. 순환 관계는 저장할 수 없습니다.</small>
      <Checklist
        items={h.today.tasks.filter((t) => t.id !== task.id)}
        ids={rule.after}
        set={(after) => patch({ after })}
      />
      <div className="dk-row">
        <button>규칙 저장</button>
        {plan && (
          <button type="button" onClick={() => save(null)}>
            규칙 해제
          </button>
        )}
      </div>
    </form>
  );
}
