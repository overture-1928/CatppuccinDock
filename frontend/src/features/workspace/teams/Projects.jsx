import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { Multi } from "../../dock/appearance/Customize";
import { Pick } from "../../dock/panels/Shared";
import { useApp, uid } from "../../apps/kit";
import { shift, DAY } from "../../apps/math";

import { timeline } from "../personal/planner";
function DecisionLog({ plan, project }) {
  const { today } = useApp();
  const [form, edit] = useState({
    title: "",
    project: project || "개인",
    condition: "",
    baseline: "",
    evidence: "",
  });
  const [costs, change] = useState({});
  const rows = plan.data.decisions;
  const patch = (item, fields) =>
    plan.save({ decisions: rows.map((v) => (v === item ? { ...v, ...fields } : v)) });
  return (
    <div className="hz-box">
      {Object.entries({
        title: "결정 내용",
        project: "결정 프로젝트",
        evidence: "근거와 자료 위치",
        condition: "전제 항목",
        baseline: "결정 당시 값",
      }).map(([k, title]) => (
        <label key={k}>
          {title}
          {k === "evidence" ? (
            <textarea
              value={form[k]}
              maxLength={1500}
              onChange={(e) => edit({ ...form, [k]: e.target.value })}
            />
          ) : (
            <input
              value={form[k]}
              placeholder={k === "condition" ? "예산, 마감일 등" : ""}
              maxLength={80}
              onChange={(e) => edit({ ...form, [k]: e.target.value })}
            />
          )}
        </label>
      ))}
      <button
        disabled={plan.saving || !Object.values(form).every((v) => v.trim())}
        onClick={async () => {
          if (
            await plan.save({
              decisions: [{ ...form, current: form.baseline, id: uid(), when: today }, ...rows],
            })
          )
            edit({ ...form, title: "", evidence: "" });
        }}
      >
        의사결정 기록
      </button>
      {rows
        .filter((v) => !project || v.project === project)
        .map((v) => {
          const value = costs[v.id] ?? v.current;
          return (
            <div key={v.id} className="hz-box">
              <b>
                {v.when} · {v.project} · {v.title}
              </b>
              <span>{v.evidence}</span>
              <small>
                {v.condition} {tr("· 당시")} {v.baseline} → 최근 {v.current}
              </small>
              <input
                aria-label={v.title + " 현재 값"}
                maxLength={80}
                value={value}
                onChange={(e) => change({ ...costs, [v.id]: e.target.value })}
              />
              {value.trim() !== v.baseline && (
                <small className="warn">결정의 전제가 바뀌었습니다. 근거를 다시 확인하세요.</small>
              )}
              <div className="hz-line">
                <button disabled={!value.trim() || plan.saving} onClick={() => patch(v, { current: value })}>
                  현재 값 저장
                </button>
                <button
                  onClick={() =>
                    edit({
                      project: v.project,
                      title: v.title,
                      evidence: v.evidence,
                      condition: v.condition,
                      baseline: value,
                    })
                  }
                >
                  새 검토 기록 준비
                </button>
                <button
                  onClick={async () => {
                    if (await askUser("이 결정 기록을 지울까요?"))
                      plan.save({ decisions: rows.filter((x) => x !== v) });
                  }}
                >
                  {tr("기록 삭제")}
                </button>
              </div>
            </div>
          );
        })}
    </div>
  );
}
function Limits({ plan, stages }) {
  const { rows, today } = useApp();
  const [limits, set] = useState(plan.data.limits);
  return (
    <>
      <small>보드 전체 기준입니다. 0은 제한 없음입니다. 체류일은 단계를 옮긴 날부터 셉니다.</small>
      {stages.map((stage) => {
        const list = rows.filter((v) => v.stage === stage);
        const limit = limits[stage] || { count: 0, days: 0 };
        const blocked = (v) =>
          plan.data.work[v.id]?.blocked ||
          (plan.data.work[v.id]?.after?.some((id) => !rows.find((r) => r.id === id && r.stage === "완료")) &&
            "선행 작업 대기");
        const ready = list
          .filter((v) => !blocked(v))
          .sort((a, b) => (plan.data.work[a.id]?.minutes ?? 60) - (plan.data.work[b.id]?.minutes ?? 60));
        return (
          <div className="hz-box" key={stage}>
            <b>
              {stage} · {list.length}{tr("개")} {limit.count && list.length >= limit.count ? "· 제한 도달" : ""}
            </b>
            <div className="hz-line">
              {Object.entries({ count: "동시 진행", days: "체류일" }).map(([k, label]) => (
                <label key={k}>
                  {label}
                  <input
                    aria-label={stage + " " + label}
                    type="number"
                    min={0}
                    max={k === "count" ? 500 : 3650}
                    value={limit[k]}
                    onChange={(e) =>
                      set({ ...limits, [stage]: { ...limit, [k]: Math.max(0, +e.target.value) } })
                    }
                  />
                </label>
              ))}
            </div>
            {stage !== "완료" && (
              <small>
                먼저 끝낼 후보 ·{" "}
                {ready
                  .slice(0, 3)
                  .map((v) => v.title)
                  .join(", ") || "없음"}
              </small>
            )}
            {list.map((r) => {
              const since = r.entered || plan.data.work[r.id]?.since;
              const days = since ? (Date.parse(today) - Date.parse(since)) / DAY : null;
              const issue = [
                blocked(r),
                limit.days > 0 && days >= limit.days && days + "일째",
                limit.days > 0 && !since && "시작일 미기록",
              ].filter(Boolean);
              return issue.length ? (
                <small key={r.id}>
                  {r.title} · {issue.join(" · ")}
                </small>
              ) : null;
            })}
          </div>
        );
      })}
      <button disabled={plan.saving} onClick={() => plan.save({ limits })}>
        단계 제한 저장
      </button>
    </>
  );
}
function Forecast({ plan, project }) {
  const { rows, today } = useApp();
  const [id, pick] = useState(""),
    [form, edit] = useState({}),
    [first, promote] = useState(false),
    [perDay, budget] = useState(420);
  const options = rows.filter((r) => r.stage !== "완료" && (!project || r.project === project));
  const work = plan.data.work,
    current = options.find((v) => v.id === id) || options[0];
  if (!current) return <small>진행할 카드를 먼저 추가하세요.</small>;
  const info = form[current.id] ||
    work[current.id] || {
      since: current.entered || today,
      assignee: "",
      after: [],
      minutes: 60,
      blocked: "",
    };
  function patch(data) {
    edit({ ...form, [current.id]: { ...info, ...data } });
  }
  const simulated = { ...work, [current.id]: info };
  const before = timeline(rows, work),
    after = timeline(rows, simulated, first ? [current.id] : []);
  function finish(end) {
    let date = today,
      n = Math.max(1, Math.ceil(end / Math.max(1, perDay)));
    const weekday = new Date(date).getUTCDay();
    if (!weekday || weekday === 6) date = shift(date, weekday === 6 ? 2 : 1);
    const offset = new Date(date).getUTCDay() - 1 + n - 1;
    const days = n - 1 + 2 * Math.floor(offset / 5);
    return days > 100000 ? "범위 초과" : shift(date, days);
  }
  return (
    <>
      <small>
        보드 전체에서 선행 작업이 끝나는 순서와 같은 담당자의 대기열을 계산합니다. 담당자가 없는 일은 병렬로,
        미입력 시간은 60분으로 봅니다. 휴일과 막힘이 풀릴 때까지의 대기 시간은 제외한 평일 기준입니다.
      </small>
      <Pick
        label="가정을 바꿀 카드"
        items={options}
        value={current.id}
        set={(id) => {
          pick(id);
          promote(false);
        }}
      />
      <div className="hz-line">
        <input
          placeholder={tr("담당자")}
          maxLength={80}
          value={info.assignee}
          onChange={(e) => patch({ assignee: e.target.value })}
        />
        <label>
          남은 분
          <input
            type="number"
            min={0}
            max={50000}
            value={info.minutes}
            onChange={(e) => patch({ minutes: Math.max(0, +e.target.value) })}
          />
        </label>
      </div>
      <input
        placeholder="막힌 이유(선택)"
        maxLength={300}
        value={info.blocked}
        onChange={(e) => patch({ blocked: e.target.value })}
      />
      <details>
        <summary>카드 선행 작업 · {info.after.length}</summary>
        <Multi
          items={rows
            .filter((r) => r.id !== current.id)
            .map((r) => ({ id: r.id, name: r.project + " / " + r.title }))}
          value={info.after}
          limit={30}
          set={(after) => patch({ after })}
        />
        {info.after.some((k) => !rows.some((r) => r.id === k)) && (
          <button onClick={() => patch({ after: info.after.filter((k) => rows.some((r) => r.id === k)) })}>
            없는 연결 해제
          </button>
        )}
      </details>
      <label>
        <input type="checkbox" checked={first} onChange={(e) => promote(e.target.checked)} />
        동시에 시작할 수 있다면 이 카드를 먼저 배치해 보기
      </label>
      <label>
        평일 한 사람당 작업 시간(분)
        <input
          type="number"
          min={1}
          max={1440}
          value={perDay}
          onChange={(e) => budget(Math.max(1, Math.min(1440, +e.target.value)))}
        />
      </label>
      <div className="hz-box">
        <strong>
          {tr("기존")} {before.unresolved.length ? "계산 불가" : finish(before.end)} → 변경 가정{" "}
          {after.unresolved.length ? "계산 불가" : finish(after.end)}
        </strong>
        {after.unresolved.length ? (
          <small>순환 또는 참조 누락 · {after.unresolved.map((v) => v.title).join(", ")}</small>
        ) : (
          <>
            <small>전체 소요 시간 차이 {after.end - before.end}분 · ◆ 전체 마감에 영향을 주는 작업</small>
            <div className="hz-scroll">
              {after.result.map((v) => (
                <small key={v.id}>
                  {after.critical.has(v.id) ? "◆ " : ""}
                  {v.title} · {v.assignee || "미지정"} · {v.end - v.start}{tr("분 ·")} {finish(v.end)}{" "}
                  {v.blocked && "· 막힘"}
                </small>
              ))}
            </div>
          </>
        )}
      </div>
      <button
        disabled={plan.saving || after.unresolved.some((r) => r.id === current.id)}
        onClick={() => plan.save({ work: simulated })}
      >
        선택한 카드 조건 저장
      </button>
      <small>우선 배치와 하루 작업 시간은 예상 비교에만 사용합니다.</small>
    </>
  );
}
export function ProjectReview({ plan, project, stages }) {
  const [tab, set] = useState("limits");
  return (
    <details className="hz-plan">
      <summary>단계 제한 · 병목과 완료일 · 의사결정</summary>
      <div className="hz-box">
        <div className="hz-line">
          {Object.entries({ limits: "진행 제한", forecast: "완료일 비교", decisions: "결정 기록" }).map(
            ([k, t]) => (
              <button key={k} aria-pressed={tab === k} onClick={() => set(k)}>
                {t}
              </button>
            ),
          )}
        </div>
        {plan.data &&
          (tab === "limits" ? (
            <Limits plan={plan} stages={stages} />
          ) : tab === "forecast" ? (
            <Forecast plan={plan} project={project} />
          ) : (
            <DecisionLog plan={plan} project={project} />
          ))}
        {plan.message && <small>{plan.message}</small>}
      </div>
    </details>
  );
}

