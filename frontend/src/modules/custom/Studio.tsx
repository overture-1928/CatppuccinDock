import {tr} from "../../shared/lib/locale.js";
import { useState, type ComponentType } from "react";
import {
  type Canvas,
  type Example,
  type Values,
  type Presentation,
  type Block,
  remote,
  names,
} from "./model";
import { references, derive, exceeded } from "./formula";
const modes = {
  normal: "정상",
  empty: "빈 응답",
  long: "긴 제목",
  unit: "단위 불일치",
  late: "수집 지연",
  error: "연결 오류",
};
type Mode = keyof typeof modes;
const letters = "ABCDEF";
export function visual(block: Block, data?: Values[number]): Block {
  if (!block.responsive) return block;
  return { ...block, display: data?.stale || exceeded(block, data) ? "trend" : "number" };
}
function reason(b: Block, v?: Values[number]) {
  if (v?.stale) return "수집 중단 · 마지막 정상값 표시";
  if (v?.error)
    return b.kind === "formula" ? "계산 불가" : /403|401|권한|인증/.test(v.error) ? "권한 없음" : "수집 오류";
  if (v?.unit && b.unit && v.unit !== b.unit) return "단위 불일치 · 원본 " + v.unit + " / 설정 " + b.unit;
  const n = b.kind === "number" ? b.amount : v?.value;
  return n === 0 ? "정상 · 0" : n != null ? "정상 · " + n : v?.text != null ? "문자열" : "값 없음";
}
export function Explain({ card, index, values }: { card: Canvas; index: number; values: Values }) {
  const b = card.blocks[index],
    v = values[index];
  if (!remote(b.kind) && b.kind !== "formula") return null;
  const nodes = new Set<number>();
  function visit(i: number) {
    if (i >= card.blocks.length || nodes.has(i)) return;
    const block = card.blocks[i];
    if (block.kind === "formula")
      for (const ref of references(block.content)) {
        const n = letters.indexOf(ref);
        if (n >= 0 && n < i) visit(n);
      }
    nodes.add(i);
  }
  visit(index);
  return (
    <details className="hz-explain" onClick={(e) => e.stopPropagation()}>
      <summary>{reason(b, v)}</summary>
      {[...nodes].map((i) => (
        <small key={i}>
          {letters[i]} · {card.blocks[i].label} ·{" "}
          {card.blocks[i].kind === "formula" ? card.blocks[i].content : names[card.blocks[i].kind]} →{" "}
          {reason(card.blocks[i], values[i])}
          {values[i]?.error && " · " + values[i].error}
          {values[i]?.measured ? " · " + new Date(values[i].measured!).toLocaleString() : ""}
        </small>
      ))}
    </details>
  );
}
function preview(card: Canvas, mode: string, inputs: (number | null)[]) {
  const fake: Values = {};
  const blocks = card.blocks.map((b, i) => {
    const value = inputs[i] ?? undefined;
    if (remote(b.kind))
      fake[i] =
        mode === "empty"
          ? {}
          : mode === "error"
            ? { error: "403 · 권한 확인" }
            : {
                value,
                stale: mode === "late",
                measured: mode === "late" ? 1 : undefined,
                unit: mode === "unit" ? "?" : b.unit,
                samples: [0, 7, 3, value ?? null],
              };
    return mode === "long" ? { ...b, label: b.label + " · 아주 긴 서버와 서비스 이름 미리보기" } : b;
  });
  const design = { ...card, blocks };
  const values = derive(design, fake);
  const output = JSON.stringify(
    blocks.map((b, i) => [
      b.kind,
      b.label,
      b.unit,
      b.field,
      reason(b, values[i]),
      exceeded(b, values[i]),
      visual(b, values[i]).display,
      b.kind === "formula" ? b.content : "",
    ]),
  );
  return { design, values, output };
}
type Form = {
  card: Canvas;
  readings: Values;
  set: (value: Partial<Canvas>) => void;
  index: number;
  change: (patch: Partial<Block>) => void;
  View: ComponentType<{ card: Canvas; values: Values; detailed?: boolean }>;
};
export function Studio({ card, readings, set, index, change, View }: Form) {
  const [open, toggle] = useState(false),
    [mode, select] = useState<Mode | "live">("live"),
    [name, text] = useState("");
  const [inputs, update] = useState<(number | null)[]>([12, 34, 56, 78, 90, 10]);
  const current = card.blocks[index],
    examples = card.examples || [];
  if (!current) return null;
  const test = preview(card, mode, inputs);
  const patch = (k: "summary" | "detail", data: Presentation) => set({ [k]: data });
  const hidden = (scope: string) =>
    card.blocks.every((b) => b.visible && b.visible !== "both" && b.visible !== scope);
  function store() {
    const item: Example = { name: name.trim() || modes[mode as Mode], mode, inputs, output: test.output };
    set({ examples: [...examples, item] });
    text("");
  }
  return (
    <details className="hz-studio" open={open} onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>요약·상세 디자인과 시험 {examples.length ? "· " + examples.length + "건" : ""}</summary>
      {open && (
        <>
          <div className="hz-line">
            <label>
              {current.label} 표시 위치
              <select
                value={current.visible || "both"}
                onChange={(e) => change({ visible: e.target.value as Block["visible"] })}
              >
                <option value="both">두 화면</option>
                <option value="summary">요약만</option>
                <option value="detail">상세만</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!current.responsive}
                onChange={(e) => change({ responsive: e.target.checked })}
              />
              상태에 따라 수치·추이 전환
            </label>
          </div>
          {current.responsive && (
            <label>
              장애 시 확인할 사항
              <input
                maxLength={200}
                value={current.diagnosis || ""}
                placeholder="예) 네트워크와 서비스 로그 확인"
                onChange={(e) => change({ diagnosis: e.target.value })}
              />
            </label>
          )}
          {current.responsive && (
            <label>
              <input
                type="checkbox"
                checked={!!current.alarm_only}
                onChange={(e) => change({ alarm_only: e.target.checked })}
              />
              선택한 동작과 관련 링크를 경고·지연·오류가 있을 때만 표시
            </label>
          )}
          {(hidden("summary") || hidden("detail")) && (
            <small>표시할 항목이 없는 화면에는 모든 항목을 표시합니다.</small>
          )}
          <div className="hz-twins">
            {(["summary", "detail"] as const).map((k) => {
              const detailed = k === "detail",
                label = detailed ? "상세" : "요약";
              const style: Presentation = card[k] || {
                columns: detailed ? 1 : card.columns,
                size: 18,
                padding: 0,
                gap: 7,
                border: false,
                legend: true,
                font: "inherit",
              };
              const apply = (p: Partial<Presentation>) => patch(k, { ...style, ...p });
              return (
                <section key={k}>
                  <b>{label}</b>
                  <div className="hz-sample" inert>
                    <View
                      card={mode === "live" ? card : test.design}
                      values={mode === "live" ? readings : test.values}
                      detailed={detailed}
                    />
                  </div>
                  <div className="hz-controls">
                    <label>
                      글꼴
                      <select
                        aria-label={label + " 글꼴"}
                        value={style.font}
                        onChange={(e) => apply({ font: e.target.value })}
                      >
                        <option value="inherit">기본</option>
                        <option value="monospace">고정폭</option>
                        <option value="serif">명조</option>
                      </select>
                    </label>
                    {(
                      [
                        ["columns", "열 수", 1, 3],
                        ["size", "글자 크기", 11, 32],
                        ["gap", "간격", 0, 24],
                        ["padding", "여백", 0, 24],
                      ] as const
                    ).map(([f, title, min, max]) => (
                      <label key={f}>
                        {title} {style[f]}
                        <input
                          aria-label={label + " " + title}
                          type="range"
                          min={min}
                          max={max}
                          value={style[f]}
                          onChange={(e) => apply({ [f]: +e.target.value })}
                        />
                      </label>
                    ))}
                    {(
                      [
                        ["border", "테두리"],
                        ["legend", "범례"],
                      ] as const
                    ).map(([f, title]) => (
                      <label key={f}>
                        <input
                          aria-label={label + " " + title}
                          type="checkbox"
                          checked={style[f]}
                          onChange={(e) => apply({ [f]: e.target.checked })}
                        />
                        {title}
                      </label>
                    ))}
                    <button type="button" onClick={() => set({ [k]: undefined })}>
                      {tr("기본값")}
                    </button>
                  </div>
                </section>
              );
            })}
          </div>
          <label>
            시험 입력
            <select value={mode} onChange={(e) => select(e.target.value as Mode)}>
              <option value="live">현재 데이터</option>
              {Object.entries(modes).map(([v, k]) => (
                <option value={v} key={v}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          {mode !== "live" && (
            <>
              <div className="hz-controls">
                {card.blocks.map(
                  (b, i) =>
                    remote(b.kind) && (
                      <label key={i}>
                        {letters[i]} · {b.label}
                        <input
                          type="number"
                          step="any"
                          value={inputs[i] ?? ""}
                          onChange={(e) =>
                            update(
                              inputs.map((v, j) =>
                                j === i ? (e.target.value ? Number(e.target.value) : null) : v,
                              ),
                            )
                          }
                        />
                      </label>
                    ),
                )}
              </div>
              <div className="hz-line">
                <input
                  placeholder="시험 이름"
                  maxLength={60}
                  value={name}
                  onChange={(e) => text(e.target.value)}
                />
                <button
                  type="button"
                  disabled={examples.length >= 12 || test.output.length > 3000}
                  onClick={store}
                >
                  예상 결과 저장
                </button>
              </div>
            </>
          )}
          {examples.map((r, i) => {
            const result = preview(card, r.mode, r.inputs).output;
            const changed = result !== r.output;
            return (
              <div key={i} className="hz-line">
                <button
                  type="button"
                  onClick={() => {
                    update(r.inputs);
                    select(r.mode as Mode);
                  }}
                >
                  {r.name}
                </button>
                <small>{changed ? "결과 변경" : "일치"}</small>
                {changed && (
                  <button
                    type="button"
                    onClick={() =>
                      set({ examples: examples.map((x) => (x === r ? { ...x, output: result } : x)) })
                    }
                  >
                    기대값 갱신
                  </button>
                )}
                <button type="button" onClick={() => set({ examples: examples.filter((x) => x !== r) })}>
                  {tr("삭제")}
                </button>
              </div>
            );
          })}
        </>
      )}
    </details>
  );
}
