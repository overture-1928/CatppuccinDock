import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {SuggestInput} from "../../../shared/ui/SuggestInput";
import {tr} from "../../../shared/lib/locale.js";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Multi } from "../../dock/appearance/Customize";
import { Pick } from "../../dock/panels/Shared";
import { useApp, uid } from "../../apps/kit";
import { shift } from "../../apps/math";
import { clockAt, minuteOf, busyRanges } from "../../calendar/calendarSlots";
import { usePlan } from "../usePlan";
import { replan, openings, instant, atZone, teamTime, teamSlots } from "./planner";
import { api } from "../../../shared/lib/api";
const week = (day) => Array.from({ length: 7 }, (_, i) => shift(day, i));
const named = (items) => items.map((v) => ({ id: v.id, name: v.time + " · " + v.title }));
const bounds = (n) => Math.max(0, Math.min(1440, +n || 0));

function Reschedule({ day, items, plan }) {
  const { rows, busy, save, schedule } = useApp();
  const [key, pick] = useState(""),
    [date, select] = useState(day),
    [when, start] = useState(""),
    [group, join] = useState([]),
    [draft, edit] = useState({}),
    [agree, approve] = useState(false);
  const moves = plan.data.moves,
    target = items.find((v) => v.id === key) || items[0];
  if (!target) return <small>이날 옮길 일정이 없습니다.</small>;
  const options = items.filter((v) => v !== target);
  const rule = draft[target.id] || moves[target.id] || { after: [], travel: 0 };
  const time = when || target.time;
  function change(patch) {
    edit({ ...draft, [target.id]: { ...rule, ...patch } });
    approve(false);
  }
  function focus(id) {
    pick(id);
    start("");
    join([]);
    approve(false);
  }
  const result = replan(rows, day, date, time, target.id, group, { ...moves, [target.id]: rule }, uid);
  return (
    <>
      <small>
        일정을 아래 날짜에 놓거나 날짜와 시각을 선택하세요. 함께 옮길 항목은 같은 시간만큼 이동합니다. 반복
        일정은 이 회차만 바뀝니다.
      </small>
      <div className="hz-line" style={{ flexWrap: "wrap" }}>
        {items.map((v) => (
          <button
            draggable
            key={v.id}
            aria-pressed={v === target}
            onClick={() => focus(v.id)}
            onDragStart={(e) => {
              e.dataTransfer.setData("application/x-reschedule", v.id);
              focus(v.id);
            }}
          >
            {v.time} · {v.title}
          </button>
        ))}
      </div>
      <div className="hz-line" style={{ flexWrap: "wrap" }}>
        {week(day).map((d) => (
          <button
            key={d}
            aria-pressed={d === date}
            onClick={() => {
              select(d);
              approve(false);
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData("application/x-reschedule");
              if (items.some((v) => v.id === id)) {
                focus(id);
                select(d);
              }
            }}
          >
            {d.slice(5)}
          </button>
        ))}
      </div>
      <div className="hz-line">
        <DateField
          type="date"
          aria-label="옮길 날짜"
          value={date}
          onChange={(e) => {
            select(e.target.value);
            approve(false);
          }}
        />
        <DateField
          aria-label="옮길 시각"
          type="time"
          value={time}
          onChange={(e) => {
            start(e.target.value);
            approve(false);
          }}
        />
      </div>
      <label>
        이동에 필요한 시간(분)
        <input
          type="number"
          min={0}
          max={1440}
          value={rule.travel}
          onChange={(e) => change({ travel: bounds(e.target.value) })}
        />
      </label>
      <details>
        <summary>선행 일정 · {rule.after.length}</summary>
        <Multi
          value={rule.after}
          limit={30}
          set={(after) => change({ after })}
          items={named(
            rows.filter((v) => v.id !== target.id).map((v) => ({ ...v, title: v.day + " · " + v.title })),
          )}
        />
      </details>
      <button disabled={plan.saving} onClick={() => plan.save({ moves: { ...moves, [target.id]: rule } })}>
        이동 시간과 선행 조건 저장
      </button>
      {!!options.length && (
        <details>
          <summary>같이 이동 · {group.length}</summary>
          <Multi
            items={named(options)}
            value={group}
            set={(ids) => {
              join(ids);
              approve(false);
            }}
          />
        </details>
      )}
      {result && (
        <>
          <div className="hz-box">
            {result.changed.map((v) => (
              <small key={v.id}>
                {v.title} · {v.before} → {v.day} {v.time}
              </small>
            ))}
            {result.warnings.map((w) => (
              <small className="warn" key={w}>
                {w}
              </small>
            ))}
            {!!result.warnings.length && (
              <label>
                <input type="checkbox" checked={agree} onChange={(e) => approve(e.target.checked)} />
                겹침과 선행 조건을 확인했습니다
              </label>
            )}
          </div>
          <button
            disabled={busy || (!!result.warnings.length && !agree) || (date === day && time === target.time)}
            onClick={async () => {
              if (await save(result.plan)) {
                schedule.selectDate(date);
                join([]);
                start("");
                approve(false);
              }
            }}
          >
            선택 일정 이동
          </button>
        </>
      )}
    </>
  );
}
function FreeWeek({ day }) {
  const { rows } = useApp();
  const [from, start] = useState("09:00"),
    [to, end] = useState("18:00"),
    [buffer, pad] = useState(15),
    [span, set] = useState(90);
  const first = minuteOf(from),
    last = minuteOf(to);
  return (
    <>
      <div className="hz-line">
        <DateField aria-label="작업 시작" type="time" value={from} onChange={(e) => start(e.target.value)} />
        <DateField type="time" aria-label="작업 종료" value={to} onChange={(e) => end(e.target.value)} />
      </div>
      <div className="hz-line">
        <label>
          회의 앞뒤 준비(분)
          <input
            type="number"
            value={buffer}
            min={0}
            max={1440}
            onChange={(e) => pad(bounds(e.target.value))}
          />
        </label>
        <label>
          최소 집중(분)
          <input
            type="number"
            min={1}
            max={1440}
            value={span}
            onChange={(e) => set(Math.max(1, bounds(e.target.value)))}
          />
        </label>
      </div>
      {last > first ? (
        week(day).map((date) => {
          const list = openings(rows, date, first, last, buffer, span);
          return (
            <div key={date}>
              <b>
                {date.slice(5)} · {list.reduce((n, [a, b]) => n + b - a, 0)}{tr("분")}
              </b>
              <div
                style={{
                  position: "relative",
                  background: "var(--border)",
                  borderRadius: 4,
                  height: 6,
                  margin: "4px 0",
                }}
              >
                {list.map(([a, b]) => (
                  <span
                    key={a}
                    style={{
                      position: "absolute",
                      insetBlock: 0,
                      borderRadius: 4,
                      left: ((a - first) / (last - first)) * 100 + "%",
                      width: ((b - a) / (last - first)) * 100 + "%",
                      background: "var(--green)",
                    }}
                  />
                ))}
              </div>
              <small>
                {list.map(([a, b]) => clockAt(a) + "–" + clockAt(b)).join(" · ") || "연속 시간 없음"}
              </small>
            </div>
          );
        })
      ) : (
        <small>종료 시각을 시작 이후로 설정하세요.</small>
      )}
    </>
  );
}
function TeamHours({ plan, day, zone }) {
  const [cities, change] = useState(() =>
    plan.data.cities.length
      ? plan.data.cities
      : [zone, "America/New_York"].map((zone) => ({ zone, start: "09:00", end: "18:00" })),
  );
  const [time, pick] = useState("10:00"),
    [name, choose] = useState("Europe/London");
  const dates = useMemo(() => [0, 7, 14, 21, 28, 35, 63, 91, 182].map((n) => shift(day, n)), [day]);
  const slots = useMemo(() => (cities.length ? teamSlots(day, zone, cities) : []), [cities, day, zone]);
  const base = teamTime(day, time, zone, cities);
  function add() {
    try {
      atZone(Date.now(), name);
      change([...cities, { zone: name, start: "09:00", end: "18:00" }]);
    } catch {
      choose("");
    }
  }
  return (
    <>
      <small>
        {tr("기준 시간대")} {zone} · 각 도시의 현지 근무 시간을 입력하세요. 자정을 넘는 근무도 비교합니다.
      </small>
      {cities.map((c, i) => (
        <div key={i} className="hz-box">
          <b>{c.zone}</b>
          <div className="hz-line">
            {["start", "end"].map((k) => (
              <DateField
                key={k}
                aria-label={c.zone + " " + k}
                type="time"
                value={c[k]}
                onChange={(e) => change(cities.map((v, j) => (j === i ? { ...c, [k]: e.target.value } : v)))}
              />
            ))}
            <button onClick={() => change(cities.filter((v) => v !== c))}>{tr("제거")}</button>
          </div>
        </div>
      ))}
      <div className="hz-line">
        <SuggestInput
          aria-label="도시 시간대"
          placeholder="Europe/London"
          value={name}
          items={Intl.supportedValuesOf?.("timeZone") || []}
          onValueChange={next => choose(next)}
        />
        <button disabled={!name || cities.length >= 12} onClick={add}>
          도시 추가
        </button>
      </div>
      <button
        disabled={plan.saving || cities.some((c) => !c.start || !c.end)}
        onClick={() => plan.save({ cities })}
      >
        근무 시간 저장
      </button>
      <small>30분 공통 구간 · {slots.join(" · ") || "없음"}</small>
      <label>
        비교할 회의 시각
        <DateField type="time" value={time} onChange={(e) => pick(e.target.value)} />
      </label>
      {dates.map((date) => {
        const values = teamTime(date, time, zone, cities);
        return (
          <div key={date}>
            <b>
              {date} · {values?.length && values.every((v) => v.working) ? "모두 근무" : "조율 필요"}
            </b>
            {values?.map((v, i) => (
              <div key={i}>
                <small>
                  {v.zone} · {v.day !== date ? v.day.slice(5) : ""} {v.time}
                  {!v.working && " · 근무 외"}
                  {base && (base[i].time !== v.time || base[i].offset !== v.offset) && " · 시차 변동"}
                </small>
              </div>
            )) || <small>일광 절약 시간 변경으로 없는 시각입니다.</small>}
          </div>
        );
      })}
    </>
  );
}

