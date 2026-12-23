import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useHistory } from "./readings";
export { useHistory };
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOps } from "../../dock/center/Desk";
import { api } from "../../../shared/lib/api";
import { useCenter } from "../../dock/center/useHub";
import { Picker, Remove, Multi } from "../../dock/appearance/Customize";
import { Section, QueryState, useRemote } from "../../dock/center/Bridge";
import { extraFields } from "../../../modules/sources/list";
import { stored, remember } from "../../../shared/core/storage";
import { timeLabel } from "../../workspace/knowledge/Library";

const format = (n) => (typeof n === "number" ? n.toLocaleString(displayLocale(), { maximumFractionDigits: 2 }) : "—");
const sourceLabel = (s, k) => extraFields[s.provider]?.find((v) => v[0] === k)?.[1] || k;

function Dashboard() {
  const h = useCenter(),
    key = "dock:watch:" + h.owner;
  const [savedIds, pick] = useState(() => (stored(key) || "").split(",").filter(Boolean));
  const services = h.services.filter((s) => extraFields[s.provider]);
  const ids = savedIds.filter((id) => services.some((s) => s.id === id)).slice(0, 8);
  const selected = services.filter((s) => ids.includes(s.id));
  const live = useQuery({
    queryKey: ["watch", h.owner, selected.map((s) => s.id)],
    queryFn: async () => {
      const output = {};
      for (let i = 0; i < selected.length; i += 3)
        await Promise.all(
          selected.slice(i, i + 3).map(async (s) => {
            try {
              output[s.id] = await api("integrations/" + s.provider + "/" + s.id + "/refresh", {
                method: "POST",
              });
            } catch (e) {
              output[s.id] = { error: e.message };
            }
          }),
        );
      return output;
    },
    enabled: !!selected.length,
    refetchInterval: 30000,
  });
  return (
    <>
      <small>
        열어 둔 동안 30초마다 최대 8개 서버를 조회합니다. Glances 연결에서는 CPU, 메모리, 디스크와 네트워크를
        함께 볼 수 있습니다.
      </small>
      <Multi
        items={services}
        value={ids}
        set={(v) => {
          pick(v);
          remember(key, v.join(","));
        }}
        limit={8}
      />
      <div className="hc-row">
        <button disabled={!selected.length || live.isFetching} onClick={() => live.refetch()}>
          지금 갱신
        </button>
        <small>{live.dataUpdatedAt ? new Date(live.dataUpdatedAt).toLocaleTimeString(displayLocale()) : ""}</small>
      </div>
      <QueryState query={live} />
      <div className="bridge-fleet">
        {selected.map((s) => {
          const data = live.data?.[s.id];
          return (
            <div className="hc-card" key={s.id}>
              <strong>{s.name}</strong>
              {data?.error && <small role="alert">{data.error}</small>}
              {extraFields[s.provider].map(([k, label, unit]) => {
                const value = data?.metrics?.[k];
                return (
                  value != null && (
                    <div key={k}>
                      <div className="hc-row">
                        <small>{label}</small>
                        <b>
                          {typeof value === "string" ? value : format(value)} {unit}
                        </b>
                      </div>
                      {unit === "%" && <meter value={value} min={0} max={100} />}
                    </div>
                  )
                );
              })}
            </div>
          );
        })}
      </div>
    </>
  );
}
function useLocalDay(zone) {
  return useMemo(() => {
    const formatter = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone || "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    });
    return (at) => {
      const d = formatter.format(new Date(at * 1000));
      return [d.slice(0, 10), Number(d.slice(11, 13))];
    };
  }, [zone]);
}
function Calendar() {
  const h = useCenter(),
    q = useHistory(),
    ops = useOps(),
    [id, pick] = useState(""),
    [day, select] = useState(h.date);
  const items = h.links.filter((l) => q.data?.monitors[l.id]),
    key = id || items[0]?.id;
  const history = q.data?.calendar[q.data?.monitors[key]];
  const localDay = useLocalDay(h.page.clock.timezone);
  const days = useMemo(() => {
    const entries = history
      ? Object.entries(history)
      : (ops.data?.states[key]?.history || []).map((r) => [r.at, [1, Number(r.state === "down"), r.ms || 0]]);
    const days = {};
    for (const [time, [n, bad, ms]] of entries) {
      const [date] = localDay(time);
      const r = (days[date] ??= { n: 0, bad: 0, ms: 0 });
      r.n += n;
      r.bad += bad;
      r.ms += ms;
    }
    return days;
  }, [history, ops.data, key, localDay]);
  if (!items.length)
    return q.isFetching || q.isError ? (
      <QueryState query={q} />
    ) : (
      <small>설정의 서비스 상태에서 북마크를 검사 대상으로 등록하면 날짜별 가동률을 볼 수 있습니다.</small>
    );
  const stats = (r) =>
    r
      ? format(100 * (1 - r.bad / r.n)) +
        "% · " +
        r.bad +
        "/" +
        r.n +
        " 실패 · 평균 " +
        format(r.ms / r.n) +
        " ms"
      : "표본 없음";
  return (
    <>
      <Picker label="가동률을 볼 북마크" items={items} value={key || ""} onChange={pick} />
      <QueryState query={q} />
      <small>
        최근 13주 · 왼쪽 위부터 시간순으로 표시합니다. 회색은 기록 없음, 초록은 정상, 주황과 빨강은 실패가
        있었던 날입니다.
      </small>
      <div className="uptime-grid">
        {Array.from({ length: 91 }, (_, i) => {
          const d = new Date(Date.parse(h.date) - (90 - i) * 86400000).toISOString().slice(0, 10),
            r = days[d],
            text = d + " · " + stats(r);
          return (
            <button
              key={d}
              title={text}
              aria-label={text}
              aria-pressed={day === d}
              onFocus={() => select(d)}
              onClick={() => select(d)}
              data-level={!r ? "" : !r.bad ? "good" : r.bad === r.n ? "down" : "warn"}
            />
          );
        })}
      </div>
      <strong>{day}</strong>
      <small>{stats(days[day])}</small>
    </>
  );
}
function Heat() {
  const h = useCenter(),
    q = useHistory(),
    [server, pick] = useState(""),
    [metric, choose] = useState(""),
    [hover, set] = useState("");
  const items = h.services.filter((s) => q.data?.series[s.id]?.length),
    s = items.find((v) => v.id === server) || items[0];
  const series = q.data?.series[s?.id] || [];
  const keys = [...new Set(series.flatMap((r) => Object.keys(r[1])))];
  const key = keys.includes(metric) ? metric : keys[0];
  const localDay = useLocalDay(h.page.clock.timezone);
  const cells = useMemo(() => {
    const cells = Array.from({ length: 168 }, () => []);
    for (const [time, values] of series) {
      const [d, hour] = localDay(time);
      if (values[key] != null) cells[((new Date(d).getUTCDay() + 6) % 7) * 24 + hour].push(values[key]);
    }
    return cells;
  }, [series, key, localDay]);
  if (!keys.length)
    return q.isFetching || q.isError ? (
      <QueryState query={q} />
    ) : (
      <small>
        실시간 서버 대시보드에서 서버를 선택하거나 위젯을 갱신하면 수집한 값이 요일과 시간대별로 표시됩니다.
      </small>
    );
  const avg = cells.map((v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null));
  const max = Math.max(1, ...avg.filter(Number.isFinite));
  return (
    <>
      <QueryState query={q} />
      <small>
        최근 31일간 실제로 수집한 시간대별 평균입니다. 서버 대시보드나 위젯을 조회할 때 표본을 쌓습니다.
      </small>
      <div className="hc-pair">
        <Picker
          label="측정 서버"
          items={items}
          value={s?.id || ""}
          onChange={(v) => {
            pick(v);
            set("");
          }}
        />
        <Picker
          label="성능 지표"
          items={keys.map((k) => ({ id: k, name: sourceLabel(s, k) }))}
          value={key || ""}
          onChange={(v) => {
            choose(v);
            set("");
          }}
        />
      </div>
      <div className="heat-scale">
        <span>0시</span>
        <span>6시</span>
        <span>12시</span>
        <span>18시</span>
        <span>23시</span>
      </div>
      {Array.from("월화수목금토일").map((day, j) => (
        <div className="heat-strip" key={day}>
          <small>{day}</small>
          {avg.slice(j * 24, j * 24 + 24).map((v, i) => {
            const text =
              day + "요일 " + i + "시 · " + format(v) + " · " + cells[j * 24 + i].length + "개 구간";
            return (
              <button
                aria-label={text}
                title={text}
                onMouseEnter={() => set(text)}
                onFocus={() => set(text)}
                onClick={() => set(text)}
                key={i}
                style={
                  v == null
                    ? {}
                    : {
                        background:
                          "color-mix(in srgb, var(--accent) " +
                          (25 + (75 * Math.max(v, 0)) / max) +
                          "%, transparent)",
                      }
                }
              />
            );
          })}
        </div>
      ))}
      <small>{hover || "칸을 선택해 값을 확인하세요."}</small>
    </>
  );
}

