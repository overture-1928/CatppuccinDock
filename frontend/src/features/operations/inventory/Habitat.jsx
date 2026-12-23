import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { useCenter, write } from "../../dock/center/useHub";
import { newKey } from "../../studio/core";
import { Pick } from "../../dock/panels/Shared";
import { Multi } from "../../dock/appearance/Customize";
import { stamp, localStamp } from "../../dock/panels/logic";
import { display, kinds, series, typeItems, status } from "../monitoring/sensors";
export const unix = (v) => Math.floor(Date.parse(v) / 1000);
export const now = () => Math.floor(Date.now() / 1000);
export const image = (id) => appUrl("api/hub/forge/files/" + encodeURIComponent(id));
export async function upload(file) {
  if (!file) return null;
  if (!["image/jpeg", "image/webp", "image/png"].includes(file.type) || file.size > 8388608)
    throw Error("8 MiB 이하 JPEG, PNG, WebP를 선택하세요.");
  return (
    await api("hub/forge/files?" + new URLSearchParams({ name: file.name.slice(0, 80), album: "스마트홈" }), {
      method: "POST",
      body: file,
      headers: { "Content-Type": "application/octet-stream" },
    })
  ).id;
}
export function useHabitat() {
  const h = useCenter(),
    cache = useQueryClient(),
    key = ["habitat", h.owner];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api("hub/habitat"),
    refetchInterval: h.local.paused ? false : 60000,
  });
  const home = q.data?.home;
  const save = (patch) =>
    h.perform(async () => {
      try {
        const delta = typeof patch === "function" ? await patch() : patch;
        const result = await write("habitat", { ...home, ...delta }, "PUT");
        await cache.cancelQueries({ queryKey: key });
        cache.setQueryData(key, result);
      } catch (e) {
        if (e.status === 409) q.refetch();
        throw e;
      }
    }, "생활 기록을 저장했습니다.");
  return {
    h,
    q,
    home,
    save,
    rows: home ? series(q.data) : {},
    loading: <small>{q.error?.message || "센서를 불러오고 있습니다."}</small>,
  };
}
export function Selector({ home, sensor, set, filter = () => true }) {
  const rows = home.sensors
    .filter(filter)
    .map((s) => ({ ...s, name: (home.rooms.find((v) => v.id === s.zone)?.name || "") + " / " + s.name }));
  return (
    <Pick
      value={sensor?.id || ""}
      items={rows}
      label="센서 선택"
      set={set}
      empty={sensor ? null : "집 평면도에서 센서를 추가하세요"}
    />
  );
}
function Diagram({ home, rows, selected, select, move, compact }) {
  const ref = useRef(),
    [drag, set] = useState(null);
  const position = (e) => {
    const rect = ref.current.getBoundingClientRect(),
      room = drag.room;
    const px = ((e.clientX - rect.left) / rect.width) * 100,
      py = ((e.clientY - rect.top) / rect.height) * 100;
    const fit = (v, limit) => Math.min(limit, Math.max(0, Math.round(v)));
    return drag.sensor
      ? { x: fit(((px - room.x) * 100) / room.width, 100), y: fit(((py - room.y) * 100) / room.height, 100) }
      : { x: fit(px - drag.dx, 100 - room.width), y: fit(py - drag.dy, 100 - room.height) };
  };
  function start(e, room, sensor) {
    if (!move || e.button !== 0) return;
    e.stopPropagation();
    const rect = ref.current.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    set({
      room,
      sensor,
      dx: ((e.clientX - rect.left) / rect.width) * 100 - room.x,
      dy: ((e.clientY - rect.top) / rect.height) * 100 - room.y,
    });
  }
  return (
    <div
      className="hz-floor"
      data-small={compact}
      ref={ref}
      onPointerMove={(e) => {
        if (drag) set({ ...drag, ...position(e) });
      }}
      onPointerCancel={() => set(null)}
      onPointerUp={(e) => {
        if (drag) {
          if (drag.x != null) move(drag.sensor ? "sensors" : "rooms", drag.sensor || drag.room, position(e));
          set(null);
        }
      }}
    >
      {home.image && <img src={image(home.image)} alt="집 도면" />}
      {home.rooms.map((r) => {
        const pos = !drag?.sensor && drag?.room === r && drag.x != null ? drag : r;
        return (
          <div
            key={r.id}
            className="hz-zone"
            data-active={r.id === selected}
            style={{ width: r.width + "%", height: r.height + "%", left: pos.x + "%", top: pos.y + "%" }}
          >
            <button
              type="button"
              onClick={() => select(r.id)}
              onPointerDown={(e) => start(e, r)}
              style={{ touchAction: move ? "none" : "auto" }}
            >
              {r.name}
            </button>
            {home.sensors
              .filter((s) => s.zone === r.id)
              .map((s) => {
                const current = rows[s.id].at(-1),
                  v = display(s, current),
                  p = drag?.sensor === s && drag.x != null ? drag : s;
                return (
                  <button
                    type="button"
                    className="hz-sensor"
                    key={s.id}
                    title={s.name + " · " + v}
                    onPointerDown={(e) => start(e, r, s)}
                    onClick={() => select(r.id, s.id)}
                    style={{ left: p.x + "%", top: p.y + "%", touchAction: move ? "none" : "auto" }}
                  >
                    {compact ? v : s.name + " " + v}
                  </button>
                );
              })}
          </div>
        );
      })}
    </div>
  );
}
export function FloorTile() {
  const { home, h, rows, loading } = useHabitat();
  if (!home) return loading;
  function open(id, sensor) {
    h.forge.setJump({ panel: "운영", section: "집 평면도와 기기" });
    h.setPanel("운영");
    floorSelection.set(h.owner, { id, sensor });
  }
  return home.rooms.length ? (
    <Diagram compact home={home} rows={rows} select={open} />
  ) : (
    <button onClick={() => open("")}>집 평면도 설정</button>
  );
}
const floorSelection = new Map();
const blank = (n) => ({ x: (n % 2) * 50, y: Math.floor((n % 4) / 2) * 50, width: 50, height: 50 });
function Room({ room, ctx, select, update }) {
  const { home, save, h } = ctx;
  const [name, type] = useState(""),
    [guide, describe] = useState(room.guide),
    [rules, choose] = useState(room.rules);
  const [kind, set] = useState("temperature"),
    [server, link] = useState(""),
    [field, path] = useState("value"),
    [every, interval] = useState(30);
  const [width, w] = useState(room.width),
    [height, t] = useState(room.height);
  const apps = useQuery({ queryKey: ["floor-rules", h.owner], queryFn: () => api("hub/graphs") });
  const local = home.sensors.filter((s) => s.zone === room.id);
  return (
    <>
      <div className="hz-line">
        <strong>{room.name}</strong>
        <small>{local.map((s) => s.name).join(" · ") || "기기 없음"}</small>
      </div>
      {room.rules.map((id) => (
        <small key={id}>
          자동화 · {apps.data?.graphs?.find((g) => g.id === id)?.name || "연결 확인 필요"}
        </small>
      ))}
      <details className="hz-box">
        <summary>방 크기와 안내 · 자동화</summary>
        <label>
          너비 %<input type="number" min={12} max={100} value={width} onChange={(e) => w(+e.target.value)} />
        </label>
        <label>
          높이 %<input type="number" min={12} max={100} value={height} onChange={(e) => t(+e.target.value)} />
        </label>
        <textarea
          value={guide}
          placeholder="방 사용 설명"
          maxLength={2000}
          onChange={(e) => describe(e.target.value)}
        />
        <Multi items={apps.data?.graphs || []} value={rules} set={choose} />
        <button
          disabled={[width, height].some((v) => !Number.isInteger(v) || v < 12 || v > 100)}
          onClick={() =>
            update("rooms", room, {
              width,
              height,
              x: Math.min(room.x, 100 - width),
              y: Math.min(room.y, 100 - height),
              guide,
              rules,
            })
          }
        >
          방 설정 저장
        </button>
        <button
          disabled={
            !!local.length ||
            home.plants.some((p) => p.zone === room.id) ||
            home.notes.some((n) => n.zone === room.id)
          }
          onClick={() => save({ rooms: home.rooms.filter((r) => r !== room) })}
        >
          빈 방 삭제
        </button>
      </details>
      <details className="hz-box">
        <summary>이 방에 센서 추가</summary>
        <input value={name} maxLength={80} placeholder="센서 이름" onChange={(e) => type(e.target.value)} />
        <Pick label="측정 항목" value={kind} items={typeItems} set={set} />
        <Pick label="서비스 측정 기록" empty="직접 기록" value={server} items={h.services} set={link} />
        {server && (
          <label>
            숫자 지표 키
            <input value={field} placeholder="value 또는 power" onChange={(e) => path(e.target.value)} />
          </label>
        )}
        <small>
          기존 위젯과 점검 규칙이 조회한 지표를 사용합니다. 선택한 항목과 서비스의 단위를 맞추세요.
        </small>
        <label>
          예상 수신 간격 · 분
          <input type="number" min={1} max={1440} value={every} onChange={(e) => interval(+e.target.value)} />
        </label>
        <button
          disabled={!name.trim() || !field || every < 1 || every > 1440}
          onClick={async () => {
            const s = {
              id: newKey(),
              name,
              zone: room.id,
              type: kind,
              service: server || null,
              field,
              every,
              x: 50,
              y: 35 + (local.length % 3) * 23,
            };
            if (await save({ sensors: [...home.sensors, s] })) {
              type("");
              select(room.id, s.id);
            }
          }}
        >
          센서 추가
        </button>
      </details>
    </>
  );
}
function Recorder({ ctx, sensor }) {
  const { home, save, rows } = ctx;
  const [time, date] = useState(localStamp()),
    [raw, type] = useState(""),
    [battery, charge] = useState(""),
    [state, mode] = useState("");
  const last = rows[sensor.id].at(-1);
  const used =
    home.notes.some((v) => v.sensor === sensor.id) || home.plants.some((v) => v.sensor === sensor.id);
  return (
    <div className="hz-box">
      <b>
        {sensor.name} · {display(sensor, last)}
      </b>
      {last && (
        <small>
          {stamp(last.at)} · {status(sensor, rows[sensor.id], now()).state}
        </small>
      )}
      <label>
        측정 시각
        <DateField type="datetime-local" value={time} onChange={(e) => date(e.target.value)} />
      </label>
      <label>
        {tr("측정값")} {kinds[sensor.type][1]}
        <input type="number" placeholder={tr("측정값")} value={raw} onChange={(e) => type(e.target.value)} />
      </label>
      <label>
        배터리 %
        <input type="number" max={100} min={0} value={battery} onChange={(e) => charge(e.target.value)} />
      </label>
      {["washer", "dryer"].includes(sensor.type) && (
        <select aria-label="기기 상태" value={state} onChange={(e) => mode(e.target.value)}>
          <option value="">전력으로 판단</option>
          <option value="running">작동</option>
          <option value="idle">{tr("대기")}</option>
          <option value="done">{tr("종료")}</option>
        </select>
      )}
      <button
        disabled={raw === "" || !time}
        onClick={() =>
          save({
            readings: [
              ...home.readings.filter((v) => v.at !== unix(time) || v.sensor !== sensor.id),
              {
                sensor: sensor.id,
                at: unix(time),
                value: Number(raw),
                battery: battery === "" ? null : +battery,
                state,
              },
            ],
          })
        }
      >
        해당 시각 측정값 저장
      </button>
      <details>
        <summary>직접 입력한 기록 관리</summary>
        {home.readings
          .filter((v) => v.sensor === sensor.id)
          .toSorted((a, b) => b.at - a.at)
          .slice(0, 100)
          .map((r) => (
            <div key={r.at} className="hz-line">
              {stamp(r.at)} · {display(sensor, r)}
              <button onClick={() => save({ readings: home.readings.filter((v) => v !== r) })}>{tr("지우기")}</button>
            </div>
          ))}
        <button
          disabled={used}
          onClick={async () => {
            if (await askUser("센서와 직접 입력한 기록을 지울까요?"))
              save({
                sensors: home.sensors.filter((v) => v !== sensor),
                readings: home.readings.filter((v) => v.sensor !== sensor.id),
              });
          }}
        >
          센서 삭제
        </button>
      </details>
    </div>
  );
}
export function Floor() {
  const ctx = useHabitat(),
    { h, home, rows, save, loading } = ctx;
  const [id, pick] = useState(floorSelection.get(h.owner)?.id),
    [sensor, choose] = useState(floorSelection.get(h.owner)?.sensor);
  const [name, set] = useState(""),
    [editing, edit] = useState(false);
  if (!home) return loading;
  const room = home.rooms.find((r) => r.id === id) || home.rooms[0],
    list = home.sensors.filter((s) => s.zone === room?.id),
    current = list.find((s) => s.id === sensor) || list[0];
  const update = (key, row, patch) =>
    save({ [key]: home[key].map((v) => (v === row ? { ...v, ...patch } : v)) });
  const select = (v, k) => {
    pick(v);
    choose(k);
  };
  return (
    <div className="fg">
      <small>위젯 추가 → 내 앱과 검색 결과 → 집 평면도에서 독에도 배치할 수 있습니다.</small>
      <div className="hz-line">
        <input placeholder="방 이름" value={name} maxLength={80} onChange={(e) => set(e.target.value)} />
        <button
          disabled={!name.trim()}
          onClick={async () => {
            const r = { id: newKey(), name, ...blank(home.rooms.length) };
            if (await save({ rooms: [...home.rooms, r] })) {
              set("");
              pick(r.id);
            }
          }}
        >
          방 추가
        </button>
        <button aria-pressed={editing} onClick={() => edit(!editing)}>
          {editing ? "위치 편집 완료" : "위치 편집"}
        </button>
      </div>
      {editing && (
        <>
          <small>방 이름 또는 측정값을 끌어 배치하세요. 변경 즉시 저장됩니다.</small>
          <label>
            도면 사진
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files[0];
                if (file) save(async () => ({ image: await upload(file) }));
              }}
            />
          </label>
          {home.image && <button onClick={() => save({ image: null })}>도면 연결 해제</button>}
        </>
      )}
      <Diagram home={home} rows={rows} selected={room?.id} select={select} move={editing ? update : null} />
      {room && (
        <>
          <Pick items={home.rooms} label="공간 선택" value={room.id} set={pick} />
          <Room key={room.id} room={room} ctx={ctx} select={select} update={update} />
          {current && (
            <>
              <Pick label="방 안의 센서" value={current.id} items={list} set={choose} />
              <Recorder ctx={ctx} key={current.id} sensor={current} />
            </>
          )}
        </>
      )}
    </div>
  );
}