function Poll({ poll, act, locked }) {
  const { rows, zone, put, schedule, busy } = useApp();
  const [answer, edit] = useState(poll.answer);
  const path = "polls/" + poll.owner + "/" + poll.key;
  const label = (slot) => {
    const t = atZone(slot * 1000, zone);
    return t.day + " " + t.time;
  };
  const id = "poll_" + poll.key,
    added = rows.some((v) => v.id === id);
  function register() {
    const { day, time } = atZone(poll.settled * 1000, zone);
    return put({ id, day, time, title: poll.title, minutes: poll.minutes, place: "", repeat: "한 번" }).then(
      (ok) => {
        if (ok) schedule.selectDate(day);
      },
    );
  }
  return (
    <div className="hz-box">
      <b>
        {poll.title} · {poll.minutes}분 · 응답 {poll.answered}/{poll.total}
      </b>
      {poll.settled ? (
        <>
          <small>확정 · {label(poll.settled)}</small>
          <button disabled={added || busy} onClick={register}>
            {added ? "내 캘린더 등록됨" : "확정한 시간만 내 캘린더에 등록"}
          </button>
        </>
      ) : (
        <>
          {poll.slots.map((slot, i) => {
            const v = poll.counts[i],
              free = answer.free.includes(slot);
            const { day, time } = atZone(slot * 1000, zone),
              start = minuteOf(time);
            const overlaps = busyRanges(rows, day, null, true).some(
              (t) => t.from < start + poll.minutes && t.to > start,
            );
            return (
              <div className="hz-box" key={slot}>
                <label>
                  <input
                    type="checkbox"
                    checked={free}
                    onChange={() =>
                      edit({
                        free: free ? answer.free.filter((v) => v !== slot) : [...answer.free, slot],
                        prefer: free && answer.prefer === slot ? null : answer.prefer,
                      })
                    }
                  />
                  {label(slot)} · 가능
                </label>
                {overlaps && <small>내 일정과 겹침 · 나에게만 표시</small>}
                <small>
                  {v.free === poll.total ? "전원 가능" : v.free + "명 가능"} · {v.votes}표
                </small>
                <div className="hz-line">
                  <button
                    disabled={!free}
                    aria-pressed={answer.prefer === slot}
                    onClick={() => edit({ ...answer, prefer: answer.prefer === slot ? null : slot })}
                  >
                    선호
                  </button>
                  {poll.mine && (
                    <button
                      disabled={locked || v.free !== poll.total}
                      onClick={() => act(path, "PUT", { settle: slot, revision: poll.revision })}
                    >
                      이 시간 확정
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <button disabled={locked} onClick={() => act(path, "PUT", { ...answer, revision: poll.revision })}>
            가능 시간과 선호 제출
          </button>
        </>
      )}
      {poll.mine && (
        <button
          disabled={locked}
          onClick={async () => {
            if (await askUser("참여자 모두에게서 이 투표를 지울까요? 등록한 일정은 유지됩니다."))
              act("polls/" + poll.key + "?revision=" + poll.revision, "DELETE");
          }}
        >
          투표 삭제
        </button>
      )}
    </div>
  );
}
function Polls({ day }) {
  const { owner, zone } = useApp(),
    q = useQuery({ queryKey: ["polls", owner], queryFn: () => api("hub/plan/polls") });
  const [locked, busy] = useState(false),
    [msg, say] = useState(""),
    [title, name] = useState(""),
    [members, choose] = useState(""),
    [minutes, len] = useState(30),
    [slots, add] = useState([]),
    [when, select] = useState(day + "T10:00");
  const [date, time] = when.split("T"),
    stamp = instant(date, time, zone);
  async function act(path, method, data) {
    if (locked) return;
    busy(true);
    say("");
    try {
      await api("hub/plan/" + path, { method, body: JSON.stringify(data) });
      if (method === "POST") {
        name("");
        choose("");
        add([]);
      }
      await q.refetch();
      say("투표를 반영했습니다.");
    } catch (e) {
      say(e.message);
      if (e.status === 409) q.refetch();
    } finally {
      busy(false);
    }
  }
  return (
    <>
      <small>
        {tr("기준 시간대")} {zone} · 초대된 계정에는 후보 시간과 총 가능 인원·득표수만 표시합니다. 확정 후에만 일정을
        등록할 수 있습니다.
      </small>
      <input placeholder="투표 제목" value={title} maxLength={80} onChange={(e) => name(e.target.value)} />
      <input
        placeholder="참여 계정(본인 제외, 쉼표 구분)"
        value={members}
        onChange={(e) => choose(e.target.value)}
      />
      <label>
        회의 길이(분)
        <input type="number" min={5} max={1440} value={minutes} onChange={(e) => len(+e.target.value)} />
      </label>
      <DateField
        aria-label="투표 후보 시각"
        type="datetime-local"
        value={when}
        onChange={(e) => select(e.target.value)}
      />
      <div className="hz-line">
        <button
          disabled={!stamp || slots.length >= 32 || slots.includes(stamp / 1000)}
          onClick={() => add([...slots, stamp / 1000])}
        >
          시간 후보 추가
        </button>
        <button
          disabled={
            locked || !slots.length || !title.trim() || !members.trim() || minutes < 5 || minutes > 1440
          }
          onClick={() =>
            act("polls", "POST", {
              title,
              people: members
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
              slots,
              minutes,
            })
          }
        >
          투표 만들기
        </button>
        <button onClick={() => q.refetch()}>{tr("투표 새로고침")}</button>
      </div>
      {slots.map((slot) => {
        const v = atZone(slot * 1000, zone);
        return (
          <button key={slot} onClick={() => add(slots.filter((s) => s !== slot))}>
            {v.day} {v.time} {tr("제거")}
          </button>
        );
      })}
      <small role="status">{msg || q.error?.message}</small>
      {q.data?.map((p) => (
        <Poll key={p.revision} poll={p} act={act} locked={locked} />
      ))}
    </>
  );
}
function OpenPlan({ day, items }) {
  const { owner, zone } = useApp(),
    plan = usePlan(owner);
  const [tab, pick] = useState("week");
  const tabs = { week: "연속 집중 시간", shift: "일정 이동", team: "도시별 근무", poll: "가용 시간 투표" };
  return (
    <div className="hz-box">
      <Pick
        label="일정 계획"
        items={Object.entries(tabs).map(([id, name]) => ({ id, name }))}
        value={tab}
        set={pick}
      />
      {tab === "week" && <FreeWeek day={day} />}
      {tab === "shift" && plan.data && <Reschedule key={day} day={day} items={items} plan={plan} />}
      {tab === "team" && plan.data && <TeamHours plan={plan} day={day} zone={zone} />}
      {tab === "poll" && <Polls day={day} />}
      {plan.message && <small role="status">{plan.message}</small>}
    </div>
  );
}
export function Planning({ day, items }) {
  const [visible, open] = useState(false);
  return (
    <details className="hz-plan" onToggle={(e) => open(e.currentTarget.open)}>
      <summary>주간 여유 시간 · 일정 이동 · 근무 시간과 투표</summary>
      {visible && <OpenPlan day={day} items={items} />}
    </details>
  );
}
