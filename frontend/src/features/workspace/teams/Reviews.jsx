import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { remote } from "../../dock/center/Bridge";
import { Journal, Link, now } from "../research/Journal";
import { fileDelta } from "../../operations/release/engineering";
import { stamp } from "../../dock/panels/logic";

function Queue({ h, data, save }) {
  const repos = h.services.filter((s) => ["github", "gitlab", "gitea"].includes(s.provider));
  const [active, enable] = useState(false),
    [filter, pick] = useState(""),
    [mode, all] = useState(false);
  const lists = useQueries({
    queries: repos.map((s) => ({
      queryKey: ["reviews", h.owner, s.id],
      queryFn: () => remote(s.id, "reviews"),
      enabled: active,
      retry: false,
      staleTime: 60000,
    })),
  });
  const rows = lists
    .flatMap((q, i) =>
      (q.data?.rows || []).map((v) => ({
        ...v,
        server: repos[i].id,
        project: q.data.project,
        key: repos[i].id + "." + v.number,
      })),
    )
    .filter((r) => (!filter || r.server === filter) && (mode || r.assigned));
  const [extra, expand] = useState({});
  const details = useQueries({
    queries: rows.map((v, i) => ({
      queryKey: ["pull-files", h.owner, v.key, v.sha, v.at],
      queryFn: () => remote(v.server, "reviews", { item: v.number }),
      enabled: active && (i < 5 || !!extra[v.key]),
      retry: false,
      staleTime: 60000,
    })),
  });
  const ranked = rows
    .map((r, i) => {
      const q = details[i];
      const read = data.read[r.key];
      const delta = q.data ? fileDelta(read, q.data.files) : [];
      return { ...r, q, delta, read };
    })
    .sort(
      (a, b) =>
        Number(!!b.q.data?.unresolved) - Number(!!a.q.data?.unresolved) || b.delta.length - a.delta.length,
    );
  return (
    <div className="hz-box">
      <small>
        연결 계정의 직접 요청과 GitHub·Forgejo의 소속 팀 요청을 저장소마다 열린 항목 50건 내에서 조회합니다. 처음 5건의 변경 파일과 검토
        상태를 먼저 비교합니다.
      </small>
      {!repos.length ? (
        <small>GitHub, GitLab 또는 Gitea / Forgejo를 연결하세요.</small>
      ) : (
        <>
          <select aria-label="리뷰 저장소" value={filter} onChange={(e) => pick(e.target.value)}>
            <option value="">모든 저장소</option>
            {repos.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <label>
            <input type="checkbox" checked={mode} onChange={(e) => all(e.target.checked)} />
            Forgejo의 요청 대상 미확인 항목도 표시
          </label>
          <button
            onClick={() => {
              if (active) {
                lists.forEach((q) => q.refetch());
                details.forEach((q) => {
                  if (q.data) q.refetch();
                });
              }
              enable(true);
            }}
          >
            {tr("리뷰 요청 조회")}
          </button>
          {lists.map((q, i) =>
            q.isError ? (
              <small key={repos[i].id}>{repos[i].name} · 저장소와 권한 확인 필요</small>
            ) : q.data ? (
              <small key={repos[i].id}>
                {q.data.project} · {q.data.account} · {q.data.limited ? "처음 50건" : "조회 완료"}{q.data.teams_partial?" · 일부 팀 미확인 (첫 50개 팀 또는 권한 제한)":""}
              </small>
            ) : null,
          )}
          {active && !ranked.length && (
            <small>{lists.some((q) => q.isFetching) ? "조회 중…" : "표시할 요청이 없습니다."}</small>
          )}
          {ranked.map((v) => (
            <div className="hz-box" key={v.key}>
              <b>
                <Link url={v.url}>
                  {v.project} #{v.number} · {v.title}
                </Link>
              </b>
              <small>
                {v.teams?.length?"팀 요청 · "+v.teams.join(", "):v.assigned ? "리뷰 요청" : "담당 미확인"} ·{" "}
                {v.read ? stamp(v.read.at) + " 이후" : "처음 확인"} · {v.sha.slice(0, 10)}
              </small>
              {v.q.data ? (
                <>
                  <small>
                    {v.q.data.requests ? "수정 요청" : "미해결 대화"} {v.q.data.unresolved ?? "미확인"} · 변경
                    파일 {v.delta.length}{tr("개")} {v.q.data.limited ? "· 일부 결과" : ""}
                  </small>
                  {v.delta.map((k) => (
                    <small key={k}>
                      {Object.hasOwn(v.q.data.files, k) ? "" : "제외 · "}
                      {k}
                    </small>
                  ))}
                  <button
                    disabled={h.busy}
                    onClick={() =>
                      save({
                        read: Object.fromEntries([
                          [v.key, { sha: v.sha, at: now(), files: v.q.data.files }],
                          ...Object.entries(data.read)
                            .filter(([k]) => k !== v.key)
                            .sort((a, b) => b[1].at - a[1].at)
                            .slice(0, 149),
                        ]),
                      })
                    }
                  >
                    검토 기준 저장
                  </button>
                </>
              ) : v.q.isFetching ? (
                <small>변경 확인 중…</small>
              ) : (
                <button
                  onClick={() => {
                    expand({ ...extra, [v.key]: true });
                    v.q.refetch();
                  }}
                >
                  {v.q.isError ? "변경 파일 다시 확인" : "변경 파일 확인"}
                </button>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
export function CodeReview() {
  return <Journal view={Queue} />;
}
