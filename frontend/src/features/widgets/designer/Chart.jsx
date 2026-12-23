import {signal} from "../../dock/editor/signals"
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import {useRecord} from "../../bookmarks/tools/History"
import { ConnectionProblem } from "../../integrations/Diagnosis";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useHistory } from "../../operations/services/readings";
import { useCenter } from "../../dock/center/useHub";
import { useReading, metricsFor, endpoints, readingOptions } from "../../dock/center/Surface";
import { QueryState, useRemote } from "../../dock/center/Bridge";
import { Select } from "../../dock/tools/Select";
export const hours = { "1h": 1, "6h": 6, "24h": 24, "7d": 168 };
export const types = ["기본", "선", "막대", "영역", "원형", "게이지", "히트맵"];
const fmt = (v) => (Number.isFinite(v) ? v.toLocaleString(displayLocale(), { maximumFractionDigits: 2 }) : "—");
export function Range() {
  const h = useCenter();
  return (
    <select
      className="nx-range"
      aria-label="공통 시간 범위"
      title="연결한 그래프와 추이의 표시 범위"
      value={h.plus.range}
      onChange={(e) => {
        h.plus.setRange(e.target.value);
        h.setChartTime(null);
      }}
    >
      {Object.keys(hours).map((t) => (
        <option key={t}>{t}</option>
      ))}
    </select>
  );
}
export function Chart({ data, type = "선", maximum = 100, unit = "", name = "", onPoint }) {
  const [at, select] = useState(null);
  const a = data.filter((r) => Number.isFinite(r[1])).slice(-180);
  if (!a.length) return <small>수집된 수치가 없습니다.</small>;
  const low = Math.min(0, ...a.map((r) => r[1])),
    high = Math.max(0, ...a.map((r) => r[1]));
  const ratio = (n) => (n - low) / (high - low || 1),
    x = (i) => 4 + (a.length === 1 ? 146 : (i * 292) / (a.length - 1));
  const [t, v] = a.find((r) => r[0] === at) || a.at(-1),
    pct = Math.min(1, Math.max(0, v / (maximum || 100)));
  const circular = ["게이지", "원형"].includes(type);
  const line = a.map(([, n], i) => x(i) + "," + (83 - ratio(n) * 75)).join(" ");
  return (
    <figure className="nx-plot" aria-label={name}>
      <figcaption>
        <span>{name}</span>
        <b>
          {fmt(v)} {unit}
        </b>
      </figcaption>
      {circular ? (
        <div
          className="nx-ring"
          data-half={type === "게이지"}
          style={{ "--sweep": pct * (type === "게이지" ? 180 : 360) + "deg" }}
        >
          <span>{Math.round(pct * 100)}%</span>
        </div>
      ) : (
        <svg
          viewBox="0 0 300 90"
          preserveAspectRatio="none"
          role="img"
          aria-label={type + " 그래프 · " + name}
        >
          {type !== "히트맵" &&
            [10, 46, 83].map((y) => (
              <path key={y} d={"M 0 " + y + " H 300"} stroke="currentColor" opacity=".13" />
            ))}
          {type === "영역" && (
            <polygon
              points={"4,83 " + line + " " + x(a.length - 1) + ",83"}
              fill="currentColor"
              opacity=".17"
            />
          )}
          {!["히트맵", "막대"].includes(type) && (
            <polyline
              points={line}
              stroke="currentColor"
              vectorEffect="non-scaling-stroke"
              strokeWidth="2"
              fill="none"
            />
          )}
          {a.map(([stamp, n], i) => {
            const w = 300 / a.length,
              cols = Math.min(24, a.length),
              height = 88 / Math.ceil(a.length / cols);
            return (
              <g
                key={stamp}
                onPointerEnter={() => select(stamp)}
                onClick={() => {
                  select(stamp);
                  onPoint?.(stamp);
                }}
                fill={stamp === at ? "var(--peach)" : "currentColor"}
              >
                <title>{fmt(n) + unit}</title>
                {type === "막대" ? (
                  <rect
                    x={i * w + 0.5}
                    width={Math.max(1, w - 1)}
                    y={83 - 75 * Math.max(ratio(n), ratio(0))}
                    height={Math.max(1, 75 * Math.abs(ratio(n) - ratio(0)))}
                  />
                ) : type === "히트맵" ? (
                  <rect
                    x={((i % cols) * 300) / cols}
                    y={Math.floor(i / cols) * height}
                    width={300 / cols - 1}
                    height={height - 1}
                    opacity={0.16 + 0.84 * ratio(n)}
                  />
                ) : (
                  <>
                    <circle cx={x(i)} cy={83 - 75 * ratio(n)} r={at === stamp || a.length === 1 ? 3 : 1} />
                    <rect x={i * w} y="0" width={w} height="90" fill="transparent" />
                  </>
                )}
              </g>
            );
          })}
        </svg>
      )}
      <small>
        {new Date(t * 1000).toLocaleString(displayLocale())} · {a.length}{tr("개 표본")}
      </small>
    </figure>
  );
}
export function findServer(h, w) {
  const id = w?.integration_id || w?.config?.blocks?.find((b) => b.server)?.server;
  return endpoints(h).find((s) => s.id === id);
}
export function samples(series, key, range, value, at) {
  const rows = (series || [])
    .filter(([t, o]) => t >= Date.now() / 1000 - 3600 * hours[range] && Number.isFinite(o[key]))
    .map(([t, o]) => [t, o[key]]);
  if (Number.isFinite(value) && at && at > (rows.at(-1)?.[0] || 0)) rows.push([at, value]);
  return rows;
}
export function cardFields(server, widget) {
  if (server?.provider !== "prometheus") return metricsFor(server);
  const c = widget?.config || {};
  const blocks = c.blocks?.filter((b) => b.kind === "prometheus" && b.server === server.id);
  const rows = blocks?.length
    ? blocks.map((b) => ({ name: b.label, unit: b.unit, query: b.content }))
    : c.metrics?.length
      ? c.metrics
      : [c];
  return rows.map((m, i) => [
    i ? "query_" + (i + 1) : "query",
    m.name || m.query || "가동 대상",
    m.unit ?? (m.query ? "" : "개"),
    m.query || "sum(up)",
  ]);
}

