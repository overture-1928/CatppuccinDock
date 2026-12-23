import {tr} from "../../../shared/lib/locale.js";
import {Review} from "../../workspace/teams/Review"
import { LiveSpace } from "./Continuity"
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "./useHub";
import { Picker, Remove } from "../appearance/Customize";
import { Section, QueryState } from "./Bridge";
import { useOps } from "./Desk";
import { useDocument } from "../../operations/services/Services";
import { api } from "../../../shared/lib/api";

function Editor({ space, refresh }) {
  const h = useCenter(),
    ops = useOps(),
    dates = useDocument("calendar");
  const [revision]=useState(space.revision), [entries, set] = useState(space.entries),
    [title, type] = useState(space.title),
    [members, change] = useState(space.members);
  const [person, name] = useState(""),
    [role, grant] = useState("view"),
    [draft, edit] = useState(null),
    [index, pick] = useState(-1);
  const own = space.role === "owner",
    canEdit = space.role !== "view";
  const choices = {
    북마크: h.links.filter((l) => !l.managed).map((l) => ({ title: l.title, detail: "", url: l.url })),
    위젯: h.widgets.map((w) => {
      const data = ops.data?.services[w.integration_id];
      const detail = data?.metrics
        ? Object.entries(data.metrics)
            .map(([k, v]) => k + " · " + v)
            .join("\n")
        : w.config?.text || w.config?.content || "";
      return { title: w.name, detail: String(detail).slice(0, 2000) };
    }),
    일정: dates.records.map((r) => ({
      title: r.title,
      detail: r.day + " " + r.time + " · " + r.minutes + "분 " + (r.place || ""),
    })),
    메모:[{title:"공동 메모",detail:""}],보드:[{title:"팀 보드",detail:""}],
    프로젝트: (h.extra.projects || []).map((p) => ({ title: p.name, detail: p.description })),
  };
  const [kind, select] = useState("북마크");
  function save() {
    h.perform(async () => {
      const data = { title, entries, revision };
      if (own && JSON.stringify(members) !== JSON.stringify(space.members)) data.members = members;
      const result = await write("rooms/" + space.owner + "/" + space.key, data, "PUT");
      await refresh(result.key);
    });
  }
  return (
    <>
      <div className="hc-row">
        <strong>{{ view: "열람", edit: "편집", owner: "소유자" }[space.role]}</strong>
        {revision!==space.revision&&<small>공유 자료가 변경되었습니다. 전체 편집 전에 다시 불러오세요.</small>}
        <button onClick={() => refresh(space.key)}>{tr("다시 불러오기")}</button>
      </div>
      {own && (
        <>
          <label>
            공간 이름
            <input maxLength={80} value={title} onChange={(e) => type(e.target.value)} />
          </label>
          {Object.entries(members).map(([user, perm]) => (
            <div className="hc-row" key={user}>
              {user} · {perm === "edit" ? "편집" : "열람"}
              <Remove
                label={tr("권한")}
                onClick={() => {
                  const next = { ...members };
                  delete next[user];
                  change(next);
                }}
              />
            </div>
          ))}
          <div className="hc-row">
            <input placeholder="사용자 이름" value={person} onChange={(e) => name(e.target.value)} />
            <select value={role} onChange={(e) => grant(e.target.value)}>
              <option value="view">{tr("열람")}</option>
              <option value="edit">{tr("편집")}</option>
            </select>
            <button
              disabled={!person.trim()}
              onClick={() => {
                change({ ...members, [person.trim()]: role });
                name("");
              }}
            >
              권한 지정
            </button>
          </div>
        </>
      )}
      <small>
        선택한 내용의 사본을 함께 편집합니다. 원본 연결과 권한은 공유되지 않습니다. 주소와 요약에 민감한
        정보가 없는지 확인하세요.
      </small>
      {entries.map((entry, i) => (
        <div className="hc-card" key={i}>
          <small>{entry.kind}</small>
          {entry.url ? (
            <a href={entry.url} target="_blank" rel="noreferrer">
              {entry.title}
            </a>
          ) : (
            <strong>{entry.title}</strong>
          )}
          {entry.detail && <pre>{entry.detail}</pre>}
          {canEdit && (
            <div className="hc-row">
              <button
                onClick={() => {
                  edit(entry);
                  pick(i);
                }}
              >
                내용 편집
              </button>
              <Remove
                label="공유 항목"
                onClick={() => {
                  edit(null);
                  set(entries.filter((_, n) => i !== n));
                }}
              />
            </div>
          )}
        </div>
      ))}
      {canEdit && (
        <>
          <div className="hc-pair">
            <label>
              항목 종류
              <select value={kind} onChange={(e) => select(e.target.value)}>
                {Object.keys(choices).map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <Picker
              label="공유할 항목"
              items={choices[kind].map((r, i) => ({ id: String(i), name: r.title }))}
              value=""
              onChange={(v) => {
                if (v) {
                  edit({ ...choices[kind][+v], kind });
                  pick(-1);
                }
              }}
            />
          </div>
          {draft && (
            <div className="hc-card">
              <label>
                표시 제목
                <input
                  value={draft.title}
                  maxLength={80}
                  onChange={(e) => edit({ ...draft, title: e.target.value })}
                />
              </label>
              {draft.url && <small>{draft.url}</small>}
              <label>
                공유 내용
                <textarea
                  maxLength={2000}
                  value={draft.detail}
                  onChange={(e) => edit({ ...draft, detail: e.target.value })}
                />
              </label>
              <div className="hc-row">
                <button onClick={() => edit(null)}>{tr("취소")}</button>
                <button
                  disabled={!draft.title.trim() || draft.title.length > 80}
                  onClick={() => {
                    set(index < 0 ? [...entries, draft] : entries.map((r, i) => (i === index ? draft : r)));
                    edit(null);
                  }}
                >
                  목록에 반영
                </button>
              </div>
            </div>
          )}
          <div className="hc-row">
            <button disabled={!!draft} className="hc-main" onClick={save}>
              공유 공간 저장
            </button>
            {own && (
              <Remove
                confirm
                label="공유 공간"
                onClick={() =>
                  h.perform(async () => {
                    await write("rooms/" + space.key + "?revision=" + space.revision, undefined, "DELETE");
                    await refresh("");
                  })
                }
              />
            )}
          </div>
        </>
      )}
    </>
  );
}
function Spaces() {
  const h = useCenter(),
    [id, pick] = useState(""),
    [title, set] = useState(""),
    [version, bump] = useState(0);
  const q = useQuery({
    queryKey: ["rooms", h.owner],
    queryFn: () => api("hub/rooms"),
    refetchOnWindowFocus: false,refetchInterval:id?2500:false,
  });
  const room = q.data?.find((r) => r.key === id);
  async function refresh(id) {
    await q.refetch();
    pick(id);
    bump((v) => v + 1);
  }
  return (
    <>
      <QueryState query={q} />
      <div className="hc-row">
        <input
          placeholder="새 공유 공간 이름"
          maxLength={80}
          value={title}
          onChange={(e) => set(e.target.value)}
        />
        <button
          disabled={!title.trim()}
          onClick={() =>
            h.perform(async () => {
              const r = await write("rooms", { title });
              set("");
              await refresh(r.key);
            })
          }
        >
          공간 만들기
        </button>
      </div>
      <Picker
        label="공유 공간 선택"
        items={(q.data || []).map((r) => ({ id: r.key, name: r.title }))}
        value={id}
        onChange={pick}
      />
      {room&&<Review key={"review-"+room.key} space={room} reload={q.refetch}/>}
      {room&&<LiveSpace key={room.key} space={room} reload={q.refetch}/>}
      {room && <Editor space={room} key={room.key + version} refresh={refresh} />}
    </>
  );
}
export function Together() {
  return (
    <Section name="공유 작업 공간">
      <Spaces />
    </Section>
  );
}
