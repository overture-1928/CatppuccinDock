import {DateField} from "../../shared/ui/DateField";
import {ask as askUser} from "../../shared/core/confirm";
import {region as displayLocale} from "../../shared/lib/locale.js";
import {tr} from "../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../shared/lib/api";
import { write, useCenter } from "../dock/center/useHub";
import { Pick } from "../dock/panels/Shared";
import { stamp } from "../dock/panels/logic";
import { newKey } from "../studio/core";

const num = (g, key) => 1 + g.nodes.findIndex((v) => v.id === key) || "끝";
function Diagram({ old, g, kinds }) {
  const rows = [...new Set([...old.nodes, ...g.nodes].map((v) => v.id))];
  const desc = (v, list) =>
    v
      ? [
          num(list, v.id) + ". " + kinds[v.kind],
          v.kind === "if"
            ? (v.probe || v.key) + " " + v.op + " " + v.number
            : v.kind === "set"
              ? v.key + " = " + v.number
              : v.text || v.number,
          "→ " + num(list, v.next) + (v.no ? " / " + num(list, v.no) : ""),
        ].join(" · ")
      : "—";
  return (
    <div className="hz-box">
      <small>비교본 → 편집 중 · 강조한 단계가 달라집니다.</small>
      {rows.map((id) => {
        const a = old.nodes.find((v) => v.id === id),
          b = g.nodes.find((v) => v.id === id);
        const changed = JSON.stringify(a) !== JSON.stringify(b) || desc(a, old) !== desc(b, g);
        return (
          <div
            className="hc-pair"
            key={id}
            style={{
              opacity: changed ? 1 : 0.7,
              borderLeft: changed ? "2px solid var(--peach)" : "2px solid transparent",
              paddingLeft: 6,
            }}
          >
            <small>{desc(a, old)}</small>
            <small>{desc(b, g)}</small>
            {changed && a && b && (
              <small>
                {[...new Set([...Object.keys(a), ...Object.keys(b)])]
                  .filter((k) => a[k] !== b[k])
                  .map((k) => k + " " + (a[k] ?? "—") + " → " + (b[k] ?? "—"))
                  .join(" · ")}
              </small>
            )}
          </div>
        );
      })}
    </div>
  );
}
export function Rehearsal({ g, trial, show, copy, focus, kinds, value, tag, rename, set }) {
  const h = useCenter(),
    q = h.forge.graphs,
    d = q.data;
  const [chosen, choose] = useState(""),
    [run, select] = useState(""),
    [answer, reply] = useState(1),
    [index, seek] = useState(0),
    [points, mark] = useState([]);
  const versions = d.versions.filter((v) => v.graph.id === g.id);
  const compare = d.comparisons?.[g.id];
  const old = chosen === "candidate" ? compare?.candidate : chosen ? versions[Number(chosen)]?.graph : null;
  const samples = d.runs.filter((v) => v.id === g.id);
  const sample = trial?.[0],
    trace = sample?.trace || [],
    t = trace[index];
  function move(i) {
    seek(i);
    if (trace[i]) focus(trace[i].node);
  }
  function compareWith(candidate) {
    h.perform(
      async () => {
        await write("graphs/compare/" + g.id, { revision: d.revision, candidate }, "PUT");
        await q.refetch();
        choose("");
      },
      candidate ? "들어오는 입력으로 두 흐름을 비교합니다." : "비교를 종료했습니다.",
    );
  }
  return (
    <>
      <details className="hz-box">
        <summary>조건 · 업무일 · 실행 한도</summary>
        <label>
          중복 방지 기간(초) · 0이면 끄기
          <input
            type="number"
            min={0}
            max={604800}
            value={g.dedupe || 0}
            onChange={(e) => set({ dedupe: +e.target.value })}
          />
        </label>
        <small>
          사건 식별자, 없으면 직접 입력값·측정값 또는 앱 변경 전후 기록으로 구분합니다. 같은 흐름에서 채널이
          달라도 한 번만 실행됩니다.
        </small>
        <Pick
          label="업무일 규칙"
          value={g.calendar || ""}
          items={Object.entries(d.schedules || {}).map(([id, v]) => ({ id, name: v.name }))}
          set={(calendar) => set({ calendar })}
          empty="항상 허용"
        />
        <label>
          실행 우선순위 · 0~9
          <input
            type="number"
            min={0}
            max={9}
            value={g.priority || 0}
            onChange={(e) => set({ priority: +e.target.value })}
          />
        </label>
        <label>
          같은 서버의 작업 그룹
          <input
            maxLength={48}
            value={g.lane || ""}
            placeholder="예 · 미디어 서버"
            onChange={(e) => set({ lane: e.target.value })}
          />
        </label>
        <label>
          그룹 실행 간격(초)
          <input
            type="number"
            min={0}
            max={86400}
            value={g.cooldown || 0}
            onChange={(e) => set({ cooldown: +e.target.value })}
          />
        </label>
      </details>
      <details className="hz-box">
        <summary>버전과 후보 비교 · {versions.length}{tr("개")}</summary>
        <label>
          저장할 버전 이름
          <input value={tag} maxLength={80} onChange={(e) => rename(e.target.value)} />
        </label>
        <Pick
          label="비교할 버전"
          value={chosen}
          set={choose}
          empty="비교본 선택"
          items={[
            ...(compare ? [{ id: "candidate", name: "비교 중인 후보" }] : []),
            ...versions.map((v, i) => ({ id: String(i), name: v.label + " · " + stamp(v.at) })),
          ]}
        />
        {old && (
          <>
            <Diagram old={old} g={g} kinds={kinds} />
            <button onClick={() => copy(old)}>편집기에 초안으로 복사</button>
          </>
        )}
        {d.graphs.some((v) => v.id === g.id) && (
          <>
            <small>
              선택한 후보는 실제 실행 입력의 복사본만 받습니다. 외부 작업과 모델은 호출하지 않습니다. 응답
              대기는 1로 가정합니다. 최근 60건을 보관합니다.
            </small>
            <button
              disabled={h.busy}
              onClick={async () => {
                if (!compare || await askUser("기존 후보와 비교 기록을 교체할까요?")) compareWith(g);
              }}
            >
              편집안을 비교 후보로 등록
            </button>
            {compare && (
              <>
                <button onClick={() => compareWith(null)}>후보 비교 중지</button>
                <b>
                  결과 차이 {compare.history.filter((v) => v.different).length} / {compare.history.length}{tr("건")}
                </b>
                {compare.history.map((r, i) => (
                  <details key={i}>
                    <summary>
                      {stamp(r.at)} · 입력 {r.input} · {r.different ? "다름" : "같음"}
                    </summary>
                    <div className="hc-pair">
                      {["before", "after"].map((k) => (
                        <div key={k}>
                          <b>{k === "before" ? "기존" : "후보"}</b>
                          {r[k].actions.map((a, j) => (
                            <p key={j}>
                              {kinds[a.kind]} · {a.text}
                            </p>
                          ))}
                          {r[k].error}
                          <small>
                            {r[k].path
                              .map((id) =>
                                num(
                                  k === "before" ? d.graphs.find((v) => v.id === g.id) : compare.candidate,
                                  id,
                                ),
                              )
                              .join(" → ")}
                          </small>
                        </div>
                      ))}
                    </div>
                  </details>
                ))}
              </>
            )}
          </>
        )}
      </details>
      <details className="hz-box">
        <summary>단계별 디버거 · 외부 동작 없음</summary>
        <Pick
          label="복제할 실행 입력"
          value={run}
          set={select}
          items={samples.map((v) => ({ id: v.uid, name: stamp(v.at) + " · 입력 " + v.origin?.input }))}
          empty="위 시험 입력값"
        />
        <label>
          모의 담당자 응답
          <input type="number" value={answer} onChange={(e) => reply(+e.target.value)} />
        </label>
        <small>중단점 · 대기와 발송·제어를 건너뛰고 결과를 확인합니다.</small>
        <div className="hz-line">
          {g.nodes.map((n, i) => (
            <button
              key={n.id}
              aria-pressed={points.includes(n.id)}
              onClick={() =>
                mark(points.includes(n.id) ? points.filter((k) => k !== n.id) : [...points, n.id])
              }
            >
              {i + 1} · {kinds[n.kind]}
            </button>
          ))}
        </div>
        <button
          disabled={h.busy}
          onClick={() =>
            h.perform(async () => {
              const result = await write("graphs/test/preview", { graph: g, run, value, answer });
              show(result);
              seek(0);
              focus(g.nodes[0].id);
            }, "")
          }
        >
          입력 복제 후 시험
        </button>
        {sample?.error && <small role="alert">{sample.error}</small>}
        {t && (
          <>
            <strong>
              {index + 1} / {trace.length} · {kinds[t.kind]} → {num(g, t.target)}
            </strong>
            <small>
              {t.condition
                ? (t.condition.passed ? "참" : "거짓") + " · " + t.condition.value
                : "예정 · " + t.text}
            </small>
            <pre>{JSON.stringify(t.variables, null, 2)}</pre>
            <div className="hz-line">
              <button disabled={!index} onClick={() => move(index - 1)}>
                이전 단계
              </button>
              <button disabled={index >= trace.length - 1} onClick={() => move(index + 1)}>
                다음 단계 보기
              </button>
              <button
                disabled={index >= trace.length - 1}
                onClick={() => {
                  const next = trace.findIndex((v, i) => i > index && points.includes(v.node));
                  move(next < 0 ? trace.length - 1 : next);
                }}
              >
                다음 중단점
              </button>
            </div>
            <small>
              실행 예정 · {sample.actions?.map((a) => kinds[a.kind] + " " + a.text).join(" / ") || "없음"}
            </small>
          </>
        )}
      </details>
    </>
  );
}

