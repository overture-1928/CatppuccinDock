import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { Guide } from "../../dock/navigation/Guide";
import { useState } from "react";
import { estimate, workQueue } from "./operations";
import { useCenter } from "../../dock/center/useHub";
import { Pick } from "../../dock/panels/Shared";
import { useHistory } from "../services/readings";
const stamp = (t) => new Date(t * 1000).toLocaleString(displayLocale(), { dateStyle: "short", timeStyle: "short" });
const percent = (v) => (100 * v).toFixed(1) + "%";
const states = { action: "처리 필요", answer: "답변 요청", info: "정보", finished: "정리됨" };
export function Responses() {
  const h = useCenter(),
    d = h.desk,
    u = d.prefs.utility,
    tasks = h.today.tasks;
  const [status, select] = useState("action"),
    [query, search] = useState("");
  const queue = workQueue(h.events, tasks, u.responses);
  const list = queue.filter(
    (e) =>
      e.message.toLowerCase().includes(query.toLowerCase()) &&
      (e.finished ? "finished" : e.category) === status,
  );
  function save(row, patch) {
    const valid = new Set(h.events.map((e) => e.id));
    const responses = Object.fromEntries(Object.entries(u.responses).filter(([key]) => valid.has(key)));
    return d.configure({
      responses: { ...responses, [row.id]: { category: row.category, ...row.prefs, ...patch } },
    });
  }
  return (
    <div className="dk-body">
      <label className="hz-line">
        <input
          type="checkbox"
          checked={u.action_badge}
          onChange={(e) => d.configure({ action_badge: e.target.checked })}
        />
        처리·답변이 필요한 건수만 하단바에 표시
      </label>
      <div className="hz-line hz-refine">
        {Object.entries(states).map(([id, title]) => (
          <button key={id} aria-pressed={id === status} onClick={() => select(id)}>
            {title} {queue.filter((e) => (e.finished ? "finished" : e.category) === id).length}
          </button>
        ))}
      </div>
      <input
        type="search"
        placeholder="알림 내용 찾기"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {!list.length && <small>해당 알림이 없습니다.</small>}
      {list.map((e) => (
        <details className="hz-box" key={e.id}>
          <summary>
            {e.message} · {stamp(e.at)}
          </summary>
          <small>
            {e.seen ? "읽음" : "읽지 않음"}
            {e.recoveredAt ? " · 복구 " + stamp(e.recoveredAt) : e.finished ? " · 완료" : ""}
          </small>
          {e.kind === "alarm" && <Guide event={e} />}
          <Pick
            label={tr("분류")}
            items={Object.entries(states)
              .slice(0, 3)
              .map(([id, name]) => ({ id, name }))}
            value={e.category}
            set={(category) => save(e, { category })}
          />
          <Pick
            label="연결한 할 일이 끝나면 자동 완료"
            items={tasks}
            value={e.prefs?.task || ""}
            set={(id) => save(e, { task: id || null })}
            empty="할 일 선택"
          />
          <form
            onSubmit={(event) => {
              event.preventDefault();
              save(e, { note: new FormData(event.currentTarget).get("note") });
            }}
          >
            <label>
              응답과 처리 기준
              <input name="note" maxLength={300} defaultValue={e.prefs?.note || ""} />
            </label>
            <button disabled={d.saving}>기준 저장</button>
          </form>
          {!e.recoveredAt && (
            <button
              disabled={d.saving}
              onClick={() => save(e, { task: e.finished ? null : e.prefs?.task, done: !e.finished })}
            >
              {e.finished ? "다시 열기" : "처리 완료"}
            </button>
          )}
        </details>
      ))}
    </div>
  );
}
export function ResponseBadge() {
  const h = useCenter(),
    u = h.desk.prefs?.utility;
  if (!u?.action_badge || h.forge.masked) return null;
  const tasks = h.today.tasks,
    count = workQueue(h.events, tasks, u.responses).filter(
      (e) => !e.finished && e.category !== "info",
    ).length;
  if (!count) return null;
  return (
    <button
      className="statusbar-widget"
      onClick={() => {
        h.forge.setJump({ panel: "알림", section: "대응이 필요한 알림" });
        h.setPanel("알림");
      }}
    >
      대응 {count}
    </button>
  );
}
function Periods({ item, info, entries, goal, now }) {
  const [index, pick] = useState(-1);
  const { month, remaining, windows, cells } = estimate(entries, info, goal, now);
  const selected = cells[index];
  const trusted = cells.filter((r) => r.ok);
  const n = trusted.reduce((s, r) => s + r.count, 0),
    bad = trusted.reduce((s, r) => s + r.failed, 0);
  const latency = trusted.reduce((s, r) => s + r.count * r.latency, 0);
  return (
    <div className="hz-box">
      <strong>
        {item.title} · 목표 {goal}%
      </strong>
      <small>
        완료된 30일 구간 · 관측률 {percent(month.coverage)} · 잔여{" "}
        {remaining == null ? "표본 없음" : remaining.toFixed(1) + "분"}
      </small>
      <table>
        <thead>
          <tr>
            <th>기간</th>
            <th>관측률</th>
            <th>소진량 / 시간</th>
            <th>예상 소진</th>
          </tr>
        </thead>
        <tbody>
          {windows.map((w) => (
            <tr key={w.span}>
              <td>{w.span}{tr("시간")}</td>
              <td>{percent(w.coverage)}</td>
              <td>{w.rate == null ? "—" : (w.rate * 60).toFixed(1) + "분"}</td>
              <td>{!w.valid ? "자료 부족" : w.at === now ? "소진됨" : w.at ? stamp(w.at) : "소진 없음"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small>지난 24시간 · 시간별 관측</small>
      <div className="hz-map">
        {cells.map((r, i) => (
          <button
            key={i}
            data-failure={r.failed>0}
              onClick={() => pick(i)}
            title={stamp(r.at) + " · " + percent(r.fill)}
            aria-label={stamp(r.at) + " 관측"}
            aria-pressed={i === index}
            style={{
              background: !r.count
                ? "var(--border)"
                : !r.ok
                  ? "var(--peach)"
                  : r.failed
                    ? "var(--red)"
                    : "var(--green)",
            }}
          />
        ))}
      </div>
      <small>회색 미관측 · 주황 표본 부족 · 빨강 장애 관측 · 초록 정상</small>
      {selected && (
        <output>
          {stamp(selected.at)} · {selected.count}{tr("회 · 실패")} {selected.failed}회 · 응답{" "}
          {selected.latency?.toFixed(1) ?? "—"} ms
        </output>
      )}
      <small>
        관측률 75% 이상인 {trusted.length}시간의 보고서 · 성공률 {n ? percent(1 - bad / n) : "—"} · 평균 응답{" "}
        {n ? (latency / n).toFixed(1) : "—"} ms
      </small>
    </div>
  );
}
export function Reliability() {
  const h = useCenter(),
    q = useHistory(),
    [id, set] = useState(""),
    data = q.data || {};
  const options = h.links.filter((l) => data.monitors?.[l.id]),
    item = options.find((l) => l.id === id) || options[0];
  if (!item) return <small>{q.error?.message || "상태 검사를 연결한 북마크가 필요합니다."}</small>;
  const key = data.monitors[item.id];
  return (
    <div className="dk-body">
      <Pick label="관측 대상" items={options} value={item.id} set={set} />
      <Periods
        key={item.id}
        item={item}
        info={data.monitor_info?.[key]}
        entries={data.calendar?.[key] || {}}
        goal={h.forge.desk?.targets?.[item.id] ?? 99.9}
        now={Date.now() / 1000}
      />
      <small>
        최근 표본이 충분하면 해당 표본을, 그 외에는 완료된 시간별 집계를 씁니다. 최근 구간과 30일 관측률이
        모두 75% 이상일 때 현재 속도로 남은 허용 시간을 소진할 시각을 표시합니다.
      </small>
    </div>
  );
}
