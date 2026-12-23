import {DateField, FormInput} from "../../../shared/ui/DateField";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { uid } from "../../apps/kit";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { downloadText } from "../../bookmarks/collections";
import { useOps } from "../../dock/center/Desk";
import { Multi, Picker, Remove } from "../../dock/appearance/Customize";
import { timeLabel } from "../../workspace/knowledge/Library";
import { Trend } from "../../integrations/readings";
import { Network, Server, Cpu, HardDrive, Box, Router, Download, RefreshCw } from "lucide-react";

export function Sync() {
  const h = useCenter(),
    client = useQueryClient(),
    [id, choose] = useState(""),
    [ids, set] = useState([]),
    [status, report] = useState("");
  const servers = h.services.filter((s) => s.provider === "caldav");
  const key = ["workspace", h.owner, "calendar"];
  const q = useQuery({ queryKey: key, queryFn: () => api("workspace/calendar"), enabled: !!id });
  return (
    <details>
      <summary>{tr("CalDAV 일정 동기화")}</summary>
      <small>
        서비스 연동에서 CalDAV 컬렉션을 등록하세요. 서버의 단일 시간 일정을 가져오고 이전에 연결된 일정의 변경
        내용을 양방향으로 동기화합니다. 새로 보낼 일정만 선택하세요. 삭제, 반복, 종일, 초대 일정과 양쪽에서
        수정한 항목은 자동으로 덮어쓰지 않습니다.
      </small>
      <Picker
        label="캘린더 연결"
        items={servers}
        value={id}
        onChange={(v) => {
          choose(v);
          set([]);
          report("");
        }}
      />
      {id && (
        <>
          <Multi
            items={(q.data?.records ?? [])
              .filter((v) => v.repeat === "한 번")
              .map((v) => ({ id: v.id, name: v.day + " · " + v.title }))}
            value={ids}
            set={set}
            limit={1000}
          />
          <button
            disabled={!q.data}
            onClick={() =>
              h.perform(()=>h.desk.tray.track("CalDAV 일정 동기화",async(progress) => {
                const r = await api("integrations/caldav/" + id + "/sync", {
                  method: "POST",
                  body: JSON.stringify({ revision: q.data.revision, ids, zone: h.page.clock.timezone }),
                });
                progress("가져옴 "+r.pulled+" · 보냄 "+r.pushed+" · 충돌 "+r.conflicts)
                await client.invalidateQueries({ queryKey: key });
                set([]);
                report(
                  "가져옴 " +
                    r.pulled +
                    " · 보냄 " +
                    r.pushed +
                    " · 충돌 " +
                    r.conflicts +
                    " · 제외 " +
                    r.skipped +
                    " · 대기 " +
                    r.pending,
                );
              },{app:"calendar"}))
            }
          >
            양방향 동기화
          </button>
          <small>{status}</small>
        </>
      )}
    </details>
  );
}
const types = { 서버: Server, 라우터: Router, VM: Cpu, 컨테이너: Box, 스토리지: HardDrive, 기타: Network };
const num = (v) => (v == null ? "—" : Number(v.toFixed(2)).toLocaleString(displayLocale()));
function Branch({ node, rows, seen, select, services }) {
  const Icon = types[node.kind],
    state = services.find((v) => v.id === node.service);
  seen.add(node.id);
  return (
    <li>
      <button data-bad={!!state?.error} onClick={() => select(node)}>
        <Icon size={15} />
        {node.name}
        <small>{node.address}</small>
      </button>
      <ul>
        {rows
          .filter((r) => r.parent === node.id && !seen.has(r.id))
          .map((r) => (
            <Branch
              key={r.id}
              node={r}
              rows={rows}
              seen={new Set(seen)}
              select={select}
              services={services}
            />
          ))}
      </ul>
    </li>
  );
}
const empty = () => ({
  id: uid(),
  name: "",
  kind: "서버",
  parent: "",
  address: "",
  system: "",
  specs: "",
  purpose: "",
  warranty: "",
  version: "",
  repo: "",
  watts: 0,
  power: "",
  service: "",
});
function Assets({ rows }) {
  const h = useCenter(),
    [item, edit] = useState(empty);
  const patch = (p) => edit({ ...item, ...p });
  const select = (key, label, items) => (
    <Picker
      label={label}
      value={item[key]}
      items={items}
      onChange={(v) => patch({ [key]: v })}
      placeholder={tr("없음")}
    />
  );
  const descendants = new Set([item.id]);
  for (const id of descendants) for (const v of rows) if (v.parent === id) descendants.add(v.id);
  const change = (a) => {
    edit(a);
    document.getElementById("asset-form")?.scrollIntoView({ block: "nearest" });
  };
  const existing = rows.some((r) => r.id === item.id);
  return (
    <details>
      <summary>서버 자산 · 네트워크 구성도 · {rows.length}</summary>
      <small>
        상위 장비를 지정해 연결하고, 구성도의 장비를 눌러 수정하세요. 연결 오류가 있는 장비는 빨간색으로
        표시됩니다.
      </small>
      <ul className="asset-tree">
        {rows
          .filter((r) => !rows.some((a) => a.id === r.parent))
          .map((r) => (
            <Branch key={r.id} node={r} rows={rows} seen={new Set()} select={change} services={h.services} />
          ))}
      </ul>
      <form
        key={item.id}
        id="asset-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await h.saveExtra({
              assets: existing ? rows.map((v) => (v.id === item.id ? item : v)) : [...rows, item],
            })
          )
            edit(empty());
        }}
      >
        <div className="hc-pair">
          <label>
            자산 이름
            <input
              required
              value={item.name}
              maxLength={80}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          <label>
            종류
            <select value={item.kind} onChange={(e) => patch({ kind: e.target.value })}>
              {Object.keys(types).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="hc-pair">
          {select(
            "parent",
            "상위 장비",
            rows.filter((r) => !descendants.has(r.id)),
          )}
          {select("service", "상태 연결", h.services)}
        </div>
        <div className="hc-pair">
          {Object.entries({
            address: "IP · 도메인",
            system: "운영체제",
            specs: "CPU · RAM · 디스크",
            purpose: "용도",
            warranty: "보증 만료",
            repo: "GitHub 소유자/저장소",
            version: "설치 버전",
            watts: "평균 소비전력(W)",
          }).map(([k, label]) => (
            <label key={k}>
              {label}
              <FormInput
                value={item[k]}
                type={k === "watts" ? "number" : k === "warranty" ? "date" : "text"}
                min="0"
                step="any"
                onChange={(e) => patch({ [k]: k === "watts" ? +e.target.value : e.target.value })}
              />
            </label>
          ))}
        </div>
        {select(
          "power",
          "실측 전력 규칙(W)",
          h.probes.map((p) => ({ id: p.id, name: p.config.name })),
        )}
        <div className="hc-row">
          <button className="hc-main">자산 저장</button>
          <button type="button" onClick={() => edit(empty())}>
            새 자산
          </button>
          {existing && (
            <button
              type="button"
              className="danger"
              onClick={async () => {
                if (
                  await h.saveExtra({
                    assets: rows
                      .filter((v) => v.id !== item.id)
                      .map((v) => (v.parent === item.id ? { ...v, parent: "" } : v)),
                  })
                )
                  edit(empty());
              }}
            >
              자산 삭제
            </button>
          )}
        </div>
      </form>
    </details>
  );
}

