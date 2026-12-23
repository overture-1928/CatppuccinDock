import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter, write } from "../../dock/center/useHub";
import { Pick } from "../../dock/panels/Shared";
import { stamp, localStamp } from "../../dock/panels/logic";
import { won } from "../../apps/math";
import { useDocument } from "../../dock/insights/Personal";

const member = (data, key) => data.members[key]?.name || "이전 참여자";
function Expenses({ data, act, busy, owner }) {
  const ledger = useDocument("ledger");
  const [entry, choose] = useState(""),
    [title, name] = useState(""),
    [amount, price] = useState(0),
    [weights, split] = useState({}),
    [paid, allocate] = useState({});
  const people = Object.keys(data.members),
    shares = Object.fromEntries(people.map((id) => [id, weights[id] ?? 1]));
  const sum = people.reduce((n, id) => n + (paid[id] || 0), 0);
  const entries = ledger.rows
    .filter((r) => r.kind === "지출")
    .map((v) => ({ ...v, name: v.day + " · " + v.title + " " + won(v.amount) }));
  function fill(value) {
    price(value);
    allocate({ [data.me]: value });
  }
  return (
    <>
      <small>
        공유할 지출만 고르세요. 내역 제목·금액·분담과 선결제 금액이 참여자에게 표시됩니다. 정산 확인은 기록만
        남깁니다.
      </small>
      <Pick
        label="내 가계부에서 복사"
        items={entries}
        empty="직접 입력"
        value={entry}
        set={(id) => {
          choose(id);
          const v = entries.find((r) => r.id === id);
          name(v?.title?.slice(0, 80) || "");
          fill(v?.amount || 0);
        }}
      />
      <input
        placeholder="공유 지출 이름"
        value={title}
        maxLength={80}
        onChange={(e) => name(e.target.value)}
      />
      <label>
        공유 금액
        <input type="number" min={1} value={amount} onChange={(e) => fill(+e.target.value)} />
      </label>
      {people.map((id) => (
        <div className="hz-box" key={id}>
          <b>{member(data, id)}</b>
          <div className="hz-line">
            <label>
              분담 비율
              <input
                type="number"
                min={0}
                value={shares[id]}
                onChange={(e) => split({ ...weights, [id]: +e.target.value })}
              />
            </label>
            <label>
              선결제(원)
              <input
                type="number"
                min={0}
                value={paid[id] || 0}
                onChange={(e) => allocate({ ...paid, [id]: +e.target.value })}
              />
            </label>
          </div>
        </div>
      ))}
      <small>
        선결제 합계 {won(sum)} / {won(amount)}
      </small>
      <button
        disabled={
          busy || !title.trim() || !amount || sum !== amount || !Object.values(shares).some((n) => n > 0)
        }
        onClick={async () => {
          if (await act({ action: "bill", title, amount, weights: shares, paid })) {
            name("");
            fill(0);
            choose("");
          }
        }}
      >
        이 지출만 공동 장부에 공유
      </button>
      {data.bills.map((v) => (
        <div key={v.id} className="hz-box">
          <b>
            {v.title} · {won(v.amount)}
          </b>
          {Object.entries(v.shares).map(([id, n]) => (
            <small key={id}>
              {member(data, id)} · 분담 {won(n)} · 선결제 {won(v.paid[id] || 0)}
            </small>
          ))}
          {v.receipts.map((r) => (
            <div key={r.id} className="hz-box">
              <span>
                {member(data, r.sender)} → {member(data, r.receiver)} · {won(r.amount)}
              </span>
              <small>{r.confirmed.length === 2 ? "정산 완료" : r.confirmed.length + "/2 확인"}</small>
              {[r.sender, r.receiver].includes(data.me) && !r.confirmed.includes(data.me) && (
                <button disabled={busy} onClick={() => act({ action: "approve", id: r.id })}>
                  {r.sender === data.me ? "보냈습니다" : "받았습니다"}
                </button>
              )}
            </div>
          ))}
          {(v.by === data.me || owner) && (
            <button
              onClick={async () => {
                if (await askUser("이 지출과 확인 기록을 삭제할까요?")) act({ action: "discard", id: v.id });
              }}
            >
              공유 지출 삭제
            </button>
          )}
        </div>
      ))}
    </>
  );
}
function Bookings({ data, act, busy, owner }) {
  const [id, pick] = useState(""),
    [title, name] = useState(""),
    [before, prep] = useState(10),
    [after, clean] = useState(10),
    [from, start] = useState(() => localStamp(Date.now() + 3600000)),
    [to, end] = useState(() => localStamp(Date.now() + 7200000));
  const v = data.items.find((r) => r.id === id) || data.items[0];
  const a = Date.parse(from) / 1000,
    b = Date.parse(to) / 1000;
  const slots = data.bookings.filter((r) => r.item === v?.id);
  const full = v && slots.some((r) => !r.waiting && r.from < b + v.after * 60 && r.to > a - v.before * 60);
  return (
    <>
      <details>
        <summary>예약 자원 추가</summary>
        <input
          placeholder="차량 또는 회의실"
          value={title}
          maxLength={80}
          onChange={(e) => name(e.target.value)}
        />
        <div className="hz-line">
          <label>
            준비(분)
            <input type="number" min={0} value={before} onChange={(e) => prep(+e.target.value)} />
          </label>
          <label>
            반납(분)
            <input type="number" min={0} value={after} onChange={(e) => clean(+e.target.value)} />
          </label>
        </div>
        <button
          disabled={busy || !title.trim()}
          onClick={async () => {
            const result = await act({ action: "item", title, before, after });
            if (result) {
              pick(result.items.at(-1).id);
              name("");
            }
          }}
        >
          자원 등록
        </button>
      </details>
      {v && (
        <>
          <Pick label="공용 자원" items={data.items} value={v.id} set={pick} />
          <small>
            기기 현지 시간 · 앞 {v.before}분 준비, 뒤 {v.after}분 반납 포함
          </small>
          <DateField
            type="datetime-local"
            aria-label="예약 시작"
            value={from}
            onChange={(e) => start(e.target.value)}
          />
          <DateField
            type="datetime-local"
            aria-label="예약 종료"
            value={to}
            onChange={(e) => end(e.target.value)}
          />
          <button
            disabled={busy || !(b > a)}
            onClick={() => act({ action: "reserve", id: v.id, start: a, end: b })}
          >
            {full ? "겹치는 예약 대기 신청" : "자원 예약"}
          </button>
          {slots.map((r) => (
            <div key={r.id} className="hz-box">
              <strong>
                {r.waiting ? "대기 " + r.waiting + "번" : "예약 확정"} · {member(data, r.by)}
              </strong>
              <small>
                {stamp(r.start)} – {stamp(r.end)}
              </small>
              {(owner || r.by === data.me) && (
                <button onClick={() => act({ action: "cancel", id: r.id })}>{tr("예약 취소")}</button>
              )}
            </div>
          ))}
          {!slots.length && (owner || v.by === data.me) && (
            <button onClick={() => act({ action: "discard", id: v.id })}>자원 삭제</button>
          )}
        </>
      )}
    </>
  );
}
function Rotation({ data, act, busy, owner }) {
  const h = useCenter(),
    [day, when] = useState(h.date),
    [title, name] = useState(""),
    [minutes, time] = useState(30),
    [target, pick] = useState("");
  const away = data.members[data.me].away;
  return (
    <>
      <small>
        최근 28일의 배정 시간과 횟수를 합산해 부담이 적은 사람부터 추천합니다. 교환은 상대가 수락해야
        반영됩니다.
      </small>
      <DateField aria-label="순번 날짜" type="date" value={day} onChange={(e) => when(e.target.value)} />
      <button disabled={!day || busy} onClick={() => act({ action: "absent", day })}>
        {away.includes(day) ? "내 제외일 해제" : "이날 나는 제외"}
      </button>
      <small>내 제외일 · {away.join(", ") || "없음"}</small>
      <input placeholder="집안일 이름" maxLength={80} value={title} onChange={(e) => name(e.target.value)} />
      <label>
        예상 부담(분)
        <input type="number" value={minutes} min={1} onChange={(e) => time(+e.target.value)} />
      </label>
      <button
        disabled={!title.trim() || !day || minutes <= 0 || busy}
        onClick={async () => {
          if (await act({ action: "rota", title, day, minutes })) name("");
        }}
      >
        추천 담당자로 순번 추가
      </button>
      {data.rota.map((v) => (
        <div key={v.id} className="hz-box">
          <b>
            {v.day} · {v.title} · {v.minutes}{tr("분")}
          </b>
          <small>
            {member(data, v.person)} · {v.done ? "완료" : "예정"} · 최초 추천 당시 {v.count}{tr("회")} {v.load}{tr("분")}
          </small>
          {v.person === data.me && !v.done && (
            <>
              <button onClick={() => act({ action: "done", id: v.id })}>내 차례 완료</button>
              {data.rota
                .filter((r) => r.offer?.id === v.id && !r.done)
                .map((r) => (
                  <button key={r.id} onClick={() => act({ action: "accept", id: v.id, target: r.id })}>
                    {member(data, r.person)}의 {r.title} 교환 수락
                  </button>
                ))}
              {v.offer ? (
                <button onClick={() => act({ action: "offer", id: v.id })}>교환 제안 취소</button>
              ) : (
                <>
                  <Pick
                    label="교환할 순번"
                    empty="상대 차례 선택"
                    value={target}
                    set={pick}
                    items={data.rota
                      .filter((r) => !r.done && r.person !== v.person)
                      .map((r) => ({
                        id: r.id,
                        name: member(data, r.person) + " · " + r.day + " · " + r.title,
                      }))}
                  />
                  <button
                    disabled={!target || busy}
                    onClick={() => act({ action: "offer", id: v.id, target })}
                  >
                    교환 요청
                  </button>
                </>
              )}
            </>
          )}
          {(owner || v.by === data.me) && (
            <button onClick={() => act({ action: "discard", id: v.id })}>순번 삭제</button>
          )}
        </div>
      ))}
    </>
  );
}

