import {region as displayLocale} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { stamp } from "../../dock/panels/logic";
import { summaryOf } from "../../../shared/lib/quality";
import { useCenter } from "../../dock/center/useHub";
const fmt = (n) => n.toLocaleString(displayLocale(), { maximumFractionDigits: 5 });
export function Readable({ points, children, select }) {
  const h = useCenter(),
    [mode, pick] = useState(null),
    [page, change] = useState(0);
  const kind = mode || h?.local?.value?.readChart || "line",
    rows = points.filter(([t, v]) => Number.isFinite(v) && Number.isFinite(t));
  if (!rows.length) return children;
  const { low, high, jump } = summaryOf(rows);
  const start = Math.min(page, Math.floor((rows.length - 1) / 100) * 100);
  function navigate(e) {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: 2, ArrowUp: -2 }[e.key];
    if (!delta) return;
    const cells = [...e.currentTarget.querySelectorAll("tbody button")];
    const cell = cells[cells.indexOf(e.target) + delta];
    e.preventDefault();
    if (cell) cell.focus();
  }
  return (
    <div className="hz-readable">
      <div className="hz-line">
        {Object.entries({ line: "그래프", text: "글 요약", table: "표" }).map(([id, n]) => (
          <button type="button" key={id} aria-pressed={kind === id} onClick={() => pick(id)}>
            {n}
          </button>
        ))}
      </div>
      {kind === "line" ? (
        children
      ) : kind === "text" ? (
        <p>
          {rows.length}개 표본의 최저값은 {stamp(low.at)}에 {fmt(low.v)}, 최고값은 {stamp(high.at)}에{" "}
          {fmt(high.v)}입니다.{" "}
          {jump &&
            (jump.delta === 0
              ? "관측값이 일정합니다."
              : stamp(jump.from) +
                "부터 " +
                stamp(jump.to) +
                "까지 " +
                fmt(Math.abs(jump.delta)) +
                (jump.delta > 0 ? " 증가" : " 감소") +
                "하며 가장 크게 바뀌었습니다.")}
        </p>
      ) : (
        <>
          <div style={{ maxHeight: 235, overflow: "auto" }}>
            <table onKeyDown={navigate}>
              <caption>방향키로 시점과 값 탐색{select && " · Enter로 시점 선택"}</caption>
              <thead>
                <tr>
                  <th>시각</th>
                  <th>값</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(start, start + 100).map(([t, v], i) => (
                  <tr key={i}>
                    {[stamp(t), fmt(v)].map((x, j) => (
                      <td key={j}>
                        <button type="button" onClick={() => select?.([t])}>
                          {x}
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 100 && (
            <div className="hz-line">
              <button disabled={!start} onClick={() => change(start - 100)}>
                이전 100개
              </button>
              <small>
                {start + 1} ~ {Math.min(rows.length, start + 100)} / {rows.length}
              </small>
              <button disabled={rows.length <= start + 100} onClick={() => change(start + 100)}>
                다음 100개
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
