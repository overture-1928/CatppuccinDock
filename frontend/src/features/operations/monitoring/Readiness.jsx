import {DateField} from "../../../shared/ui/DateField";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useDocument } from "../../dock/insights/Personal";
import { useSeries } from "../../dock/insights/Operations";
import { useJobs } from "../hosts/Operations";
import { dayAt } from "../../../shared/lib/planner";
import { shift, onDay } from "../../apps/math";
import { Pick } from "../../dock/panels/Shared";
import { newKey } from "../../studio/core";
import { api } from "../../../shared/lib/api";
import { Frame } from "../../workspace/teams/Planning";
import { evaluate, agenda, storageMetrics, exhaustion } from "./readiness";
export function Swap() {
  return <Frame view={Replacement} />;
}
const fields = {
  ports: "제공 포트",
  spare: "추가 필요 포트",
  capacity: "제공 용량 (GiB)",
  demand: "필요 용량 (GiB)",
  price: "장비 가격 (원)",
  extras: "작업·부품비 (원)",
};
function Summary({ info: s }) {
  return (
    <>
      <b>
        예상 {s.cost.toLocaleString()}원 · 중단 예상 {s.missing.length}{tr("개")}
      </b>
      <span>
        필요 {s.required}포트 · {s.free < 0 ? "부족" : "여유"} {Math.abs(s.free)}포트 · 용량{" "}
        {s.space < 0 ? "부족" : "여유"} {Math.abs(s.space)} GiB
      </span>
      <small>{s.missing.map((v) => v.title).join(" → ") || "하위 서비스 중단 없음"}</small>
    </>
  );
}
function Replacement({ h, plans, set }) {
  const nodes = useDocument("map"),
    runs = useDocument("runs");
  const [p, change] = useState({
    name: "",
    ports: 8,
    spare: 0,
    capacity: 0,
    demand: 0,
    price: 0,
    extras: 0,
    bypass: [],
    node: "",
  });
  const [day, when] = useState(dayAt(Date.now(), h.page.clock.timezone || "Asia/Seoul"));
  const s = evaluate(nodes.rows, p);
  const valid =
    s &&
    p.name.trim() &&
    Object.keys(fields).every(
      (k) =>
        Number.isSafeInteger(p[k]) &&
        p[k] >= 0 &&
        p[k] <= (["ports", "spare"].includes(k) ? 65535 : ["price", "extras"].includes(k) ? 1e12 : 1e9),
    );
  const title = ((s?.node.title || "") + " → " + p.name.trim()).slice(0, 200);
  async function save() {
    const steps = [
      "현재 설정 백업 및 복귀 경로 확보",
      "예산 확인 · " + s.cost.toLocaleString() + "원",
      "필요 " + s.required + "포트 · " + p.demand + " GiB 확보",
      ...s.direct.filter((v) => p.bypass.includes(v.id)).map((v) => "우회 확인 · " + v.title),
      "교체 · " + title,
      ...s.missing.map((v) => "복구 확인 · " + v.title),
      "연결과 용량 최종 확인",
    ].join("\n");
    await runs.save(
      [{ id: newKey(), title, steps, due: day, interval: 365, checked: [], history: [] }, ...runs.rows],
      "점검표에 추가했습니다. 다음 점검 주기는 365일이며 점검표에서 바꿀 수 있습니다.",
    );
  }
  return (
    <>
      <small>서비스 지도에서 상위선과 직속 연결당 1포트로 추정합니다. 실제 지도는 변경하지 않습니다.</small>
      <Pick
        label={tr("교체할 장비")}
        value={p.node}
        items={nodes.rows}
        set={(node) => change({ ...p, node, bypass: [] })}
        empty="지도에서 선택"
      />
      {!nodes.rows.length && !nodes.busy && <small>앱의 서비스 지도에서 장비를 먼저 등록하세요.</small>}
      {s && (
        <>
          <label>
            {tr("교체 모델")}
            <input maxLength={80} value={p.name} onChange={(e) => change({ ...p, name: e.target.value })} />
          </label>
          <div className="hz-line">
            {Object.entries(fields).map(([k, name]) => (
              <label key={k}>
                {name}
                <input
                  type="number"
                  min="0"
                  value={p[k]}
                  onChange={(e) => change({ ...p, [k]: e.target.value === "" ? "" : Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          {!!s.direct.length && (
            <details>
              <summary>우회 연결 선택 · 포트 수 유지</summary>
              {s.direct.map((v) => (
                <label key={v.id}>
                  <input
                    type="checkbox"
                    checked={p.bypass.includes(v.id)}
                    onChange={(e) =>
                      change({
                        ...p,
                        bypass: e.target.checked ? [...p.bypass, v.id] : p.bypass.filter((k) => k !== v.id),
                      })
                    }
                  />
                  {v.title}
                </label>
              ))}
            </details>
          )}
          <section className="hz-box">
            <Summary info={s} />
          </section>
          <button disabled={!valid || h.busy} onClick={() => set("swaps", newKey(), p)}>
            비교안 저장
          </button>
          <label>
            교체일
            <DateField type="date" value={day} onChange={(e) => when(e.target.value)} />
          </label>
          <button
            disabled={
              !valid ||
              s.free < 0 ||
              s.space < 0 ||
              !day ||
              runs.busy ||
              runs.rows.some((r) => r.title === title && r.due === day)
            }
            onClick={save}
          >
            선택한 안으로 점검표 만들기
          </button>
          {s.free < 0 || s.space < 0 ? (
            <small>포트와 용량이 부족한 안은 저장해 두고 보완할 수 있습니다.</small>
          ) : null}
        </>
      )}
      <small role="status">{nodes.message || runs.message}</small>
      {Object.entries(plans.swaps || {}).map(([id, row]) => {
        const snap = evaluate(nodes.rows, row);
        return (
          <section key={id} className="hz-box">
            <strong>
              {snap?.node.title || "지도에서 삭제됨"} → {row.name}
            </strong>
            {snap && (
              <>
                <Summary info={snap} />
                <button onClick={() => change(row)}>이 안 선택</button>
              </>
            )}
            <button onClick={() => set("swaps", id, null)}>비교안 삭제</button>
          </section>
        );
      })}
    </>
  );
}

export function Away() {
  const { h, list } = useSeries(),
    jobs = useJobs(),
    runs = useDocument("runs"),
    calendar = useDocument("calendar");
  const zone = h.page.clock.timezone || "Asia/Seoul",
    today = dayAt(Date.now(), zone);
  const [start, depart] = useState(shift(today, 7)),
    [end, arrive] = useState(shift(today, 14)),
    [plan, when] = useState(shift(today, 6));
  const [certs, report] = useState({}),
    [targets, edit] = useState({}),
    [picks, choose] = useState([]),
    [busy, lock] = useState(false),
    [time, hour] = useState("09:00");
  const now = Date.now() / 1000;
  const metrics = storageMetrics(list).map((m) => ({ enabled: m.automatic, ...m, ...targets[m.id] }));
  const update = (id, data) => edit((old) => ({ ...old, [id]: { ...old[id], ...data } }));
  const valid = start > today && start <= end && end.length === 10;
  const rows = valid
    ? agenda({
        start,
        end,
        zone,
        now,
        certs,
        services: h.services,
        disks: metrics.filter((v) => v.enabled),
        dates: h.forge.desk.service_dates,
        windows: h.settings.maintenance || [],
        runs: runs.rows,
        jobs: jobs.data || [],
      })
    : [];
  const title = (r) => ("출발 전 · " + r.day + " · " + r.label).slice(0, 200);
  const exists = (r) => calendar.rows.some((v) => v.title === title(r) && v.day === plan);
  const selected = rows.filter((r) => picks.includes(r.id) && !exists(r));
  async function check() {
    lock(true);
    const services = h.services.slice();
    try {
      for (const v of services) {
        try {
          const r = await api("hub/desk/certificate/" + v.id, { method: "POST" });
          report((old) => ({ ...old, [v.id]: r }));
        } catch (e) {
          report((old) => ({ ...old, [v.id]: { error: e.message } }));
        }
      }
    } finally {
      lock(false);
    }
  }
  const minute = Number(time.slice(0, 2)) * 60 + Number(time.slice(-2));
  async function save() {
    const items = selected.map((r, i) => {
      const t = minute + 15 * i;
      return {
        id: newKey(),
        title: title(r),
        day: plan,
        time: [Math.floor(t / 60), t % 60].map((n) => String(n).padStart(2, "0")).join(":"),
        minutes: 15,
        repeat: "한 번",
        place: "",
      };
    });
    if (await calendar.save([...items, ...calendar.rows], items.length + "건을 출발 전 일정에 추가했습니다."))
      choose([]);
  }
  const overlap =
    !!plan &&
    calendar.rows.some((r) => {
      const event = onDay(r, plan);
      if (!event) return false;
      const [h, m] = event.time.split(":").map(Number),
        t = h * 60 + m;
      return t < minute + selected.length * 15 && t + event.minutes > minute;
    });
  return (
    <div className="dk-body">
      <div className="hz-line">
        <label>
          {tr("출발일")}
          <DateField
            type="date"
            min={shift(today, 1)}
            value={start}
            onChange={(e) => {
              depart(e.target.value);
              if (e.target.value) when(shift(e.target.value, -1));
              choose([]);
            }}
          />
        </label>
        <label>
          {tr("귀가일")}
          <DateField
            type="date"
            min={start}
            value={end}
            onChange={(e) => {
              arrive(e.target.value);
              choose([]);
            }}
          />
        </label>
      </div>
      <small>
        {zone} · 정기 점검, 서버 예약, 점검 시간과 장비 일정을 모읍니다. 만료와 용량 경고는 출발 전도
        포함합니다.
      </small>
      {!valid && <small role="alert">내일 이후의 출발일과 귀가일을 확인하세요.</small>}
      {jobs.error && <small>{jobs.error.message}</small>}
      <small>{runs.message}</small>
      <details>
        <summary>
          인증서 · {h.services.filter((s) => certs[s.id]?.expires).length}/{h.services.length} {tr("확인")}
        </summary>
        <button disabled={!h.services.length || busy} onClick={check}>
          {busy ? "확인 중…" : "등록한 HTTPS 서버 확인"}
        </button>
        {h.services.map((s) => (
          <small key={s.id}>
            {s.name} ·{" "}
            {certs[s.id]?.expires ? dayAt(certs[s.id].expires * 1000, zone) : certs[s.id]?.error || "미확인"}
          </small>
        ))}
      </details>
      <details>
        <summary>저장소 추세와 한도 · {metrics.filter((v) => v.enabled).length}{tr("개 선택")}</summary>
        <small>
          지표 이름으로 추정한 항목입니다. 단위와 임계값을 확인하세요. 최근 최대 168개 표본을 직선으로
          연장합니다.
        </small>
        {!metrics.length && <small>{tr("저장된 관측값이 없습니다.")}</small>}
        {metrics.map((m) => {
          const r = exhaustion(m, now);
          return (
            <section className="hz-box" key={m.id}>
              <label>
                <input
                  type="checkbox"
                  checked={m.enabled}
                  onChange={(e) => update(m.id, { enabled: e.target.checked })}
                />
                {m.name} {tr("· 현재")} {m.points.at(-1)[1]}
              </label>
              {m.enabled && (
                <>
                  <label>
                    도달 한도
                    <input
                      type="number"
                      value={m.limit}
                      onChange={(e) => update(m.id, { limit: e.target.value })}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={m.free}
                      onChange={(e) => update(m.id, { free: e.target.checked })}
                    />
                    잔여량 감소 기준
                  </label>
                  <small>{r.error || (r.at ? dayAt(r.at * 1000, zone) : "현재 추세로 도달하지 않음")}</small>
                </>
              )}
            </section>
          );
        })}
      </details>
      <b>확인할 항목 · {rows.length}{tr("건")}</b>
      {valid && !rows.length && (
        <small>현재 확인한 범위에는 일정이 없습니다. 미확인 인증서와 추세도 확인하세요.</small>
      )}
      {rows.map((r) => (
        <label key={r.id}>
          <input
            type="checkbox"
            checked={exists(r) || picks.includes(r.id)}
            disabled={exists(r)}
            onChange={(e) => choose(e.target.checked ? [...picks, r.id] : picks.filter((v) => v !== r.id))}
          />
          {r.day} · {r.label} {exists(r) ? "· 배치됨" : r.early ? "· 출발 전" : ""}
        </label>
      ))}
      <div className="hz-line">
        <label>
          {tr("처리 날짜")}
          <DateField
            type="date"
            min={today}
            max={valid ? shift(start, -1) : undefined}
            value={plan}
            onChange={(e) => when(e.target.value)}
          />
        </label>
        <label>
          {tr("시작 시각")}
          <DateField type="time" value={time} onChange={(e) => hour(e.target.value)} />
        </label>
      </div>
      <small>
        날짜순으로 15분씩 배치합니다.{" "}
        {selected.length > 0 &&
          (minute + selected.length * 15 > 1440
            ? "당일에 끝나는 시간을 선택하세요."
            : overlap
              ? "기존 일정과 겹칩니다. 다른 시간을 선택하세요."
              : "")}
      </small>
      <button
        disabled={
          !selected.length ||
          !time ||
          overlap ||
          minute + selected.length * 15 > 1440 ||
          plan < today ||
          plan >= start ||
          calendar.busy ||
          busy
        }
        onClick={save}
      >
        {tr("선택한 점검 일정 추가")}
      </button>
      <small role="status">{calendar.message}</small>
    </div>
  );
}
