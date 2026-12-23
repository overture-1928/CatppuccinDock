import {accountFetch} from "../../../shared/lib/accountRequests.js";
import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { Jobs } from "../../dock/insights/Jobs";
import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { useCenter } from "../../dock/center/useHub";
import { QueryState, Section, Servers, useRemote, remote } from "../../dock/center/Bridge";
import { useOps } from "../../dock/center/Desk";
import { endpoints, Readout, metricsFor } from "../../dock/center/Surface";
import { format, newKey } from "../core";
import { ServiceList, Spark, TrendPanel } from "./Boards";

function Stream({ server, item, revision }) {
  const [text, change] = useState(""),
    [follow, watch] = useState(true),
    [search, set] = useState("");
  const view = useRef(null);
  useEffect(() => {
    if (!follow) return;
    const controller = new AbortController(),
      signal = controller.signal;
    let timer;
    const run = async () => {
      try {
        const response = await accountFetch(appUrl("api/hub/remote/" + server.id), {
          method: "POST",
          signal,
          headers: { "X-CatppuccinDock": "1", "Content-Type": "application/json" },
          body: JSON.stringify({ action: "follow", item, revision }),
        });
        if (!response.ok || !response.body) throw Error();
        const reader = response.body.getReader(),
          decode = new TextDecoder();
        let data = "";
        while (!signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          data = (data + decode.decode(value, { stream: true })).slice(-60000);
          change(data);
        }
        if (!signal.aborted) timer = setTimeout(run, 2000);
      } catch {
        if (!signal.aborted) {
          change("연결 설정과 컨테이너 상태를 확인하세요.");
          watch(false);
        }
      }
    };
    run();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [server.id, item, revision, follow]);
  useEffect(() => {
    if (view.current && follow) view.current.scrollTop = view.current.scrollHeight;
  }, [text, follow]);
  return (
    <div className="fg">
      <div className="hc-row">
        <input placeholder="로그 필터" value={search} onChange={(e) => set(e.target.value)} />
        <button onClick={() => watch(!follow)}>{follow ? "스트림 중지" : "실시간 연결"}</button>
      </div>
      <pre className="wb-log" ref={view}>
        {text
          ? text
              .split("\n")
              .filter((l) => l.toLowerCase().includes(search.toLowerCase()))
              .join("\n")
          : "로그를 기다리고 있습니다."}
      </pre>
    </div>
  );
}
export function Projects({ server }) {
  const h = useCenter(),
    q = useRemote(server.id, "containers"),
    [project, choose] = useState(""),
    [selected, pick] = useState(""),
    [state, show] = useState("");
  const groups = [...new Set(q.data?.rows.map((v) => v.project || "") || [])];
  const current = groups.includes(project) ? project : groups[0];
  const list = q.data?.rows.filter((r) => (r.project || "") === current) || [];
  const title = { start: "시작", stop: "중지", restart: "재시작" };
  async function apply(action, rows) {
    const plan = rows.filter((i) =>
      action === "start" ? ["exited", "created"].includes(i.state) : i.state === "running",
    );
    if (
      !plan.length ||
      !await askUser(
        plan.map((i) => i.name + " · " + i.state + " → " + title[action]).join("\n") +
          "\n위 " +
          plan.length +
          "개 작업을 승인할까요? 중간 실패 시 적용된 작업은 유지됩니다.",
      )
    )
      return;
    await h.perform(async () => {
      let done = 0;
      try {
        for (const r of plan) {
          show(done + " / " + plan.length + " · " + r.name);
          if (done) await new Promise((resolve) => setTimeout(resolve, 2200));
          await remote(server.id, action, { item: r.id, confirm: r.name, revision: q.data.revision });
          done++;
        }
      } finally {
        show(done + " / " + plan.length + "개 적용");
        await q.refetch();
      }
    });
  }
  return (
    <div className="fg">
      <QueryState query={q} />
      <div className="hc-row">
        <select
          aria-label="Compose 프로젝트"
          value={current ?? ""}
          onChange={(e) => {
            choose(e.target.value);
            pick("");
          }}
        >
          {groups.map((p) => (
            <option value={p} key={p}>
              {p || "독립 컨테이너"}
            </option>
          ))}
        </select>
        <button onClick={() => q.refetch()}>{tr("새로고침")}</button>
        <small>
          {list.filter((i) => i.state === "running").length} / {list.length} 실행 중
        </small>
      </div>
      {q.data?.controls && current && (
        <div className="hc-row">
          {Object.entries(title).map(([a, v]) => (
            <button key={a} onClick={() => apply(a, list)}>
              {tr("프로젝트")} {v}
            </button>
          ))}
        </div>
      )}
      {state && <small>{state}</small>}
      {list.map((r) => (
        <div className="hc-row" key={r.id}>
          <strong>{r.service || r.name}</strong>
          <small>
            {r.name} · {r.state}
          </small>
          <button onClick={() => pick(selected === r.id ? "" : r.id)} aria-pressed={selected === r.id}>
            실시간 로그
          </button>
          {q.data.controls && (
            <button onClick={() => apply(r.state === "running" ? "restart" : "start", [r])}>
              {r.state === "running" ? "재시작" : "시작"}
            </button>
          )}
        </div>
      ))}
      {list.some((r) => r.id === selected) && (
        <Stream key={selected} item={selected} server={server} revision={q.data.revision} />
      )}
      <small>
        Compose 라벨로 묶습니다. 관리자 계정에서 제어를 허용한 연결만 시작·중지·재시작할 수 있습니다.
      </small>
    </div>
  );
}
function Report({ server }) {
  const h = useCenter();
  const q = useQuery({
    queryKey: ["year", h.owner, server.id],
    queryFn: () => api("hub/workbench/report/" + server.id),
    refetchInterval: 60000,
  });
  const [key, pick] = useState(""),
    [days, range] = useState(90);
  const samples = Object.entries(q.data?.series || {})
    .filter(([ts]) => +ts > Date.now() / 1000 - days * 86400)
    .sort((a, b) => a[0] - b[0]);
  const options = [...new Set(samples.flatMap(([, v]) => Object.keys(v)))],
    field = options.includes(key) ? key : options[0];
  const series = samples.map(([, v]) => v[field]).filter(Boolean);
  const outages = q.data?.incidents || [];
  const duration = (n) =>
    n.start ? Math.max(0, Math.round((n.end || Date.now() / 1000) - n.start)) + "초" : "시작 미확인";
  const lines = outages.map(
    (n) =>
      (n.start ? format(n.start) : "시작 미확인") +
      " → " +
      (n.end ? format(n.end) : "진행 중") +
      " · " +
      duration(n),
  );
  const details = [server.name + " · 장애 보고서", ...lines].join("\n");
  return (
    <div className="fg">
      <QueryState query={q} />
      <div className="hc-row">
        <select aria-label="분석 기간" value={days} onChange={(e) => range(+e.target.value)}>
          {[30, 90, 180, 365].map((n) => (
            <option key={n} value={n}>
              {tr("최근")} {n}{tr("일")}
            </option>
          ))}
        </select>
        <select aria-label="분석 지표" value={field || ""} onChange={(e) => pick(e.target.value)}>
          {options.map((k) => (
            <option key={k} value={k}>
              {metricsFor(server).find(([id]) => id === k)?.[1] || k}
            </option>
          ))}
        </select>
      </div>
      <small>
        하루 평균 · {series.length}일 측정
        {series.length
          ? " · 최고 관측값 " + Math.max(...series.map((v) => v[2])).toLocaleString(displayLocale())
          : ""}
      </small>
      <Spark list={series.map(([sum, n]) => sum / n)} />
      <strong>자동 장애 보고서 · 최근 50건</strong>
      <small>서비스 연결 오류와 복구를 관측한 시각 기준입니다. 점검 중 억제된 알림은 제외됩니다.</small>
      {lines.map((v, i) => (
        <div key={i}>{v}</div>
      ))}
      {!lines.length ? (
        <small>기록된 장애가 없습니다.</small>
      ) : (
        <a
          download={server.name + "-report.txt"}
          href={"data:text/plain;charset=utf-8," + encodeURIComponent(details)}
        >
          보고서 내려받기
        </a>
      )}
    </div>
  );
}
function DiskReader({ server, fill }) {
  const q = useRemote(server.id, "smart");
  const h = useCenter();
  return (
    <div className="fg">
      <QueryState query={q} />
      {q.data?.items.map((d) => (
        <button
          key={d.id}
          onClick={() =>
            h.perform(async () => {
              const sample = await remote(server.id, "smart", { item: d.id });
              fill(sample);
            }, "측정한 값을 채웠습니다. 미확인 항목은 직접 입력하세요.")
          }
        >
          {d.name} · 사용 시간과 수명 조회
        </button>
      ))}
    </div>
  );
}
function Schedule({ server, disk = false }) {
  const h = useCenter(),
    f = h.forge,
    kind = disk ? "disk" : "maintenance";
  const [date, when] = useState(h.date),
    [name, set] = useState(""),
    [note, noteText] = useState(""),
    [hours, time] = useState(disk ? "" : 0),
    [wear, level] = useState(disk ? "" : 0);
  const rows = f.desk?.service_dates || [];
  const items = rows
    .filter((r) => r.server === server.id && r.kind === kind)
    .sort((a, b) => a.date.localeCompare(b.date));
  const save = (service_dates) => f.save({ service_dates });
  return (
    <div className="fg">
      {disk && (
        <>
          <Readout server={server} full />
          <DiskReader
            server={server}
            fill={(v) => {
              set(v.name);
              time(v.hours ?? "");
              level(v.wear ?? "");
              noteText(v.note);
            }}
          />
          <small>
            장치에서 제공하는 사용 시간과 수명 사용률만 표시합니다. 제조사에 따라 누락된 값은 직접 입력하세요.
          </small>
        </>
      )}
      <div className="hc-row">
        <input
          placeholder={disk ? "디스크 이름" : "점검 제목"}
          value={name}
          maxLength={80}
          onChange={(e) => set(e.target.value)}
        />
        <DateField type="date" value={date} onChange={(e) => when(e.target.value)} />
      </div>
      {disk && (
        <div className="fg-pair">
          <label>
            누적 사용 시간
            <input
              type="number"
              min={0}
              max={999999}
              value={hours}
              onChange={(e) => time(e.target.value === "" ? "" : +e.target.value)}
            />
          </label>
          <label>
            수명 사용률 (%)
            <input
              type="number"
              min={0}
              max={255}
              value={wear}
              onChange={(e) => level(e.target.value === "" ? "" : +e.target.value)}
            />
          </label>
        </div>
      )}
      <div className="hc-row">
        <input
          placeholder="작업 메모"
          value={note}
          maxLength={400}
          onChange={(e) => noteText(e.target.value)}
        />
        <button
          className="hc-main"
          disabled={!date || !name.trim() || (disk && (hours === "" || wear === ""))}
          onClick={async () => {
            if (
              await save([...rows, { id: newKey(), name, date, note, server: server.id, kind, wear, hours }])
            ) {
              set("");
              noteText("");
              if (disk) {
                time("");
                level("");
              }
            }
          }}
        >
          {disk ? "점검 기록" : "일정 추가"}
        </button>
      </div>
      {items.map((v) => (
        <div className="hc-row" key={v.id}>
          <strong>{v.name}</strong>
          {v.date} · {v.note}
          {disk ? (
            <b data-bad={v.wear >= 90}>
              {v.hours}시간 · 사용 {v.wear}%
            </b>
          ) : (
            <button
              aria-pressed={v.done}
              onClick={() => save(rows.map((a) => (a === v ? { ...a, done: !a.done } : a)))}
            >
              {v.done ? "완료" : v.date < h.date ? "기한 지남" : "예정"}
            </button>
          )}
          <button onClick={async () => await askUser("점검 기록을 삭제할까요?") && save(rows.filter((a) => a !== v))}>
            {tr("삭제")}
          </button>
        </div>
      ))}
    </div>
  );
}
export function Systems() {
  const h = useCenter(),
    kinds = [...new Set(h.services.map((s) => s.provider))];
  return (
    <>
      <Section name="Docker Compose 프로젝트 · 실시간 로그">
        <Servers kinds={["docker", "portainer"]}>{(s) => <Projects server={s} />}</Servers>
      </Section>
      <Section name="장기 자원 분석 · 자동 장애 보고서">
        <Servers kinds={kinds}>{(s) => <Report server={s} />}</Servers>
      </Section>
      <Section name="서비스별 점검 일정">
        <Servers kinds={kinds}>{(s) => <Schedule server={s} />}</Servers>
      </Section>
      <Section name="디스크 SMART · 수명 기록">
        <Servers kinds={["omv"]}>{(s) => <Schedule server={s} disk />}</Servers>
      </Section>
    </>
  );
}
export function Diagnostics() {
  const h = useCenter(),
    ops = useOps(),
    d = h.forge.desk;
  const services = endpoints(h),
    issues = [];
  const check = (bad, name) => {
    if (bad) issues.push(name);
  };
  const workers = ops.data?.workers;
  for (const job of workers || [])
    check(job.late || job.failures, (job.late ? "실행 지연 · " : "작업 실패 · ") + job.name);
  for (const s of services)
    check(s.error, "연결 오류 · " + s.name + " · " + (ops.data?.services[s.id]?.error || "인증과 주소 확인"));
  for (const w of h.board.dashboard.data?.widgets || []) {
    if (!w.enabled) continue;
    const spec = h.board.catalog.data?.[w.widget_type];
    check(
      !spec ||
        (spec.connections && !Object.hasOwn(spec.connections, w.integration_id)) ||
        (spec.sources && !Object.hasOwn(spec.sources, w.source_id)) ||
        w.config.blocks?.some?.((b) => b.server && !services.some((s) => s.id === b.server)),
      "원본을 확인할 위젯 · " + (w.title || w.widget_type),
    );
    if (w.widget_type === "hub.view" && w.config.source.startsWith("board_"))
      check(!d?.boards.some((b) => "board_" + b.id === w.config.source), "삭제된 대시보드 · " + w.title);
  }
  for (const a of d?.apps || [])
    for (const f of a.fields)
      if (["link", "rollup"].includes(f.type)) {
        const [id, rel, target] = f.option.split(":"),
          parent = d.apps.find((o) => o.id === id);
        check(
          !parent ||
            (rel && !parent.fields.some((r) => r.id === rel)) ||
            (target && !parent.fields.some((r) => r.id === target)) ||
            (f.type === "link" &&
              a.rows.some((r) => r.values[f.id] && !parent.rows.some((v) => v.id === r.values[f.id]))),
          "앱 연결 · " + a.name + " / " + f.name,
        );
      }
  for (const b of d?.boards || [])
    for (const c of b.blocks)
      check(
        c.ref &&
          !({ app: d.apps, widget: h.widgets, history: services, status: services }[c.kind] || []).some(
            (o) => o.id === c.ref,
          ),
        "대시보드 · " + b.name + " / " + c.name,
      );
  for (const p of h.probes) check(p.state.invalid, "측정 오류 · " + p.config.name);
  for (const g of h.forge.graphs.data?.graphs || []) {
    check(
      (g.app && !d?.apps.some((a) => a.id === g.app)) ||
        (g.trigger && !h.probes.some((p) => p.id === g.trigger)),
      "자동화 연결 · " + g.name,
    );
    check(h.forge.graphs.data.runs.find((r) => r.id === g.id)?.error, "최근 실행 실패 · " + g.name);
  }
  return (
    <>
      <Section name={"시스템 자가진단 · " + issues.length + "건"}>
        <div className="fg">
          <QueryState query={ops} />
          {workers && <Jobs items={workers} />}
          {issues.map((v, i) => (
            <div className="hc-alert" key={i}>
              {v}
            </div>
          ))}
          {!issues.length && <small>최근 검사 결과에 문제가 없습니다.</small>}
          <small>
            저장된 연결 오류와 인증 실패를 확인합니다. 만료 여부는 각 서비스의 최근 응답에 따라 표시됩니다.
          </small>
          <button
            onClick={() =>
              h.perform(async () => {
                await Promise.all([
                  h.forge.refresh(),
                  h.forge.graphs.refetch(),
                  ops.refetch(),
                  h.board.dashboard.refetch(),
                  h.refreshFeed(),
                ]);
              }, "상태를 갱신했습니다.")
            }
          >
            최근 결과 다시 읽기
          </button>
        </div>
      </Section>
      <Section name="전체 서비스 상태 페이지">
        <ServiceList h={h} />
      </Section>
    </>
  );
}
export function Related({ server }) {
  const h = useCenter();
  if (!server) return null;
  return (
    <>
      <Readout server={server} full />
      <TrendPanel id={server.id} />
      {["docker", "portainer"].includes(server.provider) && (
        <Section name="연결 컨테이너와 실시간 로그">
          <Projects server={server} />
        </Section>
      )}
      <Section name="관련 점검 일정">
        <Schedule server={server} />
      </Section>
      <Section name="장애 기록">
        <Report server={server} />
      </Section>
      {h.events
        .filter((e) => e.message.includes(server.name))
        .slice(0, 6)
        .map((e) => (
          <small key={e.id}>
            {format(e.at)} · {e.message}
          </small>
        ))}
    </>
  );
}
export function InspectorPanel() {
  const h = useCenter(),
    w = h.widgets.find((w) => w.id === h.forge.inspect);
  if (!w) return <small>{tr("위젯을 다시 선택하세요.")}</small>;
  const ids = [w.integration_id, ...(w.config.blocks || []).map((b) => b.server)];
  const servers = endpoints(h).filter((s) => ids.includes(s.id));
  const links = h.links.filter((l) => h.settings.smart[l.id] === w.id);
  return (
    <div className="fg">
      <div className="hc-row">
        <strong>{w.name}</strong>
        <button
          onClick={() => {
            h.viewVersion("widget/" + w.id);
            h.setPanel("배치");
          }}
        >
          변경 이력
        </button>
      </div>
      {links.map((l) => (
        <button key={l.id} onClick={() => h.inspect(l.id)}>
          {l.title} · 메모와 작업
        </button>
      ))}
      <small>{w.config.text || w.config.content || w.widget_type}</small>
      {servers.map((s) => (
        <Section key={s.id} name={s.name} open={servers.length === 1}>
          <Related server={s} />
        </Section>
      ))}
      {h.probes
        .filter((p) => p.config.widget === w.id)
        .map((p) => (
          <div key={p.id}>
            {p.config.name} · {p.state.value ?? "미측정"}
          </div>
        ))}
    </div>
  );
}
