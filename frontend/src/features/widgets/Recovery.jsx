import {region as displayLocale} from "../../shared/lib/locale.js";
import {tr} from "../../shared/lib/locale.js";
import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { History } from "lucide-react";
import { api } from "../../shared/lib/api";
import { useCenter } from "../dock/center/useHub";
import { useOps } from "../dock/center/Desk";
import { differences, previewChanges } from "./recovery";

const names = { "": "공통", desktop: "PC", tablet: "태블릿", mobile: "모바일" };
const stamp = (at) => new Date(at * 1000).toLocaleString(displayLocale());
function describe(t) {
  if (!t) return "배치 안 함";
  const tags = [t.w + "×" + t.h, t.x + 1 + "열 " + (t.y + 1) + "행"];
  if (t.locked) tags.push("잠금");
  if (t.footer) tags.push("하단바");
  return tags.join(" · ");
}

export function Recovery({ g, rows, available }) {
  const h = useCenter(),
    { conflict } = h.board.bookmarks;
  const [review, open] = useState(!!conflict);
  return (
    <div className="nx-recovery">
      <div className="pd-row">
        <button aria-expanded={review} onClick={() => open(!review)}>
          <History size={14} /> {conflict ? "충돌 검토" : "이전 배치 복구"}
        </button>
        <small>
          {names[h.device]} {tr("배치")}
          {h.device && !h.board.bookmarks.query.data?.revision ? " · 공통 배치 사용 중" : ""}
        </small>
        {g.draft?.resolution && <small role="status">{g.draft.resolution.title} · 적용 전</small>}
      </div>
      {review && <RecoverySources rows={rows} available={available} g={g} close={() => open(false)} />}
    </div>
  );
}

function RecoverySources({ g, rows, available, close }) {
  const h = useCenter(),
    { conflict, dismiss, query } = h.board.bookmarks;
  const ops = useOps(),
    [choice, select] = useState("");
  const other = Object.keys(names).filter((key) => key !== h.device);
  const results = useQueries({
    queries: other.map((key) => ({
      queryKey: ["bookmark-grid", h.owner, key],
      queryFn: ({ signal }) => api("dashboard/bookmarks" + (key ? "?device=" + key : ""), { signal }),
      staleTime: 0,
      retry: false,
    })),
  });
  const past = ops.data?.layouts?.[h.device || "default"] || [];
  const sources = [
    ...(conflict
      ? [{ key: "local", label: "저장하지 못한 내 변경", tiles: conflict.after, base: conflict.before }]
      : []),
    ...past.map((r) => ({
      key: String(r.at),
      label: stamp(r.at) + " · " + r.tiles.length + "개",
      tiles: r.tiles,
    })),
    ...other.flatMap((key, i) => {
      const d = results[i].data;
      if (!d || (key && !d.revision)) return [];
      return [
        { key: "copy-" + key, label: names[key] + " 배치 복사", tiles: d.tiles },
        ...(!key && query.data?.revision
          ? [{ key: "follow", label: "공통 배치 따라가기", tiles: d.tiles, baseRevision: d.revision }]
          : []),
      ];
    }),
  ];
  const source = choice ? sources.find((s) => s.key === choice) : sources[0];
  const loading = ops.isFetching || results.some((q) => q.isFetching);
  function stage(tiles) {
    g.recover(tiles, {
      title: source.label,
      resolve: source.key === "local",
      follow: source.key === "follow",
      baseRevision: source.baseRevision,
    });
    close();
  }
  return (
    <div className="nx-recovery-form">
      {conflict && (
        <div className="pd-row">
          <small>
            다른 화면에서 먼저 저장했습니다. 양쪽이 같은 항목을 바꾼 경우 최신 상태를 유지합니다. 내 변경을
            쓰려면 직접 선택하세요.
          </small>
          <button
            onClick={() => {
              dismiss();
              select("");
              h.board.bookmarks.update.reset();
            }}
          >
            내 변경 버리기
          </button>
        </div>
      )}
      {!!sources.length && (
        <label>
          {tr("비교할 배치")}
          <select aria-label={tr("비교할 배치")} value={source?.key || ""} onChange={(e) => select(e.target.value)}>
            {!source && <option value="">기록을 다시 선택하세요</option>}
            {sources.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {!loading && !sources.length && (
        <small>아직 복구할 기록이 없습니다. 기기별로 이전 배치를 최대 15개까지 보관합니다.</small>
      )}
      {loading && <small>기기별 기록을 확인하고 있습니다.</small>}
      {(ops.isError || results.some((q) => q.isError)) && (
        <small role="alert">일부 배치를 불러오지 못했습니다. 다시 열어 확인하세요.</small>
      )}
      {source && (
        <Choices
          key={source.key + ":" + query.data?.revision + ":" + source.baseRevision}
          source={source}
          available={available}
          rows={rows}
          stage={stage}
          disabled={g.lost || loading}
        />
      )}
    </div>
  );
}

function Choices({ source, available, rows, stage, disabled }) {
  const visible = source.tiles.filter((t) => available.has(t.i));
  const missing = source.tiles.length - visible.length;
  const changes = differences(rows, visible, source.base);
  const follow = source.key === "follow";
  const [chosen, pick] = useState(() =>
    changes.filter((c) => !c.conflict && !c.remote?.locked && (source.base || c.next)).map((c) => c.id),
  );
  const proposal = previewChanges(rows, changes, chosen);
  const selected = changes.filter((c) => chosen.includes(c.id));
  const protectedRows = changes.filter((c) => c.remote?.locked);
  return (
    <>
      {missing > 0 && <small>삭제되었거나 사용할 수 없는 카드 {missing}개는 제외됩니다.</small>}
      {follow ? (
        <small>
          이 기기의 별도 배치를 해제합니다. 이후 공통 배치의 변경도 적용됩니다. 잠긴 카드를 포함한 기존 배치는
          이력에 남습니다.
        </small>
      ) : changes.length ? (
        <div className="pd-row">
          <button onClick={() => pick(changes.filter((c) => !c.remote?.locked).map((c) => c.id))}>
            전체 변경 선택
          </button>
          <button onClick={() => pick([])}>변경 선택 해제</button>
          <small>
            {tr("선택")} {selected.length}{tr("개")}{protectedRows.length ? " · 잠금은 개별 선택" : ""}
          </small>
        </div>
      ) : (
        <small>현재 배치와 같습니다.</small>
      )}
      {!!changes.length && (
        <div className="nx-recovery-items">
          {changes.map((c) => (
            <label key={c.id}>
              <input
                type="checkbox"
                aria-label={available.get(c.id)?.name + " 복구"}
                disabled={follow}
                checked={follow || chosen.includes(c.id)}
                onChange={(e) =>
                  pick(e.target.checked ? [...chosen, c.id] : chosen.filter((k) => k !== c.id))
                }
              />
              <span>
                <b>{available.get(c.id)?.name}</b>
                <small>
                  {describe(c.remote)} → {describe(c.next)}
                </small>
              </span>
              <em>
                {c.conflict ? "충돌 · " : ""}
                {c.action}
              </em>
            </label>
          ))}
        </div>
      )}
      {!follow && proposal.shifted.length > 0 && (
        <small>자리가 겹치는 {proposal.shifted.length}개 카드는 빈 행으로 이동합니다.</small>
      )}
      <button
        disabled={disabled || (!follow && !selected.length)}
        onClick={() => stage(follow ? visible : proposal.tiles)}
      >
        미리보기에 반영
      </button>
    </>
  );
}
