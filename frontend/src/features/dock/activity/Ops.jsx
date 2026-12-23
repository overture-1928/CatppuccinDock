import {DateField} from "../../../shared/ui/DateField";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter } from "../center/useHub";
import { Pick } from "../panels/Shared";
import { stamp, localStamp } from "../panels/logic";
import { useSeries } from "../insights/Operations";
import { pairs, measureEnergy } from "../insights/analysis";
import { conflicts, incident, suggested, splitCost } from "./logic";
const fmt = (v) => (v == null ? "—" : v.toLocaleString("ko", { maximumFractionDigits: 2 }));
export function Conflicts() {
  const h = useCenter(),
    g = h.forge.graphs.data?.graphs || [],
    flows = h.extra.flows || [];
  const reports = conflicts(g, flows);
  return (
    <>
      <small>
        흐름 {g.length}개 · 감시 규칙 {flows.length}개 · 분기 경로에 따라 실제 실행이 달라질 수 있습니다.
      </small>
      {reports.length ? (
        reports.map((v) => (
          <div className="pu-card" key={v}>
            {v}
          </div>
        ))
      ) : (
        <small>중복 동작, 끊어진 단계, 제한 없는 순환 경로를 발견하지 못했습니다.</small>
      )}
    </>
  );
}
export function Trace() {
  const h = useCenter(),
    runs = h.forge.graphs.data?.runs || [];
  return runs.length ? (
    runs.map((r) => (
      <details key={r.uid}>
        <summary>
          {r.name} · {stamp(r.at)} ·{" "}
          {r.error ? "오류" : r.done ? "완료" : r.awaiting ? "승인 대기" : "진행 중"}
        </summary>
        <div className="pu-card">
          {r.origin ? (
            <strong>
              {{ manual: "수동 실행", debug: "시험 실행", probe: "감시 조건", app: "앱 변경" }[r.origin.type]}{" "}
              · {h.probes.find((p) => p.id === r.origin.source)?.config.name || r.origin.source}{" "}
              {r.origin.type === "app" && r.origin.change} · 입력값 {r.origin.input}
            </strong>
          ) : (
            <small>실행 근거 기록 이전 내역</small>
          )}
          {r.trace.map((t, i) => (
            <div key={i}>
              <small>
                {i + 1} · {t.kind} · {stamp(t.at)}
              </small>
              {t.condition ? (
                <span>
                  {h.probes.find((p) => p.id === t.condition.key)?.config.name || t.condition.key} ·{" "}
                  {t.condition.value} {{ gt: ">", lt: "<", eq: "=" }[t.condition.op]} {t.condition.threshold}{" "}
                  → {t.condition.passed ? "참" : "거짓"}
                </span>
              ) : (
                t.text
              )}
            </div>
          ))}
          {r.error && <small>{r.error}</small>}
        </div>
      </details>
    ))
  ) : (
    <small>저장한 자동화를 실행하면 조건과 당시 측정값이 표시됩니다.</small>
  );
}
export function Correlate() {
  const { h, list } = useSeries(),
    [key, pick] = useState(""),
    [hours, range] = useState(12),
    [time, set] = useState(() => localStamp(Date.now() - 3600000)),
    [event, choose] = useState("");
  const alarms = h.events.filter((e) => ["incident", "alarm", "warning"].includes(e.kind));
  const source = list.find((v) => v.id === key) || list.find((v) => v.rows.length) || list[0];
  if (!source) return <small>서버나 감시 대상의 시계열을 먼저 연결하세요.</small>;
  const data = incident(source.rows, event ? +event : Date.parse(time) / 1000, hours * 3600);
  return (
    <>
      <Pick label="관측 대상" value={source.id} items={list} set={pick} />
      <Pick
        label={tr("장애 시점")}
        empty="직접 지정"
        value={event}
        items={alarms.map((e) => ({ id: e.at, name: stamp(e.at) + " · " + e.message }))}
        set={choose}
      />
      <div className="or-pair">
        {!event && (
          <label>
            {tr("기준 시각")}
            <DateField type="datetime-local" value={time} onChange={(e) => set(e.target.value)} />
          </label>
        )}
        <Pick
          label="전후 구간"
          items={[1, 6, 12, 24, 72, 168].map((id) => ({ id, name: "각 " + id + "시간" }))}
          value={hours}
          set={(v) => range(+v)}
        />
      </div>
      <small>
        전후 평균과 장애 시점 전(0)·후(1)에 대한 상관계수 r입니다. 절댓값이 클수록 변화가 뚜렷하며 원인을
        확정하지 않습니다. 각 구간에 2개 이상의 관측값이 필요합니다.
      </small>
      {!data.length && <small>해당 구간에 저장된 관측값이 없습니다.</small>}
      {data.map((v) => (
        <div className="pu-row" key={v.name}>
          <span>
            {v.name}
            <small>
              {fmt(v.before)} → {fmt(v.after)} · 표본 {v.count}{tr("개")}
            </small>
          </span>
          <strong>r {fmt(v.r)}</strong>
        </div>
      ))}
    </>
  );
}
export function Allocate() {
  const { h, list, servers, meters } = useSeries(),
    d = h.desk,
    u = d.prefs.utility;
  const [pool, weights] = useState(u.pool),
    [budget, price] = useState(u.budget),
    [meter, set] = useState("");
  const choices = list.filter((s) => d.prefs.meters[s.id]),
    source = choices.find((v) => v.id === meter),
    m = d.prefs.meters[meter];
  const reading =
    source &&
    measureEnergy(
      pairs(meters[meter] || source.rows, m.field).filter(([t]) => Date.now() / 1000 - t < 30 * 86400),
      m.unit,
      meters[meter] ? 1200 : 7200,
    );
  const value = reading ? reading.total * m.rate + m.base : budget,
    shares = splitCost(servers, pool, value),
    auto = suggested(servers);
  if (!servers.length) return <small>배분할 서비스를 먼저 연결하세요.</small>;
  return (
    <>
      <Pick label="비용 출처" value={meter} empty="직접 입력" items={choices} set={set} />
      {reading ? (
        <small>
          30일 측정 {fmt(reading.total)} kWh · 누락 {reading.gaps}구간 · 기본요금 포함 {fmt(value)}{tr("원")}
        </small>
      ) : (
        <label>
          배분할 전기요금 (원)
          <input type="number" min={0} value={budget} onChange={(e) => price(+e.target.value)} />
        </label>
      )}
      <div className="dk-row">
        <button disabled={!Object.values(auto).some(Boolean)} onClick={() => weights(auto)}>
          CPU·메모리 평균으로 추정
        </button>
        <button onClick={() => weights({})}>균등 배분</button>
      </div>
      <small>
        최근 30일 CPU와 메모리 지표별 점유율에 같은 비중을 둔 추정치입니다. 측정 누락과 중복 대상을 확인하고
        제외할 서비스에는 0을 입력하세요.
      </small>
      {servers.map((s) => {
        const part = shares.find((v) => v.id === s.id);
        return (
          <div key={s.id} className="pu-row">
            <label>
              {s.name}
              <input
                type="number"
                min={0}
                max={10000}
                step="any"
                value={pool[s.id] ?? 1}
                onChange={(e) => weights({ ...pool, [s.id]: +e.target.value })}
              />
            </label>
            <span>
              {fmt(part?.percent)}% · {fmt(part?.amount)}{tr("원")}
            </span>
          </div>
        );
      })}
      <button
        disabled={
          d.saving || !shares.length || budget < 0 || Object.values(pool).some((v) => v < 0 || v > 10000)
        }
        onClick={() => d.configure({ pool, budget })}
      >
        배분 기준 저장
      </button>
    </>
  );
}
