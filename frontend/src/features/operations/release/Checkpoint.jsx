import {SuggestInput} from "../../../shared/ui/SuggestInput";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Play, Timer } from "lucide-react";
import { useCenter } from "../../dock/center/useHub";
import { Pick, Sheet } from "../../dock/panels/Shared";
import { api } from "../../../shared/lib/api";
import { useGo, appName } from "../../dock/center/Bridge";
import { usePlan } from "../../workspace/usePlan";
import { distribution } from "../../workspace/personal/planner";

export function Estimation({ task, initial }) {
  const h = useCenter(),
    plan = usePlan(h?.owner);
  if (!plan.data) return null;
  return <EstimateForm key={task?.id || "new"} task={task} initial={initial} data={plan.data} />;
}
function EstimateForm({ task, data, initial }) {
  const existing = initial ?? data.estimates[task?.id];
  const [revision] = useState(data.revision),
    [kind, type] = useState(existing?.kind || ""),
    [minutes, plan] = useState(existing?.planned || 30),
    [actual, spent] = useState(existing?.spent || 0),
    [dirty, touch] = useState(!!initial);
  const stats = distribution(data.estimates, kind);
  const estimate = kind.trim()
    ? { kind: kind.trim(), planned: minutes, spent: task?.done ? actual : 0 }
    : null;
  return (
    <details className="task-estimate" onChange={() => touch(true)}>
      <summary><Timer size={15}/><span>{tr("유형과 소요 시간")}</span>
        {kind.trim() && <small>{kind.trim()} · {minutes}{tr("분")}</small>}
        <ChevronDown size={15}/>
      </summary>
      <div className="hz-box">
        <label>
          작업 유형
          <SuggestInput
            maxLength={80}
            items={Object.values(data.estimates).map(v=>v.kind)}
            value={kind}
            onValueChange={next => {type(next);touch(true);}}
            placeholder="예시 · 검토"
          />
        </label>
        <label>
          예상 시간(분)
          <input type="number" min={1} max={50000} value={minutes} onChange={(e) => plan(+e.target.value)} />
        </label>
        {task?.done ? (
          <label>
            실제 시간(분)
            <input
              type="number"
              min={0}
              max={50000}
              value={actual}
              onChange={(e) => spent(+e.target.value)}
            />
          </label>
        ) : (
          <small>완료 후 수정에서 실제 시간을 기록하세요.</small>
        )}
        {stats ? (
          <small>
            {tr("완료")} {stats.n}건 · 중간 50%는 {stats.low}–{stats.high}분 · 예상의 {stats.factor.toFixed(2)}
            배(중앙값) · 이번 권장 {Math.ceil(minutes * stats.factor)}{tr("분")}
          </small>
        ) : (
          <small>같은 유형의 실제 기록을 쌓으면 시간 범위를 추천합니다.</small>
        )}
        <input
          type="hidden"
          name="estimate-json"
          value={dirty ? JSON.stringify({ estimate, plan_revision: revision }) : ""}
        />
      </div>
    </details>
  );
}
export function ResumeButton() {
  const h = useCenter(),
    go = useGo(),
    [show, open] = useState(false);
  const v = h.desk?.prefs?.utility?.checkpoint;
  if (!v || h.forge.masked) return null;
  return (
    <>
      <button
        className="statusbar-widget"
        title={v.task + " · " + v.next}
        aria-label={tr("작업 재개")}
        onClick={() => open(true)}
      >
        <Play size={14} />
        <span>재개</span>
      </button>
      {show && (
        <Sheet title={tr("작업 재개")} close={() => open(false)}>
          <div className="hz-box">
            <small>{v.project}</small>
            <b>{v.task}</b>
            <span>다음 · {v.next}</span>
            {v.blocked && <small>막힌 이유 · {v.blocked}</small>}
            {v.position && <small>이전 위치 · {v.position}</small>}
            {v.app && (
              <button
                onClick={() => {
                  open(false);
                  go({ app: v.app, id: v.record, offset: v.offset });
                }}
              >
                문서 위치로 이동
              </button>
            )}
            <button
              onClick={() => {
                open(false);
                h.setPanel("세션");
              }}
            >
              재개 카드 편집
            </button>
            <button onClick={() => h.desk.configure({ checkpoint: null })}>카드 지우기</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
export function Checkpoint() {
  const h = useCenter(),
    old = h.desk?.prefs?.utility?.checkpoint;
  const [state, set] = useState(
    old || { task: "", next: "", blocked: "", project: "", app: "", position: "", offset: 0, record: "" },
  );
  const q = useQuery({ queryKey: ["continue", h.owner], queryFn: () => api("hub/continue") });
  const rows = q.data || [];
  const [source, choose] = useState("");
  return (
    <details className="hz-box">
      <summary>다음 접속 때 재개할 작업{old ? " · " + old.task : ""}</summary>
      {Object.entries({
        project: "프로젝트",
        task: "마지막 작업",
        next: "다음 한 단계",
        blocked: "막힌 이유",
        position: "문서 위치 메모",
      }).map(([k, title]) => (
        <label key={k}>
          {title}
          <input
            value={state[k]}
            maxLength={["blocked", "position"].includes(k) ? 200 : 80}
            onChange={(e) => set({ ...state, [k]: e.target.value })}
          />
        </label>
      ))}
      <Pick
        value={source}
        label="최근 문서 위치"
        empty={state.app ? appName(state.app) + " · 현재 연결" : "연결하지 않음"}
        items={rows.map((v) => ({ id: v.device, name: appName(v.app) + " · " + v.title }))}
        set={(value) => {
          const v = rows.find((x) => x.device === value);
          choose(value);
          set({
            ...state,
            app: v?.app || "",
            record: v?.item || "",
            position: v?.title?.slice(0, 200) || "",
            offset: v?.offset || 0,
          });
        }}
      />
      {state.app && (
        <button
          onClick={() => {
            choose("");
            set({ ...state, app: "", record: "", offset: 0 });
          }}
        >
          위치 연결 해제
        </button>
      )}
      <button
        disabled={!state.task.trim() || !state.next.trim() || h.desk.saving}
        onClick={() => h.desk.configure({ checkpoint: state })}
      >
        상단에 재개 카드 저장
      </button>
    </details>
  );
}
