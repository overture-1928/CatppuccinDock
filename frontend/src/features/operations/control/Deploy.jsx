import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { Book, choices, Choice } from "../../apps/collections/Records";
import { Review } from "../release/GitPlan";
import { CheckList } from "../../integrations/builder/Core";
import { materialize } from "../../integrations/builder/layout";
import { id } from "../../dock/editor/layout";

export function Managed({ h, items }) {
  const q = useQuery({ queryKey: ["installed", h.owner], queryFn: () => api("hub/wave/installed") });
  const [key, select] = useState(""),
    [slots, assign] = useState({}),
    [plan, set] = useState(null);
  const pkg = items.find((v) => v.id === key);
  const active = q.data?.find((v) => v.name === pkg?.name);
  async function inspect(p) {
    await h.perform(async () => {
      const result = await write("wave/installed", p);
      if (p.digest) location.reload();
      else set({ payload: p, ...result });
    }, "");
  }
  const doc = pkg && JSON.parse(pkg.source);
  return (
    <div className="wa-stack">
      <strong>설치 추적 · {q.data?.length || 0}개</strong>
      {q.data?.map((p) => (
        <article key={p.name}>
          {p.name} · v{p.version} · {p.count}개
          <button onClick={() => inspect({ name: p.name, remove: true })}>제거 검토</button>
        </article>
      ))}
      <Choice
        name="설치 또는 업데이트"
        value={key}
        list={items.map((p) => [p.id, p.name + " v" + p.version])}
        onChange={(k) => {
          select(k);
          set(null);
          assign({});
        }}
      />
      {pkg && (
        <>
          <small>
            {active ? "v" + active.version + " → " : ""}v{pkg.version} · {pkg.note || "변경 설명 없음"}
          </small>
          {doc.slots.map(
            (v, i) =>
              v && (
                <Choice
                  key={i}
                  name={String(v.provider) + " · " + v.slot}
                  value={slots[v.slot] || ""}
                  list={choices(h.services.filter((s) => s.provider === v.provider))}
                  onChange={(id) => {
                    set(null);
                    assign({ ...slots, [v.slot]: id });
                  }}
                />
              ),
          )}
          <button onClick={() => inspect({ name: pkg.name, package: key, slots })}>위젯 변경 비교</button>
        </>
      )}
      {plan && (
        <>
          <strong>
            {plan.payload.name} · {plan.payload.remove ? "설치 해제" : "개인 수정 유지"}
          </strong>
          {plan.changes.map((v, i) => (
            <small key={i}>{v}</small>
          ))}
          <button onClick={() => inspect({ ...plan.payload, digest: plan.digest })}>검토한 작업 적용</button>
        </>
      )}
    </div>
  );
}
function Inherit({ h, groups }) {
  const [key, choose] = useState(""),
    [targets, pick] = useState([]),
    [key2, rerun] = useState(0);
  const g = groups.find((v) => v.id === key);
  const cards = g
    ? h.widgets.filter((w) => w.config.free?.parts.some((v) => v.component === key) && w.title)
    : [];
  const [review, preview] = useState("");
  function prepare() {
    const widgets = cards
      .filter((w) => targets.includes(w.id))
      .map((w) => {
        const { config, title, enabled, layout, widget_type } = w;
        const d = config.free,
          parts = d.parts.filter((p) => p.component !== key);
        for (const group of new Set(d.parts.filter((v) => v.component === key).map((v) => v.group))) {
          const current = d.parts.filter((p) => p.group === group && p.component === key);
          const next = materialize(g.design, d, current[0].page, id);
          if (!next.length) continue;
          const x = Math.min(...current.map((v) => v.x)) - Math.min(...next.map((v) => v.x));
          const y = Math.min(...current.map((v) => v.y)) - Math.min(...next.map((v) => v.y));
          const remap = new Map(next.map((p, i) => [p.id, current[i]?.id || p.id]));
          parts.push(
            ...next.map((p) => ({
              ...p,
              x: Math.max(0, Math.min(d.width - p.w, p.x + x)),
              y: Math.max(0, Math.min(d.height - p.h, p.y + y)),
              id: remap.get(p.id),
              dest: remap.get(p.dest) || "",
              group,
              component: key,
            })),
          );
        }
        return { config: { ...config, free: { ...d, parts } }, title, enabled, layout, widget_type };
      });
    preview(JSON.stringify({ widgets }));
    rerun(key2 + 1);
  }
  return (
    <>
      <small>
        자유 배치 편집기에서 컴포넌트를 저장하고 그룹을 삽입하세요. 원본을 갱신한 뒤 반영할 위젯을 선택할 수
        있습니다.
      </small>
      <Choice
        name="공통 컴포넌트"
        value={key}
        list={choices(groups)}
        onChange={(k) => {
          choose(k);
          pick([]);
          preview("");
        }}
      />
      {g && (
        <>
          <CheckList
            name="연결한 위젯"
            list={choices(cards)}
            value={targets}
            change={(v) => {
              pick(v);
              preview("");
            }}
          />
          <button disabled={!targets.length} onClick={prepare}>
            위치 유지하고 그룹 갱신
          </button>
          {review && <Review key={key2} h={h} source={review} />}
        </>
      )}
    </>
  );
}
export default function Deploy({ h }) {
  return (
    <Book h={h} name="parts">
      {(book) => <Inherit h={h} groups={book.data.groups} />}
    </Book>
  );
}