function Reports({ rows }) {
  const h = useCenter(),
    [period, pick] = useState("week"),
    [open, set] = useState(false);
  const { data, error } = useQuery({
    queryKey: ["report", h.owner, period],
    queryFn: () => api("hub/report?period=" + period),
    enabled: open,
    refetchInterval: 60000,
  });
  const [limit, capacity] = useState(100);
  const [metric, select] = useState("");
  const series = data?.metrics.find((r) => r.id === metric)?.series ?? [];
  const slope = rate(series);
  const days = slope > 0 ? (limit - series.at(-1)[1]) / slope : null;
  const forecast =
    days == null
      ? "증가 추세 없음"
      : days <= 0
        ? "한도 도달"
        : days > 36500
          ? "100년 이상"
          : new Date(Date.now() + days * 86400000).toLocaleDateString(displayLocale());
  const power = rows.map((row) => {
    const samples = data?.metrics.find((r) => r.id === row.power)?.series ?? [];
    const watts = average(samples) ?? row.watts;
    const kwh = (watts * 24 * (period === "week" ? 7 : 30)) / 1000;
    return { name: row.name, watts, kwh, cost: kwh * (h.extra.price ?? 150), measured: !!samples.length };
  });
  return (
    <details onToggle={(e) => set(e.currentTarget.open)}>
      <summary>{tr("운영 보고서 · 용량 예측 · 전력")}</summary>
      <div className="hc-row">
        <button aria-pressed={period === "week"} onClick={() => pick("week")}>
          최근 7일
        </button>
        <button aria-pressed={period === "month"} onClick={() => pick("month")}>
          최근 30일
        </button>
        <button
          disabled={!data}
          onClick={() =>
            downloadText(
              JSON.stringify({ ...data, power }, null, 2),
              "application/json",
              "dock-" + period + ".json",
            )
          }
        >
          <Download size={14} />
          {tr("보고서 저장")}
        </button>
      </div>
      {error && <p role="alert">{error.message}</p>}
      {data && (
        <>
          <h3>가동률 · 장애 {data.alarms.length}{tr("건")}</h3>
          <small>구간 내 남아 있는 검사 표본 기준입니다. 경보는 최근 200건까지 표시합니다.</small>
          {data.monitors.map((m, i) => (
            <div className="hc-row" key={i}>
              <strong>{m.name}</strong>
              {m.failures}/{m.checks} 실패 · {m.uptime}%
            </div>
          ))}
          {data.alarms.length > 0 && (
            <details>
              <summary>경보 목록</summary>
              {data.alarms.map((s, i) => (
                <small key={i}>{s}</small>
              ))}
            </details>
          )}
          {data.metrics.map((m) => (
            <div key={m.id} className="hc-row">
              <strong>{m.name}</strong>
              <Trend label={m.name} values={m.series.map((r) => r[1])} />
              {tr("평균")} {num(average(m.series))}
            </div>
          ))}
          <h3>저장 공간 소진일 예측</h3>
          <div className="hc-pair">
            <Picker label="사용량 측정 규칙" items={data.metrics} value={metric} onChange={select} />
            <label>
              한도 · 측정값과 동일 단위
              <input type="number" value={limit} min={1} onChange={(e) => capacity(+e.target.value)} />
            </label>
          </div>
          <small>
            {series.length < 3
              ? "자동화에서 사용량을 기록하세요. 최소 3개 구간의 평균값이 필요합니다."
              : "선형 추세 · 일평균 " + num(slope) + " 증가 · " + forecast}
          </small>
          <h3>전력 사용량과 예상 요금</h3>
          <form
            className="hc-row"
            onSubmit={(e) => {
              e.preventDefault();
              h.saveExtra({ price: +e.target.elements.rate.value });
            }}
          >
            <label>
              원 / kWh
              <input
                name="rate"
                type="number"
                min={0}
                max={100000}
                step="any"
                defaultValue={h.extra.price ?? 150}
              />
            </label>
            <button>단가 적용</button>
          </form>
          <small>실측 평균 또는 자산에 입력한 전력을 기준으로 24시간 가동을 가정합니다.</small>
          {power.map((r, i) => (
            <div key={i} className="hc-row">
              <strong>{r.name}</strong>
              <small>
                {r.measured ? "실측 평균" : "입력값"} {num(r.watts)} W
              </small>
              {num(r.kwh)} kWh · {num(Math.round(r.cost))}{tr("원")}
            </div>
          ))}
          <strong>
            {tr("합계")} {num(power.reduce((s, r) => s + r.kwh, 0))} kWh · 약{" "}
            {num(Math.round(power.reduce((s, r) => s + r.cost, 0)))}{tr("원")}
          </strong>
        </>
      )}
    </details>
  );
}
function average(series) {
  return series.length
    ? series.reduce((s, r) => s + r[1] * r[2], 0) / series.reduce((s, r) => s + r[2], 0)
    : null;
}
function rate(series) {
  if (series.length < 3) return null;
  const origin = series.reduce((s, r) => s + r[0], 0) / series.length;
  const den = series.reduce((s, r) => s + (r[0] - origin) ** 2, 0);
  return den ? (86400 * series.reduce((s, r) => s + (r[0] - origin) * r[1], 0)) / den : null;
}
export function Fleet() {
  const h = useCenter(),
    rows = h.extra.assets ?? [],
    domains = h.extra.domains ?? [],
    ops = useOps();
  const [versions, set] = useState({}),
    [dns, pick] = useState(""),
    [tls, choose] = useState("");
  const kind = (k) => h.services.filter((s) => s.provider === k);
  const backups = h.services.filter((s) => ["pbs", "truenas", "syncthing"].includes(s.provider));
  const data = (k) => ops.data?.services[k]?.metrics ?? {};
  function refresh(id) {
    const s = h.services.find((r) => r.id === id);
    return (
      <button
        aria-label={s?.name + " 조회"}
        disabled={!s}
        onClick={() =>
          h.perform(async () => {
            await api("integrations/" + s.provider + "/" + id + "/refresh", { method: "POST" });
            await ops.refetch();
          }, "조회했습니다.")
        }
      >
        <RefreshCw size={13} />
      </button>
    );
  }
  return (
    <>
      <Assets rows={rows} />
      <details>
        <summary>{tr("업데이트 센터")}</summary>
        <small>
          자산에 공개 GitHub 저장소와 설치 버전을 지정하세요. 조회한 정식 릴리스는 30분간 재사용합니다.
        </small>
        {rows
          .filter((v) => v.repo)
          .map((a) => {
            const latest = versions[a.id];
            const state =
              latest && a.version
                ? a.version.replace(/^v/, "") === latest.replace(/^v/, "")
                  ? "최신"
                  : "버전 차이"
                : "";
            return (
              <div className="hc-row" key={a.id}>
                <strong>{a.name}</strong>
                <small>
                  {a.version || "미입력"} → {latest || "—"} · {state}
                </small>
                <button
                  onClick={() =>
                    h.perform(async () => {
                      const r = await write("updates/" + a.id);
                      set({ ...versions, [a.id]: r.version });
                    }, "릴리스를 확인했습니다.")
                  }
                >
                  {tr("최신 확인")}
                </button>
              </div>
            );
          })}
      </details>
      <details>
        <summary>백업 현황 · {backups.length}</summary>
        <small>
          Proxmox Backup Server의 작업 결과와 TrueNAS 스냅샷, Syncthing 동기화 상황을 함께 표시합니다.
        </small>
        {backups.map((s) => {
          const r = data(s.id),
            src = ops.data?.services[s.id];
          return (
            <div key={s.id} className="hc-card">
              <div className="hc-row">
                <strong>{s.name}</strong>
                {refresh(s.id)}
              </div>
              <small>
                {src?.error ||
                  (s.provider === "pbs"
                    ? "마지막 백업 " +
                      timeLabel(src?.backup) +
                      " · " +
                      (r.last || "결과 없음") +
                      " · 실패 " +
                      (r.failed ?? "—") +
                      "건"
                    : s.provider === "truenas"
                      ? "스냅샷 " + (r.snapshots ?? "—") + "개"
                      : "동기화 " + num(r.completion) + "%")}
              </small>
            </div>
          );
        })}
        {h.events
          .filter((e) => e.kind === "backup")
          .slice(0, 6)
          .map((e) => (
            <small key={e.id}>
              {timeLabel(e.at)} · {e.message}
            </small>
          ))}
      </details>
      <details>
        <summary>도메인 · DNS · 인증서 · {domains.length}</summary>
        {domains.map((r, i) => (
          <div className="hc-card" key={i}>
            <div className="hc-row">
              <strong>{r.name}</strong>
              <b data-bad={r.expires <= h.date}>
                {r.expires} · {Math.round((Date.parse(r.expires) - Date.parse(h.date)) / 86400000)}{tr("일")}
              </b>
              <Remove
                label={r.name}
                onClick={() => h.saveExtra({ domains: domains.filter((v) => v !== r) })}
              />
            </div>
            <div className="hc-row">
              DNS {data(r.dns).dns ?? "—"}{tr("건")} {refresh(r.dns)} TLS {data(r.tls).days ?? "—"}{tr("일")} {refresh(r.tls)}
            </div>
            {!!ops.data?.services[r.dns]?.records?.length && (
              <details>
                <summary>영역의 DNS 레코드 · 최대 100건</summary>
                {ops.data.services[r.dns].records.map((row, index) => (
                  <small key={index}>{row}</small>
                ))}
              </details>
            )}
          </div>
        ))}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const f = e.currentTarget,
              r = Object.fromEntries(new FormData(f));
            if (
              await h.saveExtra({
                domains: [...domains.filter((v) => v.name !== r.name), { ...r, dns, tls }],
              })
            )
              f.reset();
          }}
        >
          <div className="hc-pair">
            <label>
              도메인
              <input required name="name" maxLength={80} />
            </label>
            <label>
              등록 만료일
              <DateField required name="expires" type="date" />
            </label>
          </div>
          <div className="hc-pair">
            <Picker label="Cloudflare 영역" items={kind("cloudflare")} value={dns} onChange={pick} />
            <Picker label="TLS 인증서" items={kind("certificate")} value={tls} onChange={choose} />
          </div>
          <button>도메인 저장</button>
        </form>
      </details>
      <Reports rows={rows} />
    </>
  );
}
