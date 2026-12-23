import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import {Rehearsal,Workdays,Waiting,AnswerQueue} from "../../workspace/Automation"
import { useState } from "react";
import { Plus, Play, GitBranch, GripVertical } from "lucide-react";
import { useCenter, write } from "../../dock/center/useHub";
import { Section } from "../../dock/center/Bridge";
import { format, newKey } from "../core";

import {conflicts} from "../../dock/activity/logic"
const kinds = {
  ask:"담당자 응답",
  if: "조건",
  repeat: "반복",
  set: "변수",
  wait: "대기",
  alert: "독 알림",
  incident: "장애 경보",
  task: "할 일",
  show: "위젯 표시",
  discord: "Discord",
  telegram: "Telegram",
  ntfy: "ntfy",
  ai: "AI 분석",
};
const node = (kind, i) => ({
  kind,
  id: newKey(),
  number: kind === "ask" ? 1 : kind === "if" ? 80 : kind === "wait" ? 60 : kind === "repeat" ? 2 : 0,
  key: "value",
  text: "",
  op: "gt",
  probe: "",
  retries: 0,
  x: 12 + (i % 3) * 174,
  y: 14 + Math.floor(i / 3) * 112,
  next: "",
  no: "",
});
export function flowProposal(p = {}) {
  const list = (
    Array.isArray(p.nodes) && p.nodes.length
      ? p.nodes
      : [
          { kind: "if", next: 2 },
          { kind: "alert", text: "기준 초과 · {value}" },
        ]
  ).slice(0, 32);
  const nodes = list.map((r, i) => {
    const n = node(Object.hasOwn(kinds, r?.kind) ? r.kind : "alert", i);
    return {
      ...n,
      text: String(r?.text || "").slice(0, 350),
      number: Number.isFinite(r?.number) ? r.number : n.number,
      key: typeof r?.key === "string" && /^[a-zA-Z0-9_-]{1,48}$/.test(r.key) ? r.key : n.key,
      op: ["gt", "lt", "eq"].includes(r?.op) ? r.op : n.op,
    };
  });
  list.forEach((v, i) => {
    for (const k of ["next", "no"]) nodes[i][k] = nodes[Number(v?.[k]) - 1]?.id || "";
  });
  return {
    name: String(p.name || "새 흐름").slice(0, 80),
    id: newKey(),
    nodes,
    trigger: "",
    server: "",
    model: "",
  };
}
function RunReplay({run}){
  const [step,seek]=useState(0);
  const current=run.trace[step];
  if(!current)return null;
  const vars=Object.assign({value:run.origin?.input},...run.trace.slice(0,step+1).map(t=>t.change));
  return <section className="dx-group"><b>실행 재현 · {step+1}/{run.trace.length}</b>
    <small>시작 입력 {run.origin?.input??"미기록"} · 저장된 단계만 확인하며 작업을 다시 실행하지 않습니다.</small>
    <div><button disabled={!step} onClick={()=>seek(step-1)}>이전</button>
    <input type="range" min={0} aria-label="실행 단계" max={run.trace.length-1} value={step} onChange={e=>seek(+e.target.value)}/>
    <button disabled={step===run.trace.length-1} onClick={()=>seek(step+1)}>다음</button></div>
    <strong>{kinds[current.kind]} · {current.text}</strong>
    {current.condition&&<span>{current.condition.key} = {current.condition.value} · 기준 {current.condition.threshold} · {current.condition.passed?"참":"거짓"}</span>}
    {current.iteration!=null&&<small>반복 {current.iteration}회</small>}
    <small>변수 기록 · {Object.entries(vars).map(([k,v])=>k+" = "+(v??"미기록")).join(" · ")} → {current.target||"종료"}</small>
  </section>
}
function Trace({ trace, nodes }) {
  return (
    <ol>
      {trace.map((t, i) => (
        <li key={i}>
          {nodes.findIndex((n) => n.id === t.node) + 1} · {kinds[t.kind]} · {t.text}
          {t.condition&&<small>{t.condition.key} · {t.condition.value} {({gt:">",lt:"<",eq:"="})[t.condition.op]} {t.condition.threshold} · {t.condition.passed?"참":"거짓"}</small>}
          {t.target && " → " + (1 + nodes.findIndex((n) => n.id === t.target))}
        </li>
      ))}
    </ol>
  );
}
function Canvas({ g, set, current, focus }) {
  const [edge, start] = useState(null);
  const change = (id, patch) => set({ nodes: g.nodes.map((v) => (v.id === id ? { ...v, ...patch } : v)) });
  const connect = (id) => {
    if (edge) {
      if (id !== edge.id) change(edge.id, { [edge.key]: id });
      start(null);
    } else focus(id);
  };
  return (
    <>
      <div className="fg-scroll fg-canvas">
        <div
          style={{
            position: "relative",
            width: Math.max(355, ...g.nodes.map((n) => n.x + 195)),
            height: Math.max(146, ...g.nodes.map((n) => n.y + 115)),
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const dest = e.target.closest("[data-node]")?.dataset.node;
            if (edge && dest) {
              connect(dest);
              return;
            }
            const id = e.dataTransfer.getData("text/node");
            const r = e.currentTarget.getBoundingClientRect();
            if (id)
              change(id, {
                x: Math.max(0, Math.min(1800, Math.round(e.clientX - r.left - 25))),
                y: Math.max(0, Math.min(1800, Math.round(e.clientY - r.top - 16))),
              });
            start(null);
          }}
        >
          <svg width="100%" height="100%" aria-hidden="true">
            {g.nodes.map((n) =>
              ["next", "no"].map((k, i) => {
                const b = g.nodes.find((v) => v.id === n[k]);
                if (!b) return null;
                const x = n.x + 141,
                  y = n.y + 66 + i * 8;
                return (
                  <path
                    key={n.id + k}
                    d={["M", x, y, "C", x + 44, y, b.x - 44, b.y + 24, b.x, b.y + 24].join(" ")}
                    stroke={i ? "var(--peach)" : "var(--green)"}
                    fill="none"
                    strokeWidth={2}
                  />
                );
              }),
            )}
          </svg>
          {g.nodes.map((n, i) => (
            <div
              key={n.id}
              data-node={n.id}
              className="fg-node"
              data-active={n.id === current}
              style={{ left: n.x, top: n.y }}
            >
              <button
                draggable
                onDragStart={(e) => {
                  start(null);
                  e.dataTransfer.setData("text/node", n.id);
                }}
                onClick={() => connect(n.id)}
              >
                <GripVertical size={13} />
                {i + 1} · {kinds[n.kind]}
              </button>
              <small onClick={() => connect(n.id)}>
                {n.kind === "if"
                  ? (n.probe ? "지표" : n.key) + " " + { gt: ">", lt: "<", eq: "=" }[n.op] + " " + n.number
                  : n.kind === "set"
                    ? n.key + " = " + n.number
                    : n.kind === "repeat"
                      ? n.number + "회"
                      : n.kind === "wait"
                        ? n.number + "초"
                        : n.text || g.name}
              </small>
              <div>
                {(["if", "repeat","ask"].includes(n.kind) ? ["next", "no"] : ["next"]).map((k) => (
                  <button
                    draggable
                    key={k}
                    aria-pressed={edge?.id === n.id && edge?.key === k}
                    onClick={() => start(edge ? null : { id: n.id, key: k })}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/edge", n.id);
                      start({ id: n.id, key: k });
                    }}
                    onDragEnd={() => start(null)}
                  >
                    {k === "no" ? (n.kind === "repeat" ? "끝" : "아니요") : n.kind === "if" ? "예" : "다음"} ↗{" "}
                    {g.nodes.findIndex((v) => v.id === n[k]) + 1 || ""}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <small>
        {edge
          ? "도착할 블록 제목을 누르세요."
          : "첫 블록부터 실행합니다. 제목으로 이동하고 아래 연결점을 다음 블록으로 드래그하세요. 최대 64단계까지 실행합니다."}
      </small>
    </>
  );
}
function Editor({ initial, save, back }) {
  const h = useCenter(),
    [g, edit] = useState(initial),
    [tag,rename]=useState(""),[restored,guard]=useState(false),
    [id, focus] = useState(initial.nodes[0].id),
    [value, input] = useState(90),
    [history, select] = useState(""),
    [trial, show] = useState(null),
    [review, preview] = useState(false);
  const n = g.nodes.find((v) => v.id === id) || g.nodes[0];
  const set = (patch) => {
    edit({ ...g, ...patch });
    show(null);
    preview(false);
  };
  const update = (patch) => set({ nodes: g.nodes.map((v) => (v === n ? { ...v, ...patch } : v)) });
  const field = (k) => ({ value: n[k], onChange: (e) => update({ [k]: e.target.value }) });
  const probes = h.probes.map((v) => (
    <option key={v.id} value={v.id}>
      {v.config.name}
    </option>
  ));
  const ai = g.nodes.some((n) => n.kind === "ai");
  return (
    <div className="fg">
      {conflicts([...(h.forge.graphs.data?.graphs||[]).filter(v=>v.id!==g.id),g]).map(issue=><small role="status" key={issue}>{issue}</small>)}
      <div className="hc-row">
        <button onClick={back}>{tr("목록")}</button>
        <input
          aria-label="흐름 이름"
          maxLength={80}
          value={g.name}
          onChange={(e) => set({ name: e.target.value })}
        />
        <select
          value={g.app ? "app:" + g.app : g.trigger}
          aria-label="시작 조건"
          onChange={(e) => {
            const v = e.target.value;
            set(v.startsWith("app:") ? { app: v.slice(4), trigger: "" } : { trigger: v, app: "" });
          }}
        >
          <option value="">수동으로 실행</option>
          {probes}
          {h.forge.desk?.apps.map((a) => (
            <option key={a.id} value={"app:" + a.id}>
              {tr("내 앱 ·")} {a.name}
            </option>
          ))}
        </select>
      </div>
      <label><input type="checkbox" checked={!!g.approval} onChange={e=>set({approval:e.target.checked})}/>실행 전 관리자 승인 요청</label>
      {g.app && (
        <label>
          기록 변경 시 자동 실행 · 공유 편집 포함 · value에 변경 건수 전달
          <select value={g.change || "any"} onChange={(e) => set({ change: e.target.value })}>
            <option value="any">모든 변경</option>
            <option value="add">{tr("추가")}</option>
            <option value="edit">{tr("수정")}</option>
            <option value="remove">{tr("삭제")}</option>
          </select>
        </label>
      )}
      {g.trigger && (
        <small>
          선택한 측정 규칙이 경보 상태에 들어갈 때 자동 실행합니다. 저장 당시 이미 경보가 켜져 있으면 첫 확인
          때 실행합니다.
        </small>
      )}
      <div className="hc-row">
        <select
          aria-label="단계 추가"
          value=""
          onChange={(e) => {
            if (!e.target.value) return;
            const v = node(e.target.value, g.nodes.length);
            focus(v.id);
            set({ nodes: [...g.nodes, v] });
          }}
          disabled={g.nodes.length >= 32}
        >
          <option value="">＋ 단계 추가</option>
          {Object.entries(kinds).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button
          disabled={g.nodes.length === 1}
          onClick={() => {
            const rest = g.nodes
              .filter((v) => v !== n)
              .map((v) => ({ ...v, next: v.next === n.id ? "" : v.next, no: v.no === n.id ? "" : v.no }));
            focus(rest[0].id);
            set({ nodes: rest });
          }}
        >
          선택 단계 삭제
        </button>
        <button
          disabled={g.nodes[0] === n}
          onClick={() => set({ nodes: [n, ...g.nodes.filter((v) => v !== n)] })}
        >
          시작점으로
        </button>
      </div>
      <Canvas g={g} current={n.id} set={set} focus={focus} />
      <div className="fg-pair">
        <label>
          선택한 단계
          <select
            value={n.kind}
            onChange={(e) => update({ ...node(e.target.value, 0), id: n.id, x: n.x, y: n.y, next: n.next })}
          >
            {Object.entries(kinds).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {n.kind === "if" && (
          <>
            <label>
              비교 대상
              <select {...field("probe")}>
                <option value="">입력 또는 변수</option>
                {probes}
              </select>
            </label>
            <label>
              조건
              <select {...field("op")}>
                <option value="gt">초과</option>
                <option value="lt">미만</option>
                <option value="eq">같음</option>
              </select>
            </label>
          </>
        )}
        {n.kind==="ask"&&<>
        <label>담당자 계정 · 비우면 본인<input value={n.respondent||""} maxLength={80} onChange={e=>update({respondent:e.target.value})}/></label>
        <label>첫 번째 경로 기준값 이상<input type="number" value={n.number} onChange={e=>update({number:+e.target.value})}/></label>
        <label>응답 시간(초)<input type="number" min={30} max={604800} value={n.timeout??3600} onChange={e=>update({timeout:+e.target.value})}/></label>
        <label>시간 만료 시<select value={n.expired||"end"} onChange={e=>update({expired:e.target.value})}><option value="end">{tr("종료")}</option><option value="yes">다음 단계</option><option value="no">대체 단계</option></select></label>
        <small>담당자에게 아래 질문 내용이 전달됩니다. 답변은 변수에 숫자로 저장됩니다.</small>
        </>}
        {!n.probe && ["set", "if","ask"].includes(n.kind) && (
          <label>
            변수 이름
            <input {...field("key")} />
          </label>
        )}
        {["if", "repeat", "set", "wait"].includes(n.kind) ? (
          <label>
            {{ if: "기준값", repeat: "반복 횟수 (1~10)", set: "값", wait: "대기 시간 (초)" }[n.kind]}
            <input type="number" value={n.number} onChange={(e) => update({ number: +e.target.value })} />
          </label>
        ) : n.kind === "show" ? (
          <label>
            하단바에 표시할 위젯
            <select {...field("text")}>
              <option value="">{tr("선택")}</option>
              {h.widgets.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label>
            {tr("내용")}
            <input placeholder="현재 측정값 {value} · AI 결과 {answer}" maxLength={350} {...field("text")} />
          </label>
        )}
        <label>
          재시도 횟수
          <input
            type="number"
            min={0}
            max={3}
            value={n.retries}
            onChange={(e) => update({ retries: +e.target.value })}
          />
        </label>
        {(["if", "repeat"].includes(n.kind) ? ["next", "no"] : ["next"]).map((k) => (
          <label key={k}>
            {k === "next" ? "다음 단계" : n.kind==="ask"?"기준 미만 · 대체 단계":"거짓 또는 반복 종료"}
            <select {...field(k)}>
              <option value="">{tr("종료")}</option>
              {g.nodes.map((v, i) => (
                <option key={v.id} value={v.id}>
                  {i + 1} · {kinds[v.kind]}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {ai && (
        <div className="hc-row">
          <select aria-label="AI 서버" value={g.server} onChange={(e) => set({ server: e.target.value })}>
            <option value="">AI 연결 선택</option>
            {h.services
              .filter((s) => ["ollama", "openwebui", "openai", "gemini", "claude"].includes(s.provider))
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
          </select>
          <input placeholder="모델 이름" value={g.model} onChange={(e) => set({ model: e.target.value })} />
        </div>
      )}
      <div className="hc-row">
        <input aria-label="시험 입력" type="number" value={value} onChange={(e) => input(+e.target.value)} />
        <select aria-label="시뮬레이션 기록" value={history} onChange={(e) => select(e.target.value)}>
          <option value="">{tr("직접 입력")}</option>
          {probes}
        </select>
        <button
          onClick={() =>
            h.perform(async () => show(await write("graphs/test/preview", { graph: g, value, history })), "")
          }
        >
          모의 실행
        </button>
        <button className="hc-main" onClick={() => preview(!review)}>
          저장 전 검토
        </button>
      </div>
      <Rehearsal {...{g,set,trial,show,kinds,value,focus,tag,rename}} copy={v=>{guard(true);set(v);focus(v.nodes[0].id)}}/>
      {restored&&!trial&&<small>초안은 모의 실행 후 교체할 수 있습니다.</small>}
      {review && (
        <div className="hc-card">
          <strong>
            {g.app ? "앱 기록 변경 시 실행" : g.trigger ? "규칙에 따라 자동 실행" : "직접 실행"} ·{" "}
            {g.nodes.length}{tr("단계")}
          </strong>
          {g.nodes.map((v, i) => (
            <p key={i}>
              {i + 1} · {kinds[v.kind]} · {v.text || v.number}
            </p>
          ))}
          <small>
            외부 전송이나 모델 호출 단계가 있으면 실행 시 설정된 자료를 보냅니다. 실패 후 재시도 시 중복
            전송될 수 있습니다.
          </small>
          <button disabled={restored&&(!trial?.length||trial.some(v=>v.error))} onClick={() => save(g,tag.trim())}>흐름 저장</button>
        </div>
      )}
      {trial && (
        <div className="fg-scroll">
          <strong>외부 동작 없이 검사 · {trial.length}{tr("개 표본")}</strong>
          {trial.map((t, i) => (
            <details key={i} open={!i}>
              <summary>
                {t.at ? format(t.at) : "시험"} · {t.value} · {t.trace.length}{tr("단계")} {t.error}
              </summary>
              <Trace nodes={g.nodes} trace={t.trace} />
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
function FlowList() {
  const h = useCenter(),
    f = h.forge,
    q = f.graphs,
    d = q.data,
    [g, pick] = useState(f.draft?.kind === "flow" ? f.draft.value : null),
    [eventId,identify]=useState(""),[channel,origin]=useState("직접 실행"),
    [value, input] = useState(0);
  const close = () => {
    pick(null);
    f.suggest(null);
  };
  if (!d) return <small>{q.error?.message || "불러오는 중…"}</small>;
  const save = (graphs,labels={}) =>
    h.perform(async () => {
      await write("graphs", { revision: d.revision, graphs,labels }, "PUT");
      await q.refetch();
      close();
    });
  const run = (id, stop = false, control = {}) =>
    h.perform(async () => {
      await write("graphs/" + id, { revision: d.revision, value, stop,event_id:eventId,channel, ...control });
      await q.refetch();
    }, "실행 기록을 갱신했습니다.");
  if (g)
    return (
      <Editor
        initial={g}
        back={close}
        save={(v,tag) =>
          save(
            d.graphs.some((x) => x.id === v.id)
              ? d.graphs.map((x) => (x.id === v.id ? v : x))
              : [...d.graphs, v],tag?{[v.id]:tag}:{},
          )
        }
      />
    );
  return (
    <div className="fg">
      <div className="hc-row">
        <button className="hc-main" onClick={() => pick(flowProposal())}>
          <Plus size={14} />
          흐름 만들기
        </button>
        <button
          onClick={() =>
            h.askAI({
              mode: "flow",
              question: "서버 부하가 높은 경우 알림과 점검 할 일을 만드는 흐름을 만들어 줘",
            })
          }
        >
          AI로 만들기
        </button>
        <label>
          실행 입력값
          <input type="number" value={value} onChange={(e) => input(+e.target.value)} />
        </label>
      </div>
      <AnswerQueue/><Workdays/><Waiting d={d}/>
      {d.graphs.some(v=>v.dedupe>0)&&<div className="hc-pair"><label>사건 식별자<input value={eventId} maxLength={120} onChange={e=>identify(e.target.value)}/></label><label>입력 경로<input value={channel} maxLength={64} onChange={e=>origin(e.target.value)}/></label></div>}
      {d.graphs.map((v) => (
        <div className="hc-row" key={v.id}>
          <GitBranch size={15} />
          <strong>{v.name}</strong>
          <small>
            {v.app ? "앱 변경" : v.trigger ? "규칙" : "수동"} · {v.nodes.length}{tr("단계")}
          </small>
          <button onClick={() => pick(v)}>{tr("편집")}</button>
          <button onClick={() => run(v.id, false, { debug: true })}>실제 단계별 실행</button>
          <button onClick={async () => await askUser(v.name + " 흐름을 실행할까요?") && run(v.id)}>
            <Play size={13} />
            {tr("실행")}
          </button>
          <button onClick={async () => await askUser("흐름을 삭제할까요?") && save(d.graphs.filter((a) => a !== v))}>
            {tr("삭제")}
          </button>
        </div>
      ))}
      {d.runs.map((r) => (
        <details key={r.uid}>
          <summary>
            {format(r.at)} · {r.name} · {r.error || (r.done ? "완료" : r.question?"응답 대기":r.awaiting ? "승인 대기" : r.paused ? "일시 중지" : "실행 중")}
          </summary>
          <RunReplay run={r}/>
          <Trace trace={r.trace} nodes={d.graphs.find((v) => v.id === r.id)?.nodes || []} />
          <small>
            현재 단계 ·{" "}
            {d.graphs.find((v) => v.id === r.id)?.nodes.find((n) => n.id === r.node)?.kind || "종료"} ·{" "}
            {r.count}단계 실행
          </small>
          <pre>{JSON.stringify(r.variables, null, 2)}</pre>
          <div className="hc-row">
            {(r.question?[]:r.done
              ? r.error && r.attempt && r.error !== "직접 중지"
                ? ["retry"]
                : []
              : r.paused
                ? ["step", "continue"]
                : ["pause"]
            ).map((command) => (
              <button
                key={command}
                onClick={async () => {
                  if (
                    command === "pause" ||
                    await askUser("실제 동작이 실행됩니다. 재시도 시 이전 요청과 중복될 수 있습니다. 진행할까요?")
                  )
                    run(r.uid, false, { command, index: r.count });
                }}
              >
                {
                  {
                    step: "한 단계 실행",
                    continue: "계속 실행",
                    pause: "단계 중단",
                    retry: "실패 단계부터 재시도",
                  }[command]
                }
              </button>
            ))}
          </div>
          {!r.done && <button onClick={() => run(r.uid, true)}>{tr("중지")}</button>}
        </details>
      ))}
    </div>
  );
}
export function Flows() {
  const h = useCenter();
  return (
    <Section name="시각적 자동화 · 흐름과 실행 기록" open={h.forge.draft?.kind === "flow"}>
      <FlowList />
    </Section>
  );
}
