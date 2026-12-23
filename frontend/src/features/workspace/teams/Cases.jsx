import {DateField} from "../../../shared/ui/DateField";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { Pick } from "../../dock/panels/Shared";
import { stamp, localStamp } from "../../dock/panels/logic";
import { newKey } from "../../studio/core";
import { api } from "../../../shared/lib/api";
import { QueryState } from "../../dock/center/Bridge";

const now = () => Math.floor(Date.now() / 1000);
const category = ["관측", "가설", "조치", "후속 작업", "인계", "결론"];
function report(entry) {
  const c = entry.incident;
  const action = (r) =>
    [
      stamp(r.at),
      r.kind,
      r.body,
      r.assignee,
      r.due,
      ["가설", "후속 작업"].includes(r.kind) ? (r.done ? "완료" : "미확인") : "",
    ]
      .filter(Boolean)
      .join(" · ");
  return [
    entry.title,
    c.service + " · " + c.problem + " · " + stamp(c.at),
    c.lead + " 담당 · " + (c.closed ? "종료" : "진행 중"),
    "다음 점검 " + (c.next_at ? stamp(c.next_at) : "미정"),
    "미확인 가설",
    ...c.log.filter((r) => !r.done && r.kind === "가설").map(action),
    "대응 기록",
    ...c.log.map(action),
    "공지 초안",
    entry.detail,
  ].join("\n");
}
function FollowUps({ rows }) {
  return rows.map((entry, i) => (
    <details key={i} className="hz-box" open={i === 0}>
      <summary>
        이전 대응 · {entry.title} · {stamp(entry.incident.at)}
      </summary>
      {entry.incident.log
        .filter((r) => r.kind === "후속 작업" || r.kind === "결론")
        .map((r, j) => (
          <small key={j}>
            {r.kind === "결론" ? "결론" : r.done ? "완료" : "미완료"} · {r.body} {r.assignee} {r.due}
          </small>
        ))}
    </details>
  ));
}
function Record({ entry, room, save, older }) {
  const h = useCenter(),
    c = entry.incident,
    editable = room.role !== "view";
  const [kind, pick] = useState("관측");
  const unresolved = c.log.filter((r) => r.kind === "가설" && !r.done);
  const pending = c.log.filter((r) => r.kind === "후속 작업" && !r.done);
  const update = (patch) => save({ ...entry, incident: { ...c, ...patch } });
  const toggle = (row) => update({ log: c.log.map((r) => (r === row ? { ...r, done: !r.done } : r)) });
  const [draft, type] = useState(null);
  const dirty = draft?.original !== undefined && draft.original !== entry.detail;
  return (
    <div className="dk-body">
      <strong>
        {entry.title} · {c.closed ? "종료" : "대응 중"}
      </strong>
      <small>
        {stamp(c.at)} · {c.service} · {c.problem} · {room.title} · {editable ? "편집" : "열람"}
      </small>
      <div className="hz-box">
        <strong>
          인계 · {c.lead} · 다음 점검 {c.next_at ? stamp(c.next_at) : "미정"}
        </strong>
        <small>
          미확인 가설 {unresolved.length}건 · 남은 작업 {pending.length}{tr("건")}
        </small>
        {unresolved.map((r, i) => (
          <span key={i}>{r.body}</span>
        ))}
        {editable && (
          <form
            key={c.lead + c.next_at}
            onSubmit={(e) => {
              e.preventDefault();
              const { lead, next } = Object.fromEntries(new FormData(e.currentTarget));
              update({
                lead,
                next_at: next ? Date.parse(next) / 1000 : null,
                log: [
                  ...c.log,
                  {
                    at: now(),
                    kind: "인계",
                    body: c.lead + " → " + lead + " · 다음 점검 " + (next || "미정"),
                  },
                ],
              });
            }}
          >
            <label>
              인계받을 담당자
              <input required name="lead" defaultValue={c.lead} maxLength={80} />
            </label>
            <label>
              다음 점검 시각
              <DateField
                name="next"
                type="datetime-local"
                defaultValue={c.next_at ? localStamp(c.next_at * 1000) : ""}
              />
            </label>
            <button>인계 기록</button>
          </form>
        )}
      </div>
      <FollowUps rows={older} />
      <div className="hz-box">
        <strong>장애 보고서 · 기록 {c.log.length}/80</strong>
        {c.log.map((r, i) => (
          <div key={i} className="hz-box">
            <small>
              {stamp(r.at)} · {r.kind} {r.assignee} {r.due}
              {!r.done && r.due && r.due < h.date ? " · 기한 초과" : ""}
            </small>
            <span>{r.body}</span>
            {["후속 작업", "가설"].includes(r.kind) && (
              <div className="hz-line">
                <button disabled={!editable} aria-pressed={r.done} onClick={() => toggle(r)}>
                  {r.done ? "완료 · 다시 열기" : r.kind === "가설" ? "가설 확인" : "작업 완료"}
                </button>
                {r.kind === "후속 작업" && !r.done && (
                  <button
                    onClick={() => {
                      h.setPanel("");
                      h.today.add(r.body.slice(0, 160), r.due);
                    }}
                  >
                    개인 할 일에 복사
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
        {editable && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              if (
                await update({
                  log: [...c.log, { kind, at: now(), ...Object.fromEntries(new FormData(form)) }],
                })
              )
                form.reset();
            }}
          >
            <Pick
              label="기록 종류"
              items={category.filter((k) => k !== "인계").map((id) => ({ id, name: id }))}
              value={kind}
              set={pick}
            />
            <label>
              기록 내용
              <textarea name="body" maxLength={600} required />
            </label>
            {kind === "후속 작업" && (
              <>
                <label>
                  작업 담당자
                  <input name="assignee" required maxLength={80} />
                </label>
                <label>
                  완료 기한
                  <DateField name="due" required type="date" />
                </label>
              </>
            )}
            <button disabled={c.log.length >= 80}>{tr("기록 추가")}</button>
          </form>
        )}
      </div>
      <label>
        공지 초안 · 전송되지 않음
        <textarea
          readOnly={!editable}
          maxLength={2000}
          value={draft?.body ?? entry.detail}
          onChange={(e) => type({ original: draft?.original ?? entry.detail, body: e.target.value })}
        />
      </label>
      {dirty && (
        <small>다른 편집자가 초안을 수정했습니다. 새 내용과 비교한 후 다시 작성하세요. {entry.detail}</small>
      )}
      <div className="hz-line">
        {editable && (
          <>
            <button
              disabled={!draft || dirty}
              onClick={async () => {
                if (await save({ ...entry, detail: draft.body })) type(null);
              }}
            >
              공지 초안 저장
            </button>
            {draft && <button onClick={() => type(null)}>초안 변경 취소</button>}
            <button onClick={() => update({ closed: !c.closed })}>
              {c.closed ? "다시 대응" : "장애 종료"}
            </button>
          </>
        )}
        <button
          onClick={() =>
            h.perform(() => navigator.clipboard.writeText(report(entry)), "보고서를 복사했습니다.")
          }
        >
          인계 보고서 복사
        </button>
      </div>
    </div>
  );
}

export function Cases() {
  const h = useCenter(),
    d = h.desk,
    seed = d.incident;
  const q = useQuery({
    queryKey: ["rooms", h.owner],
    queryFn: () => api("hub/rooms"),
    refetchInterval: 3000,
  });
  const [id, choose] = useState(""),
    [key, target] = useState("");
  const rooms = q.error ? [] : q.data || [];
  const items = rooms
    .flatMap((room) =>
      room.entries
        .filter((e) => e.incident)
        .map((e) => ({
          id: room.key + "-" + e.incident.id,
          name: (e.incident.closed ? "종료" : "진행") + " · " + e.title + " / " + room.title,
          entry: e,
          room,
        })),
    )
    .sort((a, b) => b.entry.incident.at - a.entry.incident.at);
  const active = items.find((a) => a.id === id) || (!seed && items[0]);
  const room = rooms.find((v) => v.key === key);
  const prior = items
    .filter(
      (v) =>
        v !== active &&
        v.entry.incident.problem === (seed?.problem || active?.entry.incident.problem) &&
        v.entry.incident.service === (seed?.service || active?.entry.incident.service),
    )
    .map((v) => v.entry);
  async function store(space, entries) {
    const data = space
      ? { revision: space.revision, title: space.title, entries }
      : { title: "장애 대응 · " + entries[0].title.slice(0, 65), entries };
    try {
      return await (space
        ? write("rooms/" + space.owner + "/" + space.key, data, "PUT")
        : write("rooms", data));
    } finally {
      await q.refetch();
    }
  }
  const save = (entry) =>
    h.perform(() =>
      store(
        active.room,
        active.room.entries.map((e) => (e === active.entry ? entry : e)),
      ),
    );
  return (
    <div className="dk-body">
      <QueryState query={q} />
      <small>열려 있는 동안 3초 간격으로 갱신합니다. 공유 공간은 세션에서 멤버를 관리합니다.</small>
      <details className="hz-box" key={seed?.title || "new"} open={!!seed || !items.length}>
        <summary>새 장애 기록</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const { title, service, problem, lead } = Object.fromEntries(new FormData(e.currentTarget));
            const incident = { id: newKey(), at: Math.floor(seed?.at || now()), service, problem, lead };
            const entry = { kind: "장애 대응", title, incident };
            h.perform(async () => {
              const result = await store(room, [...(room?.entries || []), entry]);
              choose(result.key + "-" + incident.id);
              target("");
              d.setIncident(null);
            });
          }}
        >
          <Pick
            label="기록할 공유 공간"
            items={rooms.filter((r) => r.role !== "view").map((r) => ({ id: r.key, name: r.title }))}
            set={target}
            value={key}
            empty="나만 보는 공간 새로 만들기"
          />
          {room && <small>아래 입력한 정보와 이후 기록은 이 공간의 멤버에게 공개됩니다.</small>}
          {Object.entries({
            title: "보고서 제목",
            service: "서비스 표시명",
            problem: "장애 유형",
            lead: "대응 담당자",
          }).map(([k, label]) => (
            <label key={k}>
              {label}
              <input required name={k} maxLength={80} defaultValue={seed?.[k]?.slice(0, 80) || ""} />
            </label>
          ))}
          <button disabled={!q.data || !!q.error || (!!key && !room)}>대응 시작</button>
        </form>
      </details>
      <Pick
        label="대응 중이거나 종료한 장애"
        items={items}
        value={active?.id || ""}
        set={(id) => {
          choose(id);
          d.setIncident(null);
        }}
        empty="보고서 선택"
      />
      {!active && <FollowUps rows={prior} />}
      {active && <Record key={active.id} entry={active.entry} room={active.room} save={save} older={prior} />}
    </div>
  );
}
