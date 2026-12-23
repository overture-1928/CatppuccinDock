import { Diff } from "../Diff";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { names, opsNames } from "./LabNavigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Section, Servers, QueryState, useRemote } from "../../dock/center/Bridge";
import { endpoints, readingOptions, Readout } from "../../dock/center/Surface";
import { useCenter } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { Options, file, useLab, post } from "./Workshop";
import { format } from "../core";

import {Incremental} from '../../operations/release/Backup'
function Schedule() {
  const h = useCenter(),
    q = useLab("backups"),
    [days, period] = useState(null),
    [keep, retain] = useState(null),
    [password, change] = useState("");
  const d = q.data;
  if (!d) return <QueryState query={q} />;
  function save(run) {
    h.perform(async () => {
      await post("backups", { days: days ?? d.days ?? 0, keep: keep ?? d.keep ?? 3, password, run });
      change("");
      await q.refetch();
    });
  }
  return (
    <div className="fg">
      <small>
        암호화된 통합 백업을 이 서버의 데이터베이스에 보관합니다. 계정 파일, 이미지와 인증정보는 제외합니다.
        원본 12 MiB까지 지원합니다. 암호는 서버 키로 암호화해 저장합니다. 암호를 바꿔도 기존 파일에는 이전
        암호가 필요합니다.
      </small>
      <div className="hc-row">
        <select value={days ?? d.days ?? 0} onChange={(e) => period(+e.target.value)} aria-label="백업 주기">
          {[0, 1, 7, 30].map((n) => (
            <option key={n} value={n}>
              {n ? n + "일마다" : "예약 끄기"}
            </option>
          ))}
        </select>
        <select aria-label="보관 수" value={keep ?? d.keep ?? 3} onChange={(e) => retain(+e.target.value)}>
          {Array.from({ length: 10 }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1}개 보관
            </option>
          ))}
        </select>
        <input
          aria-label="예약 백업 암호"
          type="password"
          autoComplete="new-password"
          placeholder={d.configured ? "기존 암호 유지" : "암호 12자 이상"}
          value={password}
          onChange={(e) => change(e.target.value)}
        />
        <button onClick={() => save(false)}>예약 저장</button>
        <button onClick={() => save(true)}>저장 후 즉시 백업</button>
      </div>
      <small>
        {d.error || ""} {d.next ? "다음 백업 " + format(d.next) : "예약 꺼짐"}
      </small>
      <Incremental/>
      {d.entries?.map((v) => (
        <a key={v.id} href={appUrl("api/hub/lab/backups/" + v.id)} download>
          {format(v.at)} · {Math.ceil(v.size / 1024)} KB ↓
        </a>
      ))}
    </div>
  );
}
function Health() {
  const h = useCenter(),
    q = useLab("health"),
    [status, set] = useState({}),
    d = q.data;
  const list = endpoints(h);
  const [only, check] = useState(false);
  if (!d) return <QueryState query={q} />;
  async function test(s) {
    set((v) => ({ ...v, [s.id]: "확인 중" }));
    const time = performance.now();
    try {
      await readingOptions(h, s).queryFn();
      set((v) => ({ ...v, [s.id]: "응답 정상 · " + Math.round(performance.now() - time) + " ms" }));
    } catch (e) {
      set((v) => ({ ...v, [s.id]: e.message }));
    }
    q.refetch();
  }
  const total = Object.values(d.storage).reduce((a, b) => a + b, 0);
  return (
    <div className="fg">
      <strong>계정별 저장량 추정 · {(total / 1048576).toFixed(2)} MiB</strong>
      {Object.entries(d.storage)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => (
          <div className="wb-bar" key={k}>
            <small>{k}</small>
            <i style={{ width: (100 * v) / total + "%" }} />
            {Math.ceil(v / 1024)} KB
          </div>
        ))}
      <small>
        연결마다 최근 200회 원격 조회를 집계합니다. 캐시 조회는 표본에서 제외하며 연결 검사는 최근 응답을
        재사용할 수 있습니다.
      </small>
      <div className="hc-row">
        <label>
          <input type="checkbox" checked={only} onChange={(e) => check(e.target.checked)} />
          사용처 미확인만
        </label>
        <button onClick={() => q.refetch()}>통계 갱신</button>
      </div>
      {[
        ...d.checks,
        ...list
          .filter((s) => !d.checks.some((v) => v.id === s.id))
          .map((s) => ({ ...s, used: true, enabled: true, widgets: [] })),
      ]
        .filter((s) => !only || !s.used)
        .map((s) => (
          <div className="lab-card" key={s.id}>
            <div className="hc-row">
              <strong>
                {s.name} · {s.provider}
              </strong>
              <small>
                {s.used ? "" : "사용처 미확인"}{" "}
                {s.count
                  ? s.average + " ms · 오류 " + Math.round((s.errors / s.count) * 100) + "%"
                  : "표본 없음"}
              </small>
              <button disabled={!s.enabled || status[s.id] === "확인 중"} onClick={() => test(s)}>
                연결 검사
              </button>
            </div>
            <small>{status[s.id]}</small>
            {s.widgets.map((w) => (
              <p key={w.id}>
                {w.name} · {w.count ? w.average + " ms · 오류 " + w.errors + "/" + w.count : "개별 표본 없음"}
              </p>
            ))}
          </div>
        ))}
      <details>
        <summary>북마크에 배치되지 않은 위젯</summary>
        {(h.board.dashboard.data?.widgets || [])
          .filter((w) => !h.board.bookmarks.query.data?.tiles?.some((t) => t.i === "widget-" + w.id))
          .map((w) => (
            <p key={w.id}>
              {w.title || w.widget_type} · {w.enabled ? "위젯 탭" : "꺼짐"}
            </p>
          ))}
      </details>
    </div>
  );
}
function Replace() {
  const h = useCenter(),
    [source, from] = useState(""),
    [target, to] = useState(""),
    [widget, one] = useState(""),
    [links, toggle] = useState(false),
    [plan, set] = useState(null);
  const s = h.services.find((r) => r.id === source),
    targets = h.services.filter((t) => t.id !== source && t.provider === s?.provider);
  const items = h.widgets.filter(
    (w) => w.integration_id === source || w.config.blocks?.some?.((b) => b.server === source),
  );
  const payload = { source, target, links: links && !widget, widget };
  return (
    <div className="fg">
      <small>
        같은 서비스에 새 연결을 등록하고 교체 대상을 고르세요. 기존 서버 연결과 인증정보는 유지됩니다. 진행
        중인 자동화와 AI 권한은 옮기지 않습니다.
      </small>
      <div className="hc-row">
        <Options
          label="기존 서버"
          items={h.services}
          value={source}
          choose={(v) => {
            from(v);
            to("");
            one("");
            set(null);
          }}
          empty="기존 서버"
        />
        <Options
          label="새 서버"
          items={targets}
          value={target}
          choose={(v) => {
            to(v);
            set(null);
          }}
          empty="새 서버"
        />
        <Options
          label="교체 범위"
          items={items}
          value={widget}
          choose={(v) => {
            one(v);
            set(null);
          }}
          empty="모든 참조"
        />
        {!widget && (
          <label>
            <input
              type="checkbox"
              checked={links}
              onChange={(e) => {
                toggle(e.target.checked);
                set(null);
              }}
            />
            일치하는 개인 북마크 주소 포함
          </label>
        )}
        <button
          disabled={!target}
          onClick={() => h.perform(async () => set(await post("rebind", payload, "POST")), "")}
        >
          이전 미리보기
        </button>
      </div>
      {plan && (
        <>
          <strong>변경 대상 {plan.changes.length}{tr("건")}</strong>
          {plan.changes.map((v, i) => (
            <small key={i}>{v}</small>
          ))}
          <button
            disabled={!plan.changes.length}
            onClick={async () =>
              await askUser("표시된 연결을 교체하고 화면을 새로 불러올까요?") &&
              h.perform(async () => {
                await post("rebind", { ...payload, revision: plan.revision }, "POST");
                location.reload();
              })
            }
          >
            연결 교체 적용
          </button>
        </>
      )}
    </div>
  );
}
function Reports() {
  const h = useCenter(),
    q = useLab("reports"),
    d = q.data;
  return (
    <div className="fg">
      <QueryState query={q} />
      <div className="hc-row">
        {[0, 7, 30].map((days) => (
          <button
            key={days}
            aria-pressed={(d?.days || 0) === days}
            onClick={() =>
              h.perform(async () => {
                await post("reports", { days });
                await q.refetch();
              })
            }
          >
            {days ? days + "일 보고서 생성 및 예약" : "예약 해제"}
          </button>
        ))}
      </div>
      {d?.next > 0 && <small>다음 보고서 · {format(d.next)}</small>}
      {d?.items?.map((r) => (
        <details key={r.at}>
          <summary>
            {format(r.at)} · {r.days}일 · 경보 {r.alarms.length}{tr("건")}
          </summary>
          {r.monitors.map((m, i) => (
            <p key={i}>
              {m.name} · {m.uptime}% · 장애 표본 {m.failures}/{m.checks}
            </p>
          ))}
          {r.alarms.map((m, i) => (
            <p key={i}>{m}</p>
          ))}
          <button onClick={() => file("report-" + Math.floor(r.at) + ".json", r)}>{tr("보고서 저장")}</button>
        </details>
      ))}
    </div>
  );
}
function Timeline({ server }) {
  const h = useCenter(),
    q = useQuery({
      queryKey: ["year", h.owner, server.id],
      queryFn: () => api("hub/workbench/report/" + server.id),
    }),
    [at, select] = useState("");
  const items = q.data?.incidents.filter((v) => v.start) || [],
    time = +at || items[0]?.start;
  const data = useLab("timeline/" + server.id + "?at=" + time, !!time);
  const [loki, chooseLogs] = useState("");
  const logs = useRemote(time ? loki : "", "window", { at: Math.round(time || 0), minutes: 15 });
  const timeline = [
    ...(data.data || []),
    ...(logs.data?.details || []).map((line) => {
      let at =
        Date.parse(new Date(time * 1000).toISOString().slice(0, 10) + "T" + line.slice(0, 8) + "Z") / 1000;
      if (at > time + 43200) at -= 86400;
      if (at < time - 43200) at += 86400;
      return {
        at: Number.isFinite(at) ? at : time,
        kind: "Loki",
        message: line,
        related: line.includes(server.name) || /error|panic|failed/i.test(line),
      };
    }),
  ].sort((a, b) => a.at - b.at);
  return (
    <div className="fg">
      <QueryState query={q} />
      {time ? (
        <>
          <select value={time} onChange={(e) => select(e.target.value)}>
            {items.map((i) => (
              <option key={i.start} value={i.start}>
                {format(i.start)} · {i.end ? "복구" : "진행 중"}
              </option>
            ))}
          </select>
          <small>
            장애 전후 1시간의 활동·경보와 인접한 시간별 지표입니다. 강조한 항목은 관련 후보입니다.
          </small>
          <QueryState query={data} />
          {h.services.some((s) => s.provider === "loki") && (
            <Options
              items={h.services.filter((s) => s.provider === "loki")}
              value={loki}
              choose={chooseLogs}
              label="장애 로그 원본"
              empty="Loki 로그 추가 · 전후 15분"
            />
          )}
          {loki && <QueryState query={logs} />}
          {timeline.map((r, i) => (
            <div className="lab-card" data-match={r.related} key={i}>
              <small>
                {Math.round((r.at - time) / 60)}{tr("분 ·")} {r.kind}
              </small>
              <div>{r.message}</div>
            </div>
          ))}
        </>
      ) : (
        <small>관측된 장애가 없습니다.</small>
      )}
    </div>
  );
}
function Power({ server }) {
  const h = useCenter(),
    [rate, pick] = useState(h.forge.desk.tools.rate),
    q = useQuery({
      queryKey: ["year", h.owner, server.id],
      queryFn: () => api("hub/workbench/report/" + server.id),
    });
  const points = Object.entries(q.data?.series || {})
    .sort(([a], [b]) => a - b)
    .map(([t, v]) => [t, v.energy?.[2]])
    .filter(([, v]) => Number.isFinite(v));
  const days = points
    .slice(-31)
    .map(([t, n], i, values) => [t, i ? n - values[i - 1][1] : null])
    .filter(([, v]) => v != null && v >= 0);
  const sum = days.reduce((a, [, v]) => a + v, 0);
  return (
    <div className="fg">
      <Readout server={server} full />
      <div className="hc-row">
        <label>
          원/kWh <input type="number" min={0} value={rate} onChange={(e) => pick(+e.target.value)} />
        </label>
        <button onClick={() => h.forge.save({ tools: { ...h.forge.desk.tools, rate } })}>단가 저장</button>
      </div>
      <small>
        일별 누적 최대값의 차이로 계산하며 계량기가 초기화된 구간은 제외합니다. 기본료와 세금은 포함하지
        않습니다.
      </small>
      {days.length ? (
        <>
          <strong>
            {tr("최근")} {days.length}구간 · {sum.toFixed(3)} kWh · 약 {Math.round(sum * rate).toLocaleString()}{tr("원")}
          </strong>
          {days.slice(-7).map(([t, v]) => (
            <small key={t}>
              {format(+t)} · {v.toFixed(3)} kWh
            </small>
          ))}
        </>
      ) : (
        <small>이틀 이상의 누적 기록이 필요합니다.</small>
      )}
    </div>
  );
}
function Upgrade({ server }) {
  const h = useCenter(),
    q = useRemote(server.id, "containers"),
    [id, pick] = useState(""),
    [target, set] = useState(""),
    [notes, edit] = useState("");
  const tools = h.forge.desk.tools,
    items = q.data?.rows || [],
    selected = items.find((r) => r.id === id),
    saved = tools.plans[server.id];
  return (
    <div className="fg">
      <QueryState query={q} />
      <Options label="이미지 비교 대상" items={items} value={id} choose={pick} empty="컨테이너 선택" />
      {selected && (
        <>
          <small>현재 이미지 · {selected.image}</small>
          <small>이전 다이제스트 · {selected.digest}</small>
          <input
            placeholder="목표 이미지와 버전"
            maxLength={300}
            value={target}
            onChange={(e) => set(e.target.value)}
          />
          <textarea
            placeholder="사전 백업, 검증 방법과 복구 순서"
            maxLength={1100}
            value={notes}
            onChange={(e) => edit(e.target.value)}
          />
          <button
            disabled={!target.trim() || !notes.trim() || target === selected.image}
            onClick={() =>
              h.forge.save({
                tools: {
                  ...tools,
                  plans: {
                    ...tools.plans,
                    [server.id]: [
                      selected.name,
                      selected.image + " → " + target,
                      "복구 이미지 · " + selected.digest,
                      notes,
                    ].join("\n"),
                  },
                },
              })
            }
          >
            변경 및 복구 계획 저장
          </button>
        </>
      )}
      {saved && (
        <>
          <pre>{saved}</pre>
          <button onClick={() => file("upgrade-plan.txt", saved)}>계획 내려받기</button>
        </>
      )}
    </div>
  );
}
function Rollback() {
  const h = useCenter(),
    q = useLab("settings"),
    [i, pick] = useState(0),
    [chosen, set] = useState([]),
    v = q.data?.[i]?.data;
  if (!v)
    return (
      <>
        <QueryState query={q} />
        <small>저장한 변경 이력이 없습니다.</small>
      </>
    );
  const keys = Object.keys(v).filter(
    (k) => k !== "aliases" && JSON.stringify(v[k]) !== JSON.stringify(h.settings[k]),
  );
  return (
    <div className="fg">
      <select
        value={i}
        onChange={(e) => {
          pick(+e.target.value);
          set([]);
        }}
      >
        {q.data.map((x, j) => (
          <option key={x.at} value={j}>
            {format(x.at)} 변경 전
          </option>
        ))}
      </select>
      {keys.map((k) => (
        <div className="lab-card" key={k}>
          <label>
            <input
              type="checkbox"
              checked={chosen.includes(k)}
              onChange={(e) => set(e.target.checked ? [...chosen, k] : chosen.filter((t) => t !== k))}
            />{" "}
            {k}
          </label>
          <Diff a={h.settings[k]} b={v[k]} />
        </div>
      ))}
      <button
        disabled={!chosen.length}
        onClick={async () => {
          if (
            await askUser("선택한 독 설정을 되돌릴까요?") &&
            (await h.save(Object.fromEntries(chosen.map((k) => [k, v[k]]))))
          ) {
            set([]);
            await q.refetch();
          }
        }}
      >
        선택한 설정 복원
      </button>
    </div>
  );
}
function Visibility() {
  const [pending, setPending] = useState(null);
  const h = useCenter(),
    tools = h.forge.desk.tools,
    all = [...Object.values(names).flat(), ...Object.values(opsNames).flat()];
  return (
    <div className="fg-pair">
      {all.map((n) => (
        <label key={n}>
          <input
            type="checkbox"
            checked={!(pending || tools.hidden).includes(n)}
            onChange={async (e) => {
              const hidden = e.target.checked ? tools.hidden.filter((k) => k !== n) : [...tools.hidden, n];
              setPending(hidden);
              try {
                await h.forge.save({ tools: { ...tools, hidden } });
              } finally {
                setPending(null);
              }
            }}
          />
          {n}
        </label>
      ))}
    </div>
  );
}
export function LabOps() {
  const h = useCenter();
  if (!h.forge.desk || !opsNames[h.panel]) return null;
  const content = {
    배치: [<Rollback key="Rollback" />],
    상태: [<Health key="Health" />],
    운영: [
      <Replace key="Replace" />,
      <Servers key="timeline" kinds={[...new Set(h.services.map((s) => s.provider))]}>
        {(s) => <Timeline server={s} />}
      </Servers>,
      <Servers key="upgrade" kinds={["docker", "portainer"]}>
        {(s) => <Upgrade server={s} />}
      </Servers>,
      <Servers key="shelly" kinds={["shelly"]}>
        {(s) => <Power server={s} />}
      </Servers>,
      <Reports key="Reports" />,
      <Schedule key="Schedule" />,
    ],
  };
  return (
    <>
      {opsNames[h.panel].map((n, i) =>
        h.forge.desk.tools.hidden.includes(n) ? null : (
          <Section key={n} name={n}>
            {content[h.panel][i]}
          </Section>
        ),
      )}
      {h.panel === "배치" && (
        <Section name="기능 표시 설정">
          <Visibility />
        </Section>
      )}
    </>
  );
}
