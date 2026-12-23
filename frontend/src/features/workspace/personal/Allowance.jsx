import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useCenter } from "../../dock/center/useHub";
import { Pick } from "../../dock/panels/Shared";
import { api } from "../../../shared/lib/api";
import { stamp } from "../../dock/panels/logic";
import { drift, verifyExample, repair } from "../contract";
const label = (v) =>
  v ? { text: "문자", number: "숫자", boolean: "참/거짓" }[v.type] + " " + v.unit : "없음";
function useDetail(id) {
  return useQuery({
    queryKey: ["usage-limits", id],
    queryFn: () => api("hub/usage/" + id),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
}
function Fields({ data, path, change }) {
  const [sample, type] = useState("");
  const changes = drift(data);
  if (!changes.length)
    return <small>{data.at ? "기준과 다른 필드가 없습니다." : "조회 후 비교할 수 있습니다."}</small>;
  return (
    <div className="fg">
      <strong>응답 변경 후보 · {changes.length}</strong>
      <small>영향받을 수 있는 카드 · {data.cards.map((v) => v.name).join(", ") || "없음"}</small>
      {data.scope && (
        <label>
          이전 응답 예시 · 이 기기에서만 검사
          <textarea
            value={sample}
            maxLength={60000}
            placeholder='{"data":{"cpu":26,"unit":"%"}}'
            onChange={(e) => type(e.target.value)}
          />
        </label>
      )}
      {changes.map((c) => {
        const result = verifyExample(sample, c);
        return (
          <div className="hc-card" key={c.path}>
            <b>{c.path}</b>
            <small>
              {label(c.a)} → {label(c.b)}
            </small>
            {result && <small>{result}</small>}
            <small>
              {c.options.length
                ? c.a
                  ? "같은 자료형·단위의 후보"
                  : "기준 미수집 · 경로를 확인하세요"
                : "호환 후보 없음"}
            </small>
            <div className="hz-line">
              {c.options.map((k) =>
                change && data.scope ? (
                  <button
                    key={k}
                    type="button"
                    disabled={!path.split("|").includes(c.path) || (!!result && result !== "검증 통과")}
                    onClick={() => change(repair(path, c.path, k))}
                  >
                    {k} 사용
                  </button>
                ) : (
                  <small key={k}>{k}</small>
                ),
              )}
            </div>
          </div>
        );
      })}
      {data.scope && (
        <small>
          경로는 연결 편집 화면에서 저장한 뒤 적용됩니다. 자료형·단위가 같아도 의미가 같은지 확인하세요.
        </small>
      )}
    </div>
  );
}
export function ResponseReview({ id, path, change }) {
  const q = useDetail(id);
  if (!q.data) return null;
  return (
    <details className="pu-card">
      <summary>응답 형식과 대체 경로 · {drift(q.data).length}{tr("건")}</summary>
      <Fields data={q.data} path={path} change={change} />
    </details>
  );
}
export function Allowance() {
  const h = useCenter(),
    [id, set] = useState(""),
    source = h.services.find((v) => v.id === id) || h.services[0];
  if (!source) return <small>먼저 서비스 연동에서 서버를 추가하세요.</small>;
  return (
    <div className="fg">
      <Pick label="확인할 서비스" value={source.id} set={set} items={h.services} />
      <Inspect key={source.id} id={source.id} />
    </div>
  );
}
function Inspect({ id }) {
  const q = useDetail(id);
  if (!q.data) return <small>{q.error?.message || "조회 중…"}</small>;
  return <Limits key={q.data.revision + q.data.version} data={q.data} reload={q.refetch} />;
}
function Limits({ data: d, reload }) {
  const [ids, set] = useState(d.priority.filter((k) => d.cards.some((c) => c.enabled && c.id === k))),
    [reserve, change] = useState(d.reserve);
  const save = useMutation({
    mutationFn: async (accept) => {
      await api("hub/usage/" + d.id, {
        method: "PUT",
        body: JSON.stringify({
          revision: d.revision,
          version: d.version,
          priority: ids,
          reserve,
          ...(accept ? { accept: d.at } : {}),
        }),
      });
      await reload();
    },
  });
  return (
    <div className="fg">
      <small>
        최근 60분 · 위젯 조회 {d.counts[0]}{tr("회 · 실패")} {d.counts[1]}회 · HTTP 요청 {d.counts[2]}{tr("회")}
      </small>
      <small>
        캐시 사용과 위젯 조회 이외의 작업은 제외합니다. 연결 설정을 바꾸면 기준을 다시 수집합니다.
      </small>
      <b>
        {d.quota
          ? "잔여 " +
            d.quota.left +
            " / " +
            (d.quota.cap ?? "미제공") +
            " · 다음 확인 " +
            stamp(d.quota.until)
          : "잔여 한도 정보 없음"}
      </b>
      {d.retry && <small>재시도 가능 · {stamp(d.retry)}</small>}
      <button onClick={() => reload()}>호출 현황 갱신</button>
      <label>
        우선 카드에 남길 횟수
        <input
          type="number"
          min="0"
          max="1000000"
          value={reserve}
          onChange={(e) => change(+e.target.value)}
        />
      </label>
      <small>남은 호출량이 제공되고 위 횟수 이하일 때 선택한 카드만 새로 조회합니다.</small>
      {d.cards.map((c) => (
        <label key={c.id}>
          <input
            type="checkbox"
            disabled={!c.enabled}
            checked={ids.includes(c.id)}
            onChange={(e) => set(e.target.checked ? [...ids, c.id] : ids.filter((v) => v !== c.id))}
          />
          {c.name}
        </label>
      ))}
      <button
        disabled={save.isPending || !Number.isInteger(reserve) || reserve < 0 || reserve > 1000000}
        onClick={() => save.mutate(false)}
      >
        호출 우선순위 저장
      </button>
      {save.error && <small role="alert">{save.error.message}</small>}
      <Fields data={d} />
      {Object.keys(d.shape).length > 0 && (
        <button disabled={save.isPending} onClick={() => save.mutate(true)}>
          현재 형식과 우선순위를 기준으로 저장
        </button>
      )}
    </div>
  );
}
