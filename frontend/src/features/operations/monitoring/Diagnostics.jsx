import {DateField} from "../../../shared/ui/DateField";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { version } from "../../../../package.json";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../../dock/center/useHub";
import { QueryState } from "../../dock/center/Bridge";
import { api } from "../../../shared/lib/api";
import { stamp } from "../../dock/panels/logic";
import { forecast, simulate } from "./costs";
import { saveFile } from "../release/Backup";
import { Pick } from "../../dock/panels/Shared";
const local = (t) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
export function DiagnosticFile() {
  const h = useCenter(),
    [start, from] = useState(() => local(Date.now() - 86400000)),
    [end, to] = useState(() => local(Date.now() + 60000)),
    [result, show] = useState(null);
  const preview = () =>
    h.perform(async () => {
      const data = await write("steward/diagnostic", {
        start: Date.parse(start) / 1000,
        end: Date.parse(end) / 1000,
      });
      show({ ...data, frontend: version });
    });
  return (
    <div className="fg">
      <small>
        최근 92일 범위에서 보관 중인 검사와 최근 오류 유형을 집계합니다. 서비스 이름과 주소, 계정명, 원문은
        포함하지 않습니다.
      </small>
      <div className="hc-row">
        <label>
          진단 시작
          <DateField
            type="datetime-local"
            value={start}
            onChange={(e) => {
              from(e.target.value);
              show(null);
            }}
          />
        </label>
        <label>
          진단 종료
          <DateField
            type="datetime-local"
            value={end}
            onChange={(e) => {
              to(e.target.value);
              show(null);
            }}
          />
        </label>
        <button disabled={!start || !end || start >= end} onClick={preview}>
          공유용 미리보기
        </button>
      </div>
      {result && (
        <>
          <small>
            {tr("검사")} {result.checks.reduce((n, v) => n + v.tests, 0)}{tr("회 · 실패")}{" "}
            {result.checks.reduce((n, v) => n + v.failed, 0)}회 · 서버 작업 {result.workers.samples}{tr("회")}
          </small>
          <pre className="bridge-copy" style={{ maxHeight: 320, overflow: "auto" }}>
            {JSON.stringify(result, null, 2)}
          </pre>
          <button onClick={() => saveFile("dock-diagnostics.json", result)}>확인한 보고서 저장</button>
        </>
      )}
    </div>
  );
}
const mb = (v) => (v / 1024 ** 2).toFixed(3) + " MiB";
export function CostsForecast() {
  const h = useCenter(),
    [days, choose] = useState(90),
    [raw, toggle] = useState(false);
  const q = useQuery({ queryKey: ["capacity", h.owner], queryFn: () => api("hub/steward/capacity") });
  if (!q.data) return <QueryState query={q} />;
  const { current, history } = q.data;
  const project = (k, v, d, r) => forecast(v, d, k !== "서비스 응답" || r);
  return (
    <div className="fg">
      <small>
        계정 데이터의 논리 용량과 이번 조회 시간을 측정합니다. 최근 7일의 일평균 유입량을 기준으로 계산합니다.
        서비스 응답을 보관하는 경우 현재 크기로 시간당 한 번씩 저장한다고 가정합니다. 실제 보관 설정은 바뀌지
        않습니다.
      </small>
      <div className="hc-row">
        <label>
          가정한 보관일
          <input
            type="number"
            min={1}
            max={365}
            value={days}
            onChange={(e) => choose(Math.min(365, Math.max(1, +e.target.value)))}
          />
        </label>
        <label>
          <input type="checkbox" checked={raw} onChange={(e) => toggle(e.target.checked)} />
          서비스 응답도 보관
        </label>
      </div>
      {Object.entries(current).map(([k, v]) => {
        const m = project(k, v, days, raw);
        return (
          <div className="hc-card" key={k}>
            <strong>
              {k} · {v.count}{tr("건")}
            </strong>
            <span>
              {mb(v.bytes)} → {mb(m.bytes)}
            </span>
            <small>
              조회 {v.readMs.toFixed(2)} ms →{" "}
              {m.readMs == null ? "자료 부족" : m.readMs.toFixed(2) + " ms 추정"}
            </small>
          </div>
        );
      })}
      <small>
        조회 시간은 용량에 비례하는 단순 추정입니다. 실제 속도는 인덱스와 캐시 등에 따라 달라집니다.
      </small>
      <div className="hc-row">
        <button
          onClick={() =>
            h.perform(async () => {
              await write("steward/capacity", { days, raw });
              await q.refetch();
            })
          }
        >
          예상치 기록
        </button>
        <button onClick={() => q.refetch()}>사용량 다시 측정</button>
      </div>
      {history.map((v) => (
        <details key={v.at}>
          <summary>
            {stamp(v.at)} · {v.days}일 예상과 현재 차이
          </summary>
          {Object.entries(v.current).map(([k, before]) => {
            const diff = current[k].bytes - project(k, before, v.days, v.raw).bytes;
            return (
              <p key={k}>
                {k} {tr("· 당시")} {mb(before.bytes)} {tr("· 현재")} {mb(current[k].bytes)} · 예상 대비 {diff >= 0 ? "+" : ""}
                {mb(diff)}
              </p>
            );
          })}
        </details>
      ))}
    </div>
  );
}
export function Waiting({ items }) {
  const [job, choose] = useState("0"),
    [shift, move] = useState(10),
    [slots, set] = useState(4);
  const sample = items[+job]?.samples || [],
    before = simulate(items, slots, -1, 0),
    after = simulate(items, slots, +job, shift);
  return (
    <div className="dk-body">
      <strong>예약 시각과 대기열</strong>
      <Pick
        label="비교할 작업"
        value={job}
        items={items.map((r, i) => ({ id: String(i), name: r.name }))}
        set={choose}
      />
      <div className="hc-row">
        <label>
          시각 이동(초)
          <input
            type="number"
            min={-30}
            max={30}
            value={shift}
            onChange={(e) => move(Math.min(30, Math.max(-30, +e.target.value)))}
          />
        </label>
        <label>
          동시 실행 수
          <input
            type="number"
            min={1}
            max={32}
            value={slots}
            onChange={(e) => set(Math.min(32, Math.max(1, Math.floor(+e.target.value))))}
          />
        </label>
      </div>
      <small>
        작업별 최근 30회에 같은 실행 시간을 적용한 모의 대기열입니다. 실제 실행 시각과 병렬도는 유지됩니다.
      </small>
      <span>
        {before.count}회 중 대기 {before.delayed} → {after.delayed}건 · 평균 {before.avg.toFixed(3)} →{" "}
        {after.avg.toFixed(3)}초 · 최대 {before.max.toFixed(3)} → {after.max.toFixed(3)}{tr("초")}
      </span>
      <div style={{ maxHeight: 180, overflow: "auto" }}>
        {[...sample].reverse().map((v) => (
          <div key={v.start}>
            <small>
              {stamp(v.due)} 예정 · {new Date(v.start * 1000).toLocaleTimeString(displayLocale())} 시작 · 대기{" "}
              {(v.wait * 1000).toFixed(1)} ms · 실행 {v.seconds}{tr("초")} {v.error && "실패"}
            </small>
          </div>
        ))}
      </div>
    </div>
  );
}
