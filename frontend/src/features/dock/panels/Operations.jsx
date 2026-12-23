import {DateField} from "../../../shared/ui/DateField";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter } from "../center/useHub";
import { endpoints, useHistory } from "../../operations/services/readings";
import { useOps } from "../center/Desk";
import { api } from "../../../shared/lib/api";
import { newKey } from "../../studio/core";
import { Pick } from "./Shared";
import { localStamp, stamp } from "./logic";
import { anomaly, capacity, compare } from "./metrics";
import { Trend, origin, linkedItem, recorded, fmt } from "../../bookmarks/tools/History";

export function sources(h, data, ops) {
  const list = endpoints(h).map((s) => ({ ...s, rows: data?.series?.[s.id] || [] }));
  for (const item of h.widgets || []) {
    const w = linkedItem(h, item),
      server = origin(w);
    if (!server) continue;
    const rows = recorded(h, w);
    if (rows.length) list.push({ id: w.id, server, name: item.name + " · 위젯", rows });
  }
  for (const m of h.monitors) {
    const states = ops?.states?.[m.links[0]]?.history || [];
    list.push({
      id: m.id,
      name: m.name + " · 네트워크",
      rows: states.map((v) => [
        v.at,
        { "지연 ms": v.ms, "가동률 %": ["up", "auth"].includes(v.state) ? 100 : 0 },
      ]),
    });
  }
  for (const p of h.probes)
    list.push({
      id: p.id,
      name: p.config.name + " · 감시",
      rows: (data?.probes?.[p.id] || []).map(([at, sum, count, total]) => [
        at,
        { 평균: count ? sum / count : null, "수집률 %": total ? (100 * count) / total : null },
      ]),
    });
  return list;
}
const seriesKeys = (rows) =>
  Array.from(new Set(rows.flatMap(([, v]) => Object.keys(v).filter((k) => Number.isFinite(v[k])))));
const pairs = (rows, key) =>
  rows
    .filter(([, v]) => Number.isFinite(v[key]))
    .map(([t, v]) => [t, v[key]])
    .sort((a, b) => a[0] - b[0]);