export function cardOptions(h, server, widget) {
  if (server?.provider !== "prometheus") return readingOptions(h, server);
  const fields = cardFields(server, widget);
  const queries = fields.map((f) => f[3]);
  const window = h.plus.range;
  return {
    ...readingOptions(h, server),
    queryKey: ["dock-surface", h.owner, server.provider, server.id, queries, window],
    queryFn: async () => {
      const r = await api("integrations/prometheus/" + encodeURIComponent(server.id) + "/evaluate", {
        method: "POST",
        body: JSON.stringify({ queries, window, timestamps: true }),
      });
      const metrics = {},
        points = {},
        details = [];
      fields.forEach(([k, name], i) => {
        const row = r.metrics[i];
        if (row.error) {
          details.push(name + " · " + row.error);
          return;
        }
        metrics[k] = row.values.at(-1);
        points[k] = row.values.map((v, j) => [row.times[j], v]);
      });
      if (!Object.keys(metrics).length) throw Error(details.join(" / "));
      return { metrics, points, details };
    },
  };
}
export function LiveChart({ server, rule, widget }) {
  const h = useCenter(),
    q = useHistory(),
    live = useQuery(cardOptions(h, server, widget)),
    fields = cardFields(server, widget),
    field = fields.find(([f]) => rule.field === f) || fields[0];
  useRecord(h,widget,live.data,Math.floor(live.dataUpdatedAt/1000),live.isError)
  const [k, label, unit] = field || [];
  const data =
    server.provider === "prometheus"
      ? live.data?.points?.[k] || []
      : samples(
          q.data?.series?.[server.id],
          k,
          h.plus.range,
          live.data?.metrics?.[k],
          live.dataUpdatedAt / 1000,
        );
  return (
    <>
      {live.isError ? (
        <ConnectionProblem
          error={live.error}
          provider={server.provider}
          id={server.id}
          retry={() => live.refetch({ cancelRefetch: false })}
          busy={live.isFetching}
        />
      ) : (
        <QueryState query={live} />
      )}
      <Chart
        data={data}
        type={rule.chart}
        name={label}
        maximum={rule.maximum}
        unit={rule.unit || unit}
        onPoint={h.setChartTime}
      />
    </>
  );
}
export function Guest({ server, rule, selection, full }) {
  const h = useCenter();
  const q = useReading(server);
  const guest = q.data?.inventory?.guests?.find((g) => g.id === selection?.id);
  if (!guest)
    return (
      <>
        <QueryState query={q} />
        <small>{selection ? "선택한 VM을 확인하세요." : "같은 그룹의 카드에서 VM을 선택하세요."}</small>
      </>
    );
  const rows = {
    CPU: fmt(guest.cpu * 100) + "%",
    메모리: guest.maxmem ? fmt((guest.mem / guest.maxmem) * 100) + "%" : "—",
    "가동 상태": guest.status,
    "네트워크 수신": fmt(guest.netin / 1048576) + " MiB",
    "네트워크 송신": fmt(guest.netout / 1048576) + " MiB",
  };
  const show = rule.follow === "기록";
  return (
    <div className="nx-guest">
      <span>
        {guest.name} · {guest.node} · {guest.vmid}
      </span>
      {show ? (
        h.events
          .filter((v) => [guest.id, String(guest.vmid), guest.name].some((n) => n && v.message?.includes(n)))
          .slice(0, 8)
          .map((v, i) => <small key={i}>{v.message}</small>)
      ) : (
        <b>{rows[rule.follow]}</b>
      )}
      {show && <small>최근 독 기록 중 이름 또는 ID가 일치하는 항목</small>}
      {full &&
        Object.entries(rows).map(([k, v]) => (
          <small key={k}>
            {k} · {v}
          </small>
        ))}
    </div>
  );
}
export function Inspect({ server, rule, widget }) {
  const h = useCenter(),
    q = useQuery(cardOptions(h, server, widget)),
    [field, set] = useState(""),
    [type, draw] = useState(rule.chart || "기본");
  const metrics = cardFields(server, widget),
    k = field || metrics.find(([id]) => id === rule.field)?.[0] || metrics[0]?.[0],
    guests = q.data?.inventory?.guests || [];
  const cpus = useRemote(
    server.provider === "glances" && k === "cpu" ? server.id : "",
    "cpudetail",
    {},
    30000,
  );
  const group = rule.group || server.id,
    selection = h.plus.selectedVM[group];
  function choose(g) {
    const bus=h.desk.prefs?.utility?.bus[widget?.id]
    const vmid=guests.find(row=>row.id===g)?.vmid||""
    signal(h,widget?.id,bus,"bus",group)
    if(bus)h.desk.send(prev=>({...prev,[bus]:{...prev[bus],server:server.id,vmid:String(vmid)}}))
    h.plus.selectVM((old) => ({ ...old, [group]: g ? { id: g, server: server.id } : null }));
  }
  return (
    <div className="pd-stack">
      <div className="pd-row">
        <Range />
        <Select label="그래프" items={types} value={type} set={draw} />
      </div>
      <div className="nx-values">
        {metrics.map(([id, name, unit]) => {
          const v = q.data?.metrics?.[id];
          return (
            v != null && (
              <button key={id} aria-pressed={id === k} onClick={() => set(id)}>
                {name} · {typeof v === "number" ? fmt(v) : String(v)} {unit}
              </button>
            )
          );
        })}
      </div>
      <LiveChart server={server} widget={widget} rule={{ ...rule, field: k, chart: type }} />
      {server.provider === "glances" && k === "cpu" && (
        <>
          <QueryState query={cpus} />
          <div className="nx-values">
            {cpus.data?.cores.map((v, i) => (
              <span key={i}>
                코어 {i + 1} · {fmt(v)}%
              </span>
            ))}
          </div>
          {cpus.data?.processes.map((r, i) => (
            <div key={i} className="pd-row">
              <b>{r.name}</b>
              <span>
                CPU {fmt(r.cpu)}% · 메모리 {fmt(r.memory)}%
              </span>
            </div>
          ))}
        </>
      )}
      {guests.length > 0 && (
        <>
          <Select
            label="연결된 카드에서 볼 VM"
            value={selection?.id || ""}
            set={choose}
            empty="선택 해제"
            items={guests.map((g) => ({ id: g.id, name: g.vmid + " · " + g.name }))}
          />
          <small>같은 그룹의 연결 지표에 반영됩니다. 그룹을 비워 두면 이 서버가 기준입니다.</small>
          {selection?.id && (
            <Guest
              server={server}
              rule={{ ...rule, follow: k === "memory" ? "메모리" : "CPU" }}
              selection={selection}
              full
            />
          )}
          {guests.map((g) => (
            <button key={g.id} onClick={() => choose(g.id)} aria-pressed={selection?.id === g.id}>
              {g.name} · {g.status} · CPU {fmt(g.cpu * 100)}% · RAM{" "}
              {g.maxmem ? fmt((100 * g.mem) / g.maxmem) + "%" : "—"}
            </button>
          ))}
        </>
      )}
      {q.data?.details?.slice(0, 24).map((s, i) => (
        <span key={i}>{String(s)}</span>
      ))}
      {q.dataUpdatedAt > 0 && <small>마지막 수신 {new Date(q.dataUpdatedAt).toLocaleString(displayLocale())}</small>}
    </div>
  );
}
