import {ask as askUser} from "../../../shared/core/confirm";
import {language,tr} from "../../../shared/lib/locale.js";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter } from "../../dock/center/useHub";
import { Pick } from "../../dock/panels/Shared";
import { values } from "../../studio/core";
import { QueryState } from "../../dock/center/Bridge";

function Scope({ path }) {
  const h = useCenter();
  const q = useQuery({
    queryKey: ["access-preview", h.owner, path],
    queryFn: () => api("hub/steward/visibility/" + path),
    gcTime: 0,
    refetchInterval: 15000,
  });
  if (!q.data || q.isError) return <QueryState query={q} />;
  const { entries, app } = q.data;
  return (
    <div style={{ maxHeight: 240, overflow: "auto" }} className="fg">
      {entries?.map((v) => (
        <div key={v.id} className="hc-card">
          <b>
            {v.title} · {v.kind}
          </b>
          {v.detail && <p>{v.detail}</p>}
          {v.url && <small>{v.url}</small>}
          {(v.incident || v.annotation) && <pre>{JSON.stringify(v.incident || v.annotation, null, 2)}</pre>}
        </div>
      ))}
      {app && (
        <>
          <small>
            {tr("열")} {app.fields.length}{tr("개 ·")} {app.rows.length}{tr("행")}
          </small>
          {app.rows.map((r) => (
            <div key={r.id} className="hc-card">
              {values(app, r, [app]).map((c) => (
                <span key={c.f.id}>
                  {c.f.name} ·{" "}
                  {c.f.type === "image" && c.label ? (
                    <img src={c.label} alt={c.f.name} width={55} />
                  ) : (
                    c.label || "—"
                  )}
                </span>
              ))}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
export function Visibility() {
  const h = useCenter(),
    [item, pick] = useState(""),
    [who, set] = useState("");
  const q = useQuery({
    queryKey: ["visibility-map", h.owner],
    queryFn: () => api("hub/steward/visibility"),
    gcTime: 0,
    refetchInterval: 15000,
  });
  const data = q.data || [];
  const list = data
    .flatMap((v) => [v, ...v.entries.map((title) => ({ ...v, entry: title }))])
    .map((v, i) => ({
      ...v,
      value: v.id,
      id: v.kind + "-" + v.id + "-" + i,
      name:
        { app: "내 앱", room: "공유 공간", private: "개인 위키" }[v.kind] +
        " · " +
        v.name +
        (v.entry ? " / " + v.entry : ""),
    }));
  const current = list.find((v) => v.id === item);
  return (
    <details>
      <summary>문서와 앱의 공개 범위</summary>
      <QueryState query={q} />
      <div className="fg">
        <small>위키 원본과 공유 공간에 게시한 사본의 접근 경로는 서로 다릅니다.</small>
        <Pick
          label="확인할 자료"
          items={list}
          value={item}
          set={(id) => {
            pick(id);
            set("");
          }}
          empty="항목 선택"
        />
        {current &&
          (!current.viewers.length ? (
            <small>내 계정만 접근 가능</small>
          ) : (
            <>
              <small>
                {current.entry ? "공유 공간 → 모든 카드" : "직접 공유"} · 이름을 선택해 해당 사용자의 화면을
                확인하세요.
              </small>
              <div className="hc-row">
                {current.viewers.map((v) => (
                  <button key={v.uid} aria-pressed={who === v.uid} onClick={() => set(v.uid)}>
                    {v.name} · {v.mode === "edit" ? "편집" : v.mode === "selected" ? "지정 행·열" : "열람"}
                  </button>
                ))}
              </div>
              {current.viewers.some((v) => v.uid === who) && (
                <Scope path={current.kind + "/" + current.value + "/" + who} />
              )}
            </>
          ))}
      </div>
    </details>
  );
}
export function Departure({ uid }) {
  const [open, toggle] = useState(false),
    [to, pick] = useState({}),
    [busy, wait] = useState(false),
    [message, notify] = useState("");
  const path = "hub/steward/departure/" + uid;
  const q = useQuery({ queryKey: ["departure", uid], queryFn: () => api(path), enabled: open, gcTime: 0 });
  const d = q.data;
  const assign = async (v) => {
    const person = v.editors.find((u) => u.uid === to[v.kind + v.id]);
    if (
      !person ||
      !await askUser(
        language()==="en" ? "Transfer "+v.name+" to "+person.name+"? The current owner loses access immediately. This takes effect separately from saving the account." :
        v.name +
          "의 소유권을 " +
          person.name +
          "에게 지금 이전할까요? 기존 소유자의 접근은 종료됩니다. 이 작업은 계정 저장과 별도로 적용됩니다.",
      )
    )
      return;
    wait(true);
    try {
      await api(path, {
        method: "POST",
        body: JSON.stringify({ id: v.id, rev: v.rev, kind: v.kind, target: person.uid }),
      });
      notify(tr("공유 자료를 이전했습니다."));
    } catch (e) {
      notify(e.message);
    } finally {
      await q.refetch();
      wait(false);
    }
  };
  return (
    <details className="roster-audit" open={open} onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>{tr("사용 중지 전 공유 자료와 자동화 점검")}</summary>
      {open && (
        <div style={{ display: "grid", gap: 10, padding: "12px 0" }}>
          <QueryState query={q} />
          {d && (
            <>
              <b>
                {tr("자동화")} {d.flows} · {tr("진행 중")} {d.pending} · {tr("공개 링크와 훅")} {d.public.length}
              </b>
              {d.public.map((s, i) => (
                <small key={i}>
                  {s.kind} · {s.until ? new Date(s.until * 1000).toLocaleString() : tr("기한 없음")}
                </small>
              ))}
              <small>
                {tr("개인 자료와 자동화, 인증정보는 원 계정에 남습니다. 공개 링크는 계정 중지 전에 정리하세요. 공유 항목은 현재 편집자에게만 이전할 수 있습니다.")}
              </small>
              {d.shared.map((v) => (
                <div className="roster-transfer" key={v.kind + v.id}>
                  <b>
                    {v.name} · {tr(v.kind === "room" ? "공유 공간" : "내 앱")}
                  </b>
                  {v.editors.length ? (
                    <>
                      <label>{tr("새 담당자")}
                        <ThemeSelect label={tr("새 담당자")} placeholder={tr("편집자 선택")} disabled={busy}
                          options={v.editors.map(u=>({value:u.uid,label:u.name}))}
                          value={to[v.kind+v.id]}
                          onValueChange={target=>pick({...to,[v.kind+v.id]:target})}/>
                      </label>
                      <button className="secondary-button" type="button" disabled={!to[v.kind + v.id] || busy} onClick={() => assign(v)}>
                        {tr("소유권 이전")}
                      </button>
                    </>
                  ) : (
                    <p>{tr("활성 편집자가 없습니다.")}</p>
                  )}
                </div>
              ))}
            </>
          )}
          {message && <small role="status">{message}</small>}
        </div>
      )}
    </details>
  );
}
