import {DateField} from "../../../shared/ui/DateField";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter, write } from "../../dock/center/useHub";
import { useReading, endpoints } from "../../dock/center/Surface";
import { useDocument } from "../../operations/services/Services";
import { Multi } from "../../dock/appearance/Customize";
import { Pick } from "../../dock/panels/Shared";
import { stamp, localStamp } from "../../dock/panels/logic";
import { newKey } from "../../studio/core";
import { impacted } from "../../dock/center/rules";
import { wallTime } from "../../calendar/calendarImport";
import { backups, windows, failurePoints } from "../../operations/monitoring/fleet";
export function Frame({ view: View }) {
  const h = useCenter(),
    client = useQueryClient(),
    queryKey = ["fleet", h.owner];
  const q = useQuery({ queryKey, queryFn: () => api("hub/fleet") });
  if (!q.data) return <button onClick={() => q.refetch()}>{q.error?.message || "계획 확인 중…"}</button>;
  const { plans, runs } = q.data;
  function set(group, key, value) {
    const next = { ...plans[group] };
    if (value) next[key] = value;
    else delete next[key];
    return h.perform(async () => {
      try {
        client.setQueryData(queryKey, await write("fleet", { ...plans, [group]: next }, "PUT"));
      } catch (err) {
        await q.refetch();
        throw err;
      }
    });
  }
  return (
    <div className="dk-body">
      <View {...{ h, plans, runs, set, q }} />
    </div>
  );
}
export function Journeys() {
  return <Frame view={Path} />;
}
export function Impact() {
  return <Frame view={Calendar} />;
}
export function Faults() {
  return <Frame view={Fault} />;
}
export function Replicas() {
  return <Frame view={Copies} />;
}
export function Battery() {
  return <Frame view={Power} />;
}
function Path({ h, plans, runs, set, q }) {
  const [name, title] = useState(""),
    [steps, edit] = useState([]);
  const ids = new Set(h.monitors.flatMap((m) => m.links));
  const links = h.links.filter((v) => ids.has(v.id));
  function label(id) {
    return links.find((v) => v.id === id)?.name || "연결 해제";
  }
  const run = (id) =>
    h.perform(async () => {
      await write("fleet/run/" + id, {});
      await q.refetch();
    }, "점검 결과를 기록했습니다.");
  return (
    <>
      <small>
        상태 확인이 승인된 주소만 순서대로 조회합니다. 계정당 30초 간격으로 한 번씩 실행하고 로그인 요구나
        응답 실패에서 중지합니다.
      </small>
      <label>
        동선 이름
        <input value={name} maxLength={80} onChange={(e) => title(e.target.value)} />
      </label>
      <ol>
        {steps.map((id, i) => (
          <li key={i}>
            {label(id)} <button onClick={() => edit(steps.filter((_, n) => n !== i))}>{tr("단계 제거")}</button>
          </li>
        ))}
      </ol>
      {steps.length < 8 && (
        <Pick
          items={links}
          label="동선 단계 추가"
          value=""
          set={(v) => v && edit([...steps, v])}
          empty={links.length ? "상태 확인 주소 선택" : "등록된 모니터가 없습니다"}
        />
      )}
      <button
        disabled={!name.trim() || !steps.length || h.busy}
        onClick={async () => {
          if (await set("paths", newKey(), { name, steps })) {
            title("");
            edit([]);
          }
        }}
      >
        동선 등록
      </button>
      {Object.entries(plans.paths).map(([id, p]) => (
        <div key={id} className="hz-box">
          <strong>{p.name}</strong>
          <p>{p.steps.map(label).join(" → ")}</p>
          <div className="hz-line">
            <button disabled={h.busy} onClick={() => run(id)}>
              순서대로 점검
            </button>
            <button onClick={() => set("paths", id)}>동선 삭제</button>
          </div>
        </div>
      ))}
      {runs.map((r, i) => (
        <details key={i} className="hz-box">
          <summary>
            {stamp(r.at)} · {r.name} · 마지막 성공 {r.steps.filter((v) => v.ok).length}/{r.total}{tr("단계")}
          </summary>
          {r.steps.map((s, j) => (
            <p key={j}>
              {j + 1}. {label(s.id)} · {s.ok ? "정상" : "중단"} · {s.status || "응답 없음"} · {s.ms} ms
            </p>
          ))}
        </details>
      ))}
    </>
  );
}
function Calendar({ h, plans, set }) {
  const doc = useDocument("calendar"),
    [id, select] = useState(""),
    [root, pick] = useState(""),
    [time, when] = useState(""),
    [minutes, duration] = useState(60);
  const zone = h.page.clock.timezone || "Asia/Seoul";
  const input = Date.parse(time + ":00Z");
  const from = Number.isFinite(input) ? wallTime(input, zone) : null;
  const rows = useMemo(
    () =>
      from == null ? [] : windows(from / 1000, minutes, root, h.settings, plans.usage, doc.records, zone),
    [from, minutes, root, h.settings, plans.usage, doc.records, zone],
  );
  const affected = impacted(h.settings.dependencies, root);
  affected.add(root);
  const stamp = (t) =>
    new Date(t * 1000).toLocaleString(displayLocale(), { timeZone: zone, dateStyle: "short", timeStyle: "short" });
  const choices = [rows[0]];
  for (const r of rows.slice(1).sort((a, b) => a.cost - b.cost || a.from - b.from)) {
    if (choices.every((c) => Math.abs(c.from - r.from) >= Math.max(3600, minutes * 60))) choices.push(r);
    if (choices.length >= 4) break;
  }
  return (
    <>
      <small>
        캘린더의 사용 일정에 서비스를 연결하세요. 점검 대상의 하위 서비스까지 포함해 다음 7일 동안 30분
        간격으로 겹치는 시간을 합산합니다. {zone}
      </small>
      <Pick
        items={doc.records.map((r) => ({ id: r.id, name: r.day + " · " + r.title }))}
        label="사용 일정"
        value={id}
        set={select}
        empty="필요한 일정 선택"
      />
      {id && (
        <Multi
          items={h.services}
          value={plans.usage[id] || []}
          set={(ids) => set("usage", id, ids.length ? ids : null)}
        />
      )}
      <Pick label="점검할 서비스" items={h.services} value={root} set={pick} empty="서비스 선택" />
      <label>
        희망 시작 시각
        <DateField type="datetime-local" value={time} onChange={(e) => when(e.target.value)} />
      </label>
      <label>
        예상 작업 시간(분)
        <input type="number" min={1} max={1440} value={minutes} onChange={(e) => duration(+e.target.value)} />
      </label>
      {time && from == null && <small>시간대에 존재하지 않는 시각입니다.</small>}
      {root && (
        <small>
          영향 범위 ·{" "}
          {h.services
            .filter((s) => affected.has(s.id))
            .map((s) => s.name)
            .join(", ")}
        </small>
      )}
      {choices.filter(Boolean).map((v, i) => (
        <div key={v.from} className="hz-box">
          <b>
            {i ? "대안 " + i : "요청 시간"} · {stamp(v.from)} ~ {stamp(v.to)}
          </b>
          <small>
            겹침 {Math.ceil(v.cost / 60)}{tr("분 ·")} {v.overlap.map((b) => b.name).join(", ") || "없음"}
          </small>
          <button
            disabled={h.busy || v.from < Date.now() / 1000 || !doc.data}
            onClick={() =>
              h.save({
                maintenance: [...h.settings.maintenance, { service: root, start: v.from, end: v.to }],
              })
            }
          >
            점검 시간 등록
          </button>
        </div>
      ))}
      {h.settings.maintenance
        .filter((v) => v.end > Date.now() / 1000)
        .map((v, i) => (
          <small key={i}>
            {h.services.find((s) => s.id === v.service)?.name || v.service} · {stamp(v.start)} ~{" "}
            {stamp(v.end)}
          </small>
        ))}
    </>
  );
}
function Fault({ h, plans, set }) {
  const [ids, pick] = useState(() => h.services.filter((s) => s.error).map((s) => s.id)),
    [name, change] = useState(""),
    [type, kind] = useState("전원"),
    [evidence, note] = useState("");
  const services = h.services,
    assets = h.extra.assets;
  const labels = (keys) =>
    services
      .filter((v) => keys.includes(v.id))
      .map((v) => v.name)
      .join(", ");
  const rows = failurePoints(ids, services, assets, h.settings.dependencies, plans.routes);
  return (
    <>
      <small>
        현재 오류가 있는 서비스를 먼저 선택합니다. 같은 시점에 중단된 항목을 선택해 공유하는 상위 경로를 좁혀
        보세요.
      </small>
      <Multi items={services} value={ids} set={pick} />
      {ids.length >= 2 && !rows.length && (
        <small>등록된 공통 지점이 없습니다. 장비의 상위 연결과 경로를 확인하세요.</small>
      )}
      {rows.map((r, i) => (
        <div className="hz-box" key={i}>
          <strong>
            {r.type} · {r.name} · {r.match.length}/{ids.length}
          </strong>
          <small>
            {r.evidence || "추정 · 근거 미등록"} · {labels(r.match)}
          </small>
        </div>
      ))}
      <details className="hz-box">
        <summary>공유 경로 편집</summary>
        <Pick
          label="경로 종류"
          items={["전원", "호스트", "네트워크", "볼륨"].map((id) => ({ id, name: id }))}
          value={type}
          set={kind}
        />
        <label>
          공유 지점 이름
          <input value={name} maxLength={80} onChange={(e) => change(e.target.value)} />
        </label>
        <label>
          근거 · 선택
          <input value={evidence} maxLength={180} onChange={(e) => note(e.target.value)} />
        </label>
        <button
          disabled={h.busy || !ids.length || !name.trim()}
          onClick={async () => {
            if (await set("routes", newKey(), { name, type, evidence, services: ids })) {
              change("");
              note("");
            }
          }}
        >
          선택 서비스의 경로 등록
        </button>
        {Object.entries(plans.routes).map(([key, r]) => (
          <p key={key}>
            {r.name} · {labels(r.services)} <button onClick={() => set("routes", key)}>경로 제거</button>
          </p>
        ))}
      </details>
    </>
  );
}

