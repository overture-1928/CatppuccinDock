import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useRuntime } from "../../dock/navigation/runtime";
import { apps } from "../../apps/catalog";
import { write } from "../../dock/center/useHub";
import { QueryState } from "../../dock/center/Bridge";
import { useHistory, endpoints } from "../services/readings";
import { Book, Records, Choice, choices, num, opt } from "../../apps/collections/Records";
import { FreeCard } from "../../widgets/designer/FreeCard";
import { CheckList } from "../../integrations/builder/Core";
import { useTasks } from "../../integrations/builder/Tasks";
import { references } from "../../integrations/builder/rules";

function Repair({ h }) {
  const [kind, pick] = useState("service"),
    [old, from] = useState(""),
    [target, to] = useState(""),
    [plan, review] = useState(null),
    [missing, filter] = useState(false),
    [term, search] = useState("");
  const q = useQuery({ queryKey: ["refindex", h.owner], queryFn: () => write("wave/references", {}) });
  const rows = q.data?.rows || [],
    widgets = h.board.dashboard.data?.widgets || [],
    services = endpoints(h);
  const list = kind === "service" ? services : widgets;
  const source = list.find((v) => v.id === old);
  const orphan = (r) =>
    r.missing ||
    (r.kind === "app" &&
      !apps.some((v) => v.id === r.target) &&
      !h.forge?.desk?.apps?.some((v) => v.id === r.target));
  const name = (r) => [...services, ...widgets, ...apps, ...h.links].find((v) => v.id === r.target);
  const input = { kind, old, new: target };
  async function submit(digest = "") {
    await h.perform(async () => {
      const result = await write("wave/references", { ...input, digest });
      if (digest) location.reload();
      else review({ ...result, id: JSON.stringify(input) });
    }, "");
  }
  return (
    <div className="wa-stack">
      <QueryState query={q} />
      <div className="wf-row">
        <button onClick={() => q.refetch()}>다시 검사</button>
        <label>
          <input type="checkbox" checked={missing} onChange={() => filter(!missing)} />
          확인 필요 · {rows.filter(orphan).length}
        </label>
        <input placeholder="연결이나 경로 찾기" value={term} onChange={(e) => search(e.target.value)} />
      </div>
      <div className="wa-list" style={{ maxHeight: 254, overflow: "auto" }}>
        {rows
          .filter(
            (v) =>
              (!missing || orphan(v)) &&
              (v.path + " " + (name(v)?.name || name(v)?.title || v.target))
                .toLowerCase()
                .includes(term.toLowerCase()),
          )
          .map((r, i) => (
            <article key={i}>
              <small>
                {orphan(r) ? "확인 필요 · " : ""}
                {r.path}
              </small>
              {["widget", "service"].includes(r.kind) ? (
                <button
                  onClick={() => {
                    pick(r.kind);
                    from(r.target);
                    to("");
                  }}
                >
                  {name(r)?.name || name(r)?.title || r.target} 교체
                </button>
              ) : (
                <span>{name(r)?.name || r.target}</span>
              )}
            </article>
          ))}
      </div>
      <Choice
        name="작업"
        value={kind}
        list={[
          ["service", "서비스 일괄 교체"],
          ["widget", "위젯 참조 복구"],
          ["clean", "끊어진 목록 항목 정리"],
        ]}
        onChange={(v) => {
          pick(v);
          from("");
          to("");
        }}
        empty=""
      />
      {kind !== "clean" && (
        <>
          <Choice
            name="이전 대상"
            value={old}
            list={[...new Set(rows.filter((r) => r.kind === kind).map((r) => r.target))].map((id) => [
              id,
              list.find((v) => v.id === id)?.name || list.find((v) => v.id === id)?.title || id,
            ])}
            onChange={(v) => {
              from(v);
              to("");
            }}
          />
          <Choice
            name="새 대상"
            value={target}
            list={list
              .filter(
                (v) =>
                  v.id !== old &&
                  (!source || (v.provider === source.provider && v.widget_type === source.widget_type)),
              )
              .map((v) => [v.id, v.name || v.title || v.widget_type])}
            onChange={to}
          />
        </>
      )}
      <small>
        기존 승인 작업은 유지합니다. 교체한 서버의 자동 시작과 AI 실행 권한은 다시 설정해야 합니다. 정리는
        끊어진 선택 목록과 카드 위치만 제거합니다.
      </small>
      <button disabled={kind !== "clean" && (!target || !old)} onClick={() => submit()}>
        변경 경로 비교
      </button>
      {plan?.id === JSON.stringify(input) && (
        <>
          <strong>{plan.changes.length}개 변경</strong>
          {plan.changes.map((v, i) => (
            <small key={i}>{v}</small>
          ))}
          <button disabled={!plan.changes.length} onClick={() => submit(plan.digest)}>
            검토한 변경 적용
          </button>
        </>
      )}
      <details>
        <summary>JSONB 설정 버전</summary>
        {Object.entries(q.data?.versions || {}).map(([k, v]) => (
          <p key={k}>
            {k} · v{v}
          </p>
        ))}
      </details>
    </div>
  );
}
function Performance({ h }) {
  const r = useRuntime(h.owner);
  const q = useQuery({ queryKey: ["perf", h.owner], queryFn: () => api("hub/wave/performance") });
  return (
    <div className="wa-list">
      <strong>이 기기의 느린 화면 전환과 렌더링</strong>
      {[...r.events]
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 12)
        .map((v, i) => (
          <small key={i}>
            {v.kind} · {v.ms} ms
          </small>
        ))}
      <strong>서버 응답 시간 · 관리자 전용</strong>
      <small>현재 프로세스에서 경로당 최근 128회, 95백분위 기준</small>
      <QueryState query={q} />
      <button onClick={() => q.refetch()}>다시 측정</button>
      {q.data?.map((v) => (
        <article key={v.path}>
          <small>
            {v.path} · {v.count}회
          </small>
          <b>{v.p95} ms</b>
          <small>
            평균 {v.mean} · 최대 {v.peak} ms
          </small>
        </article>
      ))}
    </div>
  );
}
function Replay({ h }) {
  const q = useHistory(),
    [ids, select] = useState([]),
    [cards, pick] = useState([]),
    [at, seek] = useState(0),
    [play, start] = useState(false);
  const all = q.data?.series || {};
  const servers = endpoints(h).filter((s) => all[s.id]?.length);
  const targets = servers.filter((s) => ids.includes(s.id));
  const times = [...new Set(targets.flatMap((s) => all[s.id].map((r) => r[0])))].sort((a, b) => a - b);
  const index = Math.min(at, times.length - 1);
  const stamp = times[index];
  useEffect(() => {
    if (!play || !times.length) return;
    const t = setInterval(() => seek((i) => (i + 1) % times.length), 950);
    return () => clearInterval(t);
  }, [play, times.length]);
  const values = Object.fromEntries(targets.map((s) => [s.id, all[s.id].filter(([t]) => t <= stamp).at(-1)]));
  return (
    <div className="wa-stack">
      <QueryState query={q} />
      <CheckList
        name="함께 재생할 서버"
        list={choices(servers)}
        value={ids}
        change={(v) => {
          select(v);
          seek(0);
        }}
      />
      <CheckList
        name="함께 표시할 위젯"
        list={choices(h.widgets.filter((w) => references(w).some((k) => ids.includes(k))))}
        value={cards}
        change={pick}
      />
      {!!times.length && (
        <>
          <strong>{new Date(stamp * 1000).toLocaleString()}</strong>
          <input
            aria-label="공통 재생 시점"
            type="range"
            min={0}
            max={times.length - 1}
            value={index}
            onChange={(e) => seek(+e.target.value)}
          />
          <button onClick={() => start(!play)}>{play ? "일시정지" : "동시 재생"}</button>
          {targets.map((s) => (
            <article key={s.id}>
              <b>{s.name}</b> ·{" "}
              {values[s.id] ? new Date(values[s.id][0] * 1000).toLocaleString() : "기록 없음"}
              <div className="un-metrics">
                {Object.entries(values[s.id]?.[1] || {}).map(([k, v]) => (
                  <span key={k}>
                    {k}
                    <b>{v}</b>
                  </span>
                ))}
              </div>
            </article>
          ))}
          {h.widgets
            .filter((w) => cards.includes(w.id))
            .map((w) => {
              const rows = w.config.blocks || [],
                data = Object.fromEntries(rows.map((v, i) => [i, { value: values[v.server]?.[1][v.field] }]));
              return (
                <article key={w.id}>
                  <strong>{w.name}</strong>
                  {w.config.free ? (
                    <FreeCard
                      mini
                      design={{ ...w.config.free, repeat: null }}
                      card={w.config}
                      values={data}
                    />
                  ) : rows.length ? (
                    rows.map((v, i) => (
                      <small key={i}>
                        {v.label} · {data[i].value ?? "—"}
                      </small>
                    ))
                  ) : (
                    <small>
                      {references(w)
                        .map((id) =>
                          Object.entries(values[id]?.[1] || {})
                            .map(([k, v]) => k + " " + v)
                            .join(" · "),
                        )
                        .join(" / ")}
                    </small>
                  )}
                </article>
              );
            })}
        </>
      )}
    </div>
  );
}
function Energy({ h, book }) {
  const list = endpoints(h);
  function cost(v) {
    const metrics = list.find((s) => s.id === v.server)?.metrics || {};
    const watts = metrics[v.field] ?? v.watts,
      kwh = (watts * v.hours * 30) / 1000;
    return {
      watts,
      kwh,
      bill: kwh * v.price,
      save: (Math.min(v.hours, v.save_hours) * watts * 30 * v.price) / 1000,
      idle: v.idle && metrics[v.idle] != null && metrics[v.idle] <= v.threshold,
    };
  }
  return (
    <>
      <strong>
        30일 예상 요금 ·{" "}
        {Math.round(book.data.devices.reduce((sum, v) => sum + cost(v).bill, 0)).toLocaleString()}원
      </strong>
      <small>현재 측정값 또는 입력 전력을 사용한 단순 추정입니다. 전원 제어는 실행하지 않습니다.</small>
      <Records
        book={book}
        group="devices"
        title="장비"
        fields={{
          server: opt("측정 서버", choices(list)),
          watts: num("기본 W", 30),
          hours: num("하루 사용 시간", 24),
          price: num("원/kWh", 150),
          threshold: num("유휴 기준 이하", 10),
          save_hours: num("하루 절전 시간", 0),
        }}
        editExtra={(v, set) =>
          ["field", "idle"].map((k, i) => (
            <Choice
              key={k}
              name={i ? "유휴 판정 지표" : "전력 지표 · W"}
              value={v[k] || ""}
              list={Object.keys(list.find((s) => s.id === v.server)?.metrics || {}).map((k) => [k, k])}
              onChange={(s) => set(k, s)}
            />
          ))
        }
      >
        {(v) => {
          const c = cost(v);
          return (
            <small>
              {c.watts}W · {c.kwh.toFixed(1)} kWh · {Math.round(c.bill)}원 · {c.idle ? "유휴 · " : ""}최대{" "}
              {Math.round(c.save)}원 절약
            </small>
          );
        }}
      </Records>
    </>
  );
}
function Budget({ book, h }) {
  const { items } = useTasks(h, true);
  const [values, set] = useState(book.data);
  const data = h.forge.graphs.data,
    graphs = data?.graphs || [];
  const warnings = [];
  for (const [i, g] of graphs.entries()) {
    const nodes = new Map(g.nodes.map((n) => [n.id, n])),
      visited = new Set();
    function cycle(k, path) {
      if (!k || !nodes.has(k)) return false;
      if (path.has(k)) return true;
      if (visited.has(k)) return false;
      visited.add(k);
      const n = nodes.get(k),
        next = new Set([...path, k]);
      return cycle(n.next, next) || cycle(n.no, next);
    }
    if (cycle(g.nodes[0]?.id, new Set())) warnings.push(g.name + " · 순환 경로");
    if (!g.cooldown && !g.dedupe && (g.trigger || g.app)) warnings.push(g.name + " · 반복 실행 제한 없음");
    if (g.trigger || g.app)
      for (const b of graphs.slice(i + 1))
        if (
          b.trigger === g.trigger &&
          b.app === g.app &&
          b.change === g.change &&
          b.nodes.some((n) => g.nodes.some((x) => x.kind === n.kind && n.text && x.text === n.text))
        )
          warnings.push(g.name + " / " + b.name + " · 동일 조건과 동작");
  }
  const jobs = items.filter((v) => ["armed", "ready", "pending", "running"].includes(v.state));
  for (const [i, j] of jobs.entries())
    for (const k of jobs.slice(i + 1))
      if (j.server === k.server && j.steps.some((a) => k.steps.some((b) => b.id === a.id)))
        warnings.push(j.name + " / " + k.name + (j.action === k.action ? " · 중복 작업" : " · 동작 충돌"));
  return (
    <div className="wa-stack">
      <strong>충돌 가능성 · {warnings.length}</strong>
      {warnings.map((w, i) => (
        <small key={i}>{w}</small>
      ))}
      <small>
        자동화 한 번당 외부 호출과 AI 요청, 누적 처리 시간의 한도입니다. 대기 시간을 제외하고 각 단계 전에
        확인합니다.
      </small>
      {Object.entries({ calls: "외부 호출 수", ai: "AI 요청 수", seconds: "실행 시간 · 초" }).map(
        ([k, label]) => (
          <label key={k}>
            {label}
            <input
              type="number"
              min={k === "seconds" ? 1 : 0}
              value={values[k]}
              onChange={(e) => set({ ...values, [k]: Number(e.target.value) })}
            />
          </label>
        ),
      )}
      <button
        onClick={() =>
          book.save({ calls: values.calls, ai: values.ai, seconds: values.seconds }, "예산을 저장했습니다.")
        }
      >
        실행 예산 저장
      </button>
      {data?.runs
        ?.filter((v) => v.cost)
        .slice(0, 10)
        .map((v) => (
          <small key={v.uid}>
            {v.name} · 외부 {v.cost.calls} · AI {v.cost.ai} · {v.cost.seconds.toFixed(2)}초 {v.error}
          </small>
        ))}
    </div>
  );
}
export default function Control({ h, title }) {
  if (title.includes("교체")) return <Repair h={h} />;
  if (title.includes("성능")) return <Performance h={h} />;
  if (title.includes("재생")) return <Replay h={h} />;
  return (
    <Book h={h} name="limits-ledger">
      {(book) => (title.includes("전력") ? <Energy h={h} book={book} /> : <Budget h={h} book={book} />)}
    </Book>
  );
}
