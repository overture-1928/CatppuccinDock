import {ask} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter } from "../center/useHub";
import { newKey } from "../../studio/core";
import { Sheet } from "../panels/Shared";
import { MemberPicker, rowTitle, userStatus, userTitle } from "../../settings/components/Directory";
import { PanelsTopLeft } from "lucide-react";
const flip = (list, v) => (list.includes(v) ? list.filter((k) => k !== v) : [...list, v]);
export function ManagePortal({ users, links }) {
  const [msg, say] = useState(""),
    [draft, set] = useState(null);
  useEffect(() => {
    api("admin/library/portal")
      .then(set)
      .catch((e) => say(e.message));
  }, []);
  const sections = draft?.sections || [];
  function patch(v, data) {
    set({ ...draft, sections: sections.map((r) => (v === r ? { ...r, ...data } : r)) });
    say("");
  }
  async function publish() {
    try {
      const d = await api("admin/library/portal", { method: "PUT", body: JSON.stringify(draft) });
      set(d);
      say(
        d.sections.length
          ? tr("공용 독을 게시했습니다. 회원별 허용 링크만 표시됩니다.")
          : tr("공용 독 게시를 종료했습니다."),
      );
    } catch (e) {
      say(e.message);
    }
  }
  return (
    <details className="settings-card hz-family settings-form">
      <summary>{tr("회원별 공용 독 배포")}</summary>
      <small>
        {tr("고정 영역과 회원이 이름·표시 여부를 바꿀 수 있는 영역을 나눕니다. 링크를 빼거나 권한을 회수하면 다음 조회부터 숨겨집니다.")}
      </small>
      {draft && (
        <>
          <label>
            {tr("공용 독 이름")}
            <input
              maxLength={80}
              value={draft.name}
              onChange={(e) => set({ ...draft, name: e.target.value })}
            />
          </label>
          {sections.map((v, i) => (
            <section key={v.id} className="hz-box">
              <label>
                {tr("영역 이름")}
                <input value={v.title} maxLength={80} onChange={(e) => patch(v, { title: e.target.value })} />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={v.flexible}
                  onChange={(e) => patch(v, { flexible: e.target.checked })}
                />
                {tr("회원 편집 허용")}
              </label>
              <details>
                <summary>{tr("수신 회원")} · {v.users.length || tr("전체")}</summary>
                <MemberPicker rows={users} name={userTitle} hint={userStatus}
                  value={v.users} change={ids=>patch(v,{users:ids})} limit={128}
                  label="수신 회원 검색" empty={tr("표시할 사용자가 없습니다.")}/>
                {!v.users.length && <small>{tr("선택한 회원이 없으면 전체 회원에게 표시됩니다.")}</small>}
              </details>
              <details>
                <summary>{tr("공개 링크")} · {v.links.length}{tr("개")}</summary>
                <MemberPicker rows={links.filter(r=>r.published)} name={rowTitle} hint={link=>link.source_name}
                  value={v.links} change={ids=>patch(v,{links:ids})} limit={40}
                  label="영역에 넣을 링크 검색" empty={tr("공개 링크 관리에서 먼저 링크를 공개하세요.")}/>
                {v.links.some((k) => !links.some((r) => r.id === k && r.published)) && (
                  <button className="secondary-button"
                    type="button"
                    onClick={() =>
                      patch(v, { links: v.links.filter((k) => links.some((r) => r.id === k && r.published)) })
                    }
                  >
                    {tr("공개 종료된 항목 제외")}
                  </button>
                )}
              </details>
              <div className="inline-actions">
              <button className="secondary-button"
                type="button"
                disabled={!i}
                onClick={() => {
                  const a = sections.slice();
                  a.splice(i, 1);
                  a.splice(i - 1, 0, v);
                  set({ ...draft, sections: a });
                }}
              >
                {tr("위로")}
              </button>
              <button className="secondary-button danger"
                type="button"
                onClick={() => set({ ...draft, sections: sections.filter((r) => r !== v) })}
              >
                {tr("영역 제거")}
              </button>
              </div>
            </section>
          ))}
          <button className="secondary-button"
            type="button"
            disabled={sections.length>=20}
            onClick={() =>
              set({
                ...draft,
                sections: [
                  ...sections,
                  { id: newKey(), title: tr("새 영역"), links: [], flexible: false, users: [] },
                ],
              })
            }
          >
            {tr("공용 영역 추가")}
          </button>
          <button className={sections.length ? "primary-button" : "secondary-button danger"}
            type="button"
            disabled={!draft.name.trim() || sections.some((r) => !r.title.trim() || !r.links.length)}
            onClick={async () => {
              if (sections.length || await ask(tr("모든 회원의 공용 독을 회수할까요?"))) publish();
            }}
          >
            {sections.length ? tr("공용 구조 게시") : tr("공용 독 회수")}
          </button>
        </>
      )}
      <small role="status">{msg}</small>
    </details>
  );
}
export function PortalButton() {
  const h = useCenter(),
    [open, set] = useState(false);
  const q = useQuery({
    queryKey: ["common-portals", h.owner],
    queryFn: () => api("library/portals"),
    enabled: !!h.ready && !h.forge.masked,
    refetchInterval: 60000,
    staleTime: 20000,
  });
  if (h.forge.masked || q.isError || !q.data?.length) return null;
  const pending = q.data.some((v) => v.revision !== v.accepted);
  return (
    <>
      <button className="statusbar-widget" aria-label={tr("공용 독")} onClick={() => set(true)}>
        <PanelsTopLeft size={14} />
        <span>공용{pending ? " · 새 버전" : ""}</span>
      </button>
      {open && (
        <Sheet title={tr("공용 독")} close={() => set(false)}>
          {q.data.map((v) => (
            <Personal key={v.owner + v.current + v.revision} data={v} />
          ))}
        </Sheet>
      )}
    </>
  );
}
function Personal({ data }) {
  const h = useCenter(),
    qc = useQueryClient(),
    [aliases, name] = useState(data.aliases),
    [hidden, hide] = useState(data.hidden),
    [err, say] = useState(""),
    [busy, lock] = useState(false);
  async function save(accept = false, leave = false) {
    lock(true);
    const keys = new Set(
      (accept ? data.sections : data.applied)
        .filter((s) => s.flexible)
        .flatMap((s) => s.links.map((r) => r.id)),
    );
    const body = {
      accept,
      leave,
      aliases: Object.fromEntries(Object.entries(aliases).filter(([k]) => keys.has(k))),
      hidden: hidden.filter((k) => keys.has(k)),
      current: data.current,
      revision: data.revision,
    };
    try {
      await api("library/portals/" + data.owner, { method: "PUT", body: JSON.stringify(body) });
      await qc.invalidateQueries({ queryKey: ["common-portals", h.owner] });
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="fg">
      <strong>{data.name}</strong>
      {data.revision !== data.accepted && (
        <details open={!data.applied.length}>
          <summary>공용 변경 검토</summary>
          <small>개인 북마크·위젯은 유지합니다. 변경된 영역만 확인하고 적용하세요.</small>
          {data.sections.map((s) => {
            const old = data.applied.find((r) => r.id === s.id);
            return (
              <div className="hz-box" key={s.id}>
                <b>
                  {old && old.title !== s.title ? old.title + " → " : ""}
                  {s.title} · {s.flexible ? "편집 가능" : "고정"}
                </b>
                {s.links.map((v) => (
                  <small key={v.id}>
                    {old?.links.some((r) => r.id === v.id) ? "유지" : "추가"} · {v.name} · {v.url}
                  </small>
                ))}
              </div>
            );
          })}
          <button disabled={busy} onClick={() => save(true)}>
            공용 변경 적용
          </button>
        </details>
      )}
      {data.applied.map((s) => (
        <section className="hz-box" key={s.id}>
          <b>{s.title}</b>
          <div className="hz-line">
            {s.links
              .filter((v) => !hidden.includes(v.id))
              .map((v) => (
                <a key={v.id} href={v.url} target="_blank" rel="noopener noreferrer">
                  {aliases[v.id] || v.name} ↗
                </a>
              ))}
          </div>
          {s.flexible && (
            <details>
              <summary>내 표시 설정</summary>
              {s.links.map((v) => (
                <div key={v.id} className="hz-line">
                  <label>
                    <input
                      type="checkbox"
                      checked={!hidden.includes(v.id)}
                      onChange={() => hide(flip(hidden, v.id))}
                    />
                    {v.name}
                  </label>
                  <input
                    placeholder="내 별칭"
                    value={aliases[v.id] || ""}
                    maxLength={120}
                    onChange={(e) => name({ ...aliases, [v.id]: e.target.value })}
                  />
                </div>
              ))}
              <button disabled={busy} onClick={() => save()}>
                표시 설정 저장
              </button>
            </details>
          )}
        </section>
      ))}
      {data.accepted && (
        <button disabled={busy} onClick={() => save(false, true)}>
          내 적용 해제
        </button>
      )}
      <small role="alert">{err}</small>
    </div>
  );
}
