import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { Sheet } from "../../dock/panels/Shared";
import { recordName, values } from "../../studio/core";
import { useGo } from "../../dock/center/Bridge";
import { useCenter } from "../../dock/center/useHub";
const n = (x) => x.toLocaleString(displayLocale(), { maximumFractionDigits: 5 });
function Breakdown({ title, rows, close, open, month }) {
  const [skip, exclude] = useState([]),
    [hidden, toggle] = useState(false),
    [filter, type] = useState("");
  const selected = rows.filter((r) => !r.reason && !skip.includes(r.id));
  const sum = selected.reduce((a, r) => a + r.amount, 0);
  const baseline = rows.filter((r) => !r.reason).reduce((a, r) => a + r.amount, 0);
  const list = rows.filter(
    (r) => (!r.reason || hidden) && r.title.toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <Sheet title={title + " · 합산 근거"} close={close}>
      <strong>
        {n(baseline)} → {n(sum)} {tr("· 차이")} {n(sum - baseline)}
      </strong>
      <small>
        {month} 포함 {selected.length}행 · 가정에서 제외 {skip.length}행 · 원본은 그대로 유지됩니다.
      </small>
      <input placeholder="원본 행 검색" value={filter} onChange={(e) => type(e.target.value)} />
      <label>
        <input type="checkbox" checked={hidden} onChange={(e) => toggle(e.target.checked)} />
        집계에서 빠진 행과 사유 보기
      </label>
      <button disabled={!skip.length} onClick={() => exclude([])}>
        제외 초기화
      </button>
      {list.map((r) => (
        <section key={r.id} className="hz-box">
          <label>
            <input
              type="checkbox"
              disabled={!!r.reason}
              checked={!r.reason && !skip.includes(r.id)}
              onChange={() =>
                exclude(skip.includes(r.id) ? skip.filter((id) => id !== r.id) : [...skip, r.id])
              }
            />
            {r.title} · {r.amount == null ? "—" : n(r.amount)}
          </label>
          <small>{r.reason || r.detail}</small>
          <details>
            <summary>원본 내용</summary>
            <p style={{ whiteSpace: "pre-wrap" }}>{r.text}</p>
            <button
              onClick={() => {
                close();
                open(r);
              }}
            >
              원본 행 열기
            </button>
          </details>
        </section>
      ))}
    </Sheet>
  );
}
export function AppTrace({ field, column, data, app, all, edit }) {
  const [show, set] = useState(false);
  const total = data.reduce((s, v) => s + (v.cells[column].num || 0), 0);
  function trace() {
    const visible = new Map(data.map((v) => [v.r.id, v.cells]));
    const [linked, rel, target] = field.type === "rollup" ? field.option.split(":") : [];
    const origin = linked && all.find((a) => a.id === linked);
    return app.rows.map((r) => {
      const cells = visible.get(r.id) || values(app, r, all),
        amount = cells[column].num;
      const children = origin
        ? origin.rows
            .filter((v) => v.values[rel] === r.id)
            .map((v) => origin.name + " / " + recordName(v, origin) + " · " + (v.values[target] ?? "—"))
        : [];
      return {
        id: r.id,
        raw: r,
        amount,
        title: recordName(r, app),
        reason: !visible.has(r.id)
          ? "기록 필터에서 제외"
          : amount == null
            ? "값이 비었거나 계산할 수 없음"
            : "",
        detail: field.type === "formula" ? field.option : field.name,
        text: [
          ...cells.filter((c) => c.f.type !== "image" && !c.f.hidden).map((c) => c.f.name + " · " + c.label),
          ...children,
        ].join("\n"),
      };
    });
  }
  return (
    <>
      <button type="button" onClick={() => set(true)}>
        {field.name} {tr("합계")} {n(total)}
      </button>
      {show && (
        <Breakdown title={field.name} rows={trace()} close={() => set(false)} open={(r) => edit(r.raw)} />
      )}
    </>
  );
}
export function LedgerTrace({ rows, month, items, kind = "지출", children }) {
  const [show, set] = useState(false),
    go = useGo(),
    h = useCenter();
  const visible = items && new Set(items.map((v) => v.id));
  if (!h?.ready || h.forge.masked) return children;
  return (
    <>
      <button type="button" aria-label={kind+" "+children+" 합계와 제외 사유"} title="합계와 제외 사유" onClick={() => set(true)}>
        {children}
      </button>
      {show && (
        <Breakdown
          title={kind}
          rows={rows.map((r) => ({
            id: r.id,
            title: r.title,
            detail: r.day + " · " + r.category,
            amount: r.amount * (kind === "잔액" && r.kind === "지출" ? -1 : 1),
            reason: !r.day.startsWith(month)
              ? "선택한 달 이외"
              : (kind === "잔액" ? r.kind === "예산" : kind !== r.kind)
                ? "거래 유형 · " + r.kind
                : visible && !visible.has(r.id)
                  ? "검색 또는 분류에서 제외"
                  : "",
            text: [r.day, r.title, r.category, r.kind, n(r.amount) + "원", r.bank, r.reference]
              .filter(Boolean)
              .join(" · "),
          }))}
          month={month + " · "}
          close={() => set(false)}
          open={(r) => go({ app: "ledger", id: r.id })}
        />
      )}
    </>
  );
}
