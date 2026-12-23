import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { stamp } from "../../dock/panels/logic";
import { Pick } from "../../dock/panels/Shared";
import { newKey } from "../../studio/core";
import { metrics, runtime, useRuntime } from "../../dock/navigation/runtime";

const phases = { home: "처음 열기", tab: "탭 전환", search: "검색 첫 결과", widget: "위젯 준비" };
export function Speed() {
  const h = useCenter(),
    s = runtime(h.owner),
    d = useRuntime(h.owner);
  const [id, pick] = useState(""),
    [name, set] = useState(d.deviceName || ""),
    [device] = useState(() => d.device || newKey());
  const q = useQuery({ queryKey: ["bench", h.owner], queryFn: () => api("hub/steward/bench") });
  const local = [...new Set(d.events.map((v) => v.build))]
    .filter((k) => k !== d.build)
    .map((build) => ({ id: build, name: "기기 이전 빌드", build, ...metrics(d.events, build) }));
  const options = [...local, ...(q.data || [])];
  const ref = options.find((v) => v.id === id) || options[0];
  const data = metrics(d.events, d.build);
  return (
    <div className="fg">
      <small>
        이 기기의 최근 200개 시간 표본 · 빌드 {d.build}. 위젯은 카드가 처음 그려지거나 조회 결과가 도착할 때
        측정합니다. 요약 저장 시 기기 별칭과 통계만 계정에 전송합니다.
      </small>
      {!!options.length && (
        <Pick
          label="기준 기록"
          items={options.map((v) => ({
            id: v.id,
            name: v.name + " · " + v.build + (v.at ? " · " + stamp(v.at) : ""),
          }))}
          value={ref.id}
          set={pick}
        />
      )}
      {Object.entries(phases).map(([k, label]) => {
        const m = data[k],
          b = ref?.[k],
          diff = m && b ? m.median - b.median : null;
        return (
          <div className="hc-row" key={k}>
            <strong>{label}</strong>
            {m ? (
              <>
                <span>
                  중앙 {m.median} ms · 상위 95% 지점 {m.p95} ms · {m.count}{tr("회")}
                </span>
                {diff != null && (
                  <small style={{ color: diff > 0 ? "var(--peach)" : "var(--green)" }}>
                    {diff > 0 ? "느려짐 +" : "차이 "}
                    {diff.toFixed(1)} ms
                  </small>
                )}
              </>
            ) : (
              <small>측정 대기</small>
            )}
          </div>
        );
      })}
      <div className="hc-row">
        <input
          placeholder="이 기기의 별칭"
          maxLength={48}
          value={name}
          onChange={(e) => set(e.target.value)}
        />
        <button
          disabled={!name.trim() || !Object.keys(data).length}
          onClick={() =>
            h.perform(async () => {
              await write("steward/bench", { device, name, build: d.build, ...data });
              s.update({ device, deviceName: name });
              await q.refetch();
            })
          }
        >
          기기 요약 저장
        </button>
        <button onClick={() => s.update({ events: [] })}>이 기기 표본 지우기</button>
        <button
          onClick={async () =>
            await askUser("계정의 모든 기기 요약을 삭제할까요?") &&
            h.perform(async () => {
              await write("steward/bench", null, "DELETE");
              await q.refetch();
            })
          }
        >
          계정 요약 지우기
        </button>
      </div>
    </div>
  );
}
export function Isolation() {
  const h = useCenter(),
    s = runtime(h.owner),
    d = useRuntime(h.owner);
  const items = h.board.dashboard.data?.widgets || [];
  return (
    <div className="fg">
      <label>
        <input type="checkbox" checked={d.guard} onChange={(e) => s.update({ guard: e.target.checked })} />{" "}
        연속 3회 조회 실패 또는 30초 대기 시 이 기기에서 해당 카드만 중지
      </label>
      {items.map((v) => {
        const reason = d.stops[v.id];
        return (
          <div className="hc-row" key={v.id}>
            <b>{v.title || v.widget_type}</b>
            {reason ? (
              <>
                <small>
                  {reason.reason} · {stamp(reason.at / 1000)}
                </small>
                <button onClick={() => s.stop(v.id, null)}>다시 켜기</button>
              </>
            ) : (
              <button onClick={() => s.stop(v.id, "직접 중지")}>이 카드 중지</button>
            )}
          </div>
        );
      })}
      <a href={appUrl("?safe=1")}>마지막 정상 탭으로 복구 모드 시작</a>
    </div>
  );
}
