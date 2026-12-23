import { useState } from "react";
import { useHabitat } from "./Habitat";
import { finished, display } from "../monitoring/sensors";
import { Household } from "../../workspace/teams/SharedHome";
import { Pick } from "../../dock/panels/Shared";
import { stamp } from "../../dock/panels/logic";
function List({ data, act, busy, owner }) {
  const [id, set] = useState("");
  const target = id || data.me,
    { home, rows, loading } = useHabitat();
  if (!home) return loading;
  const jobs = data.appliances || [];
  const items = home.sensors.filter((s) => ["washer", "dryer"].includes(s.type));
  return (
    <div className="fg">
      <small>
        종료 상태가 수신되거나 12 W 이상 작동 후 4 W 이하로 2분 이상 유지되면 확인할 수 있습니다. 직접 알림을
        보내면 가전 이름과 종료 시각만 가족에게 공유합니다.
      </small>
      <Pick
        items={Object.entries(data.members).map(([id, v]) => ({ id, name: v.name }))}
        label="수거 담당자"
        value={target}
        set={set}
      />
      {items.map((s) => {
        const list = rows[s.id],
          done = finished(list, s.every),
          code = s.id + "_" + done?.at;
        return (
          <div key={s.id} className="hz-box">
            <b>
              {s.name} · {display(s, list.at(-1))}
            </b>
            {done ? (
              <button
                disabled={busy || jobs.some((j) => j.id === code && j.by === data.me)}
                onClick={() => act({ action: "appliance", id: code, target, title: s.name, start: done.at })}
              >
                {stamp(done.at)} 종료 후보 · 가족 알림
              </button>
            ) : (
              <small>종료 신호 대기</small>
            )}
          </div>
        );
      })}
      {!items.length && <small>집 평면도에서 세탁기나 건조기를 등록하세요.</small>}
      {jobs.map((j) => (
        <div key={j.id + j.by} className="hz-line">
          {j.title} · {stamp(j.at)} · {data.members[j.target]?.name || "이전 참여자"}
          {j.done ? (
            <small>수거 완료</small>
          ) : (
            (owner || j.target === data.me || j.by === data.me) && (
              <button disabled={busy} onClick={() => act({ action: "collected", id: j.id, target: j.by })}>
                수거 확인
              </button>
            )
          )}
        </div>
      ))}
    </div>
  );
}
export function Appliances() {
  return <Household tab="appliances" panel={List} />;
}
