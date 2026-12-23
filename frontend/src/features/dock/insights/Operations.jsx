import {DateField} from "../../../shared/ui/DateField";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter, write } from "../center/useHub";
import { useHistory, endpoints } from "../../operations/services/readings";
import { useOps } from "../center/Desk";
import { sources } from "../panels/Operations";
import { fmt, Trend } from "../../bookmarks/tools/History";
import { stamp, localStamp } from "../panels/logic";
import { Pick } from "../panels/Shared";
import { impact, fields, pairs, measureEnergy, changes } from "./analysis";

export function useSeries() {
  const h = useCenter(),
    history = useHistory(),
    ops = useOps();
  const list = sources(h, history.data, ops.data);
  const servers = endpoints(h).map((s) => ({ ...s, rows: history.data?.series?.[s.id] || [] }));
  return {
    h,
    list,
    servers,
    comparisons: history.data?.comparisons || {},
    meters: history.data?.meters || {},
  };
}
export function Compare() {
  const { h, list, comparisons } = useSeries(),
    [target, set] = useState(h.bundleCompare?.target||""),
    [hours, span] = useState(h.bundleCompare?.hours||6),
    [selected, pick] = useState(h.bundleCompare?"":null),
    [when, move] = useState(() => h.bundleCompare?.when||localStamp(Date.now() - 21600000));
  const source =
    list.find((v) => v.id === target) ||
    list.find((v) => comparisons[v.id]) ||
    list.find((v) => v.rows.length) ||
    list[0];
  if (!source) return <small>서비스나 감시 항목을 먼저 추가하세요.</small>;
  const server = source.server || source.id;
  const marks = Object.values(h.desk.prefs.marks)
    .filter((m) => m.server === server)
    .map((v) => ({ at: v.at, label: v.kind + " · " + v.label }));
  const name = list.find((s) => s.id === server)?.name || source.name;
  const events = h.desk.events
    .filter((e) => e.message.includes(name) && ["activity", "alarm", "recovery"].includes(e.kind))
    .map((e) => ({ at: e.at, label: e.message }));
  const choices = [...marks, ...events]
    .sort((a, b) => b.at - a.at)
    .map((v, i) => ({ id: v.at + "-" + i, name: stamp(v.at) + " · " + v.label, at: v.at }));
  const change = comparisons[source.id];
  if (change)
    choices.unshift({ id: "revision", name: stamp(change.at) + " · 연결 설정 저장", at: change.at });
  const key =
    selected == null ? choices[0]?.id || "" : choices.some((v) => v.id === selected) ? selected : "";
  const at = choices.find((c) => c.id === key)?.at || Date.parse(when) / 1000;
  const result = changes(source.rows, at, hours, key === "revision" ? change.before : undefined);
  return (
    <div className="dk-body">
      <Pick
        label="성능 분석 대상"
        items={list}
        value={source.id}
        set={(v) => {
          set(v);
          pick(null);
        }}
      />
      <Pick
        label="변경 기록"
        value={key}
        items={choices}
        set={(v) => {
          set(source.id);
          pick(v);
        }}
        empty="시각 직접 선택"
      />
      {key === "revision" && (
        <small>
          마지막 설정 저장 전후의 시간당 평균을 비교합니다. 저장 전후 표본이 같은 시간대에 있어도 구분합니다.
        </small>
      )}
      {!key && (
        <label>
          변경 시각
          <DateField type="datetime-local" value={when} onChange={(e) => move(e.target.value)} />
        </label>
      )}
      <button disabled={!Number.isFinite(at)} onClick={()=>{h.setBundleCompare({target:source.id,hours,when:localStamp(at*1000)});h.forge.setJump({panel:"세션",section:"프로젝트 작업 묶음"});h.setPanel("세션")}}>작업 묶음에 이 구간 사용</button>
      <div className="dk-row">
        {[1, 6, 12, 24, 72].map((n) => (
          <button key={n} aria-pressed={hours === n} onClick={() => span(n)}>
            ±{n}{tr("시간")}
          </button>
        ))}
      </div>
      <small>
        변경 시점을 기준으로 각 구간 평균을 비교합니다. 한쪽에 기록이 없으면 차이를 계산하지 않습니다.
      </small>
      <div className="or-table">
        <table>
          <thead>
            <tr>
              <th>{tr("지표")}</th>
              <th>{tr("이전")}</th>
              <th>이후</th>
              <th>{tr("차이")}</th>
              <th>변화율</th>
            </tr>
          </thead>
          <tbody>
            {result.map((r) => (
              <tr key={r.name}>
                <td>{r.name}</td>
                <td>{fmt(r.before)}</td>
                <td>{fmt(r.after)}</td>
                <td>{fmt(r.delta)}</td>
                <td>{r.percent == null ? "—" : fmt(r.percent) + "%"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!result.length && <small>변경 전후의 수치 기록을 기다리고 있습니다.</small>}
    </div>
  );
}
export function Usage() {
  const { h, servers } = useSeries(),
    [idle, set] = useState(false);
  const rows = impact(h, servers).filter((s) => !idle || (s.links.length && !s.count));
  return (
    <div className="dk-body">
      <small>
        최근 7일간 연결된 북마크를 연 횟수와 서비스별 평균 자원 수치입니다. 독 밖에서의 접속은 집계하지
        않습니다.
      </small>
      <label className="checkbox-label">
        <input type="checkbox" checked={idle} onChange={(e) => set(e.target.checked)} />
        연결한 북마크를 열지 않은 서비스만 표시
      </label>
      {rows.map((s) => (
        <article className="or-item" key={s.id}>
          <b>
            {s.name} · {s.links.length ? s.count + "회" : "연결된 북마크 없음"}
          </b>
          <small>{s.usage.map(([k, v]) => k + " " + fmt(v)).join(" · ") || "자원 수치 수집 전"}</small>
          {s.links.length > 0 && <small>{s.links.map((l) => l.title).join(" · ")}</small>}
        </article>
      ))}
      {!rows.length && <small>해당 서비스가 없습니다.</small>}
    </div>
  );
}

export function Meter() {
  const { h, list, meters } = useSeries(),
    [id, set] = useState("");
  const source =
    list.find((v) => v.id === id) || list.find((v) => h.desk.prefs.meters[v.id] || meters[v.id]) || list[0];
  if (!source) return <small>서비스 연동에서 Home Assistant 전력 센서 또는 Shelly를 연결하세요.</small>;
  return (
    <>
      <Pick label="전력 측정 대상" value={source.id} items={list} set={set} />
      <MeterForm
        key={source.id + h.desk.prefs.revision}
        source={source}
        data={meters[source.id] || source.rows}
        high={!!meters[source.id]}
      />
    </>
  );
}
function MeterForm({ source, data, high }) {
  const h = useCenter(),
    d = h.desk,
    values = fields(data),
    existing = d.prefs.meters[source.id];
  const [field, choose] = useState(existing?.field || ""),
    [unit, select] = useState(existing?.unit || "kWh"),
    [rate, price] = useState(existing?.rate ?? 0),
    [base, fixed] = useState(existing?.base ?? 0),
    [days, span] = useState(30);
  const name =
    field ||
    values.find((k) => /energy|전력량/i.test(k)) ||
    (values.includes("value") && "value") ||
    values[0];
  const reading = measureEnergy(
    pairs(data, name).filter(([t]) => t >= Date.now() / 1000 - days * 86400),
    unit,
    high ? 1200 : 7200,
  );
  return (
    <div className="dk-body">
      <div className="or-pair">
        <Pick
          label="계량 지표"
          value={name || ""}
          items={values.map((id) => ({ id, name: id }))}
          set={choose}
        />
        <Pick
          label={tr("단위")}
          items={["kWh", "Wh", "W", "kW"].map((id) => ({
            id,
            name: id + (id.endsWith("h") ? " · 누적" : " · 순간 전력"),
          }))}
          value={unit}
          set={select}
        />
      </div>
      <div className="or-pair">
        <label>
          원 / kWh
          <input type="number" min="0" value={rate} onChange={(e) => price(+e.target.value)} />
        </label>
        <label>
          기간 기본료 (원)
          <input type="number" min="0" value={base} onChange={(e) => fixed(+e.target.value)} />
        </label>
      </div>
      <div className="dk-row">
        {[1, 7, 14, 30].map((v) => (
          <button key={v} aria-pressed={v === days} onClick={() => span(v)}>
            {v}{tr("일")}
          </button>
        ))}
      </div>
      {reading.seconds ? (
        <>
          <strong>
            {fmt(reading.total)} kWh · {fmt(reading.total * rate + base)}{tr("원")}
          </strong>
          <small>
            관측 {fmt(reading.seconds / 3600)}시간 · 초기화 {reading.resets}회 · 누락 구간 {reading.gaps}개
            제외
          </small>
          <Trend points={reading.intervals} />
        </>
      ) : (
        <small>선택한 기간에 연속된 측정값이 두 개 이상 필요합니다.</small>
      )}
      <small>
        {high ? "센서 표본" : "추이 기록"} ·{" "}
        {unit.endsWith("h") ? "누적값 차이" : "두 표본의 평균 전력과 경과 시간"} 기준입니다. 입력한 단가와
        기본료만 반영한 추정액입니다.
      </small>
      <div className="dk-row">
        <button
          disabled={!name || rate < 0 || base < 0}
          onClick={() => d.put("meters", source.id, { field: name, unit, rate, base })}
        >
          계량 설정 저장
        </button>
        {existing && <button onClick={() => d.put("meters", source.id, null)}>설정 삭제</button>}
      </div>
    </div>
  );
}

export function Replay() {
  const { h, list } = useSeries(),
    graphs = h.forge.graphs.data?.graphs || [];
  const [g, select] = useState(""),
    [s, pick] = useState(""),
    [f, choose] = useState(""),
    [hours, span] = useState(168),
    [wait, pause] = useState(0),
    [result, show] = useState(null);
  const graph = graphs.find((v) => v.id === g) || graphs[0],
    source = list.find((v) => v.id === s) || list.find((v) => v.rows.length) || list[0];
  if (!graph || !source) return <small>시각적 자동화 흐름과 관측 대상이 필요합니다.</small>;
  const keys = fields(source.rows),
    field = keys.includes(f) ? f : keys[0];
  const samples = pairs(source.rows, field)
    .filter(([t]) => t >= Date.now() / 1000 - hours * 3600)
    .slice(-2200)
    .map(([t, v]) => [Math.floor(t), v]);
  const key = JSON.stringify([graph.id, source.id, field, hours, wait]);
  const output = result?.key === key ? result.data : null;
  return (
    <div className="dk-body">
      <Pick label="흐름" value={graph.id} items={graphs} set={select} />
      <div className="or-pair">
        <Pick label="과거 입력" value={source.id} items={list} set={pick} />
        <Pick
          label="입력 지표"
          value={field || ""}
          items={keys.map((id) => ({ id, name: id }))}
          set={choose}
        />
      </div>
      <div className="or-pair">
        <Pick
          label="기간"
          value={hours}
          items={[24, 168, 720].map((id) => ({ id, name: id / 24 + "일" }))}
          set={(n) => span(+n)}
        />
        <label>
          재실행 제한 (분)
          <input
            type="number"
            min="0"
            max="10080"
            step="1"
            value={wait}
            onChange={(e) => pause(Number(e.target.value))}
          />
        </label>
      </div>
      <small>표본마다 흐름에 값을 입력합니다. 알림 발송, 할 일 생성과 외부 작업은 실행하지 않습니다.</small>
      <button
        disabled={!samples.length}
        onClick={() =>
          h.perform(
            async () =>
              show({
                key,
                data: await write("orbit/replay", {
                  graph,
                  series: samples,
                  cooldown: Math.floor(wait * 60),
                }),
              }),
            "",
          )
        }
      >
        과거 표본 {samples.length}개로 검증
      </button>
      {output && (
        <>
          <b>
            작동 {output.fired}회 · 제한 {output.ignored}회 · 오류 {output.errors}{tr("회")}
          </b>
          {Object.entries(output.actions).map(([kind, n]) => (
            <small key={kind}>
              {kind} · {n}{tr("회")}
            </small>
          ))}
          {output.examples.map((v, i) => (
            <small key={i}>
              {stamp(v.at)} · {fmt(v.value)} · {v.error || v.actions.join(" → ")}
            </small>
          ))}
        </>
      )}
    </div>
  );
}