export function Operations() {
  const h = useCenter(),
    q = useHistory(),
    ops = useOps(),
    [id, pick] = useState("");
  const list = sources(h, q.data, ops.data);
  const active = list.find((s) => id === s.id) || list.find((v) => v.rows.length) || list[0];
  if (!active) return <small>서비스 연동이나 서비스 상태 감시를 먼저 추가하세요.</small>;
  return (
    <div className="dk-body">
      <Pick label="기록을 볼 대상" value={active.id} set={pick} items={list} />
      {q.error && <small role="alert">{q.error.message}</small>}
      <Analysis key={active.id} s={active} />
    </div>
  );
}
function Analysis({ s }) {
  const h = useCenter(),
    d = h.desk,
    server = s.server || s.id;
  const fields = seriesKeys(s.rows);
  const [key, select] = useState(""),
    [target, goal] = useState("100"),
    [point, move] = useState(() => localStamp(Date.now() - 3600000)),
    [span, zoom] = useState(6);
  const field = fields.includes(key) ? key : fields[0],
    points = pairs(s.rows, field),
    at = Date.parse(point) / 1000;
  const all = fields.map((k) => [k, anomaly(pairs(s.rows, k))]).filter(([, n]) => n?.flag);
  const note = anomaly(points),
    estimate = capacity(points, Number(target));
  const [a, b] = compare(points, at, span * 3600);
  const marks = Object.entries(d.prefs.marks)
    .filter(([, m]) => m.server === server)
    .sort((a, b) => b[1].at - a[1].at);
  const incidents = d.events.filter((e) => e.kind === "alarm" && !e.message.startsWith("알림 · "));
  const events = d.events.filter((e) => Math.abs(e.at - at) <= span * 3600);
  async function add(e) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await d.put("marks", newKey(), { at, server, ...Object.fromEntries(new FormData(form)) }))
      form.reset();
  }
  return (
    <>
      {all.length > 0 && (
        <div className="dk-row">
          <small>평소 범위를 벗어난 지표</small>
          {all.map(([k, n]) => (
            <button key={k} onClick={() => select(k)}>
              {k} · {fmt(n.center)} → {fmt(n.last)}
            </button>
          ))}
        </div>
      )}
      {points.length ? (
        <>
          <label>
            {tr("지표")}
            <select value={field} onChange={(e) => select(e.target.value)}>
              {fields.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <Trend points={points} at={at} marks={marks.map(([, m]) => m)} />
          <strong>
            {note
              ? (note.flag ? "이상 감지" : "평소 범위") +
                " · 중앙값 " +
                fmt(note.center) +
                " → " +
                fmt(note.last)
              : "이상 감지에 표본 7개가 필요합니다."}
          </strong>
          <details>
            <summary>저장 공간 고갈 · 한계 도달 예측</summary>
            <label>
              선택한 지표의 한계값
              <input type="number" value={target} step="any" onChange={(e) => goal(e.target.value)} />
            </label>
            <small>사용률은 100, 남은 용량은 0을 입력하세요. 최근 기록의 선형 추세를 사용합니다.</small>
            <p>
              {estimate && target !== ""
                ? "하루 " +
                  fmt(estimate.slope) +
                  " · " +
                  (estimate.days == null ? "한계로 향하는 추세 없음" : fmt(estimate.days) + "일 후 도달 예상")
                : "최소 1시간에 걸친 표본 4개가 필요합니다."}
            </p>
          </details>
        </>
      ) : (
        <small>아직 지표 기록이 없습니다. 숫자 위젯은 조회할 때 기기에 기록합니다.</small>
      )}
      <strong>장애 전후 비교</strong>
      {incidents.length > 0 && (
        <select
          value=""
          aria-label={tr("장애 시점")}
          onChange={(e) => {
            if (e.target.value) move(localStamp(Number(e.target.value) * 1000));
          }}
        >
          <option value="">최근 장애에서 선택</option>
          {incidents.map((e, i) => (
            <option key={i} value={e.at}>
              {stamp(e.at)} · {e.message}
            </option>
          ))}
        </select>
      )}
      <div className="dk-row">
        <label>
          {tr("기준 시각")}
          <DateField type="datetime-local" value={point} onChange={(e) => move(e.target.value)} />
        </label>
        <label>
          전후 범위
          <select value={span} onChange={(e) => zoom(+e.target.value)}>
            {[1, 6, 12, 24, 72].map((n) => (
              <option value={n} key={n}>
                {n}{tr("시간")}
              </option>
            ))}
          </select>
        </label>
      </div>
      <small>
        이전 평균 {fmt(a)} · 이후 평균 {fmt(b)} {tr("· 차이")} {a != null && b != null ? fmt(b - a) : "기록 부족"}
      </small>
      <Trend
        points={points.filter(([t]) => Math.abs(t - at) <= span * 3600)}
        at={at}
        marks={marks.map(([, m]) => m)}
      />
      <details>
        <summary>같은 시간대의 변경과 알림 · {events.length}{tr("건")}</summary>
        {events.map((e, i) => (
          <p key={i}>
            {stamp(e.at)} · {e.message}
          </p>
        ))}
      </details>
      <form className="dk-row" onSubmit={add}>
        <select name="kind" aria-label="기록 종류">
          {["배포", "재시작", "설정", "장애", "기타"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <input name="label" aria-label={tr("그래프 메모")} maxLength="80" required placeholder={tr("그래프 메모")} />
        <button disabled={!point || d.saving}>기준 시각에 기록</button>
      </form>
      {marks.map(([id, m]) => (
        <div className="dk-row" key={id}>
          <button onClick={() => move(localStamp(m.at * 1000))}>
            {stamp(m.at)} · {m.kind} · {m.label}
          </button>
          <button onClick={() => d.put("marks", id, null)}>{tr("삭제")}</button>
        </div>
      ))}
    </>
  );
}
function expense(p, metrics) {
  const watts = p.field ? metrics?.[p.field] : p.watts;
  if (!Number.isFinite(watts) || watts < 0) return null;
  const energy = (watts * p.hours * 30) / 1000;
  return { watts, energy, cost: Math.round(energy * p.rate) };
}
export function Costs() {
  const h = useCenter(),
    d = h.desk,
    ops = useOps(),
    list = endpoints(h),
    [id, pick] = useState("");
  const active = list.find((s) => s.id === id) || list[0];
  if (!active) return <small>먼저 서버를 연결하세요.</small>;
  const selected = d.prefs.power[active.id],
    metrics = ops.data?.services[active.id]?.metrics || {};
  const rows = list
    .filter((s) => d.prefs.power[s.id])
    .map((s) => ({ ...s, value: expense(d.prefs.power[s.id], ops.data?.services[s.id]?.metrics) }));
  return (
    <div className="dk-body">
      <strong>30일 전기요금 추정 · {fmt(rows.reduce((n, r) => n + (r.value?.cost || 0), 0))}{tr("원")}</strong>
      {rows.map((s) => (
        <div key={s.id} className="dk-row">
          <button onClick={() => pick(s.id)}>{s.name}</button>
          <span>
            {s.value
              ? fmt(s.value.watts) + " W · " + fmt(s.value.energy) + " kWh · " + fmt(s.value.cost) + "원"
              : "전력 표본 없음 · 합계 제외"}
          </span>
          <button onClick={() => d.put("power", s.id, null)}>{tr("삭제")}</button>
        </div>
      ))}
      <Pick items={list} value={active.id} set={pick} label="비용을 계산할 서버" />
      <form
        key={active.id + (selected ? "saved" : "new")}
        className="dk-body"
        onSubmit={(e) => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(e.currentTarget));
          d.put("power", active.id, { ...data, watts: +data.watts, hours: +data.hours, rate: +data.rate });
        }}
      >
        <label>
          전력 기준
          <select name="field" defaultValue={selected?.field || ""}>
            <option value="">{tr("직접 입력")}</option>
            {[
              ...new Set([
                selected?.field,
                ...Object.keys(metrics).filter((k) => Number.isFinite(metrics[k])),
              ]),
            ]
              .filter(Boolean)
              .map((k) => (
                <option key={k} value={k}>
                  {k} · {fmt(metrics[k])}
                </option>
              ))}
          </select>
        </label>
        <small>
          전력 지표는 와트 단위만 선택하세요. 마지막 측정값이 유지된다고 가정하며 기본료와 누진세는
          제외합니다.
        </small>
        <div className="dk-row">
          {[
            ["watts", "평균 전력 W", 50],
            ["hours", "하루 가동 시간", 24],
            ["rate", "원 / kWh", 150],
          ].map(([k, label, v]) => (
            <label key={k}>
              {label}
              <input
                name={k}
                type="number"
                min="0"
                max={k === "hours" ? 24 : 100000}
                required
                step="any"
                defaultValue={selected?.[k] ?? v}
              />
            </label>
          ))}
        </div>
        <button>비용 설정 저장</button>
      </form>
    </div>
  );
}
export function Certificates() {
  const h = useCenter(),
    d = h.desk,
    [results, update] = useState({}),
    [days, warn] = useState(14);
  async function check(id) {
    update((r) => ({ ...r, [id]: { busy: true } }));
    try {
      const cert = await api("hub/desk/certificate/" + id, { method: "POST" });
      update((r) => ({ ...r, [id]: cert }));
    } catch (e) {
      update((r) => ({ ...r, [id]: { error: e.message } }));
    }
  }
  return (
    <div className="dk-body">
      <small>등록된 HTTPS 서버의 인증서와 발급자를 확인합니다. 갱신 후 알림을 다시 예약하세요.</small>
      <label>
        만료 며칠 전
        <input type="number" min="1" max="180" value={days} onChange={(e) => warn(+e.target.value)} />
      </label>
      {!h.services.length && <small>서비스 연결이 없습니다.</small>}
      {h.services.map((s) => {
        const r = results[s.id],
          at = r?.expires - 86400 * days,
          id = "cert-" + s.id;
        return (
          <div key={s.id}>
            <div className="dk-row">
              <span>{s.name}</span>
              <button disabled={r?.busy} onClick={() => check(s.id)}>
                인증서 확인
              </button>
            </div>
            {r?.error && <small role="alert">{r.error}</small>}
            {r?.expires && (
              <>
                <p>
                  {r.host} · {r.issuer} · {stamp(r.expires)} {tr("만료 ·")} {r.days}일 남음
                </p>
                <button
                  disabled={!Number.isInteger(days) || days < 1 || days > 180}
                  onClick={() =>
                    d.put("reminders", id, {
                      at: Math.max(Math.floor(Date.now() / 1000) + 5, at),
                      label: (s.name + " 인증서 만료 예정 · " + stamp(r.expires)).slice(0, 80),
                    })
                  }
                >
                  {at * 1000 <= Date.now() ? "지금 알림 받기" : "만료 알림 예약"}
                </button>
              </>
            )}
            {d.prefs.reminders[id] && (
              <button onClick={() => d.put("reminders", id, null)}>
                {stamp(d.prefs.reminders[id].at)} 알림 취소
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
