import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter } from "../center/useHub";
import { normalize } from "../../bookmarks/sites/sites";
import { preferred } from "../../workspace/research/query";
import { MoreHorizontal } from "lucide-react";

export function Refine({ source, subtract, freeze, remove, reset, rows, choose }) {
  return (
    <div className="hz-line hz-refine">
      {source && (
        <>
          <span>{tr("고정")} {source.length}{tr("개")}</span>
          <button type="button" aria-pressed={!subtract} onClick={() => remove(false)}>
            교집합
          </button>
          <button type="button" aria-pressed={subtract} onClick={() => remove(true)}>
            {tr("제외")}
          </button>
          <button type="button" onClick={reset}>
            고정 해제
          </button>
        </>
      )}
      <button type="button" disabled={!rows.length} onClick={freeze}>
        {source ? "다시 고정" : "결과 고정"}
      </button>
      <button type="button" disabled={!rows.length} onClick={choose}>
        {rows.length}{tr("개 선택")}
      </button>
    </div>
  );
}
export function ResultActions({ target, query, back, close, navigate }) {
  const h = useCenter(),
    d = h.desk,
    t = d.tray,
    u = d.prefs.utility,
    term = normalize(query);
  const record = !!target.app,
    feature = target.type === "feature";
  const id = target.identity || (record ? target.app + ":" + target.id : target.id);
  const [alias, change] = useState(() => Object.keys(u.calls || {}).find((k) => u.calls[k] === id) || "");
  const [show, set] = useState(false);
  const map = record || target.identity ? "first_results" : "ranking";
  const pinned = preferred(u[map], term) === id;
  function run(fn) {
    close();
    fn();
  }
  const title = target.label || target.name || target.title;
  const server = target.app === "service" ? target.id : null;
  const incidents = server
    ? Object.values(d.prefs.marks)
        .filter((m) => m.server === server && m.kind === "장애")
        .map((m) => ({ ...m, message: m.label }))
        .concat(d.events.filter((e) => e.kind === "alarm" && e.message.includes(title)))
        .sort((a, b) => b.at - a.at)
    : [];
  const duplicate =
    preferred(u.keywords, alias) || (preferred(u.calls, alias) && preferred(u.calls, alias) !== id);
  const keys = Object.fromEntries(Object.entries(u.calls || {}).filter(([, v]) => v !== id));
  return (
    <div
      className="hz-actions dk-body"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          back();
        }
      }}
    >
      <strong>{title}</strong>
      <small>
        {record
          ? [target.app, target.path, target.snippet].filter(Boolean).join(" · ")
          : feature
            ? target.section
            : [target.tabName, target.categoryName, target.because].filter(Boolean).join(" · ")}
      </small>
      <div className="hz-line">
        <button
          type="button"
          autoFocus
          onClick={() => {
            navigate(target);
            back();
          }}
        >
          {tr("열기")}
        </button>
        {!feature && !record && (
          <>
            <button type="button" onClick={() => run(() => t.open({ kind: "site", id }))}>
              {tr("사이트 바로가기")}
            </button>
            <button type="button" onClick={() => run(() => h.inspect(id))}>
              서비스 상세 · 태그
            </button>
            <button type="button" onClick={() => run(() => t.select([id]))}>
              {tr("하단바에서 선택")}
            </button>
          </>
        )}
        {!feature && (
          <button
            type="button"
            onClick={() =>
              run(() => {
                t.add([{ title, url: target.url, body: target.snippet || h.extra.notes?.[id] || "" }]);
                t.open({ kind: "basket" });
              })
            }
          >
            {record ? "발췌를 메모로" : "보관함에 담기"}
          </button>
        )}
        {server && (
          <button type="button" onClick={() => set(!show)}>
            지난 장애 {incidents.length}{tr("건")}
          </button>
        )}
        {(!feature || target.identity) && term && term.length <= 80 && (
          <button
            type="button"
            disabled={d.saving}
            onClick={async () => {
              const next = { ...u[map], [term]: id };
              if (pinned) delete next[term];
              if (await d.configure({ [map]: next })) back();
            }}
          >
            {pinned ? "이 검색어 고정 해제" : "이 검색어에서 우선 표시"}
          </button>
        )}
        <button type="button" onClick={back}>
          결과로
        </button>
      </div>
      {show && (
        <div className="hz-scroll">
          {incidents.length ? (
            incidents.map((e, i) => (
              <small key={i}>
                {new Date(e.at * 1000).toLocaleString()} · {e.message}
              </small>
            ))
          ) : (
            <small>이 서버에 기록된 장애가 없습니다.</small>
          )}
        </div>
      )}
      {(record || target.identity) && (
        <div className="hz-line">
          <input
            aria-label="결과 호출명"
            placeholder={tr("개인 호출명")}
            maxLength={80}
            value={alias}
            onChange={(e) => change(e.target.value)}
          />
          <button
            type="button"
            disabled={duplicate || d.saving || id.length > 80}
            onClick={async () => {
              if (await d.configure({ calls: alias.trim() ? { ...keys, [normalize(alias)]: id } : keys }))
                back();
            }}
          >
            {duplicate ? "이미 사용 중" : "호출명 저장"}
          </button>
        </div>
      )}
      {d.issue && <small role="alert">{d.issue}</small>}
    </div>
  );
}
export function RecordResult({ row, go, label, close, query }) {
  const h = useCenter(),
    [show, set] = useState(false),
    id = row.app + ":" + row.id;
  const u = h.desk.prefs?.utility;
  if (show && u)
    return <ResultActions target={row} query={query} back={() => set(false)} close={close} navigate={go} />;
  return (
    <div className="hz-record">
      <button
        type="button"
        className="portal-search-row"
        onClick={() => go(row)}
        onKeyDown={(e) => {
          if (!e.shiftKey && e.key === "Tab" && u && !h.forge.masked) {
            e.preventDefault();
            set(true);
          }
        }}
      >
        <span>
          <strong>
            {label} · {row.title}
          </strong>
          <small>
            {[
              preferred(u?.first_results, query) === id ? "검색어 고정" : row.called ? "개인 호출명" : "",
              row.path,
              row.snippet,
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </span>
      </button>
      {u && !h.forge.masked && (
        <button
          className="query-clear"
          type="button"
          aria-label={row.title + " 다음 동작"}
          onClick={() => set(true)}
        >
          <MoreHorizontal size={16} />
        </button>
      )}
    </div>
  );
}
export function GridPreview({ table, close, back }) {
  const h = useCenter(),
    t = h.desk.tray;
  const [selected, select] = useState(table.cols.map((_, i) => i)),
    [column, choose] = useState(-1);
  const col = table.cols[column],
    scale = Math.max(1, ...(col?.numbers || []).map((v) => Math.abs(v)));
  const lines = [table.cols.map((c) => c.name), ...table.rows]
    .map((row) => selected.map((i) => row[i] ?? "").join("\t"))
    .join("\n");
  return (
    <div className="hz-actions dk-body">
      <strong>표 미리보기 · {table.rows.length}{tr("행")}</strong>
      <div className="hz-scroll">
        <table>
          <thead>
            <tr>
              {table.cols.map((c, i) => (
                <th key={i}>
                  <label className="hz-line">
                    <input
                      type="checkbox"
                      checked={selected.includes(i)}
                      onChange={(e) =>
                        select(
                          e.target.checked
                            ? [...selected, i].sort((a, b) => a - b)
                            : selected.filter((j) => j !== i),
                        )
                      }
                    />
                    {c.name}
                  </label>
                  <small>빈칸 {c.missing}{tr("개")}</small>
                  {c.numbers && (
                    <button type="button" onClick={() => choose(i === column ? -1 : i)}>
                      {tr("합계")} {c.total.toLocaleString()} · 차트
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.slice(0, 20).map((row, k) => (
              <tr key={k}>
                {table.cols.map((_, i) => (
                  <td key={i}>{row[i] || "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {col && (
        <div className="hz-scroll" aria-label={col.name + " 임시 차트"}>
          {col.numbers.map((v, i) => (
            <div className="hz-line" key={i}>
              <small>{table.rows[i][0]}</small>
              <span>
                <i
                  style={{
                    display: "block",
                    height: 6,
                    width: (Math.abs(v) * 100) / scale + "%",
                    background: v < 0 ? "var(--red)" : "var(--accent)",
                  }}
                />
              </span>
              {v ?? "—"}
            </div>
          ))}
        </div>
      )}
      <small>처음 20행까지 표시합니다. 저장할 때 선택한 열의 전체 행을 포함합니다.</small>
      <div className="hz-line">
        <button
          type="button"
          disabled={!selected.length || lines.length > 49000}
          onClick={() => {
            close();
            t.add([{ title: "가져온 표 · " + table.rows.length + "행", body: lines }]);
            t.open({ kind: "basket" });
          }}
        >
          {lines.length > 49000 ? "선택 열을 줄여 주세요" : "선택 열을 위키·칸반으로"}
        </button>
        <button type="button" onClick={back}>
          {tr("닫기")}
        </button>
      </div>
    </div>
  );
}
