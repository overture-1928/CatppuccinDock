import {DateField} from "../../../shared/ui/DateField";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { useCenter, write } from "../../dock/center/useHub";
import { pin } from "../../studio/core";
import { differences } from "./lenses";
import { stamp } from "../../dock/panels/logic";
const kinds = { money: "원", ms: "ms", metric: "지표", bytes: "바이트" };
const statuses = { ok: "정상", failed: "실패" };
const invalid = (p) =>
  (p.low != null && p.high != null && p.low > p.high) || (p.after && p.before && p.after > p.before);
const describe = (r) =>
  [
    r.day,
    r.detail,
    r.value != null ? r.value.toLocaleString(displayLocale()) + " " + kinds[r.kind] : "",
    statuses[r.state],
  ]
    .filter(Boolean)
    .join(" · ");

export function LensFields({ value: p, set }) {
  const prop = (k, numeric = false) => ({
    value: p[k] ?? "",
    onChange: (e) =>
      set({
        ...p,
        [k]: numeric
          ? e.target.value === ""
            ? null
            : Number(e.target.value)
          : e.target.value || (["before", "after"].includes(k) ? null : ""),
      }),
  });
  return (
    <div className="hz-line hz-lens">
      <input aria-label="조건 검색 대상" placeholder="검색 대상" maxLength={120} {...prop("phrase")} />
      <select aria-label="조건 검색 상태" {...prop("state")}>
        <option value="">모든 상태</option>
        {Object.entries(statuses).map(([k, name]) => (
          <option key={k} value={k}>
            {name}
          </option>
        ))}
      </select>
      <DateField aria-label="검색 시작일" type="date" {...prop("after")} />
      <DateField aria-label="검색 종료일" type="date" {...prop("before")} />
      <select aria-label="값의 단위" {...prop("kind")}>
        <option value="">모든 단위</option>
        {Object.entries(kinds).map(([k, name]) => (
          <option key={k} value={k}>
            {name}
          </option>
        ))}
      </select>
      <input type="number" step="any" placeholder="최솟값" aria-label="조건 최솟값" {...prop("low", true)} />
      <input type="number" step="any" placeholder="최댓값" aria-label="조건 최댓값" {...prop("high", true)} />
      {invalid(p) && <small role="alert">기간과 수치의 시작·끝 순서를 확인하세요.</small>}
    </div>
  );
}
function open(h, r) {
  if (r.app) {
    h.setPanel("");
    h.openTool(r.app);
    return;
  }
  const section = r.id.startsWith("file:")
    ? "파일 · 사진 앨범 · 전자책 · OCR"
    : r.id.startsWith("backup:")
      ? "자동 백업과 보관"
      : "";
  if (section) h.forge.setJump({ panel: r.panel, section });
  h.setPanel(r.panel);
}
function useResults(h, lens) {
  const hash = JSON.stringify(lens);
  const [ready, wait] = useState("");
  useEffect(() => {
    if (!hash) return;
    const timer = setTimeout(() => wait(hash), 220);
    return () => clearTimeout(timer);
  }, [hash]);
  return useQuery({
    queryKey: ["lens", h.owner, lens],
    queryFn: ({ signal }) => api("hub/lenses", { method: "POST", signal, body: hash }),
    enabled: !!lens && ready === hash && !invalid(lens) && !!h.ready && !h.forge.masked && !h.shield,
    staleTime: 15000,
    refetchInterval: 60000,
  });
}
export function Natural({ initial, close, query, onDismiss }) {
  const h = useCenter();
  const [lens, set] = useState(initial);
  const [limit, more] = useState(5);
  const q = useResults(h, lens);
  return (
    <div
      className="hz-box hz-natural"
      onKeyDown={(e) => {
        if (e.key !== "Escape") e.stopPropagation();
      }}
    >
      <div className="hz-line">
        <b>조건 검색</b>
        <small>
          {q.data ? q.data.total + "건" : q.isError ? "조회 실패" : invalid(lens) ? "" : "확인 중…"}
        </small>
        <button
          type="button"
          disabled={!!invalid(lens)}
          onClick={() => {
            close();
            pin(h, "", "all", query.replace(/^!조건/, "").trim() || "조건 검색", lens);
          }}
        >
          조건을 위젯으로 저장
        </button>
        <button type="button" onClick={onDismiss}>
          일반 검색
        </button>
      </div>
      <LensFields value={lens} set={set} />
      {q.data?.items.slice(0, limit).map((r) => (
        <button
          type="button"
          key={r.id}
          onClick={() => {
            close();
            open(h, r);
          }}
        >
          <b>{r.title}</b>
          <small>{describe(r)}</small>
        </button>
      ))}
      {q.data?.items.length > limit && (
        <button type="button" onClick={() => more(limit + 20)}>
          조건 검색 더 보기
        </button>
      )}
      {q.data?.total > 1000 && <small>최대 1,000건만 표시합니다. 조건을 더 좁혀주세요.</small>}
    </div>
  );
}