export function Followup({ row, plan }) {
  const { rows, openForm, patch, today } = useApp();
  const same = rows
    .filter(
      (v) =>
        v.title.trim().toLowerCase() === row.title.trim().toLowerCase() &&
        v.day <= row.day &&
        v.id !== row.id,
    )
    .sort((a, b) => b.day.localeCompare(a.day));
  const [checked, select] = useState([]);
  if (!plan.data) return null;
  const resolved = plan.data.resolved;
  const actions = (r) => [
    ...new Set(
      r.actions
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ];
  const pending = [
    ...new Set(same.flatMap((r) => actions(r).filter((text) => !(resolved[r.id] || []).includes(text)))),
  ].filter((t) => !actions(row).includes(t) && !(resolved[row.id] || []).includes(t));
  const previous = same.find((r) => r.decisions);
  const open = actions(row).filter((text) => !(resolved[row.id] || []).includes(text));
  const selection = pending.filter((t) => checked.includes(t));
  const next = shift(row.day, 7);
  return (
    <details className="hz-plan">
      <summary>같은 회의 후속 관리 · 이번 미결 {open.length}{tr("건")}</summary>
      <div className="hz-box">
        {previous && (
          <div className="hc-pair">
            <div>
              <b>이전 · {previous.day}</b>
              <p>{previous.decisions}</p>
            </div>
            <div>
              <b>이번 · {row.day}</b>
              <p>{row.decisions || "미정"}</p>
            </div>
          </div>
        )}
        {actions(row).map((t) => (
          <label key={t}>
            <input
              type="checkbox"
              checked={!open.includes(t)}
              disabled={plan.saving}
              onChange={(e) => {
                const updated = { ...resolved };
                for (const v of [row, ...same.filter((r) => actions(r).includes(t))])
                  updated[v.id] = e.target.checked
                    ? [...new Set([...(updated[v.id] || []), t])]
                    : (updated[v.id] || []).filter((v) => v !== t);
                plan.save({ resolved: updated });
              }}
            />
            {t} · 같은 미결 항목까지 완료
          </label>
        ))}
        {pending.length > 0 && (
          <>
            <b>이전 미결 사항</b>
            {pending.map((t) => (
              <label key={t}>
                <input
                  type="checkbox"
                  checked={checked.includes(t)}
                  onChange={(e) =>
                    select(e.target.checked ? [...checked, t] : checked.filter((v) => v !== t))
                  }
                />
                {t}
              </label>
            ))}
            <button
              disabled={!selection.length}
              onClick={() =>
                patch(row, {
                  actions: [...actions(row), ...selection].join("\n"),
                  body: row.body + "\n\n이전 안건\n" + selection.join("\n"),
                })
              }
            >
              선택한 미결 사항을 이번 안건에 연결
            </button>
          </>
        )}
        <button
          onClick={() =>
            openForm({
              label: "다음 회의",
              fields: [
                ["title", "회의명", "text", row.title],
                ["day", "다음 회의일", "date", next < today ? today : next],
                ["people", "참석자", "text", row.people],
                ["body", "안건", "area", "이전 안건\n" + open.join("\n")],
                ["decisions", "결정 사항", "area", "", { required: false }],
                ["actions", "미결 사항", "area", open.join("\n"), { required: false }],
              ],
            })
          }
        >
          미결 사항으로 다음 회의 준비
        </button>
        {plan.message && <small>{plan.message}</small>}
      </div>
    </details>
  );
}
