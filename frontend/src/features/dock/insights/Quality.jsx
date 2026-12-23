import {accountFetch} from "../../../shared/lib/accountRequests.js";
import {ask as askUser} from "../../../shared/core/confirm";
import {SuggestInput} from "../../../shared/ui/SuggestInput";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "../center/useHub";
import { useOps } from "../center/Desk";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { stats, connectionBaseline, sensorLoss } from "./analysis";
import { stored, remember } from "../../../shared/core/storage";
import { historyId } from "../panels/metrics";
import { linkedItem, recorded, historical } from "../../bookmarks/tools/History";
import { fmt, Trend } from "../../bookmarks/tools/History";
import { stamp } from "../panels/logic";
import { Pick } from "../panels/Shared";

const path = "hub/orbit/quality";
async function sample(type) {
  const start = performance.now();
  const opt =
    type === "upload"
      ? {
          method: "POST",
          body: new Uint8Array(1048576),
          headers: { "X-CatppuccinDock": "1", "Content-Type": "application/octet-stream" },
        }
      : {};
  const url = type === "upload" ? "upload" : type === "download" ? "sample?download=true" : "sample";
  const response = await accountFetch(appUrl("api/" + path + "/" + url), {
    ...opt,
    cache: "no-store",
    signal: AbortSignal.timeout(type === "ping" ? 2500 : 30000),
  });
  if (!response.ok) throw Error("측정 실패");
  const count = type === "upload" ? (await response.json()).size : (await response.arrayBuffer()).byteLength;
  const elapsed = Math.max(0.01, performance.now() - start);
  if (count !== (type === "ping" ? 1 : 1048576)) throw Error("측정 응답 확인");
  return type === "ping" ? elapsed : (count * 8) / elapsed / 1000;
}
function useQuality(h) {
  return useQuery({ queryKey: ["quality", h.owner], queryFn: () => api(path), refetchInterval: 120000 });
}
function profile(key) {
  try {
    return JSON.parse(stored(key)) || {};
  } catch {
    return {};
  }
}
export function QualityTile() {
  const h = useCenter(),
    q = useQuality(h),
    first = q.data?.[0];
  if (!first)
    return (
      <small>
        {q.isError
          ? "연결 기록을 불러올 수 없습니다."
          : q.isLoading
            ? "측정 기록 확인 중…"
            : "연결 품질 측정하기"}
      </small>
    );
  const baseline = connectionBaseline(q.data);
  return (
    <>
      <strong>
        {first.label || "최근 측정"} · {fmt(first.latency)} ms
      </strong>
      <span>
        ↓ {fmt(first.down)} · ↑ {fmt(first.up)} Mbps
      </span>
      <small>
        {[...baseline.flags, first.failed ? "HTTP 실패 " + first.failed + "회" : ""]
          .filter(Boolean)
          .join(" · ") || stamp(first.at)}
      </small>
    </>
  );
}
function sensors(h, ops) {
  const list = [];
  function add(id, name, at, metrics) {
    for (const [key, value] of Object.entries(metrics || {})) {
      if (Number.isFinite(value) && value >= 0 && value <= 100)
        list.push({ id: id + ":" + key, name: (name + " · " + key).slice(0, 160), at, value });
    }
  }
  for (const s of h.services) {
    const data = ops?.services?.[s.id];
    if (!data?.error) add(s.id, s.name, data?.at, data?.metrics);
  }
  for (const w of h.widgets.filter(historical)) {
    const item = linkedItem(h, w),
      row = recorded(h, item).at(-1);
    if (row) add("widget:" + historyId(item), w.name + " · 위젯", row[0], row[1]);
  }
  return list;
}
export function Quality() {
  const h = useCenter(),
    ops = useOps();
  const q = useQuality(h),
    prefKey = "dock:quality-profile:" + h.owner;
  const [initial] = useState(() => profile(prefKey));
  const [label, name] = useState(initial.label || ""),
    [scope, filter] = useState(""),
    [saved, note] = useState(""),
    [busy, set] = useState(""),
    [field, select] = useState("latency"),
    [loss, pick] = useState(initial.loss || ""),
    [unit, fraction] = useState(initial.unit || "percent"),
    [issue, warn] = useState("");
  const list = sensors(h, ops.data);
  const choices = [
    { id: "latency", name: "평균 응답 ms" },
    { id: "jitter", name: "지터 ms" },
    { id: "down", name: "다운로드 Mbps" },
    { id: "up", name: "업로드 Mbps" },
    { id: "failed", name: "HTTP 실패 횟수" },
    { id: "loss", name: "패킷 손실 %" },
  ];
  const all = q.data || [],
    labels = [...new Set(all.map((v) => v.label))].map((s) => ({ id: "@" + s, name: s || "위치 미지정" }));
  const rows = scope ? all.filter((v) => v.label === scope.slice(1)) : all;
  const baseline = connectionBaseline(rows);
  const sensor = list.find((v) => v.id === loss),
    measured = sensorLoss(sensor, unit);
  if (loss && !sensor) list.unshift({ id: loss, name: "저장한 센서의 최근 기록 없음" });
  if (h.forge.masked) return <small>접속 위치와 측정 기록 가림</small>;
  async function run() {
    warn("");
    try {
      const delays = [];
      for (let i = 0; i < 10; i++) {
        set("응답 측정 " + (i + 1) + "/10");
        delays.push(await sample("ping").catch(() => null));
      }
      set("다운로드 측정 중");
      const down = await sample("download").catch(() => null);
      set("업로드 측정 중");
      const up = await sample("upload").catch(() => null);
      const reading = sensorLoss(sensor, unit);
      await write("orbit/quality", {
        ...stats(delays),
        down,
        up,
        label: label.trim(),
        loss: reading,
        source: reading != null ? sensor.name : "",
      });
      await q.refetch();
      filter("@" + label.trim());
    } catch (e) {
      warn(e.message);
    } finally {
      set("");
    }
  }
  return (
    <div className="dk-body">
      <small>
        이 브라우저에서 독 서버까지 응답 10회와 상·하향 각 1 MiB를 측정합니다. 같은 내부망에서는 인터넷 회선
        속도와 다를 수 있습니다.
      </small>
      <label>
        접속 위치
        <SuggestInput
          items={labels.filter(v=>v.id!=="@").map(v=>v.name)}
          maxLength={40}
          placeholder="예: 집 Wi-Fi"
          value={label}
          onValueChange={next => name(next)}
        />
      </label>
      <details>
        <summary>{tr("패킷 손실 센서 연결")}</summary>
        <small>연동된 장비의 실제 패킷 손실 지표를 선택하세요. HTTP 요청 실패와 별도로 기록합니다.</small>
        <Pick label="손실률 지표" empty="연결 안 함" value={loss} items={list} set={pick} />
        <Pick
          label="센서 값 범위"
          value={unit}
          set={fraction}
          items={[
            { id: "percent", name: "0~100%" },
            { id: "fraction", name: "0~1 비율" },
          ]}
        />
        <small>서비스와 위젯의 최근 15분 이내 표본을 씁니다. 실제 손실률을 측정한 지표만 지정하세요.</small>
        <button
          onClick={() => {
            const json = JSON.stringify({ label: label.trim(), loss, unit });
            remember(prefKey, json);
            note(
              stored(prefKey) === json
                ? "이 브라우저에 측정 설정을 저장했습니다."
                : "저장 공간을 확인하세요.",
            );
          }}
        >
          위치와 센서 기억
        </button>
        {saved && <small role="status">{saved}</small>}
      </details>
      {loss && (
        <small>
          {measured == null
            ? "유효한 센서 값이 없어 패킷 손실률은 제외됩니다."
            : sensor.name + " · " + fmt(measured) + "%"}
        </small>
      )}
      <div className="dk-row">
        <button disabled={!!busy} onClick={run}>
          {busy || "연결 품질 측정"}
        </button>
        {rows.length > 0 && (
          <button
            disabled={!!busy}
            onClick={async () =>
              await askUser((scope ? scope.slice(1) || "위치 미지정" : "전체") + " 품질 측정 기록을 삭제할까요?") &&
              h.perform(async () => {
                await api(scope ? path + "?label=" + encodeURIComponent(scope.slice(1)) : path, {
                  method: "DELETE",
                });
                filter("");
                await q.refetch();
              }, "측정 기록을 지웠습니다.")
            }
          >
            {scope ? "선택 위치 기록 삭제" : "측정 기록 삭제"}
          </button>
        )}
      </div>
      {(issue || q.error) && <small role="alert">{issue || q.error.message}</small>}
      {!!all.length && (
        <Pick label="측정 위치 필터" empty="모든 위치" items={labels} value={scope} set={filter} />
      )}
      {baseline && (
        <article className="or-item">
          <b>
            {rows[0].label || "위치 미지정"} ·{" "}
            {baseline.flags.join(" · ") ||
              (Object.keys(baseline.medians).length ? "최근 측정 비교" : "비교 자료 수집 중")}
          </b>
          <span>
            최근 측정 {fmt(rows[0].latency)} ms · ↓ {fmt(rows[0].down)} · ↑ {fmt(rows[0].up)} Mbps
          </span>
          {Object.keys(baseline.medians).length > 0 && (
            <span>
              이전 중앙값 {fmt(baseline.medians.latency)} ms · ↓ {fmt(baseline.medians.down)} · ↑{" "}
              {fmt(baseline.medians.up)} Mbps
            </span>
          )}
          <small>
            같은 위치의 최근 30일 이전 측정 {baseline.samples}회와 비교합니다. 지표별로 최소 3회부터 최대
            10회까지 사용합니다.
          </small>
          <small>응답 시간이 50% 넘게 늘고 20ms 이상 증가하거나 속도가 30% 넘게 떨어지면 표시합니다.</small>
        </article>
      )}
      {rows.length > 0 && (
        <>
          <Pick label="기록 그래프" value={field} set={select} items={choices} />
          <Trend
            points={rows
              .filter((v) => Number.isFinite(v[field]))
              .map((v) => [v.at, v[field]])
              .reverse()}
          />
          <div className="or-table">
            <table>
              <thead>
                <tr>
                  <th>측정 시각</th>
                  <th>↓ Mbps</th>
                  <th>↑ Mbps</th>
                  <th>응답 ms</th>
                  <th>지터 ms</th>
                  <th>HTTP 실패</th>
                  <th>패킷 손실</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((v, i) => (
                  <tr key={i}>
                    <td>
                      {v.label} {stamp(v.at)}
                    </td>
                    <td>{fmt(v.down)}</td>
                    <td>{fmt(v.up)}</td>
                    <td>{fmt(v.latency)}</td>
                    <td>{fmt(v.jitter)}</td>
                    <td>{v.failed}/10</td>
                    <td title={v.source}>{v.loss == null ? "—" : fmt(v.loss) + "%"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
