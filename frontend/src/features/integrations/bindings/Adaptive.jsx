import {ask as askUser} from "../../../shared/core/confirm";
import { useState, useEffect, useRef, useLayoutEffect } from "react";
import { useCenter } from "../../dock/center/useHub";
import { remote, useRemote } from "../../dock/center/Bridge";
import { extraFields } from "../../../modules/sources/list";
import { useQuery } from "@tanstack/react-query";
import { load, sourceKey } from "../../../modules/custom/model";
const repeatable = (k) =>
  !!extraFields[k] || ["adguard", "kuma", "jellyfin", "proxmox", "prometheus"].includes(k);
import { derive } from "../../../modules/custom/formula";
import { phase } from "./logic";
import { useSample } from "./Layer";
export const controls = ["switch", "check", "slider", "dial"];
export function frame({ width, height, pages, palette, parts }) {
  return { width, height, pages, palette, parts };
}
export const variant = (d, size) => (size === "medium" ? d : d.sizes?.[size] || frame(d));
export const replaceFrame = (root, size, next) =>
  size === "medium" ? next : { ...root, sizes: { ...root.sizes, [size]: frame(next) } };
const sizes = { small: "작게 · 300 미만", medium: "기본", large: "크게 · 520 이상" };
const states = ["정상", "주의", "오류", "복구"];
export function Variants({ card, size, choose, set }) {
  const d = card.free,
    rule = d.rule;
  const other = size !== "medium",
    custom = !!d.sizes?.[size];
  function update(diff) {
    set({ ...d, rule: { ...rule, ...diff } });
  }
  return (
    <div className="wa-list">
      <div className="wf-row">
        {Object.entries(sizes).map(([id, n]) => (
          <button type="button" key={id} aria-pressed={size === id} onClick={() => choose(id)}>
            {n}
            {d.sizes?.[id] ? " •" : ""}
          </button>
        ))}
        {other && custom && (
          <button
            type="button"
            onClick={() => {
              const sizes = { ...d.sizes };
              delete sizes[size];
              set({ ...d, sizes });
            }}
          >
            기본 배치로 복원
          </button>
        )}
      </div>
      {other && !custom && (
        <small>현재 기본 배치를 따라갑니다. 여기서 변경하면 이 크기에만 저장됩니다.</small>
      )}
      <details>
        <summary>상태 전환과 서버별 반복</summary>
        <div className="wf-row">
          <label>
            반복 기준
            <select
              value={d.repeat ?? ""}
              onChange={(e) => set({ ...d, repeat: e.target.value === "" ? null : +e.target.value })}
            >
              <option value="">반복 안 함</option>
              {card.blocks.map(
                (v, i) =>
                  repeatable(v.kind) && (
                    <option value={i} key={i}>
                      {v.label} · {v.kind}
                    </option>
                  ),
              )}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={!!rule}
              onChange={(e) =>
                set({ ...d, rule: e.target.checked ? { index: 0, warn: 70, error: 90, screens: {} } : null })
              }
            />
            지표로 화면 전환
          </label>
        </div>
        {rule && (
          <>
            <div className="wf-row">
              <label>
                기준 지표
                <select value={rule.index} onChange={(e) => update({ index: +e.target.value })}>
                  {card.blocks.map((b, i) => (
                    <option key={i} value={i}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
              {["warn", "error"].map((k, i) => (
                <label key={k}>
                  {i ? "오류" : "주의"} 이상
                  <input type="number" value={rule[k]} onChange={(e) => update({ [k]: +e.target.value })} />
                </label>
              ))}
            </div>
            {rule.warn >= rule.error && (
              <small role="alert">오류 기준을 주의 기준보다 크게 입력하세요.</small>
            )}
            <div className="wf-row">
              {states.map((state) => (
                <label key={state}>
                  {state}
                  <select
                    value={rule.screens[state] ?? 0}
                    onChange={(e) => update({ screens: { ...rule.screens, [state]: +e.target.value } })}
                  >
                    {d.pages.map((name, i) => (
                      <option value={i} key={i}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <small>
              모든 크기에서 같은 화면 번호를 사용합니다. 데이터가 없으면 오류, 정상으로 돌아오면 10초 동안
              복구 화면입니다.
            </small>
          </>
        )}
        <p>
          반복은 같은 종류의 서버마다 카드를 만듭니다. 제어 레이어에는 Home Assistant 지표를 선택하고 연결
          설정에 대상 엔티티를 지정하세요.
        </p>
      </details>
    </div>
  );
}
export function Control({ p, block }) {
  const h = useCenter(),
    s = h?.services?.find((r) => r.provider === "homeassistant" && r.id === block?.server);
  const q = useRemote(s?.id, "explore", {}, 30000),
    [draft, set] = useState(null),
    [busy, lock] = useState(false),
    [error, say] = useState("");
  const d = q.data;
  if (!s || !d)
    return (
      <small title={q.error?.message}>
        {!s ? "Home Assistant 원본 선택" : q.isError ? "연결 오류" : "조회 중…"}
      </small>
    );
  const label = p.label || d.entity,
    numeric = ["slider", "dial"].includes(p.kind),
    isNumber = /^(number|input_number)\./.test(d.entity),
    v = draft ?? d.value;
  if(/^(sensor|climate)\./.test(d.entity))return <span>{label} · {v}</span>
  if (numeric !== isNumber) return <small>엔티티 종류 확인</small>;
  async function apply(value) {
    if (!await askUser(s.name + " · " + d.entity + " → " + value + " 적용할까요?")) {
      set(null);
      return;
    }
    lock(true);
    try {
      await remote(s.id, "operate", {
        item: d.entity,
        question: String(value),
        revision: d.revision,
        confirm: s.name,
      });
      await q.refetch();
      set(null);
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  const disabled =
    busy || !d.controls || h.forge.masked || d.value === "unavailable" || d.value === "unknown";
  function turn(e) {
    if (disabled || e.buttons !== 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const box = e.currentTarget.getBoundingClientRect();
    const angle = Math.atan2(e.clientY - box.top - box.height / 2, e.clientX - box.left - box.width / 2);
    const fraction = ((angle + Math.PI * 2.5) % (Math.PI * 2)) / (Math.PI * 2);
    const step = Math.max(0.00000001, Number(d.step) || 1);
    const val = +d.low + Math.round((fraction * (d.high - d.low)) / step) * step;
    set(String(+Math.min(+d.high, Math.max(+d.low, val)).toFixed(8)));
  }
  return (
    <div
      className="lk-control"
      title={d.controls ? d.entity : "관리자 동작을 허용하세요."}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {error ? (
        <button type="button" onClick={() => say("")}>
          {error}
        </button>
      ) : d.entity.startsWith("scene.")?<button type="button" disabled={!d.controls||busy||h.forge.masked} onClick={()=>apply("on")}>{label} 실행</button>:numeric ? (
        <>
          {p.kind === "dial" && (
            <i
              className="lk-dial"
              onPointerDown={turn}
              onPointerMove={turn}
              style={{ "--turn": (360 * (+v - d.low)) / Math.max(0.001, d.high - d.low) + "deg" }}
            />
          )}
          <input
            disabled={disabled}
            aria-label={label}
            type="range"
            min={d.low}
            max={d.high}
            step={d.step}
            value={v}
            onChange={(e) => set(e.target.value)}
          />
          <button type="button" disabled={disabled || draft === null} onClick={() => apply(v)}>
            {v} ✓
          </button>
        </>
      ) : (
        <label>
          <input
            type="checkbox"
            role={p.kind === "switch" ? "switch" : "checkbox"}
            disabled={disabled}
            checked={d.value === "on"}
            onChange={(e) => apply(e.target.checked ? "on" : "off")}
          />
          {label}
        </label>
      )}
    </div>
  );
}
export function Adaptive({ render: Render, ...props }) {
  const { design: d, card } = props,
    h = useCenter();
  const block = card.blocks[d.repeat],
    repeat = !props.editor && block && repeatable(block.kind);
  if (!repeat) return <Measured {...props} render={Render} />;
  const servers = h?.services.filter((s) => s.provider === block.kind) || [];
  return (
    <div className="lk-repeat">
      {!servers.length && <small>활성 연결 없음</small>}
      {servers.map((s) => (
        <Repeated key={s.id} {...props} h={h} s={s} render={Render} />
      ))}
    </div>
  );
}
function Repeated({ h, s, card, values, ...rest }) {
  const q = useSample(h, s);
  const fallback = {
    ...card,
    blocks: card.blocks.map((b) => (b.kind === s.provider ? { ...b, server: s.id } : { kind: "text" })),
  };
  const native = useQuery({
    queryKey: ["dock-repeat", h.owner, s.id, sourceKey(fallback)],
    queryFn: ({ signal }) => load(fallback, signal),
    enabled: !extraFields[s.provider] && !h.local.paused && !h.forge.masked,
    refetchInterval: 60000,
    staleTime: 30000,
    retry: false,
  });
  const out = { ...values },
    blocks = card.blocks.map((b, i) => {
      if (b.kind !== s.provider) return b;
      const v = s.metrics?.[b.field] ?? q.data?.metrics?.[b.field];
      out[i] =
        native.data?.[i] ??
        (typeof v === "number"
          ? { value: v }
          : typeof v === "string"
            ? { text: v }
            : { error: q.error?.message || "대기" });
      return { ...b, server: s.id };
    });
  return (
    <div>
      <small>{s.name}</small>
      <Measured {...rest} card={{ ...card, blocks }} values={out} />
    </div>
  );
}
function Measured({ render: Render, design: d, ...props }) {
  const ref = useRef(),
    [size, set] = useState("medium"),
    [status, change] = useState("정상"),
    r = !props.editor && d.rule;
  useLayoutEffect(() => {
    if (!d.sizes || props.editor) return;
    const watcher = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width;
      if (w) set(w < 300 ? "small" : w >= 520 ? "large" : "medium");
    });
    watcher.observe(ref.current);
    return () => watcher.disconnect();
  }, [!!d.sizes, !!props.editor]);
  const val = r && derive(props.card, props.values)[r.index],
    block = r && props.card.blocks[r.index],
    n = block?.kind === "number" ? block.amount : val?.value;
  useEffect(() => {
    if (r) change((prev) => phase(n, r.warn, r.error, prev));
  }, [n, r?.warn, r?.error]);
  useEffect(() => {
    if (status !== "복구") return;
    const t = setTimeout(() => change("정상"), 10000);
    return () => clearTimeout(t);
  }, [status]);
  const frame = variant(d, props.editor ? "medium" : size);
  return (
    <div ref={ref} className="lk-measure" data-phase={r ? status : undefined}>
      {r && <small>{status}</small>}
      <Render
        {...props}
        key={size + (r ? status : "")}
        design={frame}
        startPage={r ? r.screens[status] || 0 : 0}
      />
    </div>
  );
}
