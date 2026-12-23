import { Clipboard, Check, ClipboardList, ArrowUpRight } from "lucide-react";
import { FailureScreen, Loading } from "../../../app/Status";
import {FormInput} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { TicketDesk } from "./Tickets";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { Multi } from "../../dock/appearance/Customize";
import { Pick } from "../../dock/panels/Shared";
import { useCenter } from "../../dock/center/useHub";
import { QueryState } from "../../dock/center/Bridge";
import { recordName, format } from "../../studio/core";
import { simple, shown, invalidValue } from "../../widgets/templates/forms";
function useInbox(topic) {
  const h = useCenter(),
    path = "hub/forms/" + topic;
  const q = useQuery({
    queryKey: ["forms", h.owner, topic],
    queryFn: () => api(path),
    gcTime: 0,
    refetchInterval: 30000,
  });
  const send = (method, p, suffix = "", after) =>
    h.perform(async () => {
      const result = await api(path + suffix, { method, body: p && JSON.stringify(p) });
      await q.refetch();
      if (after) await after(result);
    });
  return { q, data: q.data || {}, send, h };
}
export function Intake({ app }) {
  const { q, data, send, h } = useInbox("request/" + app.id);
  const [token, remember] = useState(""),
    [fields, pick] = useState([]),
    [title, name] = useState(""),
    [days, life] = useState(7),
    [limit, cap] = useState(10);
  const active = data.enabled && data.expires * 1000 > Date.now() && data.count < data.limit;
  const qc = useQueryClient();
  const review = (id, accept) =>
    send("POST", { id, accept }, "", () => {
      qc.invalidateQueries({ queryKey: ["tickets", h.owner, app.id] });
      return accept && h.forge.refresh();
    });
  return (
    <div className="fg">
      <QueryState query={q} />
      <small>
        선택한 질문과 선택지만 공개합니다. 링크를 가진 사람은 로그인 없이 제출할 수 있습니다. 승인하면 연결된
        자동화가 실행됩니다.
      </small>
      {data.title && (
        <div className="hc-row">
          <b>
            {data.title} · {data.count}/{data.limit}{tr("건")}
          </b>
          <small>
            {format(data.expires)} {active ? "마감" : "종료"}
          </small>
          {active && <button onClick={() => send("DELETE", null, "", () => remember(""))}>접수 중지</button>}
        </div>
      )}
      {token && active && (
        <label>
          요청 링크 · 발급한 지금만 표시
          <input readOnly value={appUrl() + "#form=" + token} onFocus={(e) => e.target.select()} />
        </label>
      )}
      {!active && !data.queue?.length && (
        <>
          <label>
            공개 제목
            <input value={title} maxLength={80} onChange={(e) => name(e.target.value)} />
          </label>
          <Multi items={app.fields.filter(simple)} value={fields} set={pick} />
          <div className="hc-row">
            <label>
              유효 일수
              <input type="number" min="1" max="90" value={days} onChange={(e) => life(+e.target.value)} />
            </label>
            <label>
              제출 한도
              <input type="number" min="1" max="200" value={limit} onChange={(e) => cap(+e.target.value)} />
            </label>
            <button
              disabled={!q.data || !fields.length || !title.trim()}
              onClick={() => send("PUT", { title, fields, days, limit }, "", (r) => remember(r.token))}
            >
              제출 링크 발급
            </button>
          </div>
        </>
      )}
      <TicketDesk app={app} />
      {data.queue?.map((r) => (
        <div key={r.id} className="fg-record">
          <b>
            {r.number} · {format(r.at)} · 검토 대기
          </b>
          {data.fields.map((f) => (
            <span key={f.id}>
              {f.name} · {r.values[f.id] || "—"}
            </span>
          ))}
          <div className="hc-row">
            <button onClick={() => review(r.id, true)}>승인하고 기록 추가</button>
            <button onClick={async () => await askUser("이 응답을 폐기할까요?") && review(r.id, false)}>응답 폐기</button>
          </div>
        </div>
      ))}
    </div>
  );
}
const blank = () => ({ title: "", handler: "", evidence: "" });
function Design({ app, data, send }) {
  const [steps, build] = useState(
      data.steps?.map(({ title, handler, evidence }) => ({ title, handler, evidence })) || [blank()],
    ),
    [fields, pick] = useState(data.fields || []);
  return (
    <details>
      <summary>절차와 공개 열 설정</summary>
      <small>
        담당자에게 선택한 열과 앞 단계의 처리 이력을 공개합니다. 변경은 새로 보낸 요청부터 적용됩니다.
      </small>
      <Multi items={app.fields.filter(simple)} value={fields} set={pick} />
      {steps.map((v, i) => (
        <div className="hc-row" key={i}>
          <b>{i + 1}</b>
          {Object.entries({ title: "단계 이름", handler: "담당 계정", evidence: "필요한 자료 · 선택" }).map(
            ([k, label]) => (
              <input
                key={k}
                placeholder={label}
                value={v[k]}
                maxLength={80}
                onChange={(e) => build(steps.map((s, n) => (n === i ? { ...s, [k]: e.target.value } : s)))}
              />
            ),
          )}
          <button disabled={steps.length < 2} onClick={() => build(steps.filter((_, n) => i !== n))}>
            {tr("단계 제거")}
          </button>
        </div>
      ))}
      <div className="hc-row">
        <button disabled={steps.length >= 12} onClick={() => build([...steps, blank()])}>
          단계 추가
        </button>
        <button
          disabled={!fields.length || steps.some((v) => !v.title.trim() || !v.handler.trim())}
          onClick={() => send("PUT", { steps, fields })}
        >
          절차 저장
        </button>
      </div>
    </details>
  );
}
function Trail({ item }) {
  return item.history.map((s, i) => (
    <small key={i}>
      {s.step} · {s.by} · {format(s.at)} {s.evidence}
    </small>
  ));
}
export function Stages({ app }) {
  const { q, data, send } = useInbox("stages/" + app.id);
  const [row, choose] = useState("");
  const records = app.rows.map((r) => ({ id: r.id, name: recordName(r, app) }));
  return (
    <div className="fg">
      <QueryState query={q} />
      {q.data && <Design app={app} data={data} send={send} />}
      {data.steps && (
        <>
          <small>{data.steps.map((s) => s.title + " · " + s.handler).join(" → ")}</small>
          <div className="hc-row">
            <Pick items={records} value={row} set={choose} label="보낼 행" empty="기록 선택" />
            <button disabled={!row} onClick={() => send("POST", null, "/" + row)}>
              처리 요청
            </button>
          </div>
        </>
      )}
      {data.items?.map((v) => (
        <div key={v.id} className="fg-record">
          <strong>
            {records.find((r) => r.id === v.row)?.name || "삭제된 기록"} · {v.steps[v.index]?.title || "완료"}
          </strong>
          {data.stale.includes(v.id) && <small>원본 변경 · 이전 요청은 회수한 뒤 다시 보내세요.</small>}
          <Trail item={v} />
          <button
            onClick={async () => await askUser("이 요청과 처리 이력을 지울까요?") && send("DELETE", null, "/" + v.id)}
          >
            요청 회수
          </button>
        </div>
      ))}
    </div>
  );
}
export function Assigned() {
  const { q, send } = useInbox("assigned");
  const [draft, set] = useState({});
  if (!q.data?.length && !q.error) return null;
  return (
    <details>
      <summary>내 처리 요청 · {q.data?.length || 0}</summary>
      <QueryState query={q} />
      {q.data?.map((t) => (
        <div key={t.id} className="fg-record">
          <b>
            {t.by} · {t.app} · {t.step.title}
          </b>
          {t.values.map((v, i) => (
            <span key={i}>
              {v.name} · {v.value || "—"}
            </span>
          ))}
          <Trail item={t} />
          <label>
            {t.step.evidence || "처리 메모"}
            <input
              maxLength={800}
              value={draft[t.id] || ""}
              onChange={(e) => set({ ...draft, [t.id]: e.target.value })}
            />
          </label>
          <button
            disabled={!!t.step.evidence && !draft[t.id]?.trim()}
            onClick={() =>
              send(
                "POST",
                { index: t.index, evidence: draft[t.id] || "" },
                "/" + t.owner + "/" + t.key + "/" + t.id,
                () => set({ ...draft, [t.id]: "" }),
              )
            }
          >
            단계 완료
          </button>
        </div>
      ))}
    </details>
  );
}
export function PublicForm({ token }) {
  const headers = { "X-Dock-Form": token };
  const q = useQuery({
    queryKey: ["public-intake", token],
    queryFn: () => api("hub/forms/send", { headers }),
    gcTime: 0,
  });
  const [v, set] = useState({}),
    [error, show] = useState(""),
    [done, finish] = useState(false),
    [busy, wait] = useState(false);
  const fields = q.data?.fields || [],
    ids = shown(fields, v),
    list = fields.filter((f) => ids.has(f.id));
  const [copyState,copied]=useState("");
  const submit = async (e) => {
    e.preventDefault();
    if(busy)return;
    show("");
    wait(true);
    try {
      const result = await api("hub/forms/send", {
        method: "POST",
        headers,
        body: JSON.stringify({
          tracking: true,
          values: Object.fromEntries(list.map((f) => [f.id, v[f.id] || ""])),
        }),
      });
      finish(result);
      set({});
    } catch (e) {
      show(e.message);
    } finally {
      wait(false);
    }
  };
  if(!done && (q.isError || q.isPaused))return <FailureScreen title="양식을 불러오지 못했습니다."
    expired="유효하지 않거나 만료된 제출 링크입니다." retry={q.refetch} error={q.error} paused={q.isPaused}/>;
  if(!done && !q.data)return <Loading label="질문을 불러오는 중…"/>;
  const required=list.filter(f=>f.required);
  const complete=required.filter(f=>!invalidValue(f,v[f.id])).length;
  const ticket=done ? appUrl()+"#ticket="+encodeURIComponent(done.token) : "";
  async function copyLink(){
    try{
      await navigator.clipboard.writeText(ticket);
      copied("복사했습니다.");
    }catch{
      const input=document.getElementById("receipt-link");
      input?.focus();input?.select();
      copied("선택한 링크를 직접 복사하세요.");
    }
  }
  return <main className="public-page">
    <section className="public-panel">
      <div className="public-heading">
        <span className="public-symbol">{done?<Check size={22}/>:<ClipboardList size={22}/>}</span>
        <h1>{q.data?.title || tr("응답 제출")}</h1>
      </div>
      {done ? (
        <div className="public-receipt">
          <p role="status">{tr("제출을 마쳤습니다. 이 창을 닫아도 됩니다.")}</p>
          <strong>{tr("접수 번호 ·")} {done.number}</strong>
          <a className="public-action" href={ticket}>{tr("진행 상태 확인")}<ArrowUpRight size={16}/></a>
          <small>{tr("조회 링크를 가진 사람은 요청 상태를 볼 수 있습니다. 링크를 안전한 곳에 보관하세요.")}</small>
          <div className="receipt-link">
            <input id="receipt-link" aria-label={tr("내 요청 조회 링크")} readOnly
              onFocus={e=>e.target.select()} onClick={e=>e.target.select()} value={ticket}/>
            <button type="button" onClick={copyLink}><Clipboard size={15}/>{tr("링크 복사")}</button>
          </div>
          <small aria-live="polite">{copyState && tr(copyState)}</small>
        </div>
      ) : (
        <form className="settings-form" onSubmit={submit}>
          <div className="public-form-meta">
            <small>{format(q.data.expires)}{tr("까지 · 답변은 요청한 계정만 검토합니다.")}</small>
            {required.length>0 && <span aria-live="polite">{tr("필수 항목")} {complete} / {required.length}</span>}
          </div>
          {list.map((f,i)=>{
            const value=v[f.id]??"";
            const issue=value && invalidValue(f,value);
            const props={id:"answer-"+i, value,required:!!f.required,disabled:busy,
              "aria-label":f.name,"aria-invalid":!!issue,"aria-describedby":issue?"error-"+i:undefined,
              onChange:e=>set({...v,[f.id]:e.target.value})};
            return <div key={f.id} className="public-field">
              <label htmlFor={props.id}>{f.name}{f.required && <span aria-hidden="true"> *</span>}</label>
              {["check","select"].includes(f.type) ?
                <select {...props}>
                  <option value="">{tr("선택")}</option>
                  {f.type==="check" ? <><option value="1">{tr("예")}</option><option value="0">{tr("아니요")}</option></> :
                    f.option.split(",").map((o,n)=><option key={n}>{o}</option>)}
                </select> :
                <FormInput type={f.type} maxLength={4000} step="any" {...props}/>}
              {issue && <small id={"error-"+i}>{tr(issue)}</small>}
            </div>;
          })}
          {error && <p role="alert">{error}</p>}
          <button className="public-action" disabled={busy || list.some(f=>invalidValue(f,v[f.id])) || !list.some(f=>v[f.id]?.trim())}>
            {tr(busy?"제출 중…":"응답 제출")}
          </button>
        </form>
      )}
    </section>
  </main>;
}
