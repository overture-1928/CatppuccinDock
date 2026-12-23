import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { customItems, blueprint, applyPattern, definitions, measurePlan } from "./patterns";
import { useCenter } from "../../dock/center/useHub";
import { Pick } from "../../dock/panels/Shared";
import { api } from "../../../shared/lib/api";

export function replaceCards(h, list) {
  const d = h.board.dashboard.data;
  const updates = new Map(list.map((w) => [w.id, w]));
  if (!list.length || list.some((w) => !d.widgets.some((v) => v.id === w.id))) return;
  return h.perform(async () => {
    await api(h.board.path, {
      method: "PUT",
      body: JSON.stringify({ revision: d.revision, widgets: d.widgets.map((w) => updates.get(w.id) || w) }),
    });
    await h.board.dashboard.refetch();
  }, "변경 사항을 저장했습니다.");
}

export function Patterns() {
  const h = useCenter();
  const widgets = customItems(h.board.dashboard.data?.widgets || []);
  const [id, pick] = useState(""),
    [target, choose] = useState([]),
    [copy, overwrite] = useState(false);
  const sources = widgets.filter((w) => !w.config.blueprint);
  const w = sources.find((w) => w.id === id) || sources[0];
  const library = definitions(widgets);
  const orphaned = widgets.filter(
    (v) => v.config.blueprint && !sources.some((s) => s.id === v.config.blueprint.source),
  );
  const children = widgets.filter((v) => v.config.blueprint?.source === w?.id && w);
  const choices = sources.filter(
    (v) => w && v !== w && !widgets.some((a) => a.config.blueprint?.source === v.id),
  );
  const selected = choices.filter((v) => target.includes(v.id));
  const plans = children.map((v) => applyPattern(v, w));
  const ready = plans.filter((v) => v.dirty);
  const detach = (v) => replaceCards(h, [{ ...v, config: { ...v.config, blueprint: undefined } }]);
  return (
    <div className="hz-box">
      <strong>공통 지표</strong>
      <small>
        위젯 제작기에서 숫자, 원본 지표 또는 계산식을 등록하세요. 단위와 수식을 동기화해도 각 카드의 색과
        제목은 유지됩니다.
      </small>
      {library.map((d) => {
        const plans = measurePlan(d, widgets),
          dirty = plans.filter((p) => p.dirty);
        const b = d.source.config.blocks[d.index];
        return (
          <div className="hz-box" key={d.id}>
            <b>
              {d.name} · {d.owner}
            </b>
            <small>
              {d.source.title} · {b.kind} · {b.content || b.field || b.amount} {b.unit}
            </small>
            {plans.map((p) => (
              <small key={p.widget.id}>
                {p.widget.title} · {p.issue || (p.dirty ? "변경 있음" : "최신")}
              </small>
            ))}
            <button
              disabled={h.busy || !dirty.length}
              onClick={() =>
                replaceCards(
                  h,
                  dirty.map((p) => p.widget),
                )
              }
            >
              지표 변경 반영 · {dirty.length}{tr("개")}
            </button>
          </div>
        );
      })}
      {widgets
        .filter((w) =>
          w.config.blocks.some(
            (b) =>
              b.measure && !library.some((d) => d.widget === b.measure.widget && d.key === b.measure.key),
          ),
        )
        .map((w) => (
          <small key={w.id}>{w.title} · 사전에 없는 지표는 기존 계산을 유지합니다.</small>
        ))}
      <strong>반복 위젯</strong>
      <small>
        같은 순서로 놓인 같은 종류의 항목끼리 색, 표시, 너비, 자릿수와 계산식을 연결합니다. 연결 주소와 쿼리는
        각 카드에 남습니다.
      </small>
      {orphaned.map((v) => (
        <button key={v.id} onClick={() => detach(v)}>
          {v.title} · 사라진 원본 연결 해제
        </button>
      ))}
      {w ? (
        <>
          <Pick
            label="공통 원본"
            items={sources}
            value={w.id}
            set={(v) => {
              pick(v);
              choose([]);
              overwrite(false);
            }}
          />
          {plans.map(({ widget: v, changed, saved, skip, dirty }) => (
            <div key={v.id} className="hz-box">
              <b>
                {v.title} · {dirty ? "변경 있음" : "최신"}
              </b>
              {!!changed.length && <small>반영 · {changed.join(", ")}</small>}
              {!!saved.length && <small>개인 설정 유지 · {saved.join(", ")}</small>}
              {!!skip.length && <small>항목 종류가 달라 제외 · {skip.join(", ")}</small>}
              <button disabled={h.busy} onClick={() => detach(v)}>
                연결 해제 · {v.title}
              </button>
            </div>
          ))}
          {!!children.length && (
            <button
              disabled={h.busy || !ready.length}
              onClick={() =>
                replaceCards(
                  h,
                  ready.map((p) => p.widget),
                )
              }
            >
              원본 변경 적용 · {ready.length}{tr("개")}
            </button>
          )}
          {choices.map((v) => (
            <label key={v.id}>
              <input
                type="checkbox"
                checked={target.includes(v.id)}
                onChange={(e) =>
                  choose(e.target.checked ? [...target, v.id] : target.filter((x) => x !== v.id))
                }
              />
              {v.title}
            </label>
          ))}
          {selected.length > 0 && (
            <>
              <label>
                <input type="checkbox" checked={copy} onChange={(e) => overwrite(e.target.checked)} />
                처음 연결할 때 표시 방식과 계산식도 원본으로 교체
              </label>
              <button
                disabled={h.busy}
                onClick={async () => {
                  const ok = await replaceCards(
                    h,
                    selected.map((v) =>
                      copy
                        ? applyPattern(v, w, true).widget
                        : { ...v, config: { ...v.config, blueprint: blueprint(w) } },
                    ),
                  );
                  if (ok) {
                    choose([]);
                    overwrite(false);
                  }
                }}
              >
                원본에 연결 · {selected.length}{tr("개")}
              </button>
            </>
          )}
        </>
      ) : (
        <small>먼저 종합 위젯을 저장하세요.</small>
      )}
    </div>
  );
}