function IncidentLogs({ s, at, minutes }) {
  const q = useRemote(s.id, "window", { at: Math.floor(at), minutes });
  return (
    <div>
      <h3>{s.name} · Loki 구간 로그</h3>
      <QueryState query={q} />
      {q.data && <pre>{q.data.details.join("\n") || "구간 내 로그 없음"}</pre>}
    </div>
  );
}
function Incident() {
  const h = useCenter(),
    ops = useOps(),
    history = useHistory();
  const alarms = h.events.filter((e) => e.kind === "alarm");
  const [event, select] = useState(""),
    [windowSize, change] = useState(60);
  const [now] = useState(() => Date.now() / 1000);
  const chosen = alarms.find((a) => a.id === event) || alarms[0],
    at = chosen?.at || now;
  const inRange = (t) => Math.abs(t - at) <= windowSize * 60;
  const rows = h.events
    .filter((e) => inRange(e.at) && ["activity", "alarm", "recovery", "warning"].includes(e.kind))
    .map((r) => ({ time: r.at, text: r.message, flag: r.kind === "alarm" }));
  for (const l of h.links)
    for (const sample of ops.data?.states[l.id]?.history || [])
      if (sample.state === "down" && inRange(sample.at))
        rows.push({ time: sample.at, text: l.title + " · " + sample.detail, flag: true });
  const changes = [];
  for (const s of h.services) {
    const series = history.data?.series[s.id] || [];
    const near = series.filter((r) => r[0] <= at && at - r[0] <= Math.max(windowSize * 60, 7200));
    if (near.length < 2) continue;
    const before = near.at(-2)[1],
      after = near.at(-1)[1];
    for (const k of Object.keys(after))
      if (before[k] != null && after[k] !== before[k])
        changes.push({
          text: s.name + " · " + sourceLabel(s, k) + " · " + format(before[k]) + " → " + format(after[k]),
          ratio: Math.abs(after[k] - before[k]) / Math.max(Math.abs(before[k]), 1),
        });
  }
  const prior = rows
    .filter((r) => r.time <= at && /배포|버전|재시작|restart|→/.test(r.text))
    .sort((a, b) => b.time - a.time)[0];
  const logs = h.services.filter((s) => s.provider === "loki");
  return (
    <>
      <Picker
        label="분석할 경보"
        items={alarms.map((a) => ({ id: a.id, name: timeLabel(a.at) + " · " + a.message }))}
        value={chosen?.id || ""}
        onChange={select}
        placeholder="최근 구간"
      />
      <label>
        전후 시간
        <select value={windowSize} onChange={(e) => change(+e.target.value)}>
          {[15, 60, 180, 720, 1440].map((n) => (
            <option key={n} value={n}>
              {n}{tr("분")}
            </option>
          ))}
        </select>
      </label>
      <small>{tr("기준 시각")} {timeLabel(at)} · 시간상 가까운 변경과 지표 변화를 점검 후보로 표시합니다.</small>
      {prior && (
        <div className="hc-card">
          <strong>직전 변경 · {Math.round((at - prior.time) / 60)}분 전</strong>
          <p>{prior.text}</p>
        </div>
      )}
      <h3>직전 두 시간 구간의 변화</h3>
      {changes
        .sort((a, b) => b.ratio - a.ratio)
        .slice(0, 5)
        .map((v, i) => (
          <small key={i}>{v.text}</small>
        ))}
      {!changes.length && <small>비교할 측정값이 부족합니다.</small>}
      <h3>변경과 장애 시간순 보기</h3>
      <div className="bridge-scroll">
        {rows
          .sort((a, b) => a.time - b.time)
          .map((r, i) => (
            <small data-bad={r.flag} key={i}>
              {timeLabel(r.time)} · {r.text}
            </small>
          ))}
      </div>
      {logs.map((s) => (
        <IncidentLogs key={s.id} s={s} at={at} minutes={windowSize} />
      ))}
    </>
  );
}
function Manuals() {
  const h = useCenter(),
    rows = h.extra.playbooks || [];
  const [service, pick] = useState(""),
    [links, choose] = useState([]);
  const update = (r, patch) =>
    h.saveExtra({ playbooks: rows.map((p) => (r === p ? { ...p, ...patch } : p)) });
  return (
    <>
      {rows.map((r, i) => (
        <div key={i} className="hc-card">
          <strong>
            {r.name} · v{r.version||"1"} · {r.problem||"공통"} · {r.checked.length}/{r.steps.length}
          </strong>
          <small>{h.services.find((s) => s.id === r.service)?.name}</small>
          {r.steps.map((t, j) => (
            <label key={j}>
              <input
                type="checkbox"
                checked={r.checked.includes(j)}
                onChange={(e) =>
                  update(r, {
                    checked: e.target.checked ? [...r.checked, j] : r.checked.filter((n) => n !== j),
                  })
                }
              />
              {t}
            </label>
          ))}
          {h.links
            .filter((l) => r.links.includes(l.id))
            .map((l) => (
              <a key={l.id} className="hc-link" href={l.url} target="_blank" rel="noreferrer">
                {l.title} ↗
              </a>
            ))}
          <div className="hc-row">
            <button onClick={() => update(r, { checked: [] })}>다시 시작</button>
            <Remove
              label={r.name}
              confirm
              onClick={() => h.saveExtra({ playbooks: rows.filter((p) => p !== r) })}
            />
          </div>
        </div>
      ))}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget,
            data = new FormData(form);
          const r = {
            name: data.get("name"),
            service,problem:data.get("problem"),version:data.get("version")||"1",
            links,
            checked: [],
            steps: data
              .get("steps")
              .split("\n")
              .map((v) => v.trim())
              .filter(Boolean),
          };
          if (await h.saveExtra({ playbooks: [...rows, r] })) {
            form.reset();
            pick("");
            choose([]);
          }
        }}
      >
        <label>
          절차서 이름
          <input name="name" required maxLength={80} />
        </label>
        <Picker label="대상 서비스" items={h.services} value={service} onChange={pick} />
        <label>장애 유형 또는 경보 문구<input name="problem" placeholder="예 · 연결 실패" maxLength={80}/></label>
        <label>절차서 버전<input name="version" defaultValue="1" maxLength={30}/></label>
        <label>
          점검 단계 · 한 줄에 한 단계
          <textarea
            name="steps"
            required
            placeholder="오류율 확인&#10;직전 배포 비교"
          />
        </label>
        <Multi items={h.links} value={links} set={choose} limit={30} />
        <button>절차서 저장</button>
      </form>
    </>
  );
}

