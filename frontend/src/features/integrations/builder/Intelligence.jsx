import { useEffect, useState } from "react";
import { useHistory } from "../../operations/services/readings";
import { write } from "../../dock/center/useHub";
import { QueryState } from "../../dock/center/Bridge";
import { Choice, choices } from "../../apps/collections/Records";
import { FreeCard } from "../../widgets/designer/FreeCard";
import { references } from "./rules";
import { flowProposal } from "../../studio/systems/Flows";
import {AiReview} from "../../operations/control/AiReview";
import { Create } from "./Studio";
export function AIDraft({ h, mode, p, offer }) {
  if (!p) return null;
  if(mode==="revise"||mode==="boardplan")return <AiReview h={h} p={p} mode={mode} offer={offer}/>
  if (mode === "flowplan") {
    if (
      !["gt", "lt", "eq"].includes(p.op) ||
      !Number.isFinite(p.value) ||
      !["alert", "task"].includes(p.action) ||
      typeof p.message !== "string"
    )
      return <small>자동화 조건을 읽지 못했습니다. 기준값과 동작을 명시하세요.</small>;
    const graph = flowProposal({
      name: p.name,
      nodes: [
        { kind: "if", op: p.op, number: p.value, next: 2 },
        { kind: p.action, text: p.message },
      ],
    });
    graph.cooldown = Number.isInteger(p.cooldown) ? Math.min(86400, Math.max(0, p.cooldown)) : 0;
    return (
      <div className="wa-list">
        <strong>{graph.name}</strong>
        <small>
          입력값 {{ gt: ">", lt: "<", eq: "=" }[p.op]} {p.value} → {p.action === "task" ? "할 일" : "알림"} ·{" "}
          {p.message} · 최소 간격 {graph.cooldown}초
        </small>
        <button
          onClick={() => {
            h.forge.suggest({ kind: "flow", value: graph });
            h.setPanel("자동화");
          }}
        >
          자동화 편집기에서 검토
        </button>
      </div>
    );
  }
  if (mode !== "operator") return null;
  const blocks = [...new Set(Array.isArray(p.metrics) ? p.metrics : [])]
    .filter(Number.isInteger)
    .map((i) => offer[i])
    .filter(Boolean)
    .slice(0, 6);
  return (
    <>
      <ol>
        {(Array.isArray(p.steps) ? p.steps : [])
          .filter((v) => typeof v === "string")
          .map((v, i) => (
            <li key={i}>{v}</li>
          ))}
      </ol>
      {!!blocks.length && (
        <>
          <small>{blocks.map((b) => b.label).join(" · ")}</small>
          <Create title="운영 요약" h={h} config={{ blocks }} />
        </>
      )}
    </>
  );
}
export default function Intelligence({ title, h }) {
  const q = useHistory(),
    [selected, choose] = useState("");
  const servers = h.services.filter((s) => q.data?.series?.[s.id]?.length);
  const s = servers.find((v) => v.id === selected) || servers[0];
  return (
    <div className="wa-stack">
      <QueryState query={q} />
      {s ? (
        <>
          <Choice name="기록 서버" value={s.id} onChange={choose} list={choices(servers)} empty="" />
          <Playback key={s.id} h={h} s={s} rows={q.data.series[s.id]} replay={title.includes("재생")} />
        </>
      ) : (
        <small>서버 위젯을 새로고침하면 시간별 측정 기록이 쌓입니다.</small>
      )}
    </div>
  );
}
function Playback({ h, s, rows, replay }) {
  const [index, seek] = useState(rows.length - 1),
    [play, run] = useState(false),
    [metric, pick] = useState(""),
    [target, select] = useState(""),
    [graphId, choose] = useState(""),
    [hours, set] = useState("168"),
    [result, show] = useState();
  const widgets = h.widgets.filter((w) => references(w).includes(s.id));
  const card = widgets.find((w) => w.id === target)?.config;
  const fields = [...new Set(rows.flatMap(([, v]) => Object.keys(v)))],
    field = metric || fields[0];
  const graphs = h.forge.graphs.data?.graphs || [],
    graph = graphs.find((g) => g.id === graphId);
  const at = Math.min(index, rows.length - 1);
  useEffect(() => {
    if (!play) return;
    const t = setInterval(() => seek((i) => (i + 1) % rows.length), 850);
    return () => clearInterval(t);
  }, [play, rows.length]);
  const values = Object.fromEntries(
    (card?.blocks || []).map((b, i) => [i, { value: b.server === s.id ? rows[at][1][b.field] : undefined }]),
  );
  const points = rows.map(([, r]) => r[field]).filter(Number.isFinite);
  const min = Math.min(...points),
    max = Math.max(...points);
  const args = {
    server: s.id,
    hours: +hours,
    field,
    graph: graph || { id: "check", name: "분포", nodes: [{ id: "value", kind: "if" }] },
  };
  const signature = JSON.stringify(args);
  const output = result?.signature === signature && result.data;
  const signals = h.linkup.data?.signals || [];
  const active = signals.find((v) => v.server === s.id && v.field === field);
  const [limit, adjust] = useState(3.5);
  const a = output?.anomaly;
  return (
    <>
      <Choice name="지표" value={field} list={fields.map((v) => [v, v])} onChange={pick} empty="" />
      {replay ? (
        <>
          <Choice
            name="연결 위젯"
            value={target}
            onChange={select}
            list={choices(widgets)}
            empty="서버 전체"
          />
          {card?.free && (
            <FreeCard mini design={{ ...card.free, repeat: null }} card={card} values={values} />
          )}
          <strong>{new Date(rows[at][0] * 1000).toLocaleString()}</strong>
          <div className="un-metrics">
            {Object.entries(rows[at][1])
              .filter(([k]) => !card?.blocks || card.blocks.some((b) => b.field === k) || k === field)
              .map(([k, v]) => (
                <span key={k}>
                  {k}
                  <b>{v.toLocaleString()}</b>
                </span>
              ))}
          </div>
          <svg viewBox="0 0 360 68" width="100%" aria-label="시간별 측정값">
            <polyline
              stroke="var(--teal)"
              strokeWidth="2"
              fill="none"
              points={rows
                .map(([, r], i) =>
                  Number.isFinite(r[field])
                    ? (i * 360) / Math.max(rows.length - 1, 1) +
                      "," +
                      (62 - (56 * (r[field] - min)) / (max - min || 1))
                    : "",
                )
                .join(" ")}
            />
            <path stroke="var(--mauve)" d={"M" + (at * 360) / Math.max(rows.length - 1, 1) + " 0v68"} />
          </svg>
          <input
            type="range"
            aria-label="기록 시각"
            min={0}
            max={rows.length - 1}
            value={at}
            onChange={(e) => seek(+e.target.value)}
          />
          <button disabled={rows.length < 2} onClick={() => run(!play)}>
            {play ? "일시정지" : "기록 재생"}
          </button>
        </>
      ) : (
        <>
          <label>
            자동 감지 편차
            <input
              value={active?.threshold ?? limit}
              disabled={!!active}
              type="number"
              min="2"
              max="20"
              step="0.5"
              onChange={(e) => adjust(+e.target.value)}
            />
          </label>
          <button
            disabled={!h.linkup.data || !field || (!active && (limit < 2 || limit > 20))}
            onClick={() =>
              h.linkup.save({
                signals: active
                  ? signals.filter((v) => v !== active)
                  : [...signals, { id: crypto.randomUUID(), server: s.id, field, threshold: limit }],
              })
            }
          >
            {active ? "이 지표 자동 감지 중단" : "이 지표 이상 징후 알림 켜기"}
          </button>
          <small>
            최근 최대 168개 시간별 평균을 기준으로 새 측정값을 평가하고 시간당 한 번까지 알립니다.
          </small>
          <Choice
            name="분석 기간"
            value={hours}
            list={[
              ["24", "하루"],
              ["168", "일주일"],
              ["744", "31일"],
            ]}
            empty=""
            onChange={set}
          />
          <Choice
            name="시험 흐름"
            value={graphId}
            list={choices(graphs)}
            empty="이상 징후만 검사"
            onChange={choose}
          />
          <button
            onClick={() => h.perform(async () => show({ signature, data: await write("wave/replay", args) }))}
          >
            과거 기록으로 시험
          </button>
          {output && (
            <>
              <strong>
                {a
                  ? (Math.abs(a.score) >= (active?.threshold ?? limit) ? "이상 징후" : "일반 범위") +
                    " · 편차 " +
                    a.score
                  : "기준 학습에 시간별 측정값 9개 이상이 필요합니다."}
              </strong>
              {a && (
                <small>
                  이전 {a.count}개 중앙값 {a.center.toFixed(2)} · 최신 {a.current.toFixed(2)}
                </small>
              )}
              {graph && (
                <>
                  <small>
                    모의 실행 {output.items.filter((v) => !v.skip && v.actions.length).length} /{" "}
                    {output.items.length} · 간격 제한 {output.items.filter((v) => v.skip).length} · 다른
                    관측값이 필요한 조건은 판정 보류
                  </small>
                  {output.items
                    .filter((v) => v.error || v.actions.length)
                    .slice(-40)
                    .reverse()
                    .map((v) => (
                      <small key={v.at}>
                        {new Date(v.at * 1000).toLocaleString()} · {v.value.toFixed(2)} ·{" "}
                        {v.error || (v.skip ? "간격 제한" : v.actions.join(" → "))}
                      </small>
                    ))}
                </>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
