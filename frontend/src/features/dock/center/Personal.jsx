import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import {Region} from "../../workspace/knowledge/Knowledge"
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCenter, write } from "./useHub";
import { useDocument } from "../../operations/services/Services";
import { usePages } from "../../workspace/knowledge/Knowledge";
import { Section, QueryState, appName } from "./Bridge";
import { Picker } from "../appearance/Customize";
import { api } from "../../../shared/lib/api";
import { uid } from "../../apps/kit";
import { freeSlots } from "./analysis";
import { stored, remember } from "../../../shared/core/storage";

function Changes() {
  const h = useCenter(),
    calendar = useDocument("calendar"),
    key = "dock:review:" + h.owner;
  const [last, update] = useState(() => {
    try {
      return JSON.parse(stored(key)) || {};
    } catch {
      return {};
    }
  });
  const current = {
    at: Date.now() / 1000,
    states: Object.fromEntries(h.services.map((s) => [s.id, s.error])),
    calendar: Object.fromEntries(
      calendar.records.map((r) => [r.id, [r.day, r.time, r.title, r.minutes, r.repeat, r.place].join(" ")]),
    ),
  };
  const groups = {
    "서버 상태": h.services
      .filter((s) => s.error !== last.states?.[s.id])
      .map((s) => s.name + " · " + (s.error ? "연결 실패" : "정상")),
    "새 알림": h.events.filter((e) => e.at > (last.at || 0)).map((e) => e.message),
    "일정 변경": [
      ...Object.entries(current.calendar)
        .filter(([id, v]) => last.calendar?.[id] !== v)
        .map(([id, v]) => (last.calendar?.[id] ? "수정 · " : "추가 · ") + v),
      ...Object.entries(last.calendar || {})
        .filter(([id]) => !current.calendar[id])
        .map(([, v]) => "삭제 · " + v),
    ],
  };
  return (
    <>
      <QueryState query={calendar} />
      <small>
        {last.at ? new Date(last.at * 1000).toLocaleString() + " 이후" : "이 기기의 첫 확인입니다."}
      </small>
      {calendar.data &&
        Object.entries(groups).map(([k, rows]) => (
          <div className="hc-card" key={k}>
            <strong>
              {k} · {rows.length}
            </strong>
            {rows.map((r, i) => (
              <small key={i}>{r}</small>
            ))}
          </div>
        ))}
      <button
        disabled={!calendar.data}
        onClick={() => {
          remember(key, JSON.stringify(current));
          update(current);
        }}
      >
        여기까지 확인
      </button>
    </>
  );
}
function Usage() {
  const h = useCenter(),
    qc = useQueryClient(),
    key = ["usage", h.owner];
  const q = useQuery({ queryKey: key, queryFn: () => api("hub/personal/usage"), refetchInterval: 60000 });
  const sums = { app: {}, bookmark: {}, service: {} },
    hours = Array(24).fill(0);
  for (const [t, values] of Object.entries(q.data || {})) {
    if (Date.now() / 3600000 - Number(t) > 720) continue;
    for (const [key, value] of Object.entries(values)) {
      const [kind, id] = key.split(":");
      sums[kind][id] = (sums[kind][id] || 0) + value;
      hours[new Date(Number(t) * 3600000).getHours()] += value;
    }
  }
  const label = (kind, id) =>
    kind === "app"
      ? appName(id)
      : kind === "service"
        ? h.services.find((s) => s.id === id)?.name
        : h.links.find((l) => l.id === id)?.title;
  return (
    <>
      <QueryState query={q} />
      <small>최근 30일 · 이 기기의 시간대 · 앱 열기, 메인 독 북마크 클릭과 서버 선택을 집계합니다.</small>
      <div className="orbit-chart">
        {hours.map((v, i) => (
          <i
            key={i}
            title={i + "시 · " + v + "회"}
            style={{ height: (100 * v) / Math.max(...hours, 1) + "%" }}
          />
        ))}
      </div>
      <div className="hc-row">
        <small>0시</small>
        <small>12시</small>
        <small>23시</small>
      </div>
      {Object.entries(sums).map(([kind, records]) => (
        <div className="hc-card" key={kind}>
          <b>{{ app: "앱", bookmark: "북마크", service: "서비스" }[kind]}</b>
          {Object.entries(records)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
            .map(([id, v]) => (
              <div className="hc-row" key={id}>
                {label(kind, id) || "삭제된 항목"}
                <b>{v}{tr("회")}</b>
              </div>
            ))}
        </div>
      ))}
      {["usage", "playback"].map((k) => (
        <div className="hc-row" key={k}>
          <label>
            <input
              type="checkbox"
              checked={!!h.extra[k]}
              onChange={(e) => h.saveExtra({ [k]: e.target.checked })}
            />
            {k === "usage" ? "사용 통계 수집" : "YouTube 재생 위치 동기화"}
          </label>
          <button
            onClick={async () => {
              if (await askUser("계정의 저장 기록을 삭제할까요?"))
                h.perform(async () => {
                  await write("personal/" + (k === "usage" ? "usage" : "music"), undefined, "DELETE");
                  await qc.invalidateQueries({ queryKey: [k === "usage" ? "usage" : "handoff", h.owner] });
                });
            }}
          >
            {tr("기록 삭제")}
          </button>
        </div>
      ))}
    </>
  );
}
function Schedule() {
  const h = useCenter(),
    doc = useDocument("calendar"),
    [day, date] = useState(h.date),
    [minutes, set] = useState(30),
    [first, begin] = useState("09:00"),
    [last, end] = useState("18:00"),
    [task, select] = useState("");
  const tasks = h.today.tasks.filter((r) => !r.done),
    chosen = tasks.find((t) => t.id === task);
  const slots = freeSlots(doc.records, day, minutes, first, last, day === h.date ? h.clockTime : "00:00");
  return (
    <>
      <QueryState query={doc} />
      <Picker label="미완료 할 일" items={tasks} value={task} onChange={select} />
      <div className="hc-pair">
        <label>
          시작일
          <DateField type="date" min={h.date} value={day} onChange={(e) => date(e.target.value)} />
        </label>
        <label>
          소요 시간 (분)
          <input type="number" min="5" max="720" value={minutes} onChange={(e) => set(+e.target.value)} />
        </label>
      </div>
      <div className="hc-pair">
        <label>
          {tr("시작")}
          <DateField type="time" value={first} onChange={(e) => begin(e.target.value)} />
        </label>
        <label>
          {tr("종료")}
          <DateField type="time" value={last} onChange={(e) => end(e.target.value)} />
        </label>
      </div>
      <small>일주일간 반복 일정을 포함해 비는 시간을 찾습니다. 선택하면 캘린더에 추가됩니다.</small>
      {!slots.length && <small>가능한 시간이 없습니다.</small>}
      <div className="orbit-grid">
        {slots.map((row) => (
          <button
            key={row.day + row.time}
            disabled={!chosen || !doc.data || day < h.date}
            onClick={() =>
              h.perform(async () => {
                await doc.save([
                  { ...row, id: uid(), title: chosen.name, repeat: "한 번", place: "" },
                  ...doc.records,
                ]);
                select("");
              }, "캘린더에 추가했습니다.")
            }
          >
            {row.day} · {row.time}
          </button>
        ))}
      </div>
    </>
  );
}
function Compare() {
  const h = useCenter(),
    pages = usePages(h),
    [id, pick] = useState(""),
    [diff, show] = useState(null);
  const watching = (h.extra.watchPages || []).filter((k) => pages.data?.some((p) => p.id === k));
  function compare(archive) {
    h.perform(async () => show(await write("pages/" + id + "/compare?archived=" + archive)), "");
  }
  return (
    <>
      <Picker
        label="저장한 페이지"
        items={(pages.data || []).map((v) => ({ id: v.id, name: v.title }))}
        value={id}
        onChange={(v) => {
          pick(v);
          show(null);
        }}
      />
      {id && (
        <label>
          <input
            type="checkbox"
            checked={watching.includes(id)}
            disabled={!watching.includes(id) && watching.length >= 12}
            onChange={(e) =>
              h.saveExtra({
                watchPages: e.target.checked ? [...watching, id] : watching.filter((k) => k !== id),
              })
            }
          />
          독을 보는 동안 15분마다 공개 웹 본문 확인 · 변경 시 알림
        </label>
      )}
      {id&&<Region id={id} key={id}/>}
      <div className="hc-row">
        <button disabled={!id} onClick={() => compare(false)}>
          현재 웹과 비교
        </button>
        <button disabled={!id} onClick={() => compare(true)}>
          직전 보관본과 비교
        </button>
      </div>
      {diff && (
        <>
          <strong>{diff.changed ? "본문 변경 감지" : "변경 없음"}</strong>
          <pre className="orbit-diff">
            {diff.lines.map((l, i) => (
              <span key={i} data-mark={l[0]}>
                {l}
              </span>
            ))}
          </pre>
          {diff.truncated && <small>변경 내역 일부만 표시합니다.</small>}
        </>
      )}
      <button
        disabled={!id}
        onClick={() =>
          h.perform(async () => {
            await write("pages/" + id, {});
            await pages.refetch();
            show(null);
          }, "새 버전을 보관했습니다.")
        }
      >
        현재 웹을 새 버전으로 보관
      </button>
    </>
  );
}
export function Reviews() {
  return (
    <>
      <Section name="마지막 확인 이후">
        <Changes />
      </Section>
      <Section name="사용 통계 · 기기 간 동기화">
        <Usage />
      </Section>
    </>
  );
}
export function Planning() {
  return (
    <Section name="빈 시간에 할 일 배치">
      <Schedule />
    </Section>
  );
}
export function WebChanges() {
  return (
    <Section name="웹 페이지 변경 비교">
      <Compare />
    </Section>
  );
}
