import {ask as askUser} from "../../../shared/core/confirm";
import {Managed} from "../../operations/control/Deploy"
import { useState } from "react";
import { useCenter, write } from "../../dock/center/useHub";
import { useBook } from "../../apps/collections/book";
import { id } from "../../dock/editor/layout";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { materialize } from "./layout";
import { CheckList } from "./Core";
export function Parts({ d, page, update }) {
  const h = useCenter(),
    book = useBook(h?.owner, h?.ready, h?.perform, "parts");
  const [name, set] = useState(""),
    [ids, select] = useState([]);
  if (!book.data) return null;
  const groups = book.data.groups,
    layers = d.parts.filter((p) => p.page === page);
  const parts = layers.filter((p) => !ids.length || ids.includes(p.id)).map((p) => ({ ...p, page: 0 }));
  const valid =
    parts.length &&
    parts.every((p) => p.action !== "page" && (!p.dest || parts.some((t) => t.id === p.dest)));
  const save = (groups) => book.save({ groups }, "컴포넌트 보관함을 저장했습니다.");
  return (
    <details>
      <summary>재사용 컴포넌트 · {groups.length}</summary>
      <div className="wa-list">
        <CheckList
          name="레이어 선택"
          list={layers.map((p) => [p.id, p.label || p.kind])}
          value={ids}
          change={select}
        />
        <small>
          선택하지 않으면 현재 페이지 전체를 저장합니다. 다른 페이지로 이동하는 버튼은 제외하고 연결 대상은
          함께 선택하세요. 데이터는 새 위젯의 같은 번호 원본에 연결됩니다.
        </small>
        <input placeholder="컴포넌트 이름" value={name} onChange={(e) => set(e.target.value)} />
        <button
          type="button"
          disabled={!valid || !name.trim()}
          onClick={async () => {
            if (
              await save([
                ...groups,
                { id: id(), name, design: { width: d.width, height: d.height, pages: ["기본"], parts } },
              ])
            ) {
              set("");
              select([]);
            }
          }}
        >
          컴포넌트 저장
        </button>
        {groups.map((g) => (
          <article key={g.id}>
            <span>
              {g.name} · {g.design.parts.length}개
            </span>
            <button
              type="button"
              disabled={g.design.parts.length + d.parts.length > 64}
              onClick={() => update({ ...d, parts: [...d.parts, ...materialize(g.design, d, page, id).map(p=>({...p,component:g.id}))] })}
            >
              그룹 삽입
            </button>
            <button type="button" disabled={!valid} onClick={async ()=>await askUser(g.name+" 원본을 선택한 레이어로 갱신할까요?")&&save(groups.map(v=>v!==g?v:{...v,design:{width:d.width,height:d.height,pages:["기본"],parts}}))}>원본 갱신</button>
            <button
              type="button"
              onClick={async () => await askUser(g.name + " 삭제할까요?") && save(groups.filter((v) => v !== g))}
            >
              삭제
            </button>
          </article>
        ))}
      </div>
    </details>
  );
}
export function Repository({ h, source, load }) {
  const [name, set] = useState(""),
    [term, search] = useState(""),
    [note, edit] = useState("");
  const q = useQuery({ queryKey: ["packages", h.owner], queryFn: () => api("hub/wave/packages") });
  if (!q.data) return null;
  function change(action) {
    h.perform(async () => {
      await action();
      await q.refetch();
    });
  }
  const { items, revision } = q.data;
  return (
    <details>
      <summary>개인 패키지 저장소 · {items.length}개 버전</summary>
      <div className="wa-list">
        <input placeholder="패키지 이름" value={name} onChange={(e) => set(e.target.value)} />
        <input placeholder="변경 사항" value={note} onChange={(e) => edit(e.target.value)} />
        <button
          disabled={!source || !name.trim()}
          onClick={() => change(() => write("wave/packages", { name, note, source, revision }))}
        >
          현재 패키지를 새 버전으로 등록
        </button>
        <Managed h={h} items={items}/>
        <input placeholder="저장소 검색" value={term} onChange={(e) => search(e.target.value)} />
        {items
          .filter((p) => (p.name + " " + p.note).toLowerCase().includes(term.toLowerCase()))
          .map((p) => (
            <article key={p.id}>
              <div>
                {p.name} · v{p.version}
                <small>{p.note}</small>
              </div>
              <button
                onClick={() => {
                  load(p.source);
                  set(p.name);
                  edit("");
                }}
              >
                설치·복원 준비
              </button>
              <button
                onClick={async () =>
                  await askUser("이 버전을 삭제할까요?") &&
                  change(() => write("wave/packages/" + p.id + "?revision=" + revision, undefined, "DELETE"))
                }
              >
                삭제
              </button>
            </article>
          ))}
      </div>
    </details>
  );
}
