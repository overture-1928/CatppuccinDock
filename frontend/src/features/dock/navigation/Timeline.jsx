import { useState } from "react";
import { useHistory } from "../../operations/services/readings";
import { useOps } from "../center/Desk";
import { useRemote, QueryState } from "../center/Bridge";
import { sources } from "../panels/Operations";
import { Pick } from "../panels/Shared";
import { useCenter } from "../center/useHub";
import { stamp } from "../panels/logic";
import { Trend, fmt } from "../../bookmarks/tools/History";
import { logEvents, metricMap } from "../../operations/monitoring/operations";
import { Notes, useMarks } from "../../widgets/templates/Chart";

function Coverage({ source, field, samples }) {
  const [slot, select] = useState(23);
  const cells = metricMap(source.rows, field, samples, Date.now() / 1000);
  const valid = cells.filter((c) => c.ok),
    count = valid.reduce((sum, c) => sum + c.count, 0);
  const mean = count ? valid.reduce((sum, c) => sum + c.count * c.value, 0) / count : null;
  return (
    <details className="hz-box">
      <summary>
        시간별 표본 · {field} · {valid.length}/24시간
      </summary>
      <div className="hz-map">
        {cells.map(({ ok, t, count }, i) => (
          <button
            key={t}
            aria-label={stamp(t) + " 표본 " + count + "개"}
            aria-pressed={slot === i}
            onClick={() => select(i)}
            style={{ background: ok ? "var(--green)" : "var(--border)" }}
          />
        ))}
      </div>
      <output>
        {stamp(cells[slot].t)} ·{" "}
        {cells[slot].ok ? fmt(cells[slot].value) + " · " + cells[slot].count + "회" : "수집 기록 없음"}
      </output>
      <small>
        완료된 시간 중 유효한 표본 {count}개 평균 {fmt(mean)} · 회색 구간은 미관측이며 장애 판정에서
        제외됩니다.
      </small>
    </details>
  );
}
function Events({ source, data }) {
  const h = useCenter(),
    d = h.desk,
    server = source.server || source.id;
  const [field, choose] = useState(""),
    [filters, filter] = useState([]),
    [loki, pick] = useState(""),
    [kind, view] = useState(""),
    [term, find] = useState("");
  const fields = Array.from(
    new Set(
      source.rows.flatMap(([, values]) => Object.keys(values).filter((k) => Number.isFinite(values[k]))),
    ),
  );
  const key = fields.includes(field) ? field : fields[0];
  const points = source.rows.filter(([, v]) => Number.isFinite(v[key])).map(([t, v]) => [t, v[key]]);
  const last = points.at(-1)?.[0] || 0,
    first = points[0]?.[0] || 0;
  const notes = useMarks(server, true),
    selected = filters.at(-1);
  const range = selected?.length === 2 ? selected : null;
  const at = range ? Math.round((range[0] + range[1]) / 2) : selected?.[0] || last;
  const log = useRemote(at ? loki : "", "window", {
    at: Math.floor(at),
    minutes: Math.min(1440, range ? Math.max(1, Math.ceil((range[1] - range[0]) / 120)) : 15),
  });
  function select(next) {
    filter([...filters.slice(-19), next]);
    if (next.length === 1) d.seek(next[0]);
  }
  const options = h.services.filter((s) => s.provider === "loki");
  const marks = notes.marks;
  const changes = data.comparisons?.[server];
  const events = [
    ...marks.map((m) => ({ ...m, message: m.label })),
    ...(changes ? [{ at: changes.at, kind: "설정", message: source.name + " 연결 변경" }] : []),
    ...d.events.map((e) => ({
      ...e,
      kind: { alarm: "장애", recovery: "복구", activity: "활동" }[e.kind] || "알림",
    })),
    ...logEvents(log.data?.details || [], at),
    ...h.monitors.flatMap((m) =>
      (data.monitor_info?.[m.id]?.history || []).map((r) => ({
        at: r.at,
        kind: "요청",
        message: m.name + " · " + r.state + " · " + fmt(r.ms) + " ms",
      })),
    ),
    ...(h.forge.graphs.data?.runs || []).flatMap((run) =>
      run.trace.map((step) => ({
        at: step.at,
        kind: "자동화",
        message: run.name + " · " + step.kind + " " + (step.text || ""),
      })),
    ),
  ].sort((a, b) => b.at - a.at);
  const filtered = events.filter(
    (e) =>
      (!range || ((e.end || e.at) >= range[0] && e.at <= range[1])) &&
      (!kind || e.kind === kind) &&
      e.message.toLowerCase().includes(term.toLowerCase()),
  );
  const anchor = points.reduce((a, p) => (!a || Math.abs(p[0] - at) < Math.abs(a[0] - at) ? p : a), null);
  const distinct = Array.from(new Set(events.map((e) => e.kind)));
  return (
    <div className="dk-body">
      <Pick label="비교 지표" value={key || ""} set={choose} items={fields.map((id) => ({ id, name: id }))} />
      {data.samples?.[source.id] && (
        <Coverage source={source} samples={data.samples[source.id]} field={key} />
      )}
      <small>
        지점을 누르면 독을 되감습니다. 좌우로 드래그하면 아래 이벤트·로그·상태 검사 요청이 같은 기간으로
        좁혀집니다.
      </small>
      <Trend
        points={points}
        at={at}
        range={range}
        select={select}
        marks={events
          .filter((e) => ["장애", "설정", "배포", "복구", "로그", "재시작"].includes(e.kind))
          .slice(0, 300)
          .map((e) => ({ ...e, label: e.message }))}
      />
      {anchor && (
        <output>
          {range ? range.map(stamp).join(" ~ ") : stamp(at)} · 근접 표본 {fmt(anchor[1])} ({stamp(anchor[0])})
        </output>
      )}
      {first < last && (
        <input
          aria-label="되감을 시점"
          type="range"
          min={first}
          max={last}
          value={at}
          onChange={(e) => select([+e.target.value])}
        />
      )}
      <div className="hz-line">
        <button
          disabled={!selected}
          onClick={() => {
            const prev = filters.at(-2);
            filter(filters.slice(0, -1));
            d.seek(prev?.length === 1 ? prev[0] : 0);
          }}
        >
          이전 필터
        </button>
        <button
          onClick={() => {
            filter([]);
            d.seek(0);
            find("");
            view("");
          }}
        >
          실시간 복귀
        </button>
        <button
          disabled={!at}
          onClick={() => {
            d.seek(at);
            h.setPanel("");
          }}
        >
          독에서 확인
        </button>
      </div>
      <Notes notes={notes} server={server} at={at} range={range} />
      {!!options.length && (
        <Pick label="로그 원본" items={options} value={loki} set={pick} empty="Loki 연결 선택" />
      )}
      {loki && (
        <>
          <QueryState query={log} />
          <small>선택 지점 전후 15분 또는 선택 구간 중심 전후 최대 하루 · 최근 로그 20건</small>
        </>
      )}
      <div className="hz-line">
        <Pick
          label="종류"
          value={kind}
          items={distinct.map((id) => ({ id, name: id }))}
          set={view}
          empty="전체"
        />
        <input
          type="search"
          aria-label="관련 기록 검색"
          placeholder="서비스·오류 문구"
          value={term}
          onChange={(e) => find(e.target.value)}
        />
      </div>
      <small>계정의 동시간대 기록 {filtered.length}건 · 시각을 누르면 해당 시점으로 이동합니다.</small>
      <div style={{ maxHeight: "20rem", overflow: "auto" }}>
        {filtered.slice(0, 500).map((e, i) => (
          <div key={i} className="hz-line">
            <button onClick={() => select([Math.floor(e.at)])}>{stamp(e.at)}</button>
            <strong>{e.kind}</strong>
            <span>{e.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
export function Timeline() {
  const h = useCenter(),
    q = useHistory(),
    ops = useOps(),
    [id, select] = useState("");
  const options = sources(h, q.data, ops.data).filter((s) => s.rows.length);
  const active = options.find((s) => s.id === id) || options[0];
  return (
    <div className="dk-body">
      <QueryState query={q} />
      {active ? (
        <>
          <Pick label="시간축 원본" items={options} value={active.id} set={select} />
          <Events key={active.id} source={active} data={q.data || {}} />
        </>
      ) : (
        <small>먼저 서버나 위젯의 수치 표본을 수집하세요.</small>
      )}
    </div>
  );
}
