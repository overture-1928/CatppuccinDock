import {ask as askUser} from "../../../shared/core/confirm";
import { useState } from "react";
import { useCenter, write } from "../center/useHub";
import { blank } from "../../../modules/custom/model";
import { useBook } from "../../apps/collections/book";
import { FreeCard } from "../../widgets/designer/FreeCard";
import { extract, reduceSeries, id, part, fit, paints } from "./layout";

export function Choice({ name, value, options, on }) {
  return (
    <label>
      {name}
      <select aria-label={name} value={value ?? ""} onChange={(e) => on(e.target.value)}>
        {options.map((x) =>
          Array.isArray(x) ? (
            <option value={x[0]} key={x[0]}>
              {x[1]}
            </option>
          ) : (
            <option key={x}>{x}</option>
          ),
        )}
      </select>
    </label>
  );
}
export function Numeric({ name, min = 0, max = 1200, value, on }) {
  return (
    <label>
      {name}
      <input
        aria-label={name}
        type="number"
        step="1"
        min={min}
        max={max}
        value={value}
        onChange={(e) => on(Math.min(max, Math.max(min, Math.round(+e.target.value))))}
      />
    </label>
  );
}
export function ImportSeries({ card, apply, page }) {
  const [text, paste] = useState(""),
    [format, mode] = useState("JSON"),
    [columns, load] = useState(new Map()),
    [key, choose] = useState(""),
    [method, reduce] = useState("last"),
    [scale, multiply] = useState(1),
    [error, fail] = useState("");
  function parse() {
    try {
      const result = extract(text, format);
      choose(result.keys().next().value);
      load(result);
      fail("");
    } catch (e) {
      fail(e.message);
      load(new Map());
    }
  }
  const data = columns.get(key) || [];
  const stats = reduceSeries(data, method, scale);
  function add() {
    const n = card.blocks.length,
      design = card.free;
    const block = { ...blank("number", n, {}), label: key.slice(-40), amount: stats.value, decimals: 2 };
    const parts = design.parts.concat([
      fit(design, part("value", 15, 8, { index: n, page })),
      fit(
        design,
        part("chart", 15, 48, {
          index: n,
          page,
          series: stats.series,
          w: design.width - 30,
          h: design.height - 60,
        }),
      ),
    ]);
    apply({ ...design, parts }, [...card.blocks, block]);
    paste("");
    load(new Map());
  }
  return (
    <details>
      <summary>외부 데이터 변환기</summary>
      <small>
        파일이나 붙여넣은 내용은 이 창에서만 분석합니다. 선택한 집계값과 마지막 숫자 256개까지 위젯에
        고정합니다. 자동 갱신은 기존 서비스 블록을 연결하세요.
      </small>
      <div className="wf-row">
        <Choice
          name="입력 형식"
          options={["JSON", "XML", "CSV"]}
          value={format}
          on={(v) => {
            mode(v);
            load(new Map());
          }}
        />
        <input
          aria-label="데이터 파일"
          type="file"
          accept=".json,.csv,.xml"
          onChange={async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            if (file.size > 400000) {
              fail("400KB 이하 파일을 선택하세요.");
              return;
            }
            paste(await file.text());
            load(new Map());
            mode(file.name.split(".").at(-1).toUpperCase());
          }}
        />
      </div>
      <textarea
        aria-label="변환할 데이터"
        value={text}
        rows="3"
        onChange={(e) => {
          paste(e.target.value);
          load(new Map());
        }}
      />
      <button type="button" onClick={parse}>
        열 찾기
      </button>
      {error && <small role="alert">{error}</small>}
      {!!columns.size && (
        <>
          <div className="wf-row">
            <Choice name="사용할 열" options={[...columns.keys()]} value={key} on={choose} />
            <Choice
              name="집계 방식"
              value={method}
              options={[
                ["last", "마지막"],
                ["count", "개수"],
                ["mean", "평균"],
                ["sum", "합계"],
                ["min", "최소"],
                ["max", "최대"],
              ]}
              on={reduce}
            />
            <label>
              배율
              <input
                aria-label="배율"
                type="number"
                value={scale}
                step="any"
                onChange={(e) => multiply(+e.target.value)}
              />
            </label>
          </div>
          <p>
            {data.slice(0, 5).map(String).join(" · ")} → <b>{stats.value ?? "숫자 없음"}</b> · 숫자 외{" "}
            {stats.skipped}건
          </p>
          <button
            type="button"
            disabled={
              stats.value == null ||
              Math.abs(stats.value) > 1e12 ||
              card.blocks.length >= 6 ||
              card.free.parts.length > 62
            }
            onClick={add}
          >
            고정 지표와 그래프 추가
          </button>
        </>
      )}
    </details>
  );
}
const defaultStyle = { title: "공통 스타일", font: "inherit", size: 18, gap: 6, color: "mauve" };
export function Styles({ design, update }) {
  const h = useCenter(),
    palettes = h.wave.data?.palettes || {};
  const [draft, set] = useState(null),
    style = draft || palettes[design.palette] || defaultStyle;
  const change = (p) => set({ ...style, ...p });
  async function save(key) {
    if (await h.wave.save({ palettes: { ...palettes, [key]: style } })) {
      set(null);
      update({ ...design, palette: key });
    }
  }
  return (
    <details>
      <summary>디자인 공통 변수</summary>
      <small>
        공통 색상과 크기 0을 선택한 요소가 따라갑니다. 공통 변수 수정은 연결된 모든 카드에 바로 적용됩니다.
      </small>
      <Choice
        name="연결한 스타일"
        options={[["", "연결 안 함"], ...Object.entries(palettes).map(([k, v]) => [k, v.title])]}
        value={design.palette}
        on={(v) => {
          set(null);
          update({ ...design, palette: v || null });
        }}
      />
      <div className="wf-row">
        <label>
          스타일 이름
          <input maxLength={44} value={style.title} onChange={(e) => change({ title: e.target.value })} />
        </label>
        <Choice
          name="공통 색"
          options={paints.slice(1)}
          value={style.color}
          on={(color) => change({ color })}
        />
        <Choice
          name="글꼴"
          options={["inherit", "serif", "monospace"]}
          value={style.font}
          on={(font) => change({ font })}
        />
        <Numeric name="글자 크기" value={style.size} on={(size) => change({ size })} min={9} max={84} />
        <Numeric name="안쪽 간격" value={style.gap} on={(gap) => change({ gap })} max={32} />
      </div>
      <div className="wf-row">
        <button
          type="button"
          disabled={!style.title.trim() || Object.keys(palettes).length >= 24}
          onClick={() => save(id())}
        >
          새 공통 스타일 저장
        </button>
        {palettes[design.palette] && (
          <>
            <button type="button" disabled={!style.title.trim()} onClick={() => save(design.palette)}>
              연결한 스타일 갱신
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!await askUser("다른 카드도 기본 스타일로 돌아갑니다. 삭제할까요?")) return;
                const next = { ...palettes };
                delete next[design.palette];
                if (await h.wave.save({ palettes: next })) {
                  set(null);
                  update({ ...design, palette: null });
                }
              }}
            >
              스타일 삭제
            </button>
          </>
        )}
      </div>
    </details>
  );
}
export function Gallery({ design, load, card, values }) {
  const h = useCenter(),
    gallery = useBook(h.owner, h.ready, h.perform, "gallery");
  const [title, name] = useState(""),
    [error, fail] = useState("");
  async function register(design, title) {
    const ok = await gallery.save({ items: [{ id: id(), title, design }, ...gallery.data.items] });
    if (ok) {
      name("");
      fail("");
    } else fail("등록하지 못했습니다. 제목, 그림 용량과 중복을 확인하세요.");
  }
  async function receive(f) {
    if (!f) return;
    try {
      if (f.size > 600000) throw Error();
      const value = JSON.parse(await f.text());
      if (value.type !== "catppuccin-layout/1" || typeof value.title !== "string") throw Error();
      const validated = await write("wave/validate-design", { ...value.design, palette: null });
      await register(validated, value.title);
    } catch {
      fail("유효한 레이아웃 파일이 아닙니다.");
    }
  }
  function share(item) {
    const data = {
      type: "catppuccin-layout/1",
      title: item.title,
      design: { ...item.design, palette: null },
    };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    a.download = "dock-layout.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  return (
    <details>
      <summary>위젯 템플릿 갤러리</summary>
      <small>
        레이어의 글, 고정 그래프와 이미지를 포함합니다. 연결 정보와 실시간 지표 값은 내보내지 않습니다. 원본
        지표는 위치 순서로 다시 연결하세요.
      </small>
      <div className="wf-row">
        <label>
          새 템플릿 이름
          <input maxLength={60} value={title} onChange={(e) => name(e.target.value)} />
        </label>
        <button
          type="button"
          disabled={!gallery.data || !title.trim() || !design.parts.length}
          onClick={() => register(design, title.trim())}
        >
          갤러리 등록
        </button>
      </div>
      <label>
        템플릿 파일 가져오기
        <input
          type="file"
          disabled={!gallery.data}
          accept=".json"
          onChange={(e) => receive(e.target.files[0])}
        />
      </label>
      {error && <small role="alert">{error}</small>}
      <div className="wf-library">
        {gallery.data?.items.map((item) => (
          <article key={item.id}>
            <strong>{item.title}</strong>
            <FreeCard design={item.design} card={card} values={values} mini />
            <div className="wf-row">
              <button type="button" onClick={() => load(structuredClone(item.design))}>
                편집기로 복제
              </button>
              <button type="button" onClick={() => share(item)}>
                공유 파일
              </button>
              <button
                type="button"
                onClick={() => gallery.save({ items: gallery.data.items.filter((t) => t !== item) })}
              >
                삭제
              </button>
            </div>
          </article>
        ))}
      </div>
    </details>
  );
}
