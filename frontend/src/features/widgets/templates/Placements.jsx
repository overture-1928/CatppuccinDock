import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { Sheet } from "../../dock/panels/Shared";
import { useCenter } from "../../dock/center/useHub";
import { restorePlan, coordinates, layers, moveLayer } from "./placements";
function actualText(id) {
  const tile = document.querySelector(
    '.startpage-content:not([inert]) [data-tile="' + CSS.escape(id) + '"] .tile-content',
  );
  return tile?.innerText?.replace(/\s+/g, " ").trim().slice(0, 60);
}
export function TrySpace({ options, apply, available, close, name }) {
  const [index, view] = useState(options.findIndex((p) => p.rows));
  const option = options[index],
    tiles = option.rows;
  return (
    <Sheet title="빈 공간에 맞춰 배치" close={close}>
      <small>편집을 마친 뒤 카드가 보이는 방식입니다. 계속 추가하면 기본 배치를 사용합니다.</small>
      <div className="hz-line">
        {options.map((v, i) => (
          <button
            key={v.name}
            disabled={!v.rows}
            title={v.text}
            aria-pressed={index === i}
            onClick={() => view(i)}
          >
            {v.name}
          </button>
        ))}
      </div>
      <div className="hz-placement">
        {tiles.map((t) => {
          const siblings = tiles.filter((v) => t.deck && t.deck === v.deck);
          if (siblings.length && t !== siblings[0]) return null;
          const fresh = t === tiles.at(-1) || siblings.includes(tiles.at(-1));
          return (
            <div data-fresh={fresh} key={t.i} style={{ gridColumn: "span " + t.w }}>
              <strong>{available.get(t.i)?.name || name}</strong>
              <small>{t.priority === "page" ? "다음 페이지" : actualText(t.i)}</small>
              {siblings.length > 1 && (
                <span>
                  ⇄{" "}
                  {siblings
                    .slice(1)
                    .map((v) => available.get(v.i)?.name || name)
                    .join(" · ")}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <small>{option.text}</small>
      <div className="hz-line">
        <button onClick={() => apply(null)}>그대로 추가</button>
        <button onClick={() => apply(tiles)}>선택한 방식으로 배치</button>
      </div>
    </Sheet>
  );
}
export function Plans({ g, rows, available }) {
  const h = useCenter();
  const key = h.device || "common",
    plans = h.local.value.designs?.[key] || {};
  const draft = g.draft?.rows || rows;
  function store(name, keep) {
    const designs = { ...h.local.value.designs };
    designs[key] = { ...plans };
    if (keep) designs[key][name] = draft.map(coordinates);
    else delete designs[key][name];
    h.local.change({ designs });
  }
  const list = draft.filter((t) => !t.locked);
  const [id, pick] = useState("");
  const current = list.find((t) => t.i === id) || list[0];
  function change(patch) {
    g.recover(
      draft.map((t) =>
        t.i === current.i
          ? { ...t, ...patch }
          : patch.priority === "keep" && t.priority === "keep"
            ? { ...t, priority: "" }
            : t,
      ),
    );
  }
  return (
    <details className="hz-box" style={{ width: "100%" }}>
      <summary>시안 비교와 표시 우선순위</summary>
      <small>
        이 브라우저에는 좌표와 표시 방식만 저장합니다. 미리본 시안은 배치 적용을 눌러야 반영됩니다.
      </small>
      {["A", "B"].map((n) => {
        const restored = restorePlan(rows, plans[n]);
        return (
          <div key={n} className="hz-line">
            <button onClick={() => store(n, true)}>{n}안 저장</button>
            <button disabled={!restored || g.lost} onClick={() => g.recover(restored)}>
              {n}안 미리보기
            </button>
            {plans[n] && <button onClick={() => store(n, false)}>{n}안 삭제</button>}
            {plans[n] && !restored && <small>배치된 카드 목록이 달라졌습니다.</small>}
          </div>
        );
      })}
      {current && (
        <div className="hz-line">
          <select aria-label="우선순위 카드" value={current.i} onChange={(e) => pick(e.target.value)}>
            {list.map((t) => (
              <option key={t.i} value={t.i}>
                {available.get(t.i)?.name}
              </option>
            ))}
          </select>
          <select
            aria-label="표시 우선순위"
            value={current.priority || ""}
            onChange={(e) => change({ priority: e.target.value })}
          >
            <option value="">기본</option>
            <option value="keep">항상 표시</option>
            <option value="summary">작게 요약</option>
            <option value="page">{tr("다음 페이지")}</option>
          </select>
          {current.deck && <button onClick={() => change({ deck: "" })}>스택에서 분리</button>}
        </div>
      )}
      <small>
        우선순위를 정하면 편집을 마친 뒤 페이지로 나눕니다. ‘항상 표시’는 한 장을 모든 페이지에 남깁니다. 좁은
        화면에서는 두 번째 카드를 제목으로 접습니다.
      </small>
    </details>
  );
}
export function ProofText({ id }) {
  return <small>{actualText(id)}</small>;
}

export function CanvasControls({ g, rows, available }) {
  const [id, pick] = useState("");
  const draft = g.draft?.rows || rows;
  if (!draft.length) return null;
  const enabled = draft.some((t) => t.layer);
  const normalized = layers(draft);
  const selected = normalized.find((t) => t.i === id && !t.locked) || normalized.find((t) => !t.locked);
  const move = (key, delta) => g.recover(moveLayer(draft, selected.i, key, delta));
  return (
    <details className="hz-box" style={{ width: "100%" }}>
      <summary>자유 배치와 겹치기</summary>
      <label>
        <input type="checkbox" checked={enabled} onChange={() => g.recover(layers(draft, !enabled))} />
        오른쪽 위젯 영역에서 겹치기 허용
      </label>
      <small>
        배치 적용 후 카드 손잡이를 끌어 겹칠 수 있습니다. 작은 화면은 읽기 순서에 따라 한 열로 표시합니다.
        페이지 고정 모드에서는 페이지 배치가 우선합니다.
      </small>
      {enabled && selected && (
        <>
          <select aria-label="겹칠 카드" value={selected.i} onChange={(e) => pick(e.target.value)}>
            {normalized
              .filter((t) => !t.locked)
              .map((t) => (
                <option key={t.i} value={t.i}>
                  {available.get(t.i)?.name}
                </option>
              ))}
          </select>
          {[
            ["layer", "앞뒤 순서", "한 칸 뒤로", "한 칸 앞으로"],
            ["reading", "작은 화면 읽기 순서", "먼저 읽기", "나중에 읽기"],
          ].map(([key, label, down, up]) => (
            <div className="hz-line" key={key}>
              <small>
                {label} · {selected[key]} / {normalized.length}
              </small>
              <button disabled={selected[key] === 1} onClick={() => move(key, -1)}>
                {down}
              </button>
              <button disabled={selected[key] === normalized.length} onClick={() => move(key, 1)}>
                {up}
              </button>
            </div>
          ))}
          <div className="hz-line">
            {["x", "y"].map((key) => (
              <label key={key}>
                {key === "x" ? "열 위치" : "행 위치"}
                <input
                  type="number"
                  min={1}
                  max={key === "x" ? 13 - selected.w : 120001}
                  value={selected[key] + 1}
                  onChange={(e) => {
                    const n = Number(e.target.value) - 1;
                    if (Number.isInteger(n) && n >= 0 && n <= (key === "x" ? 12 - selected.w : 120000))
                      g.recover(normalized.map((t) => (t === selected ? { ...t, [key]: n } : t)));
                  }}
                />
              </label>
            ))}
          </div>
        </>
      )}
    </details>
  );
}