export function LensView({ lens, id, small }) {
  const h = useCenter(),
    q = useResults(h, lens);
  if (h.shield || h.forge.masked) return <small>조건 검색 숨김</small>;
  const rows = (q.data?.items || []).map((r) => ({
    title: r.title,
    ref: r.id,
    detail: describe(r),
    open: () => open(h, r),
  }));
  return (
    <div className="fg-view">
      {q.isError ? (
        <small>검색 실패 · 잠시 뒤 다시 시도하세요.</small>
      ) : q.data ? (
        <>
          <small>조건 검색 · {q.data.total}{tr("건")}</small>
          <Watch id={id} items={rows} small={small} ready={!q.isFetching && q.data.total <= 1000} />
          {rows.slice(0, small ? 2 : 25).map((r) => (
            <div key={r.ref}>
              <button type="button" onClick={r.open}>
                <b>{r.title}</b>
                <small>{r.detail}</small>
              </button>
            </div>
          ))}
        </>
      ) : (
        <small>{tr("검색 중…")}</small>
      )}
    </div>
  );
}

export function Watch({ id, items, small, ready }) {
  const h = useCenter();
  if (!id || !ready || h.forge.masked || h.shield) return null;
  if (items.length > 1000) return <small>구독하려면 결과를 1,000개 이하로 좁혀주세요.</small>;
  return <Baseline key={id} items={items} id={id} small={small} />;
}
function Baseline({ id, items, small }) {
  const h = useCenter(),
    cache = useQueryClient(),
    path = "lenses/" + id;
  const revision = h.board.dashboard.data?.revision;
  const key = ["baseline", h.owner, id, revision];
  const q = useQuery({ queryKey: key, queryFn: () => api("hub/" + path), refetchInterval: 60000 });
  const [expand, show] = useState(false);
  if (!q.data) return q.isError ? <small>구독 기준을 확인하지 못했습니다.</small> : null;
  const { rows, at, signature, revision: rev } = q.data;
  const { added, removed } = differences(items, rows);
  function save(stop = false) {
    h.perform(async () => {
      try {
        const next = await write(path, {
          signature,
          revision: rev,
          rows: stop ? null : Object.fromEntries(items.map((r) => [r.ref, r.title.slice(0, 110)])),
        });
        cache.setQueryData(key, next);
        show(false);
      } catch (e) {
        q.refetch();
        throw e;
      }
    });
  }
  return (
    <div className="hz-watch">
      {at ? (
        <>
          <button
            type="button"
            aria-expanded={expand}
            title={stamp(at) + " 이후 변경"}
            onClick={() => show(!expand)}
          >
            새 결과 {added.length} · 제외 {removed.length}
          </button>
          {expand && (
            <div className="hz-box">
              <small>{stamp(at)} 이후</small>
              {added.map((v) => (
                <button type="button" key={v.ref} onClick={v.open}>
                  + {v.title}
                </button>
              ))}
              {removed.map((v) => (
                <small key={v.ref}>− {v.title}</small>
              ))}
              <button type="button" disabled={h.busy} onClick={() => save()}>
                여기까지 읽음
              </button>
              <button type="button" disabled={h.busy} onClick={() => save(true)}>
                구독 해제
              </button>
            </div>
          )}
        </>
      ) : (
        <button
          disabled={h.busy}
          title="현재 결과의 식별자와 제목을 확인 기준으로 저장합니다."
          type="button"
          onClick={() => save()}
        >
          {small ? "새 결과 구독" : "새 결과만 구독"}
        </button>
      )}
    </div>
  );
}