function Copies({ h, plans, set }) {
  const [parent, pick] = useState(""),
    [name, title] = useState(""),
    [disk, storage] = useState(""),
    [at, stampTime] = useState(localStamp()),
    [hours, limit] = useState(24);
  const rows = backups(plans.copies);
  const epoch = Date.parse(at) / 1000;
  return (
    <>
      <small>
        확인한 마지막 일치 시각을 기기 현지 시간으로 기록합니다. 같은 물리 디스크는 같은 이름을 사용하세요.
        상위 사본이 지연되면 하위에도 표시됩니다.
      </small>
      <Pick label="복제 원본" value={parent} set={pick} items={rows} empty="첫 원본 등록" />
      <label>
        {tr("사본 이름")}
        <input maxLength={80} value={name} onChange={(e) => title(e.target.value)} />
      </label>
      <label>
        물리 디스크
        <input maxLength={80} value={disk} onChange={(e) => storage(e.target.value)} />
      </label>
      <label>
        마지막 일치 시각
        <DateField type="datetime-local" value={at} onChange={(e) => stampTime(e.target.value)} />
      </label>
      <label>
        최대 허용 지연(시간)
        <input min={1} max={8760} type="number" value={hours} onChange={(e) => limit(+e.target.value)} />
      </label>
      <button
        disabled={
          h.busy ||
          !name.trim() ||
          !disk.trim() ||
          !epoch ||
          epoch > Date.now() / 1000 ||
          hours < 1 ||
          hours > 8760
        }
        onClick={async () => {
          if (await set("copies", newKey(), { parent, name, disk, at: epoch, hours })) {
            title("");
            storage("");
          }
        }}
      >
        복제 지점 등록
      </button>
      {rows.map((r) => (
        <div key={r.id} className="hz-box">
          <b>{r.chain.map((c) => c.name).join(" → ")}</b>
          <small>경로에서 가장 오래된 기록 · {stamp(r.delay)}</small>
          <small>
            {r.disk} · {stamp(r.at)} · {r.hours}시간 이내
          </small>
          {r.same && <strong>같은 물리 디스크에 사본 중복</strong>}
          {r.stale.length > 0 && <strong>지연 · {r.stale.join(", ")}</strong>}
          <div className="hz-line">
            <button
              disabled={h.busy}
              onClick={() =>
                set("copies", r.id, { ...plans.copies[r.id], at: Math.floor(Date.now() / 1000) })
              }
            >
              방금 일치 확인
            </button>
            <button
              disabled={rows.some((v) => v.parent === r.id) || h.busy}
              onClick={async () => {
                if ((await set("copies", r.id)) && parent === r.id) pick("");
              }}
            >
              지점 삭제
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
function Power({ h, plans, set }) {
  const [id, choose] = useState(""),
    [title, name] = useState(""),
    [scope,group] = useState(null),
    [keep, pick] = useState([]),
    [load, change] = useState({ watts: "", minutes: "" });
  const devices = endpoints(h).filter((v) => v.provider === "nut");
  const q = useReading(devices.find((v) => v.id === id)),
    metrics = q.data?.metrics;
  const all = h.extra.assets.filter((v) => v.watts > 0);
  const assets = all.filter(v=>!scope||scope.includes(v.id))
  const watts = Number(load.watts),
    minutes = Number(load.minutes);
  const draw = assets.reduce((n, v) => n + v.watts, 0);
  const remaining = watts - assets.filter((v) => !keep.includes(v.id)).reduce((n, v) => n + v.watts, 0);
  const valid = minutes > 0 && watts > 0 && draw <= watts && remaining > 0 && keep.length > 0;
  return (
    <>
      <small>
        UPS 실측 전력과 예상 유지 시간을 읽거나 직접 입력하세요. 자산에 등록한 평균 전력만 차감하고 나머지
        부하는 유지합니다. 전력에 반비례하는 단순 추정이며 실제 전원은 제어하지 않습니다.
      </small>
      <Pick label="UPS 연결" items={devices} value={id} set={choose} empty="직접 입력" />
      {id && (
        <button
          disabled={!(metrics?.watts > 0 && metrics?.runtime > 0)}
          onClick={() => change({ watts: metrics.watts, minutes: metrics.runtime })}
        >
          최근 측정값 적용 · {metrics?.watts || "—"} W · {metrics?.runtime || "—"}{tr("분")}
        </button>
      )}
      {Object.entries({ watts: "현재 부하(W)", minutes: "예상 유지 시간(분)" }).map(([k, label]) => (
        <label key={k}>
          {label}
          <input
            type="number"
            min="0"
            step="any"
            value={load[k]}
            onChange={(e) => change({ ...load, [k]: e.target.value })}
          />
        </label>
      ))}
      <details><summary>UPS에 연결한 장비 · {assets.length}{tr("개")}</summary><Multi items={all} value={assets.map(v=>v.id)} limit={150} set={ids=>{group(ids);pick(keep.filter(id=>ids.includes(id)))}}/></details>
      <b>남길 필수 장비</b>
      {!assets.length && <small>서버 자산에서 평균 소비전력을 먼저 입력하세요.</small>}
      <Multi
        items={assets.map((v) => ({ ...v, name: v.name + " · " + v.watts + " W" }))}
        value={keep}
        set={pick}
        limit={150}
      />
      {draw > watts && !!watts && (
        <small>자산 합계가 측정 전력보다 큽니다. 중복 집계와 UPS 범위를 확인하세요.</small>
      )}
      {valid && (
        <output>
          {watts} W → {remaining.toFixed(1)} W · {minutes}{tr("분 → 약")} {Math.round((minutes * watts) / remaining)}
          {tr("분")}
        </output>
      )}
      <label>
        정전 계획 이름
        <input value={title} onChange={(e) => name(e.target.value)} maxLength={80} />
      </label>
      <button
        disabled={!valid || h.busy || !title.trim()}
        onClick={() =>
          set("loads", newKey(), {
            title,
            keep,
            devices:assets.map(v=>v.id),
            minutes,
            watts,
            remaining,
            at: Math.floor(Date.now() / 1000),
          })
        }
      >
        비교 계획 저장
      </button>
      {Object.entries(plans.loads).map(([key, r]) => (
        <div key={key} className="hz-box">
          <strong>
            {r.title} · {stamp(r.at)}
          </strong>
          <small>
            {r.minutes}{tr("분 → 약")} {Math.round((r.minutes * r.watts) / r.remaining)}{tr("분 ·")}{" "}
            {r.keep.map((id) => assets.find((v) => v.id === id)?.name || "자산 확인 필요").join(", ")}
          </small>
          <button
            onClick={() => {
              name(r.title);
              group(r.devices||null)
              pick(r.keep.filter((id) => all.some((v) => v.id === id)));
              change({ watts: r.watts, minutes: r.minutes });
            }}
          >
            현재 자산으로 다시 비교
          </button>
          <button onClick={() => set("loads", key)}>계획 삭제</button>
        </div>
      ))}
    </>
  );
}
