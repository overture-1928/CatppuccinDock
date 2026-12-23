import { popWidget } from "../../widgets/pop";
import { useState } from "react";
import { Records, Choice, choices, field, download } from "../../apps/collections/Records";
import { CheckList, tileNames } from "../../integrations/builder/Core";
import { go } from "../../integrations/builder/deck";
import { useGo, useRecords } from "../../dock/center/Bridge";
import { apps } from "../../apps/catalog";

export function Documents({ term }) {
  const q = useRecords(term, "", !!term),
    open = useGo();
  if (!term) return null;
  const docs = q.items.filter((r) => r.app !== "service").slice(0, 10);
  return (
    <div className="wa-stack">
      <strong>관련 문서 · {term}</strong>
      {docs.map((r, i) => (
        <button key={i} onClick={() => open(r)}>
          {r.title} · {r.snippet?.slice(0, 60)}
        </button>
      ))}
      {!docs.length && <small>{q.isFetching ? "검색 중…" : "관련 기록 없음"}</small>}
    </div>
  );
}
const geometry = ({ x, y, w, h }) => ({ x, y, w, h });
function Layout({ h, d, tiles }) {
  const [list, set] = useState(() =>
    tiles
      .filter((t) => d.tiles.includes(t.i))
      .map((t) => ({ i: t.i, ...geometry(d.positions?.find((p) => p.i === t.i) || t) })),
  );
  const [shared, share] = useState(null);
  const names = new Map(tileNames(h));
  const conflicts = list.some(
    (a, i) =>
      a.x + a.w > 12 ||
      list.some((b, j) => j < i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h),
  );
  async function read(file) {
    try {
      if (!file || file.size > 12000) throw Error();
      const { format, slots } = JSON.parse(await file.text());
      if (
        format !== "dock-slots-1" ||
        !Array.isArray(slots) ||
        !slots.length ||
        slots.length > 64 ||
        !slots.every(
          (t) =>
            Object.values(geometry(t)).every(Number.isInteger) &&
            t.x >= 0 &&
            t.w >= 3 &&
            t.x + t.w <= 12 &&
            t.y >= 0 &&
            t.y <= 120000 &&
            t.h >= 3 &&
            t.h <= 16,
        )
      )
        throw Error();
      share(slots.map((s, i) => ({ ...geometry(s), i: list[i]?.i || "" })));
    } catch {
      h.perform(async () => {
        throw Error("배치 파일을 확인하세요.");
      });
    }
  }
  return (
    <div className="wa-stack">
      <div className="wf-row">
        <button
          onClick={() => {
            h.deck.change({ id: d.id, profile: "", server: "", cluster: "" });
            h.setPanel("");
            h.switchSurface("bookmarks");
          }}
        >
          이 작업 공간 사용
        </button>
        {h.links
          .filter((l) => d.links.includes(l.id))
          .map((l) => (
            <a key={l.id} href={l.url} target="_blank" rel="noreferrer">
              {l.title} ↗
            </a>
          ))}
        {apps
          .filter((a) => d.apps.includes(a.id))
          .map((a) => (
            <button
              key={a.id}
              onClick={() => {
                h.deck.change({ id: d.id });
                h.setPanel("");
                h.openTool(a.id);
              }}
            >
              {a.name}
            </button>
          ))}
      </div>
      <Documents term={d.documents} />
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(12,minmax(0,1fr))",
          gridAutoRows: 10,
          gap: 2,
          maxHeight: 260,
          overflow: "auto",
        }}
      >
        {list.map((t) => (
          <small
            key={t.i}
            style={{
              background: "var(--surface0,#38384a)",
              borderRadius: 5,
              padding: 5,
              overflow: "hidden",
              gridColumn: t.x + 1 + " / span " + t.w,
              gridRow: Math.min(t.y, 1000) + 1 + " / span " + t.h,
            }}
          >
            {names.get(t.i)}
          </small>
        ))}
      </div>
      {list.map((t, i) => (
        <div key={t.i} className="wf-row">
          <strong>{names.get(t.i)}</strong>
          {["가로 위치", "세로 위치", "너비", "높이"].map((name, j) => {
            const k = "xywh"[j];
            return (
              <label key={k}>
                {name}
                <input
                  style={{ width: 75 }}
                  type="number"
                  min={j < 2 ? 0 : 3}
                  max={[9, 120000, 12, 16][j]}
                  value={t[k]}
                  onChange={(e) =>
                    set(
                      list.map((v, n) =>
                        i === n
                          ? {
                              ...v,
                              [k]: Math.min(
                                +e.target.max,
                                Math.max(+e.target.min, Math.round(+e.target.value)),
                              ),
                            }
                          : v,
                      ),
                    )
                  }
                />
              </label>
            );
          })}
        </div>
      ))}
      {conflicts && <small>카드가 겹치거나 12열을 벗어납니다.</small>}
      <div className="wf-row">
        <button
          disabled={conflicts}
          onClick={() =>
            h.linkup.save(
              {
                desktops: h.deck.desktops.map((v) =>
                  v.id === d.id ? { ...v, positions: list, tiles: list.map((t) => t.i) } : v,
                ),
              },
              "화면에 배치를 저장했습니다.",
            )
          }
        >
          이 화면에만 저장
        </button>
        <button
          disabled={!list.length || conflicts}
          onClick={() =>
            download("dock-slots.json", JSON.stringify({ format: "dock-slots-1", slots: list.map(geometry) }))
          }
        >
          위치와 크기만 내보내기
        </button>
        <label>
          배치 가져오기
          <input type="file" accept=".json" onChange={(e) => read(e.target.files[0])} />
        </label>
      </div>
      {shared && (
        <>
          {shared.map((t, i) => (
            <Choice
              key={i}
              name={"자리 " + (i + 1)}
              list={tileNames(h)}
              value={t.i}
              onChange={(id) => share(shared.map((v, n) => (i === n ? { ...v, i: id } : v)))}
            />
          ))}
          <button
            disabled={shared.some((t) => !t.i) || new Set(shared.map((t) => t.i)).size !== shared.length}
            onClick={() => {
              set(shared);
              share(null);
            }}
          >
            연결한 배치 미리보기
          </button>
        </>
      )}
    </div>
  );
}
export default function Space({ h, title }) {
  const [id, choose] = useState("");
  const d = h.deck.desktops.find((v) => v.id === id) || h.deck.current || h.deck.desktops[0];
  if (!h.linkup.data) return null;
  if (title.includes("프로젝트"))
    return (
      <div className="wa-stack">
        <button onClick={() => go(h, "배치", "가상 데스크톱과 자동 전환")}>
          화면 생성 · 북마크와 앱 지정
        </button>
        {d && (
          <>
            <Choice name="배치할 화면" value={d.id} list={choices(h.deck.desktops)} onChange={choose} />
            {h.board.bookmarks.query.data && (
              <Layout
                h={h}
                d={d}
                key={d.id + h.linkup.data.revision}
                tiles={h.board.bookmarks.query.data.tiles}
              />
            )}
          </>
        )}
      </div>
    );
  return (
    <>
      <div className="wf-row">
        {h.widgets.map((w) => (
          <button key={w.id} onClick={() => popWidget(w.id)}>
            {w.name} ↗ 별도 창
          </button>
        ))}
      </div>
      <small>
        PromQL에 {"${node}"}처럼 입력하세요. 변수 이름은 영문으로 시작하고 값은 쉼표로 나눕니다. 위젯을
        지정하지 않으면 모든 Prometheus 쿼리에 적용합니다.
      </small>
      <Records
        book={h.linkup}
        group="variables"
        title="변수"
        seed={{ widgets: [] }}
        fields={{ token: field("변수 이름"), values: field("선택지") }}
        editExtra={(v, on) => (
          <CheckList
            name="적용할 위젯"
            value={v.widgets}
            list={choices(h.widgets)}
            change={(ids) => on("widgets", ids)}
          />
        )}
      >
        {(v) => (
          <Choice
            name={v.name}
            list={v.values.split(",").map((a) => [a, a])}
            value={h.deck.pref.vars?.[v.id] || ""}
            empty={"기본 · " + v.values.split(",")[0]}
            onChange={(value) => h.deck.change({ vars: { ...h.deck.pref.vars, [v.id]: value } })}
          />
        )}
      </Records>
    </>
  );
}
