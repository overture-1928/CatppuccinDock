import {tr} from "../../../shared/lib/locale.js";
import {Waiting} from "../../operations/monitoring/Diagnostics"
import { useState } from "react";
import { stamp } from "../panels/logic";
import { fmt } from "../../bookmarks/tools/History";

export function Jobs({ items }) {
  const [problems, filter] = useState(false);
  const active = items.filter((r) => r.running).length;
  const faults = items.filter((r) => r.failures || r.late);
  const rows = problems ? faults : items;
  return (
    <details className="or-jobs">
      <summary>
        백그라운드 작업 상태 · 실행 중 {active} · 확인 필요 {faults.length}
      </summary>
      <div className="dk-body">
        <small>
          현재 서버 프로세스가 시작된 이후의 기록입니다. 작업마다 완료 30초 후 다시 실행합니다. 실행 2분 또는
          대기 90초가 지나면 지연으로 표시합니다.
        </small>
        <label className="checkbox-label">
          <input type="checkbox" checked={problems} onChange={(e) => filter(e.target.checked)} />
          지연과 최근 실패만 보기
        </label>
        {!!items.length&&<Waiting items={items}/>}
        {!rows.length ? (
          <small>{problems ? "지연되거나 실패한 작업이 없습니다." : "작업 시작 대기 중…"}</small>
        ) : (
          <div className="or-table">
            <table>
              <thead>
                <tr>
                  <th>{tr("작업")}</th>
                  <th>{tr("상태")}</th>
                  <th>소요 시간</th>
                  <th>마지막 종료</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((job, i) => (
                  <tr key={job.name + i}>
                    <td>{job.name}</td>
                    <td>
                      {job.late
                        ? "지연"
                        : job.running
                          ? "실행 중"
                          : job.failures
                            ? "실패"
                            : job.runs
                              ? "완료"
                              : "대기"}
                      {job.failures > 0 && <small>연속 실패 {job.failures}{tr("회")}</small>}
                    </td>
                    <td>{job.runs || job.running ? fmt(job.seconds) + "초" : "—"}</td>
                    <td>{job.last ? stamp(job.last) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </details>
  );
}