function Verify() {
  const h = useCenter(),
    items = h.extra.checks || [];
  const [report, set] = useState(null);
  return (
    <>
      <small>
        파일의 SHA-256을 이 기기에서 계산합니다. 독 백업은 선택 시 서버로 전송해 복원 미리보기까지 검사합니다.
        실제 복원 결과는 별도로 기록하세요.
      </small>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget),
            file = f.get("file");
          set(null);
          h.perform(async () => {
            if (file.size > 384 * 1024 ** 2) throw Error("384 MiB 이하 파일을 선택하세요.");
            const hash = Array.from(
              new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())),
              (x) => x.toString(16).padStart(2, "0"),
            ).join("");
            const known =
              f.get("known").trim().toLowerCase() || items.find((r) => r.name === file.name)?.hash;
            let message = !known ? "첫 지문 생성" : hash === known ? "지문 일치" : "지문 불일치";
            if (f.has("dry") && (!known || hash === known)) {
              const result = await api("backups/import-preview", {
                method: "POST",
                body: JSON.stringify({
                  document: JSON.parse(await file.text()),
                  password: f.get("password"),
                }),
              });
              message += " · 복원 미리보기 성공 · 링크 " + result.entries.length + "개";
            }
            set({ name: file.name.slice(0, 80), hash, date: new Date().toISOString(), result: message });
          }, "");
        }}
      >
        <label>
          검증할 백업 파일
          <input type="file" name="file" required />
        </label>
        <label>
          기준 SHA-256 · 비워 두면 같은 이름의 최근 기록 사용
          <input name="known" pattern="[a-fA-F0-9]{64}" />
        </label>
        <label>
          <input type="checkbox" name="dry" />독 백업 복원 미리보기 검사
        </label>
        <label>
          암호화된 독 백업 비밀번호
          <input type="password" autoComplete="off" name="password" />
        </label>
        <button>무결성 확인</button>
      </form>
      {report && (
        <div className="hc-card">
          <strong>{report.result}</strong>
          <small>{report.hash}</small>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const note = new FormData(e.currentTarget).get("note");
              if (
                await h.saveExtra({
                  checks: [{ ...report, result: report.result + " · " + note }, ...items].slice(0, 40),
                })
              )
                set(null);
            }}
          >
            <label>
              복원 시험 결과
              <input name="note" maxLength={350} placeholder="미실시 또는 실제 시험 결과" />
            </label>
            <button>검증 기록 저장</button>
          </form>
        </div>
      )}
      {items.map((r, i) => (
        <div className="hc-card" key={i}>
          <strong>{r.name}</strong>
          <small>
            {r.date.slice(0, 10)} · {r.result}
          </small>
          <small>{r.hash}</small>
          <Remove label={r.name} onClick={() => h.saveExtra({ checks: items.filter((v) => v !== r) })} />
        </div>
      ))}
    </>
  );
}
export function Observe() {
  return (
    <>
      <Section name="실시간 서버 대시보드">
        <Dashboard />
      </Section>
      <Section name="가동률 달력">
        <Calendar />
      </Section>
      <Section name="성능 히트맵">
        <Heat />
      </Section>
      <Section name="장애 원인 분석 · 변경 이력">
        <Incident />
      </Section>
      <Section name="운영 절차서">
        <Manuals />
      </Section>
      <Section name="백업 검증">
        <Verify />
      </Section>
    </>
  );
}
