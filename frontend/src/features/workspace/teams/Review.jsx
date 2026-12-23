import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { Pick } from "../../dock/panels/Shared";
import { Multi } from "../../dock/appearance/Customize";
import { usePlan } from "../usePlan";
import { format } from "../../studio/core";
import { workQueue } from "../../operations/monitoring/operations";

function locations(entry) {
  return [
    { id: "title", name: "제목 · " + entry.title, field: "title", value: entry.title },
    ...entry.detail.split("\n").flatMap((v, i) => {
      const item = {
        id: "line" + i,
        name: i + 1 + "행 · " + v.slice(0, 45),
        field: "detail",
        value: v,
        line: i,
      };
      return v.includes("|")
        ? [
            item,
            ...v
              .split("|")
              .map((value, j) => ({
                ...item,
                id: i + "-" + j,
                value,
                cell: j,
                name: i + 1 + "행 " + (j + 1) + "열 · " + value.slice(0, 45),
              })),
          ]
        : [item];
    }),
  ];
}
function Discuss({ space, data, send }) {
  const [card, pick] = useState(""),
    [pos, move] = useState("title"),
    [note, set] = useState(""),
    [change, propose] = useState(null),
    [hide, filter] = useState(true);
  const entry = space.entries.find((e) => e.id === card),
    items = entry ? locations(entry) : [],
    target = items.find((v) => v.id === pos);
  const reset = () => {
    propose(null);
    set("");
  };
  const add = async () => {
    if (
      await send("discuss", {
        entry: card,
        revision: space.revision,
        field: target.field,
        line: target.line,
        cell: target.cell,
        note,
        suggestion: change,
      })
    )
      reset();
  };
  return (
    <div className="fg">
      <Pick
        label="의견을 남길 카드"
        value={card}
        items={space.entries}
        empty="카드 선택"
        set={(id) => {
          pick(id);
          move("title");
          reset();
        }}
      />
      {entry && (
        <>
          <Pick
            label="내용 위치"
            value={pos}
            items={items}
            set={(v) => {
              move(v);
              reset();
            }}
          />
          <small>공유 내용에서 | 기호로 칸을 구분하면 한 칸만 선택할 수 있습니다.</small>
          <textarea
            placeholder="의견 또는 수정 사유"
            maxLength={600}
            value={note}
            onChange={(e) => set(e.target.value)}
          />
          {target && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={change != null}
                  onChange={(e) => propose(e.target.checked ? target.value : null)}
                />{" "}
                수정안 첨부
              </label>
              {change != null && (
                <input
                  aria-label="제안할 내용"
                  value={change}
                  maxLength={target.field === "title" ? 80 : 2000}
                  onChange={(e) => propose(e.target.value)}
                />
              )}
              <button disabled={!note.trim() || change === target.value} onClick={add}>
                의견 등록
              </button>
            </>
          )}
        </>
      )}
      <label>
        <input type="checkbox" checked={hide} onChange={(e) => filter(e.target.checked)} /> 남은 논의만
      </label>
      {data.threads
        .filter((t) => !hide || t.state === "open")
        .map((t) => (
          <Thread key={t.id} t={t} space={space} send={send} />
        ))}
    </div>
  );
}
function Thread({ t, space, send }) {
  const [reason, set] = useState("");
  const entry = space.entries.find((e) => e.id === t.entry);
  const original =
    entry &&
    locations(entry).find(
      (v) => v.field === t.field && (v.line ?? 0) === t.line && (v.cell ?? null) === t.cell,
    )?.value;
  const decide = async (action) => {
    if (await send("decide", { id: t.id, reason, action })) set("");
  };
  return (
    <div className="hc-card">
      <b>
        {t.title} · {t.field === "title" ? "제목" : t.line + 1 + "행"} {t.cell != null && t.cell + 1 + "열"}
      </b>
      <small>
        {t.author} · {format(t.at)}
      </small>
      <div className="bridge-copy">
        {t.before}
        {t.suggestion != null && " → " + (t.suggestion || "비우기")}
      </div>
      {original !== t.before && t.state === "open" && <small>원문 변경 · {original ?? "삭제됨"}</small>}
      <p>{t.note}</p>
      {t.replies.map((r, i) => (
        <small key={i}>
          {r.by} · {r.reason}
        </small>
      ))}
      {t.state === "open" ? (
        <>
          <input
            aria-label="답변 또는 처리 사유"
            maxLength={600}
            value={reason}
            onChange={(e) => set(e.target.value)}
          />
          <div className="hc-row">
            <button disabled={!reason.trim()} onClick={() => decide("reply")}>
              답변
            </button>
            {space.role === "owner" && t.suggestion != null && (
              <button disabled={!reason.trim() || original !== t.before} onClick={() => decide("accept")}>
                이 수정안 수락
              </button>
            )}
            {(space.role === "owner" || (space.role === "edit" && t.suggestion == null)) && (
              <button disabled={!reason.trim()} onClick={() => decide("close")}>
                논의 종료
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <small>
            {t.state === "accept" ? "수락" : "종료"} · {t.resolution.by} · {t.resolution.reason}
          </small>
          {space.role === "owner" && (
            <button onClick={async () => await askUser("종료한 논의를 지울까요?") && decide("remove")}>논의 삭제</button>
          )}
        </>
      )}
    </div>
  );
}
function Present({ space, path }) {
  const h = useCenter(),
    [follow, join] = useState(false),
    [card, pick] = useState(""),
    [error, note] = useState("");
  const q = useQuery({
    queryKey: ["speaker", path, h.owner],
    queryFn: () => api("hub/" + path + "/point"),
    refetchInterval: follow ? 500 : 3000,
    gcTime: 0,
  });
  const point = q.data,
    current = space.entries.find((e) => e.id === ((follow || point?.mine) && point ? point.card : card));
  const mouse = useRef(null),
    busy = useRef(false);
  async function signal(payload) {
    if (busy.current) return;
    busy.current = true;
    try {
      await write(path + "/point", payload);
      await q.refetch();
      note("");
    } catch (e) {
      note(e.message);
    } finally {
      busy.current = false;
    }
  }
  useEffect(() => {
    if (!point?.mine) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const newPos = mouse.current;
      if ((!newPos && Date.now() - last < 10000) || busy.current) return;
      mouse.current = null;
      last = Date.now();
      signal(newPos || { card: point.card, x: point.x, y: point.y });
    }, 200);
    return () => clearInterval(timer);
  }, [point?.mine, point?.card, point?.x, point?.y, path]);
  function move(e) {
    if (!point?.mine) return;
    const r = e.currentTarget.getBoundingClientRect();
    mouse.current = {
      card: point.card,
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  }
  const live = !!point && (follow || point.mine);
  return (
    <div className="fg">
      <small>
        참여자에게 이 공간의 카드 위치와 포인터만 전합니다. 발표 창을 닫고 35초가 지나면 자동 종료됩니다.
      </small>
      <div className="hc-row">
        {(!follow || point?.mine) && (
          <Pick
            label="살펴볼 카드"
            items={space.entries}
            empty="선택"
            value={point?.mine ? point.card : card}
            set={(value) => {
              pick(value);
              mouse.current = null;
              if (point?.mine) signal({ card: value || null });
            }}
          />
        )}
        {space.role !== "view" && !point && (
          <button disabled={!card} onClick={() => signal({ card })}>
            발표 시작
          </button>
        )}
        {point && (point.mine || space.role === "owner") && (
          <button onClick={() => signal({ card: null })}>발표 종료</button>
        )}
        {point && !point.mine && (
          <button onClick={() => join(!follow)}>{follow ? "독립 탐색" : "발표 따라가기"}</button>
        )}
      </div>
      {current && (
        <div className="hc-card" style={{ position: "relative", minHeight: 145 }} onPointerMove={move}>
          <b>{current.title}</b>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{current.detail}</pre>
          {live && (
            <span
              aria-label="발표 포인터"
              style={{
                position: "absolute",
                left: point.x * 100 + "%",
                top: point.y * 100 + "%",
                width: 12,
                height: 12,
                borderRadius: 12,
                pointerEvents: "none",
                background: "var(--peach,#fab387)",
                transform: "translate(-50%,-50%)",
                boxShadow: "0 0 0 5px #fab38740",
              }}
            />
          )}
        </div>
      )}
      {(error || q.error) && <small role="alert">{error || q.error.message}</small>}
    </div>
  );
}
function Shifts({ space, data, send }) {
  const h = useCenter(),
    plan = usePlan(h.owner),
    [receiver, to] = useState(""),
    [ids, choose] = useState([]),
    [hours, set] = useState(12);
  const tasks = h.today.tasks;
  const cutoff = Date.now() / 1000 - hours * 3600;
  const done = new Set(
    data.shifts
      .filter((s) => s.author === data.account)
      .flatMap((s) => s.items.filter((v) => v.seen).map((v) => v.kind + v.id)),
  );
  const options = [
    ...tasks.filter((t) => !t.done).map((t) => ({ id: t.id, kind: "할 일", title: t.name })),
    ...workQueue(h.events, tasks, h.desk.prefs.utility.responses)
      .filter((v) => v.at >= cutoff && !v.finished && v.category === "action")
      .map((v) => ({ id: v.id, kind: "경보", title: v.message })),
    ...(plan.data?.decisions || [])
      .filter((v) => v.when >= new Date(cutoff * 1000).toISOString().slice(0, 10))
      .map((v) => ({ id: v.id, kind: "결정", title: v.project + " · " + v.title })),
  ]
    .filter((v) => !done.has(v.kind + v.id))
    .map((v) => ({ ...v, id: String(v.id), title: v.title.slice(0, 400) }));
  const items = options.filter((v) => ids.includes(v.kind + v.id));
  return (
    <div className="fg">
      {space.role !== "view" && (
        <>
          <small>
            미완료 작업, 근무 중 경보와 결정일 기준 후보입니다. 보낼 제목은 공간의 모든 참여자가 볼 수
            있습니다.
          </small>
          <div className="hc-row">
            <label>
              근무 시간
              <input
                type="number"
                min={1}
                max={168}
                value={hours}
                onChange={(e) => set(Math.max(1, Math.min(168, +e.target.value)))}
              />
            </label>
            <input
              placeholder="다음 담당 계정"
              value={receiver}
              maxLength={80}
              onChange={(e) => to(e.target.value)}
            />
          </div>
          <Multi
            items={options.map((v) => ({ id: v.kind + v.id, name: v.kind + " · " + v.title }))}
            value={ids}
            set={choose}
            limit={40}
          />
          <button
            disabled={!items.length || !receiver.trim()}
            onClick={async () => {
              if (await send("handoff", { receiver, items })) choose([]);
            }}
          >
            {tr("선택한")} {items.length}건 인계
          </button>
        </>
      )}
      {data.shifts.map((s) => (
        <div className="hc-card" key={s.id}>
          <b>
            {s.author} → {s.receiver} · {format(s.at)}
          </b>
          {s.items.map((v, i) => (
            <div className="hc-row" key={i}>
              {v.kind} · {v.title}
              {v.seen ? (
                <small>확인 · {format(v.seen)}</small>
              ) : s.receiver === data.account ? (
                <button onClick={() => send("receipt", { sheet: s.id, item: i })}>인수 확인</button>
              ) : (
                <small>{tr("대기")}</small>
              )}
            </div>
          ))}
          {(space.role === "owner" || s.author === data.account) && (
            <button
              onClick={async () =>
                await askUser("확인 내역을 지우면 다음 인계 후보에 다시 포함됩니다. 정리할까요?") &&
                send("receipt", { sheet: s.id })
              }
            >
              인계 기록 정리
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
export function Review({ space, reload }) {
  const h = useCenter(),
    [tab, open] = useState("");
  const path = "review/" + space.owner + "/" + space.key;
  const q = useQuery({
    queryKey: ["review", h.owner, path],
    queryFn: () => api("hub/" + path),
    enabled: !!tab,
    gcTime: 0,
    refetchInterval: tab ? 4500 : false,
  });
  const send = (action, p) =>
    h.perform(async () => {
      await write(path + "/" + action, p);
      await q.refetch();
      if (action === "decide" && p.action === "accept") await reload();
    });
  const View = { "의견과 수정안": Discuss, "카드 발표": Present, "교대 인계": Shifts }[tab];
  return (
    <div className="fg">
      <div className="hc-row">
        {["의견과 수정안", "카드 발표", "교대 인계"].map((v) => (
          <button key={v} aria-pressed={tab === v} onClick={() => open(tab === v ? "" : v)}>
            {v}
          </button>
        ))}
      </div>
      {View &&
        (q.error ? (
          <small role="alert">{q.error.message}</small>
        ) : q.data ? (
          <View path={path} space={space} data={q.data} send={send} />
        ) : (
          <small>{tr("불러오는 중…")}</small>
        ))}
    </div>
  );
}