const blank = () => ({
  name: "",
  zone: "Asia/Seoul",
  weekdays: [0, 1, 2, 3, 4],
  start: 9,
  end: 18,
  closed: [],
  extra: [],
  leave: [],
});
export function Workdays() {
  const h = useCenter(),
    q = h.forge.graphs,
    d = q.data;
  const [id, select] = useState(""),
    [rule, update] = useState(blank),
    [date, choose] = useState(""),
    [end, until] = useState(""),
    [times, show] = useState([]);
  const patch = (fields) => {
    update({ ...rule, ...fields });
    show([]);
  };
  if (!d) return null;
  const list = d.schedules || {};
  function open(v) {
    select(v);
    update(list[v] || blank());
    show([]);
  }
  function save(remove) {
    const schedules = { ...list };
    if (remove) delete schedules[id];
    else schedules[id || newKey()] = rule;
    h.perform(async () => {
      await write("graphs", { revision: d.revision, graphs: d.graphs, schedules }, "PUT");
      await q.refetch();
      open("");
    });
  }
  const linked = id ? d.graphs.filter((g) => g.calendar === id) : [];
  return (
    <details className="hz-box hz-workweek">
      <summary>업무일과 휴일 · {Object.keys(list).length}{tr("개")}</summary>
      <Pick
        label="공유 규칙표"
        items={Object.entries(list).map(([id, v]) => ({ id, name: v.name }))}
        value={id}
        set={open}
        empty="새 규칙표"
      />
      {linked.length > 0 && <small>사용 중 · {linked.map((v) => v.name).join(", ")}</small>}
      <div className="hc-pair">
        <label>
          규칙표 이름
          <input value={rule.name} maxLength={80} onChange={(e) => patch({ name: e.target.value })} />
        </label>
        <label>
          업무 시간대
          <input value={rule.zone} onChange={(e) => patch({ zone: e.target.value })} />
        </label>
      </div>
      <div className="hz-workdays" role="group" aria-label={tr("업무 요일")}>
        {Array.from("월화수목금토일", (v, i) => (
          <button
            key={i}
            aria-pressed={rule.weekdays.includes(i)}
            onClick={() =>
              patch({
                weekdays: rule.weekdays.includes(i)
                  ? rule.weekdays.filter((n) => n !== i)
                  : [...rule.weekdays, i],
              })
            }
          >
            {v}
          </button>
        ))}
      </div>
      <div className="hc-pair">
        <label>
          {tr("시작 시각")}
          <input
            type="number"
            min={0}
            max={23}
            value={rule.start}
            onChange={(e) => patch({ start: +e.target.value })}
          />
        </label>
        <label>
          종료 시각
          <input
            type="number"
            min={1}
            max={24}
            value={rule.end}
            onChange={(e) => patch({ end: +e.target.value })}
          />
        </label>
      </div>
      <label>
        휴일 또는 교대일
        <DateField type="date" value={date} onChange={(e) => choose(e.target.value)} />
      </label>
      <div className="hz-line">
        {[
          ["closed", "지역 휴일"],
          ["extra", "교대 근무"],
        ].map(([k, name]) => (
          <button
            key={k}
            disabled={!date || rule[k].includes(date)}
            onClick={() => patch({ [k]: [...rule[k], date] })}
          >
            {name} {tr("추가")}
          </button>
        ))}
      </div>
      <label>
        부재 종료일
        <DateField type="date" value={end} onChange={(e) => until(e.target.value)} />
      </label>
      <button disabled={!date || end < date} onClick={() => patch({ leave: [...rule.leave, [date, end]] })}>
        부재 기간 추가
      </button>
      <small>부재 기간이 가장 우선이며 교대일은 휴일보다 우선합니다. 날짜를 누르면 제외합니다.</small>
      {Object.entries({ closed: "휴일", extra: "근무", leave: "부재" }).flatMap(([k, label]) =>
        rule[k].map((v, i) => (
          <button key={k + i} onClick={() => patch({ [k]: rule[k].filter((_, n) => i !== n) })}>
            {label} · {String(v)} ×
          </button>
        )),
      )}
      <div className="hz-line">
        <button
          disabled={!rule.name.trim()}
          onClick={() =>
            h.perform(async () => show((await write("graphs/schedule/next", { calendar: rule })).times), "")
          }
        >
          다음 허용 시각 계산
        </button>
        <button disabled={h.busy || !rule.name.trim()} onClick={() => save(false)}>
          규칙표 저장
        </button>
        {id && (
          <button disabled={h.busy || !!linked.length} onClick={() => save(true)}>
            규칙표 삭제
          </button>
        )}
      </div>
      {times.map((t) => (
        <small key={t}>{new Date(t * 1000).toLocaleString(displayLocale(), { timeZone: rule.zone })}</small>
      ))}
    </details>
  );
}
function Reply({ item, refresh }) {
  const h = useCenter(),
    [value, set] = useState(1);
  return (
    <div className="hz-box">
      <strong>
        {item.sender} · {item.prompt}
      </strong>
      <small>
        {tr("기한")} {stamp(item.until)} · {item.threshold} 이상이면 첫 번째 경로입니다. 답변 후 실제 흐름이
        계속됩니다.
      </small>
      <label>
        응답값
        <input type="number" value={value} onChange={(e) => set(e.target.value)} />
      </label>
      <button
        disabled={value === "" || h.busy}
        onClick={() =>
          h.perform(async () => {
            await write("graphs/answers/reply", {
              run: item.run,
              owner: item.owner,
              token: item.token,
              value: +value,
            });
            await refresh();
            await h.forge.graphs.refetch();
          }, "답변했습니다.")
        }
      >
        {tr("응답 제출")}
      </button>
    </div>
  );
}
export function AnswerQueue() {
  const h = useCenter(),
    q = useQuery({
      queryKey: ["pending-answers", h.owner],
      queryFn: () => api("hub/graphs/answers/pending"),
      refetchInterval: 15000,
    });
  return (
    <div className="dk-body">
      <div className="hz-line">
        <b>담당자 응답 요청 · {q.data?.length || 0}{tr("건")}</b>
        <button onClick={() => q.refetch()}>응답 요청 확인</button>
      </div>
      {q.error && <small>{q.error.message}</small>}
      {q.data?.map((item) => (
        <Reply key={item.token} item={item} refresh={q.refetch} />
      ))}
    </div>
  );
}
export function Waiting({ d }) {
  const list = d.runs.filter((r) => !r.done);
  return (
    <details className="hz-box">
      <summary>
        실행 대기와 중복 생략 · {list.length} / {d.skipped?.length || 0}{tr("건")}
      </summary>
      <small>
        계정당 한 번에 최대 5건을 처리합니다. 같은 그룹은 한 번에 하나씩 우선순위가 높은 순으로 처리합니다.
        시각은 다음 실행 가능 시점입니다.
      </small>
      {list.map((v) => {
        const pending = d.queue?.[v.uid],
          when = pending?.at || v.question?.until;
        return (
          <p key={v.uid}>
            {v.name} ·{" "}
            {v.question
              ? "응답 대기 · " + v.question.username
              : v.awaiting
                ? "관리자 승인"
                : v.paused
                  ? "단계 정지"
                  : pending?.reason || "실행 중"}{" "}
            {when && stamp(when)}
          </p>
        );
      })}
      {d.skipped?.map((v, i) => (
        <small key={i}>
          {v.name} · {v.channel} · {v.event} · {stamp(v.at)} 생략 · {stamp(v.until)} {tr("만료")}
        </small>
      ))}
    </details>
  );
}
