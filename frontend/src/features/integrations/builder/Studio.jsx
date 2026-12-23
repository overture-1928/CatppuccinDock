import { useState } from "react";
import { Review } from "../../operations/release/GitPlan";
import { Servers } from "../../dock/center/Bridge";
import { Choice } from "../../apps/collections/Records";
import { tileNames } from "./Core";
import { optimize } from "./layout";
export function Create({ h, title, type = "custom.canvas", config }) {
  const [name, set] = useState(title);
  return (
    <>
      <input aria-label="위젯 제목" value={name} maxLength={80} onChange={(e) => set(e.target.value)} />
      <Review
        h={h}
        source={
          name.trim()
            ? JSON.stringify({
                widgets: [{ title: name, widget_type: type, config, layout: { x: 0, y: 0, w: 6, h: 5 } }],
              })
            : ""
        }
      />
    </>
  );
}
import { Mapping } from "./Fields";
function Mapper({ h, s }) {
  const [fields, set] = useState([]);
  return (
    <>
      <Mapping s={s} fields={fields} set={set} />
      {!!fields.length && (
        <Create h={h} title={s.name + " 지표"} type="hub.fields" config={{ fields, server: s.id }} />
      )}
    </>
  );
}
export default function Studio({ title, h }) {
  const [cols, set] = useState("2");
  if (title.includes("API"))
    return <Servers kinds={["jsonapi"]}>{(s) => <Mapper key={s.id} h={h} s={s} />}</Servers>;
  const { query, update } = h.board.bookmarks,
    data = query.data;
  if (!data?.tiles.length) return <small>북마크 화면에 먼저 카드를 배치하세요.</small>;
  const next = optimize(data.tiles, h.widgets, +cols);
  const labels = new Map(tileNames(h));
  return (
    <>
      <Choice
        name="기준 열 수"
        value={cols}
        onChange={set}
        list={["1", "2", "3", "4"].map((v) => [v, v + "열"])}
        empty=""
      />
      <small>차트와 지표가 많은 카드는 넓게 배치하고 잠긴 카드, 겹친 카드와 묶음은 유지합니다.</small>
      <div className="un-preview">
        {next.map((t) => (
          <span key={t.i} style={{ gridArea: [t.y + 1, t.x + 1, "span " + t.h, "span " + t.w].join("/") }}>
            {labels.get(t.i)}
          </span>
        ))}
      </div>
      <button
        disabled={update.isPending}
        onClick={() =>
          h.perform(
            () =>
              update.mutateAsync({ revision: data.revision, base_revision: data.base_revision, tiles: next }),
            "배치를 저장했습니다.",
          )
        }
      >
        미리 본 배치 적용
      </button>
    </>
  );
}