export function Household({ tab, panel }) {
  const h = useCenter(),
    client = useQueryClient();
  const q = useQuery({ queryKey: ["shared-home-rooms", h.owner], queryFn: () => api("hub/rooms") });
  const [id, pick] = useState(""),
    [title, name] = useState(""),
    [user, type] = useState(""),
    [msg, say] = useState(""),
    [busy, lock] = useState(false);
  const rooms = (q.data || []).filter((r) => r.role !== "view").map((v) => ({ ...v, id: v.key }));
  const room = rooms.find((v) => v.id === id) || rooms[0],
    path = room && "household/" + room.owner + "/" + room.key,
    key = ["household", h.owner, path];
  const info = useQuery({
    queryKey: key,
    queryFn: () => api("hub/" + path),
    enabled: !!room,
    refetchInterval: 20000,
    retry: false,
  });
  const data = !info.error && info.data;
  async function act(payload) {
    if (busy) return;
    lock(true);
    say("");
    try {
      if (payload.action === "room") {
        const row = await write("rooms", { title, members: { [user.trim()]: "edit" } });
        await q.refetch();
        pick(row.key);
        name("");
        type("");
        return;
      }
      const next = await write(path, { ...payload, revision: data.revision });
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, next);
      return next;
    } catch (e) {
      say(e.message);
      if (e.status === 409) info.refetch();
    } finally {
      lock(false);
    }
  }
  const Panel = panel || { bills: Expenses, bookings: Bookings, rotation: Rotation }[tab];
  return (
    <div className="hz-box household-setup">
      <details>
        <summary>{tr("새 공유 공간 만들기")}</summary>
        <input
          placeholder="생활 공간 이름"
          value={title}
          maxLength={80}
          onChange={(e) => name(e.target.value)}
        />
        <input placeholder="초대할 계정 이름" value={user} onChange={(e) => type(e.target.value)} />
        <button disabled={!user.trim() || !title.trim() || busy} onClick={() => act({ action: "room" })}>
          편집자로 초대
        </button>
      </details>
      {room ? <Pick label={tr("생활 공유 공간")} value={room.id} items={rooms} set={pick}/>
        : q.isSuccess && <small>{tr("공간을 만들거나 편집자로 초대받으면 사용할 수 있어요.")}</small>}
      {q.isError && <button type="button" onClick={()=>q.refetch()}>{tr("다시 시도")}</button>}
      {data && !data.members && (
        <>
          <small>
            참여하면 이 공간에 참여한 편집자끼리 계정 이름·공동 장부·예약·순번·제외일·공용 가전 알림을 볼 수 있습니다.
          </small>
          <button disabled={busy} onClick={() => act({ action: "join" })}>
            이 공간의 생활 기록에 참여
          </button>
        </>
      )}
      {(msg || info.error || q.error) && <small role="status">{msg || info.error?.message || q.error?.message}</small>}
      {data?.members && <Panel key={path} data={data} act={act} busy={busy} owner={room.role === "owner"} />}
    </div>
  );
}
export function SharedHome({ tab }) {
  const [open, set] = useState(false);
  return (
    <details className="hz-plan" onToggle={(e) => set(e.currentTarget.open)}>
      <summary>
        {{ bills: "공동 생활비와 양쪽 확인", bookings: "공용 자원 예약", rotation: tr("가족 순번과 교환") }[tab]}
      </summary>
      {open && <Household tab={tab} />}
    </details>
  );
}
