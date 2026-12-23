import {DateField} from "../../../shared/ui/DateField";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter, write } from "../../dock/center/useHub";
import { QueryState, useRemote } from "../../dock/center/Bridge";
import { useHistory } from "../services/readings";
import { useReading, endpoints } from "../../dock/center/Surface";
import { Select, List, useData } from "../../dock/tools/Tools";
import { affected } from "../../dock/tools/state";
import { newKey } from "../../studio/core";
import { Remove } from "../../widgets/designer/Design";
import { Chart, Range, samples } from "../../widgets/designer/Chart";
const date = (n) => new Date(n * 1000).toLocaleString(displayLocale());
const docker = (s) => ["docker", "portainer"].includes(s.provider);
export function Hosts() {
  const h = useCenter(),
    [name, title] = useState(""),
    [ids, pick] = useState([]),
    [id, set] = useState(""),
    [search, type] = useState("");
  const list = endpoints(h),
    hosts = h.plus.prefs.hosts;
  return (
    <>
      <small>같은 물리 서버의 서로 다른 연결을 묶습니다. 연결과 자격 증명은 개별 관리합니다.</small>
      <label>
        서버 별칭
        <input value={name} maxLength={80} onChange={(e) => title(e.target.value)} />
      </label>
      <List items={list.map((x) => ({ ...x, name: x.name + " · " + x.provider }))} value={ids} set={pick} />
      <button
        disabled={!ids.length || !name.trim()}
        onClick={async () => {
          if (await h.plus.save({ hosts: { ...hosts, [id || newKey()]: { name, services: ids } } })) {
            title("");
            pick([]);
            set("");
          }
        }}
      >
        {id ? "서버 묶음 수정" : "서버 묶음 추가"}
      </button>
      <label>
        서버와 연결 찾기
        <input type="search" value={search} onChange={(e) => type(e.target.value)} />
      </label>
      {Object.entries(hosts).map(([key, row]) => {
        const found = list.filter((s) => row.services.includes(s.id));
        if (
          ![row.name, ...found.flatMap((s) => [s.provider, s.name])]
            .join(" ")
            .toLowerCase()
            .includes(search.toLowerCase())
        )
          return null;
        return (
          <article key={key} className="nx-example">
            <div className="pd-row">
              <strong>{row.name}</strong>
              <button
                onClick={() => {
                  set(key);
                  title(row.name);
                  pick(found.map((s) => s.id));
                }}
              >
                {tr("수정")}
              </button>
              <Remove field="hosts" id={key} />
            </div>
            <div className="nx-values">
              {found.map((s) => (
                <button key={s.id} onClick={() => h.setPanel("상태", s.id)}>
                  {s.name} · {s.error ? "조회 오류" : s.at ? date(s.at) : s.provider}
                </button>
              ))}
            </div>
            {found.length < row.services.length && <small>비활성 또는 삭제된 연결이 있습니다.</small>}
            {h.widgets
              .filter(
                (w) =>
                  row.services.includes(w.integration_id) ||
                  w.config.blocks?.some((b) => row.services.includes(b.server)),
              )
              .map((w) => (
                <button
                  key={w.id}
                  onClick={() => {
                    h.forge.inspectWidget(w.id);
                    h.setPanel("위젯 상세");
                  }}
                >
                  {w.name} ↗
                </button>
              ))}
          </article>
        );
      })}
    </>
  );
}
const netKeys = {
  librenms: ["rx", "tx", "Mbps"],
  fortigate: ["rx", "tx", "GiB"],
  mikrotik: ["rx", "tx", "MiB"],
  mapped: ["a", "b", "지표 1·2"],
};
function Rates({ server, range }) {
  const [rx, tx, unit] = netKeys[server.provider],
    q = useReading(server),
    series = useHistory().data?.series?.[server.id] || [];
  const counters = ["fortigate", "mikrotik"].includes(server.provider);
  function points(k) {
    const a = samples(series, k, range, q.data?.metrics?.[k], q.dataUpdatedAt / 1000);
    if (!counters) return a;
    return a
      .slice(1)
      .flatMap(([t, v], i) =>
        v < a[i][1] || t <= a[i][0]
          ? []
          : [[t, ((v - a[i][1]) * (unit === "GiB" ? 2 ** 30 : 2 ** 20) * 8) / 1e6 / (t - a[i][0])]],
      );
  }
  return (
    <article className="nx-example">
      <b>
        {server.name} · {unit}
      </b>
      <QueryState query={q} />
      <div className="pd-pair">
        {[rx, tx].map((k, i) => (
          <div key={k}>
            <small>
              {i ? "송신" : "수신"} · {q.data?.metrics?.[k]?.toLocaleString() ?? "—"}
            </small>
            <Chart type="영역" name={i ? "송신" : "수신"} data={points(k)} unit={counters ? "Mbps" : unit} />
          </div>
        ))}
      </div>
      {counters && (
        <small>
          누적 전송량의 구간 차이로 추정합니다. 카운터 초기화 구간을 제외하고 표본 두 개부터 표시합니다.
        </small>
      )}
    </article>
  );
}
export function Traffic() {
  const h = useCenter(),
    [ids, pick] = useState([]),
    servers = endpoints(h).filter((s) => Object.hasOwn(netKeys, s.provider));
  return (
    <>
      <small>
        LibreNMS, FortiGate, MikroTik 또는 커스텀 API의 첫 두 지표를 수신·송신 순서로 비교합니다. 시간별 수집
        기록을 사용합니다.
      </small>
      <Range />
      <List items={servers} value={ids} set={pick} />
      {!servers.length && <small>설정에서 네트워크 연결을 추가하세요.</small>}
      {servers
        .filter((s) => ids.includes(s.id))
        .slice(0, 6)
        .map((s) => (
          <Rates key={s.id} server={s} range={h.plus.range} />
        ))}
    </>
  );
}
export function Disks() {
  const h = useCenter(),
    [id, select] = useState(""),
    [temp, heat] = useState(55),
    [wear, limit] = useState(85);
  const list = h.services.filter((s) => s.provider === "scrutiny"),
    s = list.find((v) => v.id === id) || list[0],
    q = useReading(s);
  return (
    <>
      <Select
        items={list}
        label="Scrutiny 서버"
        empty={!list.length ? "Scrutiny 연결 필요" : undefined}
        value={s?.id}
        set={select}
      />
      <div className="pd-row">
        <label>
          온도 기준 °C
          <input type="number" value={temp} onChange={(e) => heat(+e.target.value)} />
        </label>
        <label>
          마모 기준 %<input type="number" value={wear} onChange={(e) => limit(+e.target.value)} />
        </label>
      </div>
      {s && <QueryState query={q} />}
      {q.data?.disks?.map((d, i) => (
        <article key={i} className="nx-example">
          <strong>{d.name}</strong> ·{" "}
          <b className={d.status || d.temp >= temp || d.wear >= wear ? "pd-bad" : ""}>
            {d.status ? "SMART 경고" : d.temp >= temp || d.wear >= wear ? "기준 초과" : "정상"}
          </b>
          <p>
            온도 {d.temp ?? "—"} °C · 사용 {d.hours ?? "—"} h · SSD 마모 {d.wear ?? "—"} %
          </p>
        </article>
      ))}
      <small>
        장치가 제공하는 값만 표시합니다. 마모율은 디스크별 percentage_used가 있을 때만 표시합니다.
      </small>
    </>
  );
}
export function Diff() {
  const h = useCenter(),
    list = h.services.filter(docker),
    [id, select] = useState(""),
    path = "studio-tools/compare/" + id,
    q = useData(path, !!id);
  return (
    <>
      <Select label="비교할 연결" empty="Docker · Portainer" items={list} value={id} set={select} />
      <small>
        현재 구성과 이전 검사 결과를 비교합니다. 처음 12개 컨테이너에서 이미지, 자원, 환경 설정, 네트워크,
        재시작 정책을 확인합니다. 환경 변수의 값은 저장하지 않습니다.
      </small>
      <button
        disabled={!id}
        onClick={() =>
          h.perform(async () => {
            await write(path, {});
            await q.refetch();
          }, "변경 검사를 마쳤습니다.")
        }
      >
        지금 비교
      </button>
      {id && <QueryState query={q} />}
      {q.data?.map((v, i) => (
        <article className="nx-example" key={v.at}>
          {date(v.at)} · {v.checked}/{v.total}개 확인
          <p>
            {v.changes.join(" · ") ||
              (i === q.data.length - 1
                ? "비교 기준 생성"
                : v.checked
                  ? "감지된 변경 없음"
                  : "확인 가능한 항목 없음")}
          </p>
        </article>
      ))}
    </>
  );
}
export function useJobs() {
  const h = useCenter();
  return useQuery({
    queryKey: ["container-jobs", h.owner],
    queryFn: () => api("hub/studio-tools/jobs"),
    enabled: !!h.plus.admin,
    refetchInterval: 30000,
  });
}
export function Jobs({ day }) {
  const h = useCenter(),
    q = useJobs();
  if (!h.plus.admin) return null;
  const format = new Intl.DateTimeFormat("sv-SE", { timeZone: h.page.clock.timezone || "Asia/Seoul" });
  const jobs = (q.data || []).filter((x) => !day || format.format(x.due * 1000) === day);
  if (day && !jobs.length) return null;
  return (
    <div className="pd-stack">
      {jobs.map((j) => (
        <div className="pd-row" key={j.id}>
          <strong>
            {j.confirm} · {j.action}
          </strong>
          <span>
            {date(j.due)} · {j.status}
          </span>
          {j.status === "예약" && (
            <button
              onClick={() =>
                h.perform(async () => {
                  await write("studio-tools/jobs/" + j.id, undefined, "DELETE");
                  await q.refetch();
                }, "예약을 취소했습니다.")
              }
            >
              {tr("예약 취소")}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
export function Planner() {
  const h = useCenter(),
    list = h.services.filter(docker),
    jobs = useJobs();
  const [id, set] = useState(""),
    [item, select] = useState(""),
    [action, run] = useState("restart"),
    [name, type] = useState(""),
    [due, datePick] = useState(() => (h.plus.jobDate ? h.plus.jobDate + "T09:00" : ""));
  useEffect(() => {
    h.plus.setJobDate("");
  }, []);
  const q = useRemote(h.plus.admin ? id : "", "containers");
  if (!h.plus.admin) return <small>컨테이너 제어가 허용된 관리자 계정에서 예약할 수 있습니다.</small>;
  const row = q.data?.rows.find((x) => x.id === item);
  return (
    <>
      <Select
        label={tr("서버 연결")}
        items={list}
        value={id}
        set={(v) => {
          set(v);
          select("");
          type("");
        }}
        empty="Docker · Portainer"
      />
      {id && <QueryState query={q} />}
      {q.data?.controls ? (
        <>
          <Select
            label="컨테이너"
            items={q.data.rows}
            value={item}
            empty="선택"
            set={(v) => {
              select(v);
              type("");
            }}
          />
          <div className="pd-row">
            <Select
              label={tr("작업")}
              value={action}
              items={[
                { id: "start", name: "시작" },
                { id: "restart", name: "재시작" },
                { id: "stop", name: "중지" },
              ]}
              set={run}
            />
            <label>
              예약 일시 · 기기 기준
              <DateField type="datetime-local" value={due} onChange={(e) => datePick(e.target.value)} />
            </label>
          </div>
          <label>
            확인용 컨테이너 이름
            <input value={name} onChange={(e) => type(e.target.value)} />
          </label>
          <small>
            실제 서버 작업이 한 번 실행됩니다. 5분 이상 지나면 만료되고 연결 설정이 변경되면 실행하지
            않습니다.
          </small>
          <button
            disabled={!row || name !== row.name || !due || +new Date(due) <= Date.now()}
            onClick={() =>
              h.perform(async () => {
                await write("studio-tools/jobs", {
                  server: id,
                  revision: q.data.revision,
                  item,
                  action,
                  confirm: name,
                  due: +new Date(due) / 1000,
                });
                type("");
                await jobs.refetch();
              }, "작업을 예약했습니다.")
            }
          >
            작업 예약 확정
          </button>
        </>
      ) : (
        id && <small>연결의 관리자 제어 설정을 확인하세요.</small>
      )}
      <QueryState query={jobs} />
      <Jobs />
    </>
  );
}
export function Drill() {
  const h = useCenter(),
    q = useData("graphs"),
    [id, set] = useState(""),
    [value, test] = useState(100),
    [graph, pick] = useState(""),
    [done, mark] = useState([]),
    [trace, show] = useState(null);
  const list = endpoints(h),
    names = list.filter((s) => affected(id, h.settings.dependencies).has(s.id)).map((s) => s.name);
  const g = q.data?.graphs?.find((r) => r.id === graph);
  const tasks = [
    "상위 의존성 점검",
    "영향 범위 기록",
    "대체 주소와 복구 절차 확인",
    "자동화 예상 결과 검토",
    "복구 확인",
  ];
  return (
    <>
      <small>가상 장애입니다. 서버 명령과 알림 전송을 수행하지 않습니다.</small>
      <Select
        label="장애 가정"
        items={list}
        value={id}
        set={(v) => {
          set(v);
          show(null);
          mark([]);
        }}
        empty="연결 선택"
      />
      {id && (
        <>
          <b>예상 영향 · {names.join(" → ")}</b>
          <List items={tasks.map((t) => ({ id: t, name: t }))} value={done} set={mark} />
          <Select
            label="시험할 흐름"
            items={q.data?.graphs || []}
            value={graph}
            set={(v) => {
              pick(v);
              show(null);
            }}
            empty="자동화 선택"
          />
          <label>
            가상 측정값
            <input
              type="number"
              value={value}
              onChange={(e) => {
                test(+e.target.value);
                show(null);
              }}
            />
          </label>
          <button
            disabled={!g}
            onClick={() =>
              h.perform(
                async () => show((await write("graphs/test/preview", { graph: g, value }))[0]),
                "모의 실행 완료",
              )
            }
          >
            실행 경로 시험
          </button>
          {trace && <pre>{trace.error || JSON.stringify(trace.trace, null, 2)}</pre>}
          <button
            onClick={() => {
              mark([]);
              show(null);
            }}
          >
            훈련 초기화 · {done.length}/{tasks.length}
          </button>
        </>
      )}
    </>
  );
}
