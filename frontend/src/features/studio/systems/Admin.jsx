import {DateField} from "../../../shared/ui/DateField";
import {tr} from "../../../shared/lib/locale.js";
import { Diff } from "../Diff";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter, write } from "../../dock/center/useHub";
import { metricsFor } from "../../dock/center/Surface";
import { useHistory } from "../../operations/services/readings";
import { Section, remote, QueryState } from "../../dock/center/Bridge";
import { format, newKey } from "../core";
const round = (n) => Number(n.toFixed(2));
function Watch() {
  const h = useCenter(),
    servers = h.services.filter((s) => ["docker", "portainer"].includes(s.provider));
  const q = useQuery({ queryKey: ["watch-config", h.owner], queryFn: () => api("hub/forge/watch") });
  const [key, pick] = useState(""),
    [comment, note] = useState(""),
    [left, a] = useState(""),
    [right, b] = useState("");
  const id = key || servers[0]?.id,
    r = q.data?.[id];
  const update = (enabled, capture) =>
    h.perform(async () => {
      await write("forge/watch/" + id, { enabled, capture });
      await q.refetch();
    });
  const states = servers.flatMap((s) =>
    (q.data?.[s.id]?.records || []).map((v) => ({
      ...v,
      server: s.id,
      key: s.id + v.at,
      name: s.name + " · " + format(v.at),
    })),
  );
  const x = states.find((v) => v.key === left) || states[0],
    y = states.find((v) => v.key === right) || states[1];
  function compare(label, value, choose) {
    return (
      <label>
        {label}
        <select value={value?.key || ""} onChange={(e) => choose(e.target.value)}>
          {states.map((r) => (
            <option key={r.key} value={r.key}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const byName = (x) => Object.fromEntries((x?.data.rows || []).map((v) => [v.name, v]));
  const m = byName(x),
    n = byName(y);
  const diffs = [...new Set([...Object.keys(m), ...Object.keys(n)])].flatMap((k) => {
    if (!m[k] || !n[k]) return [[k, "존재", m[k] ? "있음" : "없음", n[k] ? "있음" : "없음"]];
    return [...new Set([...Object.keys(m[k]), ...Object.keys(n[k])])]
      .filter((f) => JSON.stringify(m[k][f]) !== JSON.stringify(n[k][f]))
      .map((f) => [k, f, JSON.stringify(m[k][f]), JSON.stringify(n[k][f])]);
  });
  return (
    <div className="fg">
      <small>
        Docker 또는 Portainer별 최대 12개 컨테이너의 이미지, CPU·메모리 제한, 포트, 네트워크, 마운트 경로를
        조회합니다. 변경된 구성 20개를 보관합니다.
      </small>
      <QueryState query={q} />
      {id ? (
        <div className="hc-row">
          <select aria-label="구성 기록 서버" value={id} onChange={(e) => pick(e.target.value)}>
            {servers.map((s) => (
              <option value={s.id} key={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button onClick={() => update(!!r?.enabled, true)}>현재 구성 기록</button>
          <button aria-pressed={!!r?.enabled} onClick={() => update(!r?.enabled, !r?.enabled)}>
            시간별 변경 감지
          </button>
          <small>{r?.error || (r?.at && format(r.at))}</small>
        </div>
      ) : (
        <small>설정에서 Docker 또는 Portainer를 연결하세요.</small>
      )}
      {x && (
        <>
          <div className="fg-pair">
            {compare("기준", x, a)}
            {compare("비교 대상", y, b)}
          </div>
          {y && (
            <div className="fg-scroll">
              <details>
                <summary>구성 변경 줄 단위 비교</summary>
                <Diff a={m} b={n} />
              </details>
              <strong>다른 항목 {diffs.length}{tr("개")}</strong>
              <table>
                <tbody>
                  {diffs.map((row, i) => (
                    <tr key={i}>
                      {row.map((v, j) => (
                        <td key={j}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {x.review && (
            <small>
              {x.review.by} · {format(x.review.at)} · {x.review.approve ? "승인" : "반려"} ·{" "}
              {x.review.comment}
            </small>
          )}
          {q.data[x.server]?.records[0]?.at === x.at && (
            <div className="hc-row">
              <input
                maxLength={250}
                placeholder="검토 의견"
                value={comment}
                onChange={(e) => note(e.target.value)}
              />
              {[true, false].map((approve) => (
                <button
                  key={String(approve)}
                  onClick={() =>
                    h.perform(async () => {
                      await write("forge/watch/" + x.server + "/review", { at: x.at, approve, comment });
                      note("");
                      await q.refetch();
                    })
                  }
                >
                  {approve ? "기준 구성 승인" : "반려"}
                </button>
              ))}
              <small>이미 감지된 변경에 검토 기록을 남깁니다. 서버 설정은 유지합니다.</small>
            </div>
          )}
          <details>
            <summary>
              기준 구성 · {x.data.rows.length} / {x.data.total}{tr("개")}
            </summary>
            <pre>{JSON.stringify(x.data.rows, null, 2)}</pre>
          </details>
        </>
      )}
    </div>
  );
}
export function Releases() {
  const h = useCenter(),
    f = h.forge,
    rows = f.desk.releases,
    [repo, change] = useState(""),
    [current, set] = useState(""),
    [results, show] = useState({});
  async function check(r) {
    try {
      const data = await write("forge/release", r);
      show((o) => ({ ...o, [r.repo]: data.tag }));
    } catch (e) {
      show((o) => ({ ...o, [r.repo]: e.message }));
    }
  }
  return (
    <div className="fg">
      <small>공개 GitHub 저장소 기준입니다. 각 버전은 설치된 태그와 비교합니다.</small>
      <div className="hc-row">
        <input placeholder="소유자/저장소" value={repo} onChange={(e) => change(e.target.value)} />
        <input placeholder="현재 태그" value={current} onChange={(e) => set(e.target.value)} />
        <button
          disabled={!repo || !current}
          onClick={() => f.save({ releases: [...rows.filter((v) => v.repo !== repo), { repo, current }] })}
        >
          버전 등록
        </button>
        {!!rows.length && (
          <button
            onClick={() =>
              h.perform(async () => {
                for (const r of rows) await check(r);
              }, "조회했습니다.")
            }
          >
            모두 확인
          </button>
        )}
      </div>
      {rows.map((r) => (
        <div key={r.repo} className="hc-row">
          <button
            onClick={() => {
              change(r.repo);
              set(r.current);
            }}
          >
            {r.repo} · {r.current}
          </button>
          <button onClick={() => check(r)}>{tr("최신 확인")}</button>
          {results[r.repo] && (
            <a target="_blank" rel="noreferrer" href={"https://github.com/" + r.repo + "/releases/latest"}>
              {results[r.repo] === r.current ? "동일" : results[r.repo]}
            </a>
          )}
          <button onClick={() => f.save({ releases: rows.filter((v) => v !== r) })}>{tr("삭제")}</button>
        </div>
      ))}
    </div>
  );
}
function Replay() {
  const h = useCenter(),
    q = useHistory(),
    [at, seek] = useState(0),
    [play, toggle] = useState(false),
    [goal, change] = useState(99.9),
    [id, choose] = useState("");
  const data = q.data || {},
    series = data.series || {};
  const frames = [...new Set(Object.values(series).flatMap((s) => s.map((r) => r[0])))].sort((a, b) => a - b);
  const time = frames[Math.min(at, frames.length - 1)];
  const links = h.links.filter((l) => data.monitors?.[l.id]),
    key = id || links[0]?.id;
  const d = h.forge.desk;
  useEffect(() => {
    if (!play || at >= frames.length - 1) return;
    const t = setTimeout(() => seek((i) => i + 1), 900);
    return () => clearTimeout(t);
  }, [at, play, frames.length]);
  const now = Date.now() / 1000;
  return (
    <div className="fg">
      <QueryState query={q} />
      <strong>가용률 목표 · 최근 30일</strong>
      <small>측정한 표본의 실패 비율을 30일로 환산합니다. 관측하지 않은 구간은 제외합니다.</small>
      {key ? (
        <div className="hc-row">
          <select aria-label="가용률 대상" value={key} onChange={(e) => choose(e.target.value)}>
            {links.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
          <input
            aria-label="가용률 목표"
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={goal}
            onChange={(e) => change(+e.target.value)}
          />
          <button onClick={() => h.forge.save({ targets: { ...d.targets, [key]: goal } })}>목표 저장</button>
        </div>
      ) : (
        <small>상태 검사를 연결한 북마크가 필요합니다.</small>
      )}
      {links
        .filter((l) => l.id === key || d.targets[l.id] != null)
        .map((l) => {
          const samples = Object.entries(data.calendar?.[data.monitors[l.id]] || {}).filter(
            ([t]) => +t > now - 2592000,
          );
          const [count, down] = samples.reduce(([a, b], [, [n, bad]]) => [a + n, b + bad], [0, 0]);
          const t = d.targets[l.id] ?? 99.9;
          return (
            <div key={l.id} className="hc-row">
              <b>{l.title}</b>
              <small>
                {tr("목표")} {t}% · {count}{tr("회")}
              </small>
              {count > 0 && (
                <span className={100 * (1 - down / count) >= t ? "fg-good" : "fg-bad"}>
                  실측 {round(100 * (1 - down / count))}% · 허용 {round(432 * (100 - t))}분 · 잔여{" "}
                  {round(43200 * (1 - t / 100 - down / count))}{tr("분")}
                </span>
              )}
            </div>
          );
        })}
      <strong>장애 시점 재생 · 시간별 평균</strong>
      {!frames.length ? (
        <small>서비스의 측정 기록이 쌓이면 사용할 수 있습니다.</small>
      ) : (
        <>
          <div className="hc-row">
            <button
              onClick={() => {
                if (at >= frames.length - 1) {
                  seek(0);
                  toggle(true);
                } else toggle(!play);
              }}
            >
              {play && at < frames.length - 1 ? "정지" : "재생"}
            </button>
            <span>{format(time)}</span>
            <input
              aria-label="재생 시각"
              type="range"
              min="0"
              max={frames.length - 1}
              value={at}
              onChange={(e) => seek(+e.target.value)}
            />
          </div>
          {h.events
            .filter((v) => v.at >= time && v.at < time + 3600)
            .map((v) => (
              <small key={v.id}>{v.message}</small>
            ))}
          {h.services.map((s) => {
            const r = series[s.id]?.find((v) => v[0] === time);
            if (!r) return null;
            return (
              <section key={s.id}>
                <strong>{s.name}</strong>
                <p>
                  {Object.entries(r[1])
                    .map(([k, v]) => k + " " + round(v))
                    .join(" · ")}
                </p>
              </section>
            );
          })}
        </>
      )}
      <strong>자원 조정 후보 · 최근 30일</strong>
      <small>
        시간별 관측이 24개 이상이며 평균 20%, 95백분위 40% 미만인 사용률을 표시합니다. 변경 전 피크 부하와
        서비스 예비 용량을 확인하세요.
      </small>
      {h.services.flatMap((s) =>
        ["cpu", "memory", "storage"].flatMap((k) => {
          if (!metricsFor(s).some(([field, , unit]) => field === k && unit === "%")) return [];
          const a = (series[s.id] || [])
            .filter(([t]) => t > now - 2592000)
            .map(([, v]) => v[k])
            .filter(Number.isFinite)
            .sort((a, b) => a - b);
          if (a.length < 24 || a.at(-1) > 100 || a[0] < 0) return [];
          const avg = a.reduce((s, v) => s + v, 0) / a.length,
            p95 = a[Math.ceil(a.length * 0.95) - 1];
          return [
            <div className="hc-row" key={s.id + k}>
              <b>
                {s.name} · {k}
              </b>
              <span>
                {tr("평균")} {round(avg)} · P95 {round(p95)} · {a.length}{tr("시간")}
              </span>
              <small>{avg < 20 && p95 < 40 ? "할당량 검토" : "유지"}</small>
            </div>,
          ];
        }),
      )}
    </div>
  );
}
function Logs() {
  const h = useCenter(),
    servers = h.services.filter((s) => ["loki", "docker", "portainer"].includes(s.provider)),
    [selected, set] = useState([]),
    [rows, load] = useState([]),
    [filter, search] = useState(""),
    [at, time] = useState(""),
    [errors, fail] = useState([]);
  async function query() {
    const found = [],
      bad = [];
    for (const s of servers.filter((s) => selected.includes(s.id))) {
      try {
        if (s.provider === "loki") {
          const end = at ? Date.parse(at) : Date.now(),
            r = await remote(s.id, "window", { at: Math.round(end / 1000), minutes: 15 });
          for (const line of r.details) {
            let t = Date.parse(new Date(end).toISOString().slice(0, 10) + "T" + line.slice(0, 8) + "Z");
            if (t > end + 43200000) t -= 86400000;
            else if (t < end - 43200000) t += 86400000;
            found.push({ server: s.name, time: t, line });
          }
        } else {
          const list = await remote(s.id, "containers");
          for (const v of list.rows.filter((r) => r.state === "running").slice(0, 4)) {
            const r = await remote(s.id, "logs", { item: v.id, revision: list.revision });
            for (const line of String(r.content).split("\n").filter(Boolean)) {
              const time = Date.parse(line.split(" ")[0]);
              found.push({ server: s.name + "/" + v.name, time: time || 0, line });
            }
          }
        }
      } catch (e) {
        bad.push(s.name + " · " + e.message);
      }
    }
    load(found.sort((a, b) => b.time - a.time));
    fail(bad);
  }
  const output = rows
    .filter((r) => (r.server + " " + r.line).toLowerCase().includes(filter.toLowerCase()))
    .map((r) => r.server + " · " + r.line)
    .join("\n");
  return (
    <div className="fg">
      <small>Loki는 선택 시각 전후 15분, Docker는 서버별 실행 컨테이너 4개의 최신 로그를 가져옵니다.</small>
      <div className="hc-row">
        {servers.map((s) => (
          <button
            key={s.id}
            aria-pressed={selected.includes(s.id)}
            onClick={() =>
              set(selected.includes(s.id) ? selected.filter((k) => k !== s.id) : [...selected, s.id])
            }
          >
            {s.name}
          </button>
        ))}
      </div>
      <div className="hc-row">
        <DateField
          type="datetime-local"
          aria-label="Loki 조회 시각"
          value={at}
          onChange={(e) => time(e.target.value)}
        />
        <button disabled={!selected.length} onClick={() => h.perform(query, "")}>
          통합 조회
        </button>
        <input value={filter} onChange={(e) => search(e.target.value)} placeholder="서버 또는 로그 검색" />
      </div>
      {errors.map((v, i) => (
        <small key={i}>{v}</small>
      ))}
      {output && (
        <>
          <pre>{output.slice(0, 80000)}</pre>
          <button
            onClick={() =>
              h.askAI({
                mode: "report",
                question: "로그에서 장애 원인 후보와 확인 절차를 찾아 줘",
                context: output.slice(0, 9000),
              })
            }
          >
            AI 분석 자료 검토
          </button>
        </>
      )}
    </div>
  );
}
import {Rehearsal} from '../../operations/release/Backup'
function Drill() {
  const h = useCenter(),
    [pw, set] = useState(""),
    [file, choose] = useState(null),
    [result, show] = useState(null);
  return (
    <div className="fg">
      <small>
        독 JSON 백업을 임시 SQLite에서 빠르게 검사하거나 별도 PostgreSQL과 객체 저장소에서 복원해 봅니다. 데이터베이스 덤프는 지원하지 않습니다.
        최대 24 MiB입니다.
      </small>
      <input
        type="file" aria-label={tr("검사할 백업 파일")}
        accept=".json"
        onChange={(e) => {
          choose(e.target.files[0]);
          show(null);
        }}
      />
      <input
        type="password"
        placeholder="암호화 백업 비밀번호"
        value={pw}
        onChange={(e) => set(e.target.value)}
      />
      <button
        disabled={!file}
        onClick={() =>
          h.perform(async () => {
            show(null);
            if (file.size > 24 * 1024 ** 2) throw Error("24 MiB 이하의 백업을 선택하세요.");
            show(
              await write("forge/read/restore", { document: JSON.parse(await file.text()), password: pw }),
            );
            set("");
          }, "")
        }
      >
        복원 검사
      </button>
      <Rehearsal key={file?.name+":"+file?.lastModified} file={file} pw={pw} set={set}/>
      {result && (
        <p role="status">
          임시 복원 성공 · 북마크 {result.bookmarks} {tr("· 위젯")} {result.widgets} · 앱 {result.apps} · 할 일{" "}
          {result.tasks} · 제한 {result.restricted}
          {result.extended && " · 내 앱, 대시보드, 자동화, 계정 파일 확인"}
        </p>
      )}
    </div>
  );
}
function Playbook() {
  const h = useCenter(),
    f = h.forge,
    list = f.desk.guides,
    [name, label] = useState("서비스 응답 없음"),
    [steps, set] = useState(
      "최근 배포와 장애 시각 대조\n상위 의존 서비스 확인\n로그와 응답 시간 검토\n복구 확인과 보고서 작성",
    );
  const change = (v, done) => f.save({ guides: list.map((r) => (r === v ? { ...r, done } : r)) });
  return (
    <div className="fg">
      <input aria-label="장애 유형" value={name} onChange={(e) => label(e.target.value)} />
      <textarea aria-label="대응 절차" value={steps} onChange={(e) => set(e.target.value)} />
      <button
        onClick={() =>
          f.save({
            guides: [{ id: newKey(), name, steps: steps.split("\n").filter(Boolean), done: [] }, ...list],
          })
        }
      >
        절차 추가
      </button>
      {list.map((v) => (
        <section key={v.id}>
          <strong>
            {v.name} · {v.done.length}/{v.steps.length}
          </strong>
          {v.steps.map((s, i) => (
            <div className="hc-row" key={i}>
              <input
                type="checkbox"
                aria-label={s}
                checked={v.done.includes(i)}
                onChange={() =>
                  change(v, v.done.includes(i) ? v.done.filter((k) => k !== i) : [...v.done, i])
                }
              />
              {s}
              <button onClick={() => h.today.add(s, h.date)}>할 일로</button>
            </div>
          ))}
          <div className="hc-row">
            <button onClick={() => change(v, [])}>처음부터</button>
            <button onClick={() => f.save({ guides: list.filter((r) => r !== v) })}>{tr("삭제")}</button>
          </div>
        </section>
      ))}
    </div>
  );
}
export function Admin() {
  const h = useCenter();
  if (!h.forge.desk) return null;
  return (
    <>
      <Section name="구성 변경 이력과 서버 비교">
        <Watch />
      </Section>

      <Section name="가용률 목표 · 장애 재생 · 자원 분석">
        <Replay />
      </Section>
      <Section name="통합 로그 탐색기">
        <Logs />
      </Section>
      <Section name="백업 복원 검사">
        <Drill />
      </Section>
      <Section name="장애 대응 플레이북">
        <Playbook />
      </Section>
    </>
  );
}
