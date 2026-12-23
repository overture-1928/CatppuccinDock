import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { numericBlock } from "../../../modules/custom/model";
import { definitions, bindDefinition, usersOf, components } from "./patterns";
import { newKey } from "../../studio/core";

export function Dictionary({ widgets, card, index, id, update, select }) {
  const [chosen, pick] = useState("");
  const all = definitions(widgets);
  const list = all.filter((e) => e.widget !== id);
  const def = list.find((d) => d.id === chosen) || list[0];
  const current = card.blocks[index];
  const entry = current?.definition;
  const ref = current?.measure;
  const existing = ref && all.find((d) => d.widget === ref.widget && d.key === ref.key);
  const impact = entry && id ? usersOf({ ...entry, widget: id }, widgets) : [];
  const followers = widgets.filter((w) => id && w.config?.blueprint?.source === id);
  const register = (patch) =>
    update({ blocks: card.blocks.map((b, i) => (i === index ? { ...b, definition: patch } : b)) });
  let issue = "",
    needed = 0;
  if (def) {
    try {
      needed = components(def).length;
      bindDefinition(def, card.blocks, "preview");
    } catch (e) {
      issue = e.message;
    }
  }
  const add = () => {
    const blocks = bindDefinition(def, card.blocks, newKey());
    update({ blocks });
    select(blocks.length - 1);
  };
  return (
    <>
      <details className="hz-box">
        <summary>공통 지표 사전{entry ? " · 원본" : ref ? " · 연결됨" : ""}</summary>
        {current && numericBlock(current) && !ref && !current.extract && (
          <>
            {entry ? (
              <>
                <label>
                  지표 이름
                  <input
                    maxLength={48}
                    value={entry.name}
                    onChange={(e) => register({ ...entry, name: e.target.value })}
                  />
                </label>
                <label>
                  {tr("관리자")}
                  <input
                    maxLength={48}
                    value={entry.owner}
                    onChange={(e) => register({ ...entry, owner: e.target.value })}
                  />
                </label>
                <small>
                  현재 칸의 원본과 계산식, 단위를 저장합니다. 연결된 카드 {impact.length}{tr("개")}{" "}
                  {impact.map((w) => w.title).join(" · ")}
                </small>
                <button type="button" onClick={() => register(undefined)}>
                  등록 해제 · 사본 유지
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => register({ key: newKey(), name: current.label || "내 지표", owner: "나" })}
              >
                선택한 항목을 공통 지표로 등록
              </button>
            )}
          </>
        )}
        {ref && (
          <>
            <small>{existing ? existing.name + " · " + existing.owner : "원본을 찾을 수 없습니다."}</small>
            <button
              type="button"
              onClick={() =>
                update({
                  blocks: card.blocks.map((b) =>
                    b.measure?.group === ref.group ? { ...b, measure: undefined } : b,
                  ),
                })
              }
            >
              지표 연결 해제
            </button>
          </>
        )}
        {!def ? (
          <small>저장한 다른 카드에 공통 지표가 있으면 이곳에서 사용합니다.</small>
        ) : (
          <>
            <label>
              등록된 지표
              <select value={def.id} onChange={(e) => pick(e.target.value)}>
                {list.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} · {d.source.title} · {d.owner}
                  </option>
                ))}
              </select>
            </label>
            <small>
              {def.source.config.blocks[def.index].unit || "단위 없음"} ·{" "}
              {def.source.config.blocks[def.index].content || def.source.config.blocks[def.index].kind}
            </small>
            <button type="button" disabled={!!issue} onClick={add}>
              지표 추가 · 원본 포함 {needed}{tr("칸")}
            </button>
            {issue && <small>{issue}</small>}
          </>
        )}
        <small>저장 후 ‘배치 → 공통 지표와 반복 위젯’에서 변경 내용을 비교하고 반영하세요.</small>
      </details>
      {(impact.length > 0 || followers.length > 0) && (
        <small role="status">
          이 변경을 받을 카드 · {[...new Set([...impact, ...followers].map((w) => w.title))].join(" · ")}
        </small>
      )}
    </>
  );
}
