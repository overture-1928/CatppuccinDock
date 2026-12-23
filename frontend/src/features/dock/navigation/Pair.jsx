import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter } from "../center/useHub";
import { endpoints, metricsFor, useReading } from "../center/Surface";
import { linksOf } from "../../bookmarks/sites/sites";
import { X } from "lucide-react";

export function binding(h, id) {
  const live = h.studio.data?.bindings?.[id];
  const widget = h.board.dashboard.data?.widgets.find((w) => w.id === h.settings.smart?.[id]);
  return {
    id: live?.server || h.pveLinks?.get(id)?.id || widget?.integration_id || h.extra.bindings?.[id]?.[0],
    query: live?.query,
  };
}
function metrics(source, result, query) {
  const data = result?.metrics || {};
  const entries = metricsFor(source).flatMap(([key, label, unit]) => {
    const value = data[key];
    if (value == null) return [];
    return [
      [
        JSON.stringify([key, unit, key === "query" ? query || "sum(up)" : ""]),
        { label: key === "query" ? query || "sum(up)" : label, unit, value },
      ],
    ];
  });
  return new Map(entries);
}
const display = (x) =>
  x == null
    ? "—"
    : (typeof x.value === "number"
        ? x.value.toLocaleString(displayLocale(), { maximumFractionDigits: 2 })
        : x.value) + (x.unit || "");
export default function Pair({ ids }) {
  const h = useCenter(),
    t = h.desk.tray,
    list = linksOf(h.raw),
    links = ids.map((id) => list.find((l) => l.id === id));
  const available = endpoints(h).filter((s) => metricsFor(s).length);
  const defaults = ids.map((id) => binding(h, id));
  const [picked, choose] = useState(["", ""]);
  const servers = ids.map((_, i) => available.find((s) => s.id === (picked[i] || defaults[i].id)));
  const queries = servers.map((s, i) => (s?.id === defaults[i].id ? defaults[i].query : ""));
  const left = useReading(servers[0], queries[0]),
    right = useReading(servers[1], queries[1]);
  const data = [left, right],
    maps = data.map((q, i) => metrics(servers[i], q.data, queries[i]));
  const keys = [...new Set(maps.flatMap((m) => [...m.keys()]))],
    both = keys.filter((k) => maps.every((m) => m.has(k))),
    only = keys.filter((k) => !both.includes(k));
  const rows = (fields) =>
    fields.map((k) => {
      const [a, b] = maps.map((m) => m.get(k)),
        metric = a || b;
      return (
        <tr key={k}>
          <td>{metric.label}</td>
          <td>{display(a)}</td>
          <td>{display(b)}</td>
          <td>
            {[a?.value, b?.value].every(Number.isFinite)
              ? display({ value: b.value - a.value, unit: a.unit })
              : "—"}
          </td>
        </tr>
      );
    });
  return (
    <>
      <header>
        <strong>서비스 비교</strong>
        <button onClick={() => t.compare(null)} aria-label="비교 닫기">
          <X size={16} />
        </button>
      </header>
      <div className="dk-body">
        <div className="or-pair">
          {links.map((link, i) => (
            <label key={i}>
              {link?.name || "북마크"}
              <select
                value={servers[i]?.id || ""}
                onChange={(e) => choose(picked.map((x, j) => (i === j ? e.target.value : x)))}
              >
                <option value="">연결할 서버 선택</option>
                {available.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.provider}
                  </option>
                ))}
              </select>
              <small>{data[i].isFetching ? "조회 중" : data[i].error?.message || link?.path}</small>
            </label>
          ))}
        </div>
        {!available.length && <small>서비스 연동에서 지표를 제공하는 서버를 등록하세요.</small>}
        <div className="hz-scroll">
          <table>
            <thead>
              <tr>
                <th>공통 지표 · {both.length}</th>
                <th>{links[0]?.name}</th>
                <th>{links[1]?.name}</th>
                <th>{tr("차이")}</th>
              </tr>
            </thead>
            <tbody>
              {rows(both)}
              {!!only.length && (
                <tr>
                  <th colSpan={4}>한쪽에만 있는 지표 · {only.length}</th>
                </tr>
              )}
              {rows(only)}
            </tbody>
          </table>
        </div>
        <small>같은 지표와 단위만 비교합니다. 차이는 오른쪽 값에서 왼쪽 값을 뺀 결과입니다.</small>
      </div>
    </>
  );
}
