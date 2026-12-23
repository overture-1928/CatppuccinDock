import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pick } from "../../dock/panels/Shared";
import { useCenter, write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { useDocument } from "../../dock/insights/Personal";
import { newKey } from "../../studio/core";
import { duration } from "../../operations/monitoring/ServiceOperations";

const round = (n) => Number(n.toFixed(2));
const local = (t) => (t ? new Date(t * 1000).toLocaleString() : "—");
function useRefresh(kind) {
  const h = useCenter(),
    qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["reading", h.owner, kind] });
}
export function Prints({ server, records }) {
  const v = records.find((r) => r.state) || {},
    refresh = useRefresh("octoprint");
  const [jobs, set] = useState(records.find((r) => r.jobs)?.jobs || []),
    [name, title] = useState(v.title || ""),
    [material, edit] = useState(v.material || ""),
    [minutes, put] = useState(Math.ceil((v.elapsed || v.last || 0) / 60)),
    [length, change] = useState(v.length || 0),
    [msg, say] = useState("");
  async function log() {
    try {
      const result = await write("life/" + server + "/job", { title: name, material, minutes, length });
      set(result.jobs);
      refresh();
      say("출력 기록을 남겼습니다.");
    } catch (e) {
      say(e.message);
    }
  }
  return (
    <div className="fg">
      <b>
        {v.title || v.state} · 예상 {duration(v.estimated)}
      </b>
      <small>
        최근 실제 {duration(v.last)} · 경과 {duration(v.elapsed)} · 예상 재료 {v.length} m
      </small>
      <details>
        <summary>출력 완료 기록</summary>
        <div className="fg">
          <input
            aria-label="출력물 이름"
            value={name}
            onChange={(e) => title(e.target.value)}
            maxLength={180}
          />
          <label>
            실제 소요 분<input type="number" min={1} value={minutes} onChange={(e) => put(+e.target.value)} />
          </label>
          <label>
            사용 재료
            <input
              placeholder="예 · PLA"
              value={material}
              onChange={(e) => edit(e.target.value)}
              maxLength={80}
            />
          </label>
          <label>
            필라멘트 m
            <input
              type="number"
              min="0"
              step="0.01"
              value={length}
              onChange={(e) => change(+e.target.value)}
            />
          </label>
          <button disabled={!name.trim() || !material.trim() || minutes <= 0} onClick={log}>
            완료 기록 저장
          </button>
          <small role="status">{msg}</small>
        </div>
      </details>
      {jobs.map((r) => (
        <section key={r.id} className="hz-box">
          <b>
            {r.title} · {r.material}
          </b>
          <p>
            {r.minutes}{tr("분 ·")} {r.length} m
          </p>
          <small>
            현재 예상과 차이 {v.estimated ? round(v.estimated / 60 - r.minutes) + "분" : "—"} ·{" "}
            {round((v.length || 0) - r.length)} m
          </small>
        </section>
      ))}
    </div>
  );
}
function AddShopping({ rows, name }) {
  const doc = useDocument("shopping");
  const items = rows.filter(
    (v) =>
      !doc.rows.some((r) => !r.done && r.title === v.title && r.shop === name && r.quantity === v.quantity),
  );
  return (
    <>
      <button
        disabled={!items.length || doc.busy}
        onClick={() =>
          doc.save(
            [...items.map((r) => ({ ...r, id: newKey(), shop: name, done: false })), ...doc.rows],
            "장보기에 추가했습니다.",
          )
        }
      >
        장보기에 추가 · {items.length}{tr("건")}
      </button>
      <small role="status">{doc.message}</small>
    </>
  );
}
export function Parts({ server, records }) {
  const h = useCenter(),
    refresh = useRefresh("homebox");
  const items = records.filter((v) => v.title),
    bom = records.find((v) => v.bom)?.bom;
  const [parts, set] = useState(bom?.parts || []),
    [project, pick] = useState(bom?.project || ""),
    [msg, say] = useState("");
  const names = [
    ...new Set(
      [
        project,
        ...(h.extra.projects || []).map((v) => v.name),
        ...h.forge.desk.tools.projects.map((v) => v.name),
      ].filter(Boolean),
    ),
  ];
  const chosen = project || names[0],
    [id, select] = useState(""),
    item = items.find((v) => v.id === id) || items[0],
    stock = new Map(items.map((v) => [v.id, v]));
  const missing = parts
    .map((p) => ({ ...p, short: p.need - (stock.get(p.id)?.quantity || 0) }))
    .filter((v) => v.short > 0);
  const change = (p, data) => {
    set(parts.map((v) => (p === v ? { ...v, ...data } : v)));
    say("");
  };
  async function save() {
    try {
      await write("life/" + server + "/parts", { project: chosen, parts }, "PUT");
      refresh();
      say("부품표를 카드에 연결했습니다.");
    } catch (e) {
      say(e.message);
    }
  }
  return (
    <div className="fg">
      <b>
        부족한 종류 {missing.length} · 부품 {parts.length}종
      </b>
      <small>
        한 연결당 한 프로젝트 · 조회한 재고 안에서 대조합니다. 대체품은 자동으로 차감하지 않습니다.
      </small>
      <Pick
        label="제작 프로젝트"
        items={names.map((id) => ({ id, name: id }))}
        value={chosen || ""}
        set={pick}
      />
      {!chosen && <small>프로젝트를 먼저 등록하세요.</small>}
      <Pick label="부품 선택" items={items} value={item?.id || ""} set={select} />
      <button
        disabled={!item || parts.some((v) => v.id === item.id) || parts.length >= 60}
        onClick={() => set([...parts, { id: item.id, title: item.title, need: 1, alternate: null }])}
      >
        부품 추가
      </button>
      {parts.map((p) => {
        const v = stock.get(p.id),
          alt = stock.get(p.alternate);
        return (
          <section key={p.id} className="hz-box">
            <b>
              {p.title} · {v ? v.location + " 재고 " + v.quantity : "현재 목록에서 찾지 못함"}
            </b>
            <label>
              필요 수량
              <input
                min="1"
                type="number"
                value={p.need}
                onChange={(e) => change(p, { need: +e.target.value })}
              />
            </label>
            <Pick
              label="대체 가능 품목"
              empty="없음"
              value={p.alternate || ""}
              set={(s) => change(p, { alternate: s || null })}
              items={items.filter((r) => r.id !== p.id)}
            />
            {alt && (
              <small>
                {alt.location} {tr("· 재고")} {alt.quantity}
              </small>
            )}
            <button onClick={() => set(parts.filter((r) => r !== p))}>부품 제거</button>
          </section>
        );
      })}
      <button disabled={!chosen || parts.some((p) => p.need <= 0)} onClick={save}>
        부품표 저장
      </button>
      <small role="status">{msg}</small>
      {chosen && (
        <AddShopping
          name={chosen}
          rows={missing.map((r) => ({ title: r.title, quantity: String(round(r.short)) }))}
        />
      )}
    </div>
  );
}
export function Vehicle({ records }) {
  const ledger = useDocument("ledger");
  return (
    <div className="fg">
      <small>연결한 차량의 거리·통화 단위 기준입니다. 가계부는 같은 날 같은 금액의 지출을 찾습니다.</small>
      {records.map((v, i) =>
        v.kind === "예정" ? (
          <b key={i}>
            {v.title} · {v.day || "날짜 미정"} · 남은 거리 {v.distance ?? "—"}
          </b>
        ) : v.kind === "주행" ? null : (
          <div key={i} className="hz-box">
            <b>
              {v.day} · {v.kind} · {v.title}
            </b>
            <p>
              {v.shop} · {v.odometer} · {v.cost.toLocaleString()}
            </p>
            <small>
              {ledger.rows
                .filter((r) => r.kind === "지출" && r.day === v.day && r.amount === v.cost)
                .map((r) => r.category + " / " + r.title)
                .join(", ") || "일치하는 지출 없음"}
            </small>
            {v.day && (
              <details>
                <summary>같은 날 지출 비교</summary>
                {ledger.rows
                  .filter((r) => r.kind === "지출" && r.day === v.day)
                  .map((r) => (
                    <p key={r.id}>
                      {r.title} · {r.amount} {tr("· 차이")} {round(r.amount - v.cost)}
                    </p>
                  ))}
              </details>
            )}
          </div>
        ),
      )}
    </div>
  );
}
export function Fitness({ records }) {
  const day = new Date().toISOString().slice(0, 10);
  const logs = records.filter(
    (v) => v.kind === "log" && v.day <= day && Date.parse(day) - Date.parse(v.day) < 7 * 86400000,
  );
  return (
    <div className="fg">
      <b>다음 운동과 준비물</b>
      {records
        .filter((v) => v.kind === "plan")
        .map((v, i) => (
          <p key={i}>
            {v.day} · {v.title} · {v.gear.join(", ") || "장비 정보 없음"}
          </p>
        ))}
      <b>최근 7일 · {logs.length}세트 · UTC</b>
      {logs.map((v, i) => (
        <small key={i}>
          {v.day} · {v.title} · {v.reps ?? "—"}회 · 중량 {v.weight ?? "—"}{" "}
          {v.unit ? "(단위 ID " + v.unit + ")" : ""}
        </small>
      ))}
    </div>
  );
}
export function useSpaces() {
  const h = useCenter(),
    q = useQuery({
      queryKey: ["shared-home-rooms", h?.owner],
      queryFn: () => api("hub/rooms"),
      enabled: !!h?.owner && !h?.forge?.masked,
    });
  const [id, pick] = useState(""),
    rooms = (q.data || []).map((v) => ({ ...v, id: v.owner + "/" + v.key })),
    room = rooms.find((v) => v.id === id) || rooms[0];
  return { pick, rooms, room, h };
}
export function SharedGroceries({ batch }) {
  const { pick, rooms, room, h } = useSpaces(),
    qc = useQueryClient(),
    [message, say] = useState("");
  const path = "life/shopping/" + room?.id,
    queryKey = ["meal-batches", h?.owner, room?.id],
    q = useQuery({ queryKey, queryFn: () => api("hub/" + path), enabled: !!room && !h?.forge?.masked });
  if (!h || h.forge.masked) return null;
  if (!room) return batch ? <small>공유 공간을 만들면 식단을 공용 장보기에 보낼 수 있습니다.</small> : null;
  async function save(v) {
    try {
      const data = await write(path, { ...v, revision: q.data.revision }, "PUT");
      qc.setQueryData(queryKey, data);
      say("공용 장보기를 갱신했습니다.");
    } catch (e) {
      say(e.message);
      q.refetch();
    }
  }
  return (
    <details open={!!batch}>
      <summary>공용 장보기</summary>
      <div className="fg">
        <Pick
          label="장보기 공유 공간"
          items={rooms}
          value={room.id}
          set={(v) => {
            pick(v);
            say("");
          }}
        />
        {batch && (
          <button
            disabled={!q.data || room.role === "view" || !batch.items.length}
            onClick={() => save(batch)}
          >
            이 인원으로 공용 목록 갱신
          </button>
        )}
        <small role="status">{message || q.error?.message}</small>
        {q.data?.batches.map((v) => (
          <section key={v.id} className="hz-box">
            <b>{v.title}</b>
            <ul>
              {v.items.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
            {room.role !== "view" && (
              <button onClick={() => save({ ...v, items: [] })}>이 식단 장보기 완료</button>
            )}
          </section>
        ))}
      </div>
    </details>
  );
}
export function Cooking({ records, server }) {
  const [id, select] = useState(""),
    chosen = records.find((r) => r.id === id) || records[0];
  return (
    <div className="fg">
      <Pick label="오늘 메뉴" value={chosen?.id || ""} set={select} items={records} />
      {chosen ? (
        <ScaleMeal server={server} key={chosen.id} meal={chosen} />
      ) : (
        <small>오늘의 식단이 없습니다.</small>
      )}
    </div>
  );
}
function ScaleMeal({ meal, server }) {
  const [n, set] = useState(meal.servings);
  const rows = meal.ingredients.map((v) => ({
    title: v.title,
    quantity: v.amount == null ? "적당량" : round((v.amount * n) / meal.base) + " " + v.unit,
  }));
  return (
    <>
      <small>
        {meal.start} 준비 · {local(meal.at)} 식사
      </small>
      <label>
        인원수
        <input
          min="1"
          max="1000"
          type="number"
          value={n}
          onChange={(e) => set(Math.max(1, Math.min(1000, +e.target.value)))}
        />
      </label>
      {rows.map((v, i) => (
        <p key={i}>
          {v.title} · {v.quantity}
        </p>
      ))}
      <AddShopping name={meal.title} rows={rows} />
      <SharedGroceries
        batch={{
          id: server + "-" + meal.id,
          title: (meal.title.slice(0, 65) + " · " + n + "인분").slice(0, 80),
          items: rows.map((v) => (v.title + " " + v.quantity).slice(0, 80)),
        }}
      />
    </>
  );
}
export function Departures({ records }) {
  const calendar = useDocument("calendar"),
    [i, pick] = useState("0"),
    [j, choose] = useState("0"),
    [id, target] = useState(""),
    [walk, set] = useState(5);
  const ride = records[+i] || records[0],
    destination = ride?.following[+j];
  const events = calendar.rows
    .map((v) => ({
      ...v,
      at: Date.parse(v.day + "T" + v.time) / 1000,
      name: v.day + " " + v.time + " · " + v.title,
    }))
    .filter((r) => r.at > Date.now() / 1000)
    .sort((a, b) => a.at - b.at);
  const event = events.find((r) => r.id === id) || events[0];
  const margin = event && destination ? (event.at - destination.at) / 60 - walk : null;
  if (!ride) return <small>24시간 이내 실시간 도착 예측이 없습니다.</small>;
  return (
    <div className="fg">
      <Pick
        label={"정류장 " + ride.stop + " · 기기 시간"}
        items={records.map((r, n) => ({ id: String(n), name: r.title + " · " + local(r.at) }))}
        value={i}
        set={(n) => {
          pick(n);
          choose("0");
        }}
      />
      <b>
        집에서 {local(ride.leave)} 출발 · 도보 {duration(ride.at - ride.leave)}
      </b>
      {ride.following.length > 0 ? (
        <>
          <Pick
            label="하차 또는 환승 정류장"
            items={ride.following.map((v, n) => ({ id: String(n), name: v.stop + " · " + local(v.at) }))}
            value={j}
            set={choose}
          />
          <label>
            환승·도보 소요 분
            <input type="number" min={0} value={walk} onChange={(e) => set(Math.max(0, +e.target.value))} />
          </label>
          <Pick label="이어지는 일정" items={events} value={event?.id || ""} set={target} />
          <b>
            {margin == null
              ? "예정된 일정 없음"
              : margin >= 0
                ? "환승 후 여유 " + Math.floor(margin) + "분"
                : "약 " + Math.ceil(-margin) + "분 부족"}
          </b>
        </>
      ) : (
        <small>이 피드에는 다음 정류장의 예상 시각이 없습니다.</small>
      )}
    </div>
  );
}
export function Stations({ records }) {
  const h = useCenter(),
    q = useQuery({
      queryKey: ["station-forecast", h.owner],
      queryFn: () => api("weather"),
      staleTime: 300000,
    });
  const forecast = q.data?.available
    ? q.data.scale === "F"
      ? ((q.data.temperature - 32) * 5) / 9
      : q.data.temperature
    : null;
  return (
    <div className="fg">
      <small>
        관측소 예보가 없으면 독 날씨의 현재 기준값({q.data?.resolved_location || "미설정"})과 비교합니다.
        1시간 넘게 갱신되지 않으면 누락으로 표시합니다.
      </small>
      {records.map((v, i) => {
        const f = v.forecast ?? forecast;
        return (
          <section key={i} className="hz-box">
            <b>
              {v.title} · {v.temp ?? "—"} °C · {v.late ? "누락 확인" : local(v.at)}
            </b>
            <small>
              {f != null && v.temp != null
                ? "비교 기준 " + round(+f) + " °C · 차이 " + round(v.temp - f) + " °C"
                : "비교할 기온 없음"}
            </small>
            <p>
              강수 {v.rain ?? "—"} mm · 관측 {v.rainAt || "—"} · 예보 {v.expectedRain || "—"}
            </p>
          </section>
        );
      })}
    </div>
  );
}
