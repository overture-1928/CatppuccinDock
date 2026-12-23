import { useState } from "react";
import { blank, remote, native } from "../../../modules/custom/model";
import { infer } from "./sample";

export function Sample({ card, catalog, index, update, select, readings }) {
  const [raw, type] = useState(""),
    [result, show] = useState(null),
    [error, note] = useState(""),
    [group, pick] = useState(0),
    [cols, choose] = useState([]),
    [data, edit] = useState(null),
    [include, carry] = useState(false);
  const sources = card.blocks
    .map((b, i) => ({ b, i }))
    .filter(
      ({ b }) =>
        remote(b.kind) && !native[b.kind] && !["metric", "status", "weather", "proxy"].includes(b.kind),
    );
  const source = sources.find((s) => s.i === index) || sources[0];
  const flat = result?.flat || [],
    rows = result?.groups || [];
  function analyze() {
    try {
      const value = infer(raw);
      show(value);
      edit(value.groups[0]);
      pick(0);
      carry(false);
      choose(value.flat.slice(0, 6).map((f) => f.name));
      note(!value.groups.length && !value.flat.length ? "지원되는 필드를 찾지 못했습니다." : "");
    } catch {
      note("중첩 객체나 반복 행이 담긴 JSON을 확인하세요.");
    }
  }
  function collection() {
    const { path, key, title, fields } = data;
    update({
      blocks: card.blocks.map((b, i) =>
        i === source.i
          ? { ...b, extract: { side: "left", path, key, unit: b.unit || "" } }
          : { ...b, extract: undefined },
      ),
      collection: {
        title,
        fields: fields.join(","),
        where: "",
        equals: "",
        levels: "",
        columns: 2,
        limit: 6,
        layout: "cards",
      },
    });
    select(source.i);
    note("목록을 구성했습니다. 실제 데이터 미리보기에서 필드와 값을 확인하세요.");
  }
  function constant() {
    const blocks = flat
      .filter((f) => cols.includes(f.name))
      .map(({ name, type, value }, i) => {
        const numeric = type === "number";
        return {
          ...blank(numeric ? "number" : "text", i, catalog),
          label: name.slice(-40),
          ...(numeric
            ? { amount: include ? value : 0 }
            : { content: include ? String(value).slice(0, 500) : "내용 입력" }),
        };
      });
    update({ collection: undefined, blocks });
    select(0);
    note("고정 블록을 만들었습니다. 저장 전 값과 단위를 확인하세요.");
  }
  const live = source && readings[source.i]?.rows;
  const missing =
    live?.length && data
      ? [data.key, data.title, ...data.fields].filter((k) => !live.some((r) => Object.hasOwn(r, k)))
      : [];
  return (
    <details className="hz-box">
      <summary>응답 표본으로 카드 설계</summary>
      <small>
        비밀값을 지운 JSON을 넣으세요. 표본은 브라우저 안에서 분석합니다. 초안은 기존 편집기의 실행 취소로
        되돌릴 수 있습니다.
      </small>
      <textarea
        aria-label="JSON 응답 표본"
        maxLength={180000}
        value={raw}
        onChange={(e) => {
          type(e.target.value);
          show(null);
          edit(null);
          note("");
        }}
      />
      <button type="button" disabled={!raw.trim()} onClick={analyze}>
        표본 분석
      </button>
      {error && <small role="status">{error}</small>}
      {data && (
        <>
          <label>
            반복 행
            <select
              value={group}
              onChange={(e) => {
                pick(+e.target.value);
                edit(rows[+e.target.value]);
              }}
            >
              {rows.map((r, i) => (
                <option value={i} key={r.path}>
                  {r.path || "최상위"} · {r.size}행 분석
                </option>
              ))}
            </select>
          </label>
          {source ? (
            <label>
              연결한 블록
              <select value={source.i} onChange={(e) => select(+e.target.value)}>
                {sources.map(({ b, i }) => (
                  <option key={i} value={i}>
                    {b.label} · {i + 1}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <small>연결용 블록을 하나 추가하면 목록에 쓸 수 있습니다.</small>
          )}
          {Object.entries({
            path: "행 경로",
            key: "식별자",
            title: "행 제목",
            fields: "표시 열(쉼표 구분)",
          }).map(([k, title]) => (
            <label key={k}>
              {title}
              <input
                maxLength={k === "fields" ? 400 : 80}
                value={k === "fields" ? data.fields.join(",") : data[k]}
                onChange={(e) =>
                  edit({ ...data, [k]: k === "fields" ? e.target.value.split(",") : e.target.value })
                }
              />
            </label>
          ))}
          <small>
            {data.list.map((f) => f.name + " · " + f.type + (!f.complete ? " (누락 있음)" : "")).join(" / ")}
          </small>
          {!!missing.length && <small>현재 미리보기에 없는 열 · {missing.join(", ")}</small>}
          <button
            type="button"
            disabled={!source || !data.title.trim() || !data.key.trim() || data.fields.join(",").length > 400}
            onClick={collection}
          >
            현재 목록 설정을 표본 구조로 교체
          </button>
        </>
      )}
      {flat.length > 0 && (
        <>
          <b>고정 블록 · 최대 6개</b>
          {flat.map((f) => (
            <label key={f.name}>
              <input
                type="checkbox"
                checked={cols.includes(f.name)}
                disabled={!cols.includes(f.name) && cols.length >= 6}
                onChange={(e) =>
                  choose(e.target.checked ? [...cols, f.name] : cols.filter((k) => k !== f.name))
                }
              />
              {f.name} · {f.type}
            </label>
          ))}
          <label>
            <input type="checkbox" checked={include} onChange={(e) => carry(e.target.checked)} />
            선택한 표본값까지 카드에 복사
          </label>
          <button type="button" disabled={!cols.length} onClick={constant}>
            기존 블록을 고정 블록으로 교체
          </button>
        </>
      )}
    </details>
  );
}
