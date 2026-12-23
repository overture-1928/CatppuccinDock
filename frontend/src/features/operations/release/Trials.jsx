import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { stamp } from "../../dock/panels/logic";
import { Multi } from "../../dock/appearance/Customize";
import { QueryState } from "../../dock/center/Bridge";
const names = { rediscover: "잊은 북마크 한 장", check: "현재 탭 연결 점검표" };
function Pilot({ id }) {
  const h = useCenter(),
    [feedback, type] = useState(""),
    [list, show] = useState([]),
    [ran, set] = useState(false);
  const report = (result, message = "") => write("steward/signal", { key: id, result, message });
  async function run() {
    await h.perform(async () => {
      const active = h.raw.tabs.find((t) => t.id === h.activeTab);
      let rows;
      try {
        const links = active.categories.flatMap((c) => c.links);
        if (id === "check") {
          rows = links
            .map((v) => ({
              ...v,
              info:
                { up: "정상", down: "응답 없음", auth: "인증 필요" }[h.statuses?.[v.id]?.state] || "미확인",
            }))
            .filter((v) => v.info !== "정상");
        } else {
          const recent = new Set(h.raw.recentBookmarks || []);
          const idle = links.filter((b) => !recent.has(b.id));
          const source = idle.length ? idle : links;
          rows = source.length ? [source[Math.floor(Math.random() * source.length)]] : [];
        }
      } catch (error) {
        await report("error");
        throw error;
      }
      await report("success");
      show(rows);
      set(true);
    });
  }
  return (
    <div className="hc-card">
      <button onClick={run}>{names[id]} {tr("실행")}</button>
      {ran && !list.length && <small>현재 탭에 해당하는 항목이 없습니다.</small>}
      {list.map((v) => (
        <a key={v.id} href={v.url} target="_blank" rel="noreferrer">
          {v.info} {v.name}
        </a>
      ))}
      <input
        maxLength={300}
        value={feedback}
        onChange={(e) => type(e.target.value)}
        placeholder="관리자에게 보낼 의견"
      />
      <button
        disabled={!feedback.trim()}
        onClick={async () => {
          if (await h.perform(() => report("feedback", feedback), "의견을 저장했습니다.")) type("");
        }}
      >
        의견 남기기
      </button>
    </div>
  );
}
function Policy({ id, policy, items, refresh }) {
  const h = useCenter(),
    [all, everyone] = useState(!!policy.all),
    [targets, choose] = useState((policy.targets || []).filter((k) => items.some((v) => v.id === k)));
  const count = (policy.success || 0) + (policy.error || 0);
  function save(undo) {
    h.perform(async () => {
      try {
        await write("steward/trials", { key: id, revision: policy.revision || "", all, targets, undo });
      } finally {
        await Promise.all([refresh(), h.refreshFeed()]);
      }
    }, "시험 대상이 변경되었습니다.");
  }
  return (
    <details className="hz-box">
      <summary>
        {names[id]} · {policy.all ? "전체" : (policy.targets || []).length + "곳"}
      </summary>
      <small>
        누적 실행 {count}건 · 오류 {policy.error || 0}{tr("건")}{" "}
        {count ? "(" + Math.round((100 * (policy.error || 0)) / count) + "%)" : ""}
      </small>
      <label>
        <input type="checkbox" checked={all} onChange={(e) => everyone(e.target.checked)} />
        모든 계정에 공개
      </label>
      {!all && <Multi items={items} value={targets} set={choose} limit={128} />}
      <div className="hz-line">
        <button onClick={() => save(false)}>시험 범위 적용</button>
        <button disabled={!policy.previous} onClick={() => save(true)}>
          이전 공개 범위로 복원
        </button>
      </div>
      {(policy.feedback || []).map((f) => (
        <small key={f.at}>
          {stamp(f.at)} · {f.message}
        </small>
      ))}
    </details>
  );
}
export function Trials() {
  const h = useCenter(),
    admin = !!h.trials?.admin;
  const q = useQuery({
    queryKey: ["pilot-admin", h.owner],
    queryFn: () => api("hub/steward/trials"),
    enabled: admin,
    gcTime: 0,
  });
  return (
    <div className="fg">
      <small>
        기기 번호 {h.trials?.device} · 기기 지정은 로그아웃까지 유효합니다. 실행 성공·오류 건수와 직접 남긴
        의견을 관리자에게 공유합니다.
      </small>
      {h.trials?.features?.length ? (
        h.trials.features.map((k) => <Pilot key={k} id={k} />)
      ) : (
        <small>참여 중인 기능이 없습니다.</small>
      )}
      {admin &&
        (q.data ? (
          <>
            <strong>공개 대상 관리</strong>
            <small>
              모든 대상을 해제하고 적용하면 기능을 끕니다. 다른 화면에서는 다음 갱신 때 반영됩니다.
            </small>
            {Object.keys(names).map((id) => (
              <Policy
                key={id + q.data.policies[id]?.revision}
                id={id}
                policy={q.data.policies[id] || {}}
                items={q.data.options}
                refresh={q.refetch}
              />
            ))}
            <button onClick={() => q.refetch()}>의견과 통계 갱신</button>
          </>
        ) : (
          <QueryState query={q} />
        ))}
    </div>
  );
}
