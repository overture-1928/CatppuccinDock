import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { api } from "../../../shared/lib/api";
export function ImportReview({ preview, done }) {
  const [data, set] = useState(null),
    [choices, resolve] = useState({}),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [limit, more] = useState(30);
  async function compare(apply = false) {
    wait(true);
    warn("");
    try {
      const result = await api("browser-bookmarks/compare", {
        method: "POST",
        body: JSON.stringify({ preview_id: preview.preview_id, revision: data?.revision, apply, choices }),
      });
      if (apply) done(result);
      else set(result);
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  const conflicts =
    data?.changes?.flatMap((r) =>
      Object.entries(r.delta || {})
        .filter(([, d]) => d.conflict)
        .map(([k]) => r.index + "." + k),
    ) || [];
  const list =
    data?.changes
      ?.slice()
      .sort(
        (a, b) =>
          Number(Object.values(b.delta || {}).some((v) => v.conflict)) -
          Number(Object.values(a.delta || {}).some((v) => v.conflict)),
      ) || [];
  return (
    <div className="hz-box">
      {!data ? (
        <>
          <button type="button" className="secondary-button" disabled={busy} onClick={() => compare()}>
            지난 가져오기와 양방향 비교
          </button>
          <small>
            HTML을 가져오면 다음 비교 기준이 저장됩니다. 같은 주소가 여러 개면 자동으로 고치지 않습니다.
          </small>
        </>
      ) : !data.available ? (
        <small>이 계정에 비교 기준이 없습니다. 아래에서 파일을 먼저 가져오세요.</small>
      ) : (
        <>
          <b>
            {new Date(data.at * 1000).toLocaleDateString()} 이후 변경 {list.length}건 · 충돌{" "}
            {conflicts.length}{tr("건")}
          </b>
          <small>
            파일에 새로 생긴 링크와 파일에서만 바뀐 이름·폴더를 반영합니다. 독에서만 변경한 값은 유지합니다.
            파일에 없는 링크도 삭제하지 않습니다. 적용 후 브라우저용 HTML을 내려받아 독의 변경 사항을 옮길 수
            있습니다.
          </small>
          <div style={{ maxHeight: 320, overflow: "auto" }}>
            {list.slice(0, limit).map((r) => (
              <div className="hz-box" key={r.index}>
                <b>{r.title}</b>
                {r.add && <small>파일에 추가 · {r.path}</small>}
                {r.skip && <small>{r.skip}</small>}
                {Object.entries(r.delta || {}).map(([field, d]) => {
                  const key = r.index + "." + field,
                    label = field === "name" ? "이름" : "폴더";
                  return d.conflict ? (
                    <label key={key}>
                      {tr("충돌 ·")} {label}
                      <select
                        value={choices[key] ?? ""}
                        onChange={(e) => resolve({ ...choices, [key]: e.target.value === "true" })}
                      >
                        <option value="" disabled>
                          유지할 값 선택
                        </option>
                        <option value="false">독 · {d.mine}</option>
                        <option value="true">파일 · {d.file}</option>
                      </select>
                    </label>
                  ) : (
                    <small key={key}>
                      {label} · 독 {d.mine} / 파일 {d.file} · {d.remote ? "파일 반영" : "독 유지"}
                    </small>
                  );
                })}
              </div>
            ))}
            {limit < list.length && (
              <button type="button" className="secondary-button" onClick={() => more(limit + 50)}>
                변경 더 보기
              </button>
            )}
          </div>
          <button
            className="primary-button"
            type="button"
            disabled={busy || conflicts.some((k) => !Object.hasOwn(choices, k))}
            onClick={() => compare(true)}
          >
            비교한 변경만 반영
          </button>
        </>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
