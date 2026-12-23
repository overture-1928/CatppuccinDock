import {tr} from "../../shared/lib/locale.js";
import { useState } from "react";
import { collection, columnsOf, fieldValue } from "./collections";
import { native, remote } from "./model";

export function rowProblem(card) {
  if (!card.collection) return "";
  const sides = card.blocks.map((b) => b.extract?.side);
  if (sides.filter((v) => v === "left").length !== 1 || sides.filter((v) => v === "right").length > 1)
    return "기준 원본 한 개와 결합 원본 최대 한 개를 지정하세요.";
  return "";
}
export function RowView({ card, values, detailed, review = false }) {
  const [path, go] = useState([]),
    [page, setPage] = useState(0),
    [focus, pick] = useState(null);
  const c = card.collection,
    data = collection(card, values);
  if (!c || !data) return null;
  const levels = columnsOf(c.levels).map((s) => s.split(":"));
  const active = path.slice(0, levels.length);
  const read = (row, key) => String(fieldValue(row, key));
  const rows = data.rows.filter((r) => active.every((x, i) => x === read(r, levels[i][0])));
  const level = levels[active.length];
  const fields = columnsOf(c.fields);
  const grouped = level
    ? [...new Set(rows.map((r) => read(r, level[0])))].map((value) => {
        const members = rows.filter((r) => read(r, level[0]) === value);
        const nums = members.map((r) => fieldValue(r, level[1])).filter((n) => typeof n === "number");
        return { value, count: members.length, total: nums.length ? nums.reduce((n, v) => n + v, 0) : null };
      })
    : [];
  const list = level ? grouped : rows;
  const limit = detailed ? Math.max(c.limit, 15) : c.limit;
  const end = Math.max(0, Math.ceil(list.length / limit) - 1),
    n = Math.min(page, end);
  const shown = list.slice(n * limit, n * limit + limit);
  function descend(next) {
    go(next);
    setPage(0);
    pick(null);
  }
  return (
    <div className="hz-rows" onClick={(e) => e.stopPropagation()}>
      {review && (
        <small>
          {tr("표시")} {data.rows.length}행 · 결합 {data.matched}행 · 사용 가능 열 {data.fields.join(", ") || "없음"}{" "}
          · 원본당 최대 500행, Prometheus 200행
        </small>
      )}
      {!!data.issues.length && (
        <details open={review}>
          <summary>원본 확인 {data.issues.length}{tr("건")}</summary>
          <div className="hz-scroll">
            {data.issues.map((text, i) => (
              <small key={i}>{text}</small>
            ))}
          </div>
        </details>
      )}
      {!!levels.length && (
        <div className="hz-line">
          <button type="button" onClick={() => descend([])}>
            {tr("전체")}
          </button>
          {active.map((item, i) => (
            <button type="button" key={i} onClick={() => descend(active.slice(0, i + 1))}>
              {item}
            </button>
          ))}
        </div>
      )}
      {!list.length ? (
        <small>조건에 맞는 항목이 없습니다.</small>
      ) : level ? (
        <div className="hz-clones">
          {shown.map((g) => (
            <button type="button" key={g.value} onClick={() => descend([...active, g.value])}>
              {level[0]} · {g.value}
              <small>
                {g.count}{tr("개")}{g.total != null ? " · " + level[1] + " 합계 " + g.total.toLocaleString() : ""}
              </small>
            </button>
          ))}
        </div>
      ) : c.layout === "table" ? (
        <div className="hz-scroll">
          <table>
            <thead>
              <tr>
                {[c.title, ...fields].map((k, i) => (
                  <th key={i}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={i}>
                  <td>
                    <button type="button" onClick={() => pick(rows.indexOf(r))}>
                      {read(r, c.title)}
                    </button>
                  </td>
                  {fields.map((k) => (
                    <td key={k}>{read(r, k)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="hz-clones" style={{ "--hz-cols": c.columns }}>
          {shown.map((r, i) => (
            <button type="button" key={i} onClick={() => pick(rows.indexOf(r))}>
              <b>{read(r, c.title)}</b>
              {fields.map((k) => (
                <small key={k}>
                  {k} · {read(r, k)}
                </small>
              ))}
            </button>
          ))}
        </div>
      )}
      {end > 0 && (
        <div className="hz-line">
          <button type="button" disabled={!n} onClick={() => setPage(n - 1)}>
            {tr("이전")}
          </button>
          {n + 1} / {end + 1}
          <button type="button" disabled={n === end} onClick={() => setPage(n + 1)}>
            {tr("다음")}
          </button>
        </div>
      )}
      {focus != null && rows[focus] && (
        <div className="hz-scroll">
          <button type="button" onClick={() => pick(null)}>
            행 닫기
          </button>
          {Object.entries(rows[focus]).map(([k, v]) => (
            <small key={k}>
              {k} · {String(v)}
            </small>
          ))}
        </div>
      )}
    </div>
  );
}
const initial = {
  title: "name",
  fields: "status, value",
  where: "",
  equals: "",
  layout: "cards",
  columns: 2,
  limit: 6,
  levels: "",
};
function eligible(b) {
  return remote(b.kind) && !native[b.kind] && !["metric", "status", "weather", "proxy"].includes(b.kind);
}
function defaults(b, side) {
  const pve = b.kind === "proxmox";
  return {
    side,
    path: pve ? "data.guests" : b.kind === "kuma" ? "monitors" : "",
    key: "vmid",
    unit: b.unit || "",
  };
}
export function RowBuilder({ card, set, readings, refresh, loading }) {
  const c = card.collection;
  const sources = card.blocks.map((b, i) => ({ ...b, i })).filter(eligible);
  const edit = (key, v) => set({ collection: { ...c, [key]: v } });
  function setSide(side, index) {
    set({
      blocks: card.blocks.map((b, i) =>
        i === index
          ? { ...b, extract: defaults(b, side) }
          : b.extract?.side === side
            ? { ...b, extract: undefined }
            : b,
      ),
    });
  }
  const side = (key, label) => {
    const item = sources.find((b) => b.extract?.side === key);
    function patch(prop, v) {
      set({
        blocks: card.blocks.map((b, i) =>
          i === item.i ? { ...b, extract: { ...b.extract, [prop]: v } } : b,
        ),
      });
    }
    return (
      <section>
        <label>
          {label}
          <select
            value={item?.i ?? ""}
            onChange={(e) => setSide(key, e.target.value === "" ? -1 : +e.target.value)}
          >
            <option value="">{tr("선택 안 함")}</option>
            {sources
              .filter((b) => !b.extract || b.extract.side === key)
              .map((b) => (
                <option key={b.i} value={b.i}>
                  {"ABCDEF"[b.i]} · {b.label}
                </option>
              ))}
          </select>
        </label>
        {item && (
          <>
            {item.kind !== "prometheus" && (
              <label>
                목록 경로
                <input
                  placeholder="data.guests"
                  value={item.extract.path}
                  maxLength={80}
                  onChange={(e) => patch("path", e.target.value)}
                />
              </label>
            )}
            <label>
              {label} 키
              <input
                placeholder="vmid"
                value={item.extract.key}
                maxLength={80}
                onChange={(e) => patch("key", e.target.value)}
              />
            </label>
            <label>
              {label} {tr("단위")}
              <input
                maxLength={20}
                value={item.extract.unit}
                onChange={(e) => patch("unit", e.target.value)}
              />
            </label>
          </>
        )}
      </section>
    );
  };
  if (!sources.length && !c) return null;
  return (
    <details className="hz-studio">
      <summary>목록으로 카드 만들기 · 데이터 결합</summary>
      <label>
        <input
          type="checkbox"
          checked={!!c}
          onChange={(e) =>
            set({
              collection: e.target.checked ? initial : undefined,
              blocks: card.blocks.map((b, i) => ({
                ...b,
                extract: e.target.checked && i === sources[0]?.i ? defaults(b, "left") : undefined,
              })),
            })
          }
        />
        원본의 행마다 표시
      </label>
      {c && (
        <>
          <div className="hz-twins">
            {side("left", "기준 원본")}
            {side("right", "결합 원본")}
          </div>
          <small>
            같은 키로 결합합니다. 이름이 같은 열은 right.를 앞에 붙여 구분합니다. Prometheus는 레이블과 최신
            값인 value를 가져옵니다.
          </small>
          <div className="hz-controls">
            {[
              ["title", "제목 열", "name"],
              ["fields", "표시 열", "status, value"],
              ["where", "조건 열", "status"],
              ["equals", "일치할 값", "running"],
              ["levels", "탐색 순서", "node:memory, type:cpu"],
            ].map(([k, label, p]) => (
              <label key={k}>
                {label}
                <input
                  placeholder={p}
                  maxLength={k === "fields" ? 400 : k === "equals" ? 200 : k === "levels" ? 240 : 80}
                  value={c[k]}
                  onChange={(e) => edit(k, e.target.value)}
                />
              </label>
            ))}
            <label>
              행 표시
              <select value={c.layout} onChange={(e) => edit("layout", e.target.value)}>
                <option value="cards">카드</option>
                <option value="table">표</option>
              </select>
            </label>
            <label>
              한 줄 카드 수
              <input
                type="number"
                min={1}
                max={4}
                value={c.columns}
                onChange={(e) => edit("columns", Math.max(1, Math.min(4, +e.target.value)))}
              />
            </label>
            <label>
              페이지당 항목
              <input
                type="number"
                min={1}
                max={50}
                value={c.limit}
                onChange={(e) => edit("limit", Math.max(1, Math.min(50, +e.target.value)))}
              />
            </label>
          </div>
          <small>
            탐색 단계는 쉼표로 구분합니다. 각 단계에 node:memory처럼 합산할 열을 함께 지정할 수 있습니다.
          </small>
          <button type="button" disabled={loading || !!rowProblem(card)} onClick={refresh}>
            목록 대조
          </button>
          {rowProblem(card) || <RowView card={card} values={readings} review />}
        </>
      )}
    </details>
  );
}
