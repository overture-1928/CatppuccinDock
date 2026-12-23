import {tr} from "../../shared/lib/locale.js";
import "./lab/lab.css";
import { useState, useRef } from "react";
import { useQueries } from "@tanstack/react-query";
import { Activity, Database, Server, HardDrive, Cloud, Music, Check, Star, Clock } from "lucide-react";
import { useCenter } from "../dock/center/useHub";
import { endpoints, readingOptions, metricsFor } from "../dock/center/Surface";
import { useHistory } from "../operations/services/readings";
import { calculate } from "../../modules/custom/formula";
import { newKey } from "./core";

const types = {
  value: "계산값",
  text: "텍스트",
  graph: "선 그래프",
  bar: "사용률",
  icon: "아이콘",
  action: "동작 버튼",
};
const icons = { Activity, Database, Server, HardDrive, Cloud, Music, Check, Star, Clock };
const destinations = [
  "상태",
  "운영",
  "내 앱",
  "자동화",
  "자료",
  "북마크",
  "세션",
  "활동",
  "배치",
  "알림",
  "AI",
];
const tones = ["mauve", "blue", "green", "peach", "red", "text"];
const signal = (sample = 30) => ({ server: "", field: "", sample });
function face(kind, x, y, w, h, label) {
  return {
    kind,
    id: newKey(),
    x,
    y,
    w,
    h,
    label,
    tone: "mauve",
    when: "always",
    threshold: 0,
    panel: "상태",
  };
}
export const initialDesign = () => ({
  inputs: [signal(65)],
  formula: "A",
  faces: [
    face("icon", 0, 0, 2, 2, "Activity"),
    face("value", 2, 0, 6, 2, "{value} %"),
    face("action", 8, 0, 4, 2, "상태 보기"),
    face("graph", 0, 2, 12, 3, ""),
  ],
});
export const expand = (text, vars) =>
  text.replace(/\{([\w-]+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));
const num = (n) => (Number.isFinite(n) ? Number(n.toFixed(2)) : "—");
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
function Line({ list }) {
  const lo = Math.min(...list),
    hi = Math.max(...list);
  if (!list.length) return <small>{tr("기록 대기")}</small>;
  const path = list
    .map((v, i) =>
      [(100 * i) / Math.max(1, list.length - 1), 27 - (24 * (v - lo)) / (hi - lo || 1)].join(","),
    )
    .join(" ");
  return (
    <svg
      viewBox="0 0 100 30"
      width="100%"
      height="100%"
      preserveAspectRatio="none"
      aria-label="시간별 계산 기록"
    >
      <polygon points={"0,30 " + path + " 100,30"} fill="currentColor" opacity=".11" />
      <polyline
        points={path}
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
function useSignals(d, sample, days) {
  const h = useCenter(),
    servers = endpoints(h),
    history = useHistory(),
    vars = h.forge.desk.tools.variables;
  const inputs = d.inputs.map((v) => ({
    ...v,
    endpoint: servers.find((s) => s.id === v.server),
    field: expand(v.field, vars),
  }));
  const queries = useQueries({
    queries: inputs.map((v) =>
      readingOptions(
        h,
        sample ? undefined : v.endpoint,
        v.endpoint?.provider === "prometheus" ? v.field : "",
      ),
    ),
  });
  const key = (v) => (v.endpoint?.provider === "prometheus" ? "query" : v.field);
  const args = inputs.map((v, i) => (sample ? v.sample : queries[i].data?.metrics?.[key(v)]));
  const expr = expand(d.formula, vars);
  const value = calculate(expr, args);
  const source = history.data?.series || {};
  const rows = inputs.map(
    (v) =>
      new Map(
        (source[v.server] || [])
          .filter(([t]) => t >= Date.now() / 1000 - days * 86400)
          .map(([t, data]) => [t, data[key(v) === "query" ? "query_1" : key(v)]]),
      ),
  );
  const series = sample
    ? Array.from({ length: 24 }, (_, i) =>
        calculate(
          expr,
          args.map((n) => n * (1 + Math.cos(i * 0.9) * 0.17 + Math.sin(i * 2) * 0.07)),
        ),
      )
    : [...new Set(rows.flatMap((r) => [...r.keys()]))]
        .sort((a, b) => a - b)
        .map((t) =>
          calculate(
            expr,
            rows.map((r) => r.get(t)),
          ),
        );
  return {
    value,
    args,
    series: series.filter(Number.isFinite),
    vars: { ...vars, ...Object.fromEntries(args.map((v, i) => ["ABCDEF"[i], num(v)])), value: num(value) },
    errors: queries.filter((q) => q.isError).map((q) => q.error.message),
  };
}
export function Canvas({ design: d, edit, days = 7, preview = false }) {
  const h = useCenter(),
    [demo, toggle] = useState(true),
    [ids, select] = useState([]),
    clip = useRef([]),
    drag = useRef(),
    root = useRef(),
    [copied, count] = useState(0);
  const sample = (!!edit && demo) || preview;
  const { args, value, series, vars, errors } = useSignals(d, sample, days);
  const active = d.faces.find((f) => f.id === ids[0]),
    servers = endpoints(h);
  const put = (p) => edit({ ...d, ...p });
  const patch = (p) =>
    put({
      faces: d.faces.map((f) => (ids.includes(f.id) ? { ...f, ...(typeof p === "function" ? p(f) : p) } : f)),
    });
  const copy = () => {
    clip.current = d.faces.filter((f) => ids.includes(f.id));
    count(clip.current.length);
  };
  const insert = () => {
    const group = clip.current
      .slice(0, 40 - d.faces.length)
      .map((f) => ({ ...f, id: newKey(), x: Math.min(f.x + 1, 12 - f.w), y: Math.min(f.y + 1, 24 - f.h) }));
    put({ faces: [...d.faces, ...group] });
    select(group.map((v) => v.id));
  };
  const update = (i, p) => put({ inputs: d.inputs.map((v, j) => (j === i ? { ...v, ...p } : v)) });
  const down = (e, f) => {
    if (!edit || e.button !== 0) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      select(ids.includes(f.id) ? ids.filter((k) => k !== f.id) : [...ids, f.id]);
      return;
    }
    const keys = ids.includes(f.id) ? ids : [f.id];
    select(keys);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      width: root.current.clientWidth,
      items: d.faces.filter((o) => keys.includes(o.id)),
      original: d.faces,
      resize: e.target.dataset.corner,
    };
  };
  const move = (e) => {
    const state = drag.current;
    if (!state || e.pointerId !== state.id) return;
    const dx = Math.round((12 * (e.clientX - state.x)) / state.width),
      dy = Math.round((e.clientY - state.y) / 31);
    const bounds = (a, b, n) =>
      clamp(
        n,
        Math.max(...state.items.map((f) => -f[a])),
        Math.min(...state.items.map((f) => (a === "x" ? 12 : 24) - f[a] - f[b])),
      );
    put({
      faces: state.original.map((f) =>
        !state.items.includes(f)
          ? f
          : state.resize
            ? { ...f, w: clamp(f.w + dx, 1, 12 - f.x), h: clamp(f.h + dy, 1, 24 - f.y) }
            : { ...f, x: f.x + bounds("x", "w", dx), y: f.y + bounds("y", "h", dy) },
      ),
    });
  };
  const grid = (
    <div
      ref={root}
      className="lab-grid"
      data-edit={!!edit}
      style={{ minHeight: edit ? Math.max(8, ...d.faces.map((f) => f.y + f.h + 2)) * 31 : undefined }}
      tabIndex={edit ? 0 : undefined}
      onKeyDown={(e) => {
        if (!edit || (!e.ctrlKey && !e.metaKey)) return;
        if (e.key === "c" || e.key === "v") {
          e.preventDefault();
          if (e.key === "c") copy();
          else insert();
        }
      }}
    >
      {d.faces.map((f) => {
        const enabled =
          f.when === "always" ||
          (f.when === "missing" && value == null) ||
          (f.when === "gt" && value > f.threshold) ||
          (f.when === "lt" && value < f.threshold);
        if (!enabled && !edit) return null;
        const label = expand(f.label, vars),
          Icon = icons[f.label] || Activity;
        return (
          <div
            key={f.id}
            style={{
              gridColumn: f.x + 1 + " / span " + f.w,
              gridRow: f.y + 1 + " / span " + f.h,
              color: "var(--" + f.tone + ")",
              opacity: enabled ? 1 : 0.45,
            }}
            data-selected={!!edit && ids.includes(f.id)}
            className="lab-face"
            aria-label={types[f.kind]}
            onPointerDown={(e) => down(e, f)}
            onPointerMove={move}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
          >
            {f.kind === "graph" ? (
              <Line list={series} />
            ) : f.kind === "icon" ? (
              <Icon size={24} />
            ) : f.kind === "action" ? (
              <button
                disabled={!!edit || preview}
                onClick={() => destinations.includes(f.panel) && h.setPanel(f.panel)}
              >
                {label} ↗
              </button>
            ) : f.kind === "value" ? (
              <strong>{label || num(value)}</strong>
            ) : f.kind === "bar" ? (
              <progress max={100} value={clamp(value || 0, 0, 100)} />
            ) : (
              label
            )}
            {edit && <i data-corner="size" />}
          </div>
        );
      })}
    </div>
  );
  if (!edit)
    return (
      <>
        {grid}
        {errors.length > 0 && <small>{errors[0]}</small>}
      </>
    );
  return (
    <div className="fg lab-canvas">
      <div className="hc-row">
        <strong>위젯 제작기 2.0</strong>
        <label>
          <input type="checkbox" checked={demo} onChange={(e) => toggle(e.target.checked)} />
          예시 데이터
        </label>
      </div>
      {d.inputs.map((v, i) => {
        const server = servers.find((s) => s.id === v.server);
        return (
          <div className="hc-row" key={i}>
            <b>{"ABCDEF"[i]}</b>
            <select
              aria-label={"데이터 원본 " + "ABCDEF"[i]}
              value={v.server}
              onChange={(e) => update(i, { server: e.target.value, field: "" })}
            >
              <option value="">{tr("원본 선택")}</option>
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            {server?.provider === "prometheus" ? (
              <input
                placeholder="PromQL"
                value={v.field}
                onChange={(e) => update(i, { field: e.target.value })}
              />
            ) : (
              <select
                aria-label="원본 지표"
                value={v.field}
                onChange={(e) => update(i, { field: e.target.value })}
              >
                <option value="">{tr("지표")}</option>
                {metricsFor(server).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            )}
            {demo ? (
              <input
                type="number"
                aria-label="예시 값"
                value={v.sample}
                onChange={(e) => update(i, { sample: +e.target.value })}
              />
            ) : (
              <strong>{num(args[i])}</strong>
            )}
            {i === d.inputs.length - 1 && i > 0 && (
              <button onClick={() => put({ inputs: d.inputs.slice(0, -1) })}>{tr("삭제")}</button>
            )}
          </div>
        );
      })}
      <div className="hc-row">
        <button disabled={d.inputs.length >= 6} onClick={() => put({ inputs: [...d.inputs, signal()] })}>
          원본 추가
        </button>
        <input
          value={d.formula}
          aria-label="데이터 변환식"
          maxLength={128}
          placeholder="A / B * 100"
          onChange={(e) => put({ formula: e.target.value })}
        />
        <strong>= {num(value)}</strong>
      </div>
      <small>
        사칙연산과 괄호를 사용하세요. Shift로 여러 요소를 선택하고 모서리를 끌어 크기를 바꾸세요. 원본 값과
        계산 결과는 {"{A} · {value}"}로 표시합니다.
      </small>
      <div className="hc-row">
        {Object.entries(types).map(([k, v]) => (
          <button
            key={k}
            disabled={d.faces.length >= 40}
            onClick={() => {
              const f = face(
                k,
                0,
                Math.min(22, Math.max(0, ...d.faces.map((o) => o.y + o.h))),
                4,
                2,
                k === "icon" ? "Server" : k === "value" ? "{value}" : v,
              );
              put({ faces: [...d.faces, f] });
              select([f.id]);
            }}
          >
            + {v}
          </button>
        ))}
      </div>
      {grid}
      <div className="hc-row">
        <button onClick={() => select(d.faces.map((v) => v.id))}>{tr("전체 선택")}</button>
        <button disabled={!ids.length} onClick={copy}>
          {tr("복사")}
        </button>
        <button disabled={!copied} onClick={insert}>
          붙여넣기
        </button>
        {active && (
          <>
            <button onClick={() => patch((f) => ({ x: Math.min(active.x, 12 - f.w) }))}>왼쪽 맞춤</button>
            <button onClick={() => patch((f) => ({ y: Math.min(active.y, 24 - f.h) }))}>위쪽 맞춤</button>
            <button
              onClick={() => {
                put({ faces: d.faces.filter((f) => !ids.includes(f.id)) });
                select([]);
              }}
            >
              선택 삭제
            </button>
          </>
        )}
      </div>
      {active && (
        <div className="hc-row">
          {active.kind === "icon" ? (
            <select value={active.label} onChange={(e) => patch({ label: e.target.value })}>
              {Object.keys(icons).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          ) : (
            <input
              maxLength={250}
              aria-label="요소 내용"
              value={active.label}
              onChange={(e) => patch({ label: e.target.value })}
            />
          )}
          {active.kind === "action" && (
            <select value={active.panel} onChange={(e) => patch({ panel: e.target.value })}>
              {destinations.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          )}
          <select
            aria-label="요소 색상"
            value={active.tone}
            onChange={(e) => patch({ tone: e.target.value })}
          >
            {tones.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select
            aria-label={tr("표시 조건")}
            value={active.when}
            onChange={(e) => patch({ when: e.target.value })}
          >
            {Object.entries({
              always: "항상 표시",
              gt: "계산값 초과",
              lt: "계산값 미만",
              missing: "값이 없을 때",
            }).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          {["gt", "lt"].includes(active.when) && (
            <input
              aria-label="조건 값"
              type="number"
              value={active.threshold}
              onChange={(e) => patch({ threshold: +e.target.value })}
            />
          )}
        </div>
      )}
    </div>
  );
}
