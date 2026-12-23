import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter } from "../../dock/center/useHub";
import { useOps } from "../../dock/center/Desk";
import { Pick } from "../../dock/panels/Shared";
import { stamp } from "../../dock/panels/logic";
import { Mini, available } from "../../dock/activity/Layout";
import { placement } from "../../bookmarks/sites/Move";
import { previous, snapshot, compareRelease } from "../../operations/release/releaseSnapshot";

const recipes = {
  "처음 둘러보기": ["map", "music", "wiki"],
  "서버 점검": ["map", "runs", "incidents"],
  "독서 준비": ["library", "wiki", "music"],
  "한 주 계획": ["calendar", "kanban", "habits"],
  "출장 준비": ["travel", "shopping", "ledger"],
};
const examples = {
  map: ["서버 정상 · 응답 18ms", "서버 지연 · 응답 920ms", "서버 복구 · 응답 24ms"],
  music: ["▷ 달빛 · 0:00", "Ⅱ 달빛 · 0:32", "▷ 두 번째 밤 · 0:00"],
  wiki: ["독서 노트 열기", "인상 깊은 문장 · 2개", "새 페이지 · 임시 저장"],
  runs: ["점검 시작", "백업 확인 · 1/2", "점검 완료 · 2/2"],
  incidents: ["기록 없음", "지연 조사 중", "기록 완료"],
  library: ["읽기 전", "여행의 기술 · 38%", "완독"],
  calendar: ["월요일 · 2건", "화요일 · 1건", "수요일 · 3건"],
  kanban: ["자료 수집 · 예정", "자료 수집 · 진행", "자료 수집 · 완료"],
  habits: ["오늘 산책", "산책 완료"],
  travel: ["출발 전", "출발 · 14시", "체크인"],
  shopping: ["충전기 · 여권", "여권", "준비 완료"],
  ledger: ["교통비 입력", "교통비 · 12,000원", "정산 완료"],
};
function Demo({ tiles, items, reorder, compact = false }) {
  const [step, move] = useState({}),
    [star, mark] = useState(""),
    [drag, hold] = useState("");
  const order = tiles.toSorted((a, b) => a.y - b.y || a.x - b.x);
  return (
    <div className="hz-sample-dock" data-compact={compact}>
      <aside>DOCK</aside>
      <div>
        <div className="hz-line">
          {["서재", "홈 서버", "음악실"].map((v) => (
            <button key={v} aria-pressed={star === v} onClick={() => mark(star === v ? "" : v)}>
              {star === v ? "★ " : ""}
              {v}
            </button>
          ))}
        </div>
        <div className="hz-placement hz-examples">
          {order.map(({ i, w }, n) => {
            const states = examples[i] || ["예시 데이터 · 24", "예시 데이터 · 42"],
              index = step[i] || 0;
            return (
              <div
                key={i}
                style={{ gridColumn: "span " + (compact ? 12 : w) }}
                draggable={!!reorder}
                onDragStart={() => hold(i)}
                onDragEnd={() => hold("")}
                onDragOver={(e) => {
                  if (drag) e.preventDefault();
                }}
                onDrop={(e) => {
                  if (drag) {
                    e.preventDefault();
                    reorder(drag, i);
                    hold("");
                  }
                }}
              >
                <strong>{items.get(i)?.name || "지원 확인 필요"}</strong>
                <button onClick={() => move({ ...step, [i]: (index + 1) % states.length })}>
                  {states[index]}
                </button>
                {reorder && (
                  <div className="hz-line">
                    <button
                      disabled={!n}
                      aria-label={i + " 앞으로"}
                      onClick={() => reorder(i, order[n - 1].i)}
                    >
                      ←
                    </button>
                    <button
                      disabled={n === order.length - 1}
                      aria-label={i + " 뒤로"}
                      onClick={() => reorder(i, order[n + 1].i)}
                    >
                      →
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
function layout(cards, width) {
  const cols = 12 / width;
  return cards.map((i, n) => ({ i, x: (n % cols) * width, y: Math.floor(n / cols) * 4, w: width, h: 4 }));
}
export function Playground() {
  const h = useCenter(),
    items = available(h),
    { query, update } = h.board.bookmarks;
  const [purpose, pick] = useState(Object.keys(recipes)[0]),
    [cards, set] = useState(recipes[purpose]),
    [width, size] = useState(4),
    [review, show] = useState(false);
  const tiles = layout(cards, width);
  const before = query.data?.tiles || [],
    next = placement(before, items, h.size, tiles);
  const change = (id, to) => {
    const data = cards.filter((v) => v !== id);
    data.splice(cards.indexOf(to), 0, id);
    set(data);
    show(false);
  };
  return (
    <div className="fg">
      <small>
        가상 북마크를 눌러 즐겨찾기를 바꾸거나 카드 안의 값을 눌러 상태를 넘겨 보세요. 음악과 서버 상태는 모의
        자료입니다. 가상 데이터는 저장하지 않습니다.
      </small>
      <div className="hz-line">
        {Object.keys(recipes).map((k) => (
          <button
            key={k}
            aria-pressed={purpose === k}
            onClick={() => {
              pick(k);
              set(recipes[k]);
              show(false);
            }}
          >
            {k}
          </button>
        ))}
      </div>
      <Demo key={purpose} tiles={tiles} items={items} reorder={change} />
      <small>카드를 끌거나 화살표로 순서를 바꿉니다. 가져올 카드와 너비를 고르세요.</small>
      <div className="hz-line hz-sample-choices">
        {recipes[purpose].map((i) => (
          <label key={i}>
            <input
              type="checkbox"
              checked={cards.includes(i)}
              onChange={(e) => {
                show(false);
                set(e.target.checked ? [...cards, i] : cards.filter((k) => k !== i));
              }}
            />
            {items.get(i)?.name}
          </label>
        ))}
        <select
          aria-label="체험 독 한 줄 카드 수"
          value={width}
          onChange={(e) => {
            show(false);
            size(+e.target.value);
          }}
        >
          {[4, 6, 12].map((v) => (
            <option key={v} value={v}>
              {12 / v}{tr("열")}
            </option>
          ))}
        </select>
      </div>
      <button disabled={!cards.length || !query.data} onClick={() => show(true)}>
        내 독에 배치 미리보기
      </button>
      {review && (
        <>
          <Mini items={items} device={h.size} tiles={next.result} />
          <small>
            {next.diff.join(" · ")} · {h.device ? "현재 기기 크기" : "공통 배치"}에 반영합니다. 기존 카드와
            하단바는 유지합니다.
          </small>
          <button
            disabled={update.isPending || next.result.length === before.length}
            onClick={async () => {
              if (
                await h.perform(
                  () => update.mutateAsync({ ...query.data, tiles: next.result }),
                  "선택한 카드 배치를 추가했습니다.",
                )
              ) {
                h.board.showWidgets(false);
                h.setPanel("");
              }
            }}
          >
            선택한 배치만 가져오기
          </button>
        </>
      )}
    </div>
  );
}
export function Upgrade() {
  const h = useCenter(),
    items = available(h),
    ops = useOps(),
    [id, select] = useState(""),
    [device, choose] = useState(h.size);
  const a = previous(h)?.last,
    b = snapshot(h),
    changes = compareRelease(a, b);
  const layouts = [
    ...(a ? [{ id: "last", name: "이전 빌드 · " + a.build, ...a }] : []),
    ...(ops.data?.layouts?.[h.device || "default"] || []).map((r, i) => ({
      ...r,
      id: String(i),
      name: "이전 배치 · " + stamp(r.at),
    })),
    { ...b, id: "current", name: "현재 배치" },
  ];
  const selected = layouts.find((l) => l.id === id) || layouts[0];
  const invalid = selected.tiles.filter(
    (t) =>
      !items.has(t.i) ||
      (items.get(t.i).item && !h.board.catalog.data?.[items.get(t.i).item.widget_type]) ||
      (selected.types?.[t.i] && selected.types[t.i] !== b.types[t.i]),
  );
  return (
    <div className="fg">
      <small>
        이 브라우저의 계정별 마지막 빌드와 현재 버전 {b.build}을 비교합니다. 저장된 위치에 가상 값을 넣어
        호환성을 확인합니다.
      </small>
      <Pick items={layouts} label="비교할 화면" value={selected.id} set={select} />
      <div className="hz-line">
        {Object.entries({ desktop: "PC", tablet: "태블릿", mobile: "모바일" }).map(([k, v]) => (
          <button key={k} aria-pressed={k === device} onClick={() => choose(k)}>
            {v}
          </button>
        ))}
      </div>
      <Mini items={items} device={device} tiles={selected.tiles} />
      <Demo tiles={selected.tiles} items={items} compact={device === "mobile"} />
      <small>호환 확인 필요 · {invalid.length}{tr("개")}</small>
      {invalid.map((t) => (
        <small key={t.i}>{selected.types?.[t.i] || items.get(t.i)?.name || t.i} · 삭제 또는 형식 변경</small>
      ))}
      {!a ? (
        <small>다음 빌드부터 사라진 설정과 이동한 메뉴도 비교합니다.</small>
      ) : changes.length ? (
        changes.map((k) => <small key={k}>{k}</small>)
      ) : (
        <small>설정·메뉴 변경 없음</small>
      )}
    </div>
  );
}
