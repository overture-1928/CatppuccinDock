import { ClipboardCheck, RefreshCw } from "lucide-react";
import { FailureScreen, Loading } from "../../../app/Status";
import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { useGo } from "../../dock/center/Bridge";
import { useDocument } from "../../dock/insights/Personal";
import { Pick } from "../../dock/panels/Shared";
export function Track({ token }) {
  const q = useQuery({
    queryKey: ["public-ticket", token],
    queryFn: () => api("hub/forms/track", { headers: { "X-Dock-Ticket": token } }),
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
  });
  if(q.isError || (!q.data && q.isPaused))return <FailureScreen title="진행 상황을 불러오지 못했습니다."
    expired="유효하지 않거나 만료된 조회 링크입니다." error={q.error} paused={q.isPaused} retry={q.refetch}/>;
  if(!q.data)return <Loading label="확인 중…"/>;
  return <main className="public-page">
    <section className="public-panel">
      <div className="public-heading"><span className="public-symbol"><ClipboardCheck size={22}/></span>
        <h1>{tr("요청 진행 상황")}</h1></div>
      <b>{tr("접수 번호 ·")} {q.data.number}</b>
      <p className="public-stage" role="status">{tr("처리 단계 ·")} {q.data.stage}</p>
      <small>{tr("조회 만료 ·")} {new Date(q.data.expires*1000).toLocaleDateString()}</small>
      <button className="public-action" disabled={q.isFetching} onClick={()=>q.refetch()}>
        <RefreshCw size={15}/>{tr(q.isFetching?"확인 중…":"새로고침")}
      </button>
    </section>
  </main>;
}
export function TicketDesk({ app }) {
  const h = useCenter(),
    q = useQuery({
      queryKey: ["tickets", h.owner, app.id],
      queryFn: () => api("hub/forms/tickets/" + app.id),
      refetchInterval: 30000,
    });
  if (!q.data?.length) return q.isError ? <small>{q.error.message}</small> : null;
  return (
    <details>
      <summary>요청별 처리 현황 · {q.data.length}{tr("건")}</summary>
      {q.data.map((v) => (
        <Ticket key={v.revision} record={v} refresh={q.refetch} />
      ))}
    </details>
  );
}
function Ticket({ record: v, refresh }) {
  const go = useGo(),
    qc = useQueryClient(),
    h = useCenter(),
    [msg, say] = useState(""),
    [busy, lock] = useState(false);
  async function save(data) {
    lock(true);
    try {
      await write("forms/tickets/" + v.app + "/" + v.id, { ...data, revision: v.revision }, "PUT");
      for (const k of ["workspace", "orbit", "workspace-index"])
        qc.invalidateQueries({ queryKey: [k, h.owner] });
      await refresh();
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <section className="hz-box">
      <b>
        {v.number} · {v.stage} {v.title || ""}
      </b>
      {v.stage === "승인" && <Dispatch save={save} busy={busy} />}
      <div className="hz-line">
        {v.board && <button onClick={() => go({ app: "kanban", id: v.board })}>칸반 열기</button>}
        {v.event && <button onClick={() => go({ app: "calendar", id: v.event })}>일정 열기</button>}
        {v.asset && <button onClick={() => go({ app: "assets", id: v.asset })}>{tr("관련 자산")}</button>}
        {v.enabled && (
          <button
            disabled={busy}
            onClick={async () => {
              if (await askUser("요청자의 조회 링크를 종료할까요?")) save({ revoke: true });
            }}
          >
            조회 종료
          </button>
        )}
      </div>
      <small role="status">{msg}</small>
    </section>
  );
}
function Dispatch({ save, busy }) {
  const [title, type] = useState(""),
    [date, select] = useState(""),
    [time, pick] = useState("09:00"),
    [asset, link] = useState("");
  const assets = useDocument("assets");
  return (
    <div className="fg">
      <input
        placeholder="내부 처리 제목"
        value={title}
        maxLength={80}
        onChange={(e) => type(e.target.value)}
      />
      <label>
        일정 연결 · 선택
        <DateField type="date" value={date} onChange={(e) => select(e.target.value)} />
      </label>
      {date && <DateField type="time" value={time} onChange={(e) => pick(e.target.value)} />}
      <Pick label={tr("관련 자산")} value={asset} set={link} items={assets.rows} empty="없음" />
      <button
        disabled={busy || !title.trim()}
        onClick={() => save({ title, date, time, asset: asset || null })}
      >
        칸반에 등록하고 연결
      </button>
      <small>요청자는 칸반의 단계만 확인할 수 있습니다.</small>
    </div>
  );
}
