import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { stamp, localStamp } from "../../dock/panels/logic";
import { Pick } from "../../dock/panels/Shared";
import { newKey } from "../../studio/core";
import { useDocument } from "../../dock/insights/Personal";
import { useHabitat, now, unix, Selector, upload, image } from "../inventory/Habitat";
import { kinds, display, status, standby, opportunities, water, conflicts } from "./sensors";

function Charts({ sensor, list, notes = [], select }) {
  const values = list.slice(-240);
  if (!values.length) return <small>측정값이 없습니다.</small>;
  const first = values[0].at,
    end = values.at(-1).at;
  const x = (t) => 10 + ((t - first) * 380) / Math.max(1, end - first);
  const ys = values.map((r) => r.value),
    low = Math.min(...ys),
    high = Math.max(...ys);
  const y = (v) => 86 - ((v - low) * 68) / (high - low || 1);
  return (
    <div>
      <small>
        {stamp(first)} ~ {stamp(end)} · {low.toFixed(1)} ~ {high.toFixed(1)} {kinds[sensor.type][1]}
      </small>
      <svg
        viewBox="0 0 400 100"
        width="100%"
        role="img"
        aria-label={sensor.name + " 측정 추이"}
        style={{ background: "var(--base)", borderRadius: 8 }}
      >
        {values.map(
          (v, i) =>
            i > 0 &&
            v.at - values[i - 1].at <= sensor.every * 120 && (
              <line
                key={v.at}
                stroke="var(--green)"
                strokeWidth="1.4"
                x1={x(values[i - 1].at)}
                y1={y(values[i - 1].value)}
                x2={x(v.at)}
                y2={y(v.value)}
              />
            ),
        )}
        {values.map((v) => (
          <circle
            key={v.at}
            cx={x(v.at)}
            cy={y(v.value)}
            r={3}
            fill="var(--green)"
            onClick={() => select?.(v.at)}
          >
            <title>
              {stamp(v.at)} · {display(sensor, v)}
            </title>
          </circle>
        ))}
        {notes
          .filter((r) => r.at >= first && r.at <= end)
          .map((n, i) => (
            <g key={n.id} onClick={() => select?.(n.at)}>
              <line x1={x(n.at)} x2={x(n.at)} y1={0} y2={100} stroke="var(--peach)" strokeDasharray="4 2" />
              <text fill="var(--peach)" x={Math.min(336, x(n.at) + 3)} y={12 + (i % 4) * 18} fontSize={11}>
                {n.text.slice(0, 6)}
              </text>
            </g>
          ))}
      </svg>
    </div>
  );
}
export function SensorCalendar() {
  const ctx = useHabitat(),
    { home, rows, loading } = ctx,
    [date, day] = useState(localStamp().slice(0, 10)),
    [id, set] = useState("");
  if (!home) return loading;
  const sensor = home.sensors.find((v) => v.id === id) || home.sensors[0];
  const seen = Math.min(now(), unix(date + "T23:59:59"));
  const list = home.sensors.map((s) => ({ ...s, ...status(s, rows[s.id], seen) }));
  const start = new Date(date + "T12:00:00"),
    month = start.getMonth();
  return (
    <div className="fg">
      <label>
        센서 점검일
        <DateField
          type="date"
          value={date}
          max={localStamp().slice(0, 10)}
          onChange={(e) => {
            if (e.target.value) day(e.target.value);
          }}
        />
      </label>
      <small>
        예상 간격의 두 배를 넘기면 수신 끊김, 정상 수신 중 같은 값이 4회 간격 이상이며 1시간 이상이면 고정으로
        표시합니다.
      </small>
      {list
        .toSorted((a, b) => Number(a.state === "정상") - Number(b.state === "정상"))
        .map((s) => (
          <button key={s.id} onClick={() => set(s.id)} aria-pressed={s.id === sensor.id}>
            {s.name} · {s.state} · {s.last ? stamp(s.last.at) : "—"}{" "}
            {s.battery != null ? " · " + s.battery + "%" : ""}{" "}
            {s.fixed ? " · 동일 값 " + Math.round(s.fixed / 60) + "분" : ""}
          </button>
        ))}
      <Selector home={home} sensor={sensor} set={set} />
      {sensor && (
        <>
          <strong>
            {sensor.name} · {date.slice(0, 7)}
          </strong>
          <div className="hz-days">
            {"일월화수목금토".split("").map((d) => (
              <small key={d}>{d}</small>
            ))}
            {Array.from({ length: new Date(start.getFullYear(), month + 1, 0).getDate() }, (_, i) => {
              const current = new Date(start);
              current.setDate(i + 1);
              const key = localStamp(current.getTime()).slice(0, 10);
              const issue = status(sensor, rows[sensor.id], Math.min(now(), unix(key + "T23:59:59"))).state;
              return (
                <button
                  key={key}
                  title={issue}
                  disabled={current.getTime() > Date.now() + 43200000}
                  aria-pressed={key === date}
                  style={{
                    gridColumn: i ? undefined : current.getDay() + 1,
                    color:
                      issue === "정상"
                        ? "var(--green)"
                        : issue === "미수신"
                          ? "var(--subtext)"
                          : "var(--peach)",
                  }}
                  onClick={() => day(key)}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <Charts
            sensor={sensor}
            list={rows[sensor.id].filter((r) => localStamp(r.at * 1000).startsWith(date))}
          />
        </>
      )}
    </div>
  );
}
function Log({ ctx, mode, zone, plant, sensor }) {
  const { home, save } = ctx;
  const [text, set] = useState(""),
    [at, start] = useState(localStamp()),
    [end, finish] = useState(localStamp(Date.now() + 3600000)),
    [file, photo] = useState(null),
    [on, toggle] = useState(true),
    [kind, change] = useState("water");
  const interval = ["absent", "unused"].includes(mode);
  async function add() {
    const entry = {
      id: newKey(),
      text,
      at: unix(at),
      kind: plant ? kind : mode,
      zone,
      plant,
      sensor,
      end: interval ? unix(end) : null,
      on: mode === "command" ? on : null,
    };
    if (await save(async () => ({ notes: [{ ...entry, photo: await upload(file) }, ...home.notes] }))) {
      set("");
      photo(null);
    }
  }
  return (
    <div className="hz-box">
      <label>
        {interval ? "시작" : "기록 시각"}
        <DateField type="datetime-local" value={at} onChange={(e) => start(e.target.value)} />
      </label>
      {interval && (
        <label>
          {tr("종료")}
          <DateField type="datetime-local" value={end} onChange={(e) => finish(e.target.value)} />
        </label>
      )}
      {plant && (
        <>
          <select aria-label="재배 기록 유형" value={kind} onChange={(e) => change(e.target.value)}>
            <option value="water">{tr("물주기")}</option>
            <option value="growth">생장 관찰</option>
          </select>
          <input
            key={String(!file)}
            type="file"
            accept="image/png,image/webp,image/jpeg"
            onChange={(e) => photo(e.target.files[0])}
          />
        </>
      )}
      {!interval && (
        <input
          placeholder={mode === "command" ? "명령을 보낸 규칙 이름" : "내용 · 창문 개방, 청소 등"}
          value={text}
          onChange={(e) => set(e.target.value)}
          maxLength={400}
        />
      )}
      {mode === "command" && (
        <label>
          <input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} />불 켜기 · 해제 시
          끄기
        </label>
      )}
      <button
        onClick={add}
        disabled={
          !at || (interval && (!end || unix(end) <= unix(at))) || (!interval && !plant && !text.trim())
        }
      >
        {{
          absent: "외출 시간 추가",
          unused: "수도 미사용 구간 추가",
          command: "명령 기록 추가",
          event: "사건 추가",
        }[mode] || "재배 기록 추가"}
      </button>
    </div>
  );
}
function Notes({ ctx, list }) {
  return (
    <div className="fg" style={{ maxHeight: 280, overflow: "auto" }}>
      {list
        .toSorted((a, b) => b.at - a.at)
        .map((v) => (
          <div key={v.id} className="hz-line">
            {v.photo && <img src={image(v.photo)} width={68} alt={tr("재배 사진")} />}
            <span>
              {stamp(v.at)} {v.end ? "~ " + stamp(v.end) : ""}{" "}
              {{ water: "물주기", growth: "관찰", command: v.on ? "켜기" : "끄기" }[v.kind]} {v.text}
            </span>
            <button onClick={() => ctx.save({ notes: ctx.home.notes.filter((r) => r !== v) })}>
              {tr("기록 삭제")}
            </button>
          </div>
        ))}
    </div>
  );
}
export function Environment() {
  const ctx = useHabitat(),
    { home, rows, loading } = ctx,
    [id, set] = useState(""),
    [at, time] = useState(localStamp());
  if (!home) return loading;
  const sensor = home.sensors.find((s) => s.id === id) || home.sensors[0];
  const notes = home.notes.filter((v) => v.kind === "event" && v.zone === sensor?.zone);
  return (
    <div className="fg">
      <Selector home={home} sensor={sensor} set={set} />
      {sensor && (
        <>
          <Charts
            list={rows[sensor.id]}
            sensor={sensor}
            notes={notes}
            select={(t) => time(localStamp(t * 1000))}
          />
          <label>
            같은 시각 비교
            <DateField type="datetime-local" value={at} onChange={(e) => time(e.target.value)} />
          </label>
          {home.rooms.map((r) => (
            <div className="hz-box" key={r.id}>
              <b>{r.name}</b>
              {home.sensors
                .filter((v) => v.zone === r.id)
                .map((s) => {
                  const last = rows[s.id].findLast((r) => r.at <= unix(at) + 59);
                  return (
                    <small key={s.id}>
                      {s.name} ·{" "}
                      {last && unix(at) - last.at <= s.every * 120
                        ? display(s, last) + " · " + stamp(last.at)
                        : "해당 시각 수신 없음"}
                    </small>
                  );
                })}
            </div>
          ))}
          <strong>{home.rooms.find((r) => r.id === sensor.zone)?.name}의 생활 기록</strong>
          <Log ctx={ctx} mode="event" zone={sensor.zone} />
          <Notes ctx={ctx} list={notes} />
        </>
      )}
    </div>
  );
}
export function Standby() {
  const ctx = useHabitat(),
    { home, rows, loading } = ctx;
  if (!home) return loading;
  const spans = home.notes.filter((r) => r.kind === "absent");
  const list = home.sensors
    .filter((s) => s.type === "watts")
    .map((s) => ({ ...s, ...standby(rows[s.id], spans, now()) }));
  return (
    <div className="fg">
      <small>
        최근 24시간 중 외출 또는 자정부터 오전 6시까지의 콘센트 표본 평균을 그 전의 같은 조건과 비교합니다.
      </small>
      {!list.length && <small>집 평면도에서 콘센트 센서를 설정하세요.</small>}
      {list
        .toSorted((a, b) => (b.extra ?? -Infinity) - (a.extra ?? -Infinity))
        .map((v) => (
          <div className="hc-card" key={v.id}>
            <b>
              {v.name} ·{" "}
              {v.extra === null ? "비교 표본 부족" : (v.extra > 0 ? "+" : "") + v.extra.toFixed(1) + " W"}
            </b>
            <small>
              {tr("이전")} {v.before?.toFixed(1) ?? "—"} W → 최근 {v.current?.toFixed(1) ?? "—"} W
            </small>
          </div>
        ))}
      <Log ctx={ctx} mode="absent" />
      <Notes ctx={ctx} list={spans} />
    </div>
  );
}
export function Water() {
  const ctx = useHabitat(),
    { home, rows, loading } = ctx,
    [id, set] = useState("");
  if (!home) return loading;
  const filter = (s) => s.type === "water",
    sensor = home.sensors.filter(filter).find((v) => v.id === id) || home.sensors.find(filter);
  const spans = home.notes.filter((r) => r.kind === "unused");
  const { hours, warnings, resets } = water(sensor ? rows[sensor.id] : [], spans, sensor?.every || 30);
  const days = Object.groupBy(Object.entries(hours), ([k]) => localStamp(+k * 1000).slice(0, 10));
  return (
    <div className="fg">
      <Selector home={home} sensor={sensor} set={set} filter={filter} />
      <small>
        누적 리터 차이를 경과 시간에 비례해 나눕니다. 계량기 초기화 {resets.length}회와 하루 초과 간격은
        제외했습니다.
      </small>
      {warnings.map((t) => (
        <strong key={t}>{stamp(t)} · 미사용 구간에 2회 연속 증가, 사용처 확인 필요</strong>
      ))}
      {Object.entries(days)
        .reverse()
        .map(([d, list]) => (
          <details key={d}>
            <summary>
              {d} · {list.reduce((a, [, v]) => a + v, 0).toFixed(1)} L
            </summary>
            {list.map(([k, v]) => (
              <p key={k}>
                {stamp(+k)} · {v.toFixed(1)} L
              </p>
            ))}
          </details>
        ))}
      <Log ctx={ctx} mode="unused" />
      <Notes ctx={ctx} list={spans} />
    </div>
  );
}
export function Solar() {
  const { home, rows, loading } = useHabitat(),
    cal = useDocument("calendar");
  const [name, set] = useState("세탁"),
    [hours, length] = useState(1),
    [watt, power] = useState(800),
    [reserve, floor] = useState(0);
  if (!home) return loading;
  const plans = opportunities(rows, home.sensors, now(), watt, hours, reserve);
  return (
    <div className="fg">
      <small>
        기기 현지 시각 기준 48시간을 비교합니다. 전체 소비와 시간별 예상 발전을 사용하고 예보가 없으면 같은
        시각의 발전 기록으로 추정합니다. 최근 24시간의 저장 전력에서 예비량을 뺀 값을 사용합니다. 변환 손실과
        출력 제한은 포함하지 않습니다.
      </small>
      <label>
        {tr("작업")}
        <input value={name} maxLength={70} onChange={(e) => set(e.target.value)} />
      </label>
      <label>
        작업 전력 W
        <input type="number" min={1} value={watt} onChange={(e) => power(Math.max(1, +e.target.value))} />
      </label>
      <label>
        작업 시간
        <select value={hours} onChange={(e) => length(+e.target.value)}>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <option key={i} value={i}>
              {i}{tr("시간")}
            </option>
          ))}
        </select>
      </label>
      <label>
        배터리 예비량 Wh
        <input type="number" min={0} value={reserve} onChange={(e) => floor(Math.max(0, +e.target.value))} />
      </label>
      {!plans.length && (
        <small>집 평면도에서 태양광 발전 또는 예상 발전, 집 전체 소비 기록을 추가하세요.</small>
      )}
      {plans.map((p) => {
        const [day, time] = localStamp(p.at * 1000).split("T");
        const event = { day, time, title: name.trim(), minutes: hours * 60, repeat: "한 번", place: "집" };
        return (
          <div className="hc-card" key={p.at}>
            <b>
              {stamp(p.at)} · {p.estimated ? "기록 추정" : "예보"}
            </b>
            <small>
              배터리 {p.battery.toFixed(0)} Wh · 외부 전력 {p.grid.toFixed(0)} Wh
            </small>
            <button
              disabled={
                cal.busy ||
                !name.trim() ||
                cal.rows.some((v) => v.day === day && v.time === time && v.title === name.trim())
              }
              onClick={() => cal.save([...cal.rows, { id: newKey(), ...event }], "캘린더에 추가했습니다.")}
            >
              이 시간에 일정 추가
            </button>
          </div>
        );
      })}
      <small>{cal.message}</small>
    </div>
  );
}
export function CommandReview() {
  const ctx = useHabitat(),
    { home, loading } = ctx,
    [id, set] = useState(""),
    [seconds, range] = useState(90);
  if (!home) return loading;
  const filter = (s) => s.type === "light",
    s = home.sensors.find((v) => v.id === id && filter(v)) || home.sensors.find(filter),
    notes = home.notes.filter((r) => r.kind === "command"),
    pairs = conflicts(notes, seconds);
  const count = Object.create(null);
  for (const { b } of pairs) count[b.text] = (Object.hasOwn(count, b.text) ? count[b.text] : 0) + 1;
  return (
    <div className="fg">
      <label>
        반대 명령 간격 · 초
        <input
          type="number"
          min={1}
          max={600}
          value={seconds}
          onChange={(e) => range(Math.min(600, Math.max(1, +e.target.value)))}
        />
      </label>
      <small>
        기록한 명령 중 앞선 동작을 자주 뒤집은 규칙부터 확인하세요. 이 화면에서 실제 기기를 조작하지 않습니다.
      </small>
      {Object.entries(count)
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => (
          <b key={k}>
            {k} · {n}{tr("회")}
          </b>
        ))}
      {pairs
        .toReversed()
        .slice(0, 100)
        .map(({ a, b, gap }) => (
          <small key={b.id}>
            {stamp(a.at)} · {home.sensors.find((s) => s.id === a.sensor)?.name} · {a.text} → {gap}초 뒤{" "}
            {b.text} ({b.on ? "켜기" : "끄기"})
          </small>
        ))}
      <Selector home={home} sensor={s} set={set} filter={filter} />
      {s && (
        <>
          <Log ctx={ctx} mode="command" sensor={s.id} />
          <CommandImport ctx={ctx} sensor={s} key={s.id} />
        </>
      )}
      <Notes ctx={ctx} list={notes} />
    </div>
  );
}
export function Plants() {
  const ctx = useHabitat(),
    { home, rows, save, loading } = ctx;
  const [id, pick] = useState(""),
    [zone, room] = useState(""),
    [sensor, link] = useState(""),
    [days, delay] = useState(7),
    [name, set] = useState("");
  if (!home) return loading;
  const z = home.rooms.find((v) => v.id === zone) || home.rooms[0];
  const plant = home.plants.find((p) => p.id === id) || home.plants[0];
  const notes = home.notes.filter((r) => r.plant === plant?.id && r.plant);
  const watered = notes.filter((v) => v.kind === "water").sort((a, b) => b.at - a.at)[0];
  const s = home.sensors.find((v) => v.id === plant?.sensor);
  const history = plant
    ? [...notes, ...(s ? rows[s.id].map((r) => ({ ...r, text: display(s, r), id: "s" + r.at })) : [])]
        .sort((a, b) => b.at - a.at)
        .slice(0, 80)
    : [];
  return (
    <div className="fg">
      <div className="hz-box">
        <input value={name} placeholder="화분 이름" maxLength={80} onChange={(e) => set(e.target.value)} />
        <Pick
          label="화분 위치"
          items={home.rooms}
          value={z?.id || ""}
          set={(v) => {
            room(v);
            link("");
          }}
        />
        <Pick
          label="기록할 센서"
          items={home.sensors.filter((v) => v.zone === z?.id)}
          value={sensor}
          set={link}
          empty="직접 관찰"
        />
        <label>
          확인 간격 · 일
          <input type="number" min={1} max={365} value={days} onChange={(e) => delay(+e.target.value)} />
        </label>
        <button
          disabled={!z || !name.trim() || days < 1 || days > 365}
          onClick={async () => {
            const entry = { id: newKey(), name, zone: z.id, sensor: sensor || null, days };
            if (await save({ plants: [...home.plants, entry] })) {
              set("");
              pick(entry.id);
            }
          }}
        >
          화분 추가
        </button>
      </div>
      {plant && (
        <>
          <Pick label="재배 기록" items={home.plants} value={plant.id} set={pick} />
          <b>다음 확인 · {watered ? stamp(watered.at + plant.days * 86400) : "물주기 기록 없음"}</b>
          <Log ctx={ctx} key={plant.id} plant={plant.id} mode="water" zone={plant.zone} />
          {s && (
            <Charts
              sensor={s}
              list={rows[s.id]}
              notes={notes.map((n) => ({ ...n, text: n.kind === "water" ? "물주기" : n.text }))}
            />
          )}
          <strong>같은 방의 화분 비교</strong>
          {home.plants
            .filter((p) => p.zone === plant.zone)
            .map((p) => {
              const sensor = home.sensors.find((s) => s.id === p.sensor),
                data = sensor ? rows[sensor.id] : [];
              const obs = home.notes
                .filter((n) => n.plant === p.id && n.kind === "growth")
                .sort((a, b) => a.at - b.at);
              return (
                <small key={p.id}>
                  {p.name} ·{" "}
                  {sensor && data.length
                    ? display(sensor, data[0]) + " → " + display(sensor, data.at(-1))
                    : ""}{" "}
                  {obs[0]?.text} {obs.length > 1 ? " → " + obs.at(-1).text : ""}
                </small>
              );
            })}
          <div style={{ maxHeight: 300, overflow: "auto" }}>
            {history.map((v) => (
              <div key={v.id} className="hz-line">
                {v.photo && <img src={image(v.photo)} width={95} alt={tr("재배 사진")} />}
                <span>
                  {stamp(v.at)} · {v.kind === "water" ? "물주기" : ""} {v.text}
                </span>
                {v.kind && (
                  <button onClick={() => save({ notes: home.notes.filter((n) => n.id !== v.id) })}>
                    {tr("기록 삭제")}
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            onClick={async () => {
              if (await askUser("화분과 관찰 기록을 지울까요? 센서와 계정 사진은 보존됩니다."))
                save({
                  plants: home.plants.filter((p) => p !== plant),
                  notes: home.notes.filter((r) => r.plant !== plant.id),
                });
            }}
          >
            화분 삭제
          </button>
        </>
      )}
    </div>
  );
}
function CommandImport({ ctx, sensor }) {
  const [text, input] = useState("");
  const lines = text.trim() ? text.trim().split(/\r?\n/) : [];
  const existing = new Set(
    ctx.home.notes
      .filter((r) => r.sensor === sensor.id && r.kind === "command")
      .map((v) => JSON.stringify([v.at, v.text, v.on])),
  );
  const records = [],
    errors = [];
  for (const [i, line] of lines.entries()) {
    const [t, name, cmd, ...rest] = line.split(/,|\t/).map((v) => v.trim());
    const at = unix(t);
    if (
      rest.length ||
      !Number.isFinite(at) ||
      at < 1 ||
      !name ||
      name.length > 80 ||
      !["on", "off"].includes(cmd)
    ) {
      errors.push(i + 1);
      continue;
    }
    const on = cmd === "on",
      key = JSON.stringify([at, name, on]);
    if (!existing.has(key)) {
      records.push({ sensor: sensor.id, kind: "command", at, text: name, on });
      existing.add(key);
    }
  }
  return (
    <details className="hz-box">
      <summary>명령 이력 가져오기</summary>
      <small>{sensor.name} · 시각, 규칙 이름, on 또는 off 순으로 쉼표나 탭으로 구분합니다.</small>
      <textarea
        placeholder="2026-01-01T08:30:20,기상 조명,on"
        value={text}
        maxLength={60000}
        onChange={(e) => input(e.target.value)}
      />
      {!!errors.length && <small>형식 확인 · {errors.slice(0, 10).join(", ")}{tr("행")}</small>}
      <button
        disabled={!!errors.length || !records.length || records.length + ctx.home.notes.length > 2000}
        onClick={async () => {
          if (await ctx.save({ notes: [...records.map((r) => ({ ...r, id: newKey() })), ...ctx.home.notes] }))
            input("");
        }}
      >
        중복 제외 {records.length}건 추가
      </button>
    </details>
  );
}
