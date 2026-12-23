import {DateField} from "../../../shared/ui/DateField";
import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter } from "../center/useHub";
import { endpoints } from "../../operations/services/readings";
import { api } from "../../../shared/lib/api";
import { Pick } from "../panels/Shared";
import { HistoryTools } from "./HistoryTools";
import { recorded, fmt } from "../../bookmarks/tools/History";
import { summary } from "../panels/metrics";
import { triggers, displayWhen, explain, sceneColor, failure } from "./display";
import "./orbit.css";

export function useReadings(h, enabled) {
  return useQuery({
    queryKey: ["dock-operations", h?.owner],
    queryFn: () => api("hub/ops"),
    staleTime: 30000,
    refetchInterval: 60000,
    enabled: !!enabled && !!h?.ready,
  });
}
export function useDisplay(editing, surface) {
  const h = useCenter(),
    rules = h?.desk?.prefs?.displays || {};
  const [online, set] = useState(navigator.onLine);
  const ops = useReadings(
    h,
    Object.values(rules).some((r) => ["metric", "healthy"].includes(r.trigger)),
  );
  useEffect(() => {
    const change = () => set(navigator.onLine);
    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    return () => {
      window.removeEventListener("online", change);
      window.removeEventListener("offline", change);
    };
  }, []);
  return (id) => editing || displayWhen(rules[id], h, ops.data, online, surface);
}

export function Adaptive({ item, data, children }) {
  const h = useCenter(),
    rule = h?.desk?.prefs?.displays?.[item.id];
  if (!rule?.responsive || !data) return children;
  const stats = summary(data, item),
    fields = Object.keys(stats);
  if (!fields.length) return children;
  const pve = item.widget_type?.startsWith("proxmox.");
  const names = {
    cpu: "CPU",
    memory: "메모리",
    storage: "저장 공간",
    nodes: "노드",
    guests: "게스트",
    "nodes · 가동": "가동 노드",
    "guests · 가동": "가동 게스트",
  };
  const label = (k) => (pve ? names[k] || k : k);
  const value = (k) => fmt(stats[k]) + (pve && ["cpu", "memory", "storage"].includes(k) ? "%" : "");
  const field = fields.includes(rule.metric) ? rule.metric : fields[0];
  const values = recorded(h, item)
    .map((v) => v[1][field])
    .filter(Number.isFinite)
    .slice(-60);
  if (values.at(-1) !== stats[field]) values.push(stats[field]);
  const min = Math.min(...values),
    max = Math.max(...values);
  return (
    <div className="or-auto">
      <div>
        <span>{label(field)}</span>
        <strong>{value(field)}</strong>
      </div>
      {values.length > 1 ? (
        <svg role="img" aria-label={field + " 추이"} viewBox="0 0 200 42" preserveAspectRatio="none">
          <polyline
            points={values
              .map(
                (v, i) => (i * 200) / (values.length - 1) + "," + (38 - ((v - min) / (max - min || 1)) * 34),
              )
              .join(" ")}
            vectorEffect="non-scaling-stroke"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
        </svg>
      ) : (
        <small>추이 수집 중</small>
      )}
      <dl>
        {fields
          .filter((k) => k !== field)
          .slice(0, 6)
          .map((k) => (
            <div key={k}>
              <dt>{label(k)}</dt>
              <dd>{value(k)}</dd>
            </div>
          ))}
      </dl>
    </div>
  );
}
const options = (o) => Object.entries(o).map(([id, name]) => ({ id, name }));
export function Displays() {
  const h = useCenter(),
    d = h.desk,
    [selected, pick] = useState("");
  const item = h.widgets.find((w) => w.id === selected) || h.widgets[0];
  return !item ? (
    <small>위젯을 먼저 추가하세요.</small>
  ) : (
    <>
      <Pick label="표시할 위젯" value={item.id} items={h.widgets} set={pick} />
      <Conditions key={item.id + d.prefs.revision} item={item} h={h} />
    </>
  );
}
function Conditions({ item, h }) {
  const d = h.desk;
  const [r, set] = useState({
    trigger: "always",
    days: [],
    start: "08:00",
    end: "18:00",
    server: null,
    above: true,
    field: "",
    metric: "",
    threshold: 0,
    responsive: false,
    scope: "both",
    ...d.prefs.displays[item.id],
  });
  const change = (patch) => set({ ...r, ...patch });
  const q = useReadings(h, true);
  const fields = Object.keys(q.data?.services?.[r.server]?.metrics || {});
  const keys = Object.keys(recorded(h, item).at(-1)?.[1] || {});
  return (
    <div className="dk-body">
      <div className="or-pair">
        <Pick
          label="조건 적용 범위"
          value={r.scope}
          items={options({ both: "두 화면 모두", home: "북마크만", widgets: "위젯 탭만" })}
          set={(scope) => change({ scope })}
        />
        <Pick
          label={tr("표시 조건")}
          value={r.trigger}
          items={options(triggers)}
          set={(trigger) => change({ trigger })}
        />
      </div>
      {["alarm", "healthy", "metric"].includes(r.trigger) && (
        <Pick
          label="감시할 서비스"
          items={endpoints(h)}
          value={r.server || ""}
          empty={r.trigger === "metric" ? "선택" : "전체"}
          set={(v) => change({ server: v || null, field: "" })}
        />
      )}
      {r.trigger === "metric" && (
        <>
          <Pick
            label="비교 지표"
            items={fields.map((id) => ({
              id,
              name: id + " · " + fmt(q.data.services[r.server].metrics[id]),
            }))}
            value={r.field}
            set={(field) => change({ field })}
            empty="지표 선택"
          />
          <div className="or-pair">
            <label>
              {tr("기준값")}
              <input
                type="number"
                value={r.threshold}
                onChange={(e) => change({ threshold: Number(e.target.value) })}
              />
            </label>
            <Pick
              label="비교"
              value={String(r.above)}
              items={options({ true: "이상", false: "이하" })}
              set={(v) => change({ above: v === "true" })}
            />
          </div>
        </>
      )}
      {r.trigger === "time" && (
        <div className="or-pair">
          {["start", "end"].map((k) => (
            <label key={k}>
              {k === "start" ? "시작" : "종료"}
              <DateField type="time" required value={r[k]} onChange={(e) => change({ [k]: e.target.value })} />
            </label>
          ))}
        </div>
      )}
      <div className="dk-row">
        {[1, 2, 3, 4, 5, 6, 0].map((n) => (
          <button
            key={n}
            aria-pressed={r.days.includes(n)}
            onClick={() =>
              change({ days: r.days.includes(n) ? r.days.filter((x) => x !== n) : [...r.days, n] })
            }
          >
            {"일월화수목금토"[n]}
          </button>
        ))}
      </div>
      <small>
        {r.days.length ? "선택한 요일" : "매일"} ·{" "}
        {displayWhen(r, h, q.data, navigator.onLine, r.scope) ? "현재 표시" : "현재 숨김"} · {explain(r,h,q.data,navigator.onLine,r.scope)} · 편집 중에는 항상
        표시합니다.
      </small>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={r.responsive}
          onChange={(e) => change({ responsive: e.target.checked })}
        />
        크기에 따라 숫자, 그래프, 목록으로 전환
      </label>
      {r.responsive && (
        <>
          <Pick
            label="첫 지표"
            value={r.metric}
            empty="첫 번째 수치 자동 선택"
            items={keys.map((id) => ({ id, name: id }))}
            set={(metric) => change({ metric })}
          />
          <small>수치가 없는 위젯은 기본 내용을 표시합니다. 상세 보기에는 원래 내용이 유지됩니다.</small>
        </>
      )}
      <div className="dk-row">
        <button
          disabled={d.saving || (r.trigger === "metric" && (!r.server || !r.field))}
          onClick={() => d.put("displays", item.id, r)}
        >
          표시 규칙 저장
        </button>
        {d.prefs.displays[item.id] && (
          <button onClick={() => d.put("displays", item.id, null)}>규칙 삭제</button>
        )}
      </div>
    </div>
  );
}
export function Sync() {
  const h = useCenter(),
    d = h.desk;
  return (
    <div className="dk-body">
      <small>
        수치와 지표 이름을 계정에 저장합니다. 같은 위젯의 최근 7일 기록을 5분 단위로 공유합니다. 동기화를 꺼도
        브라우저 기록은 유지됩니다.
      </small>
      <label className="checkbox-label">
        <input
          type="checkbox"
          aria-disabled={d.saving}
          checked={d.prefs.history_sync}
          onChange={(e) => {
            if (!d.saving) d.save({ history_sync: e.target.checked });
          }}
        />
        {tr("위젯 기록 동기화")}
      </label>
      {d.archive.issue && <small role="alert">{d.archive.issue}</small>}
      <div className="dk-row">
        {d.prefs.history_sync && <small>서버 기록 {Object.keys(d.archive.series || {}).length}{tr("개")}</small>}
        <button
          onClick={async () => {
            if (await askUser("내 서버 위젯 기록만 지울까요?"))
              h.perform(() => d.archive.clear(), "서버 기록을 지웠습니다.");
          }}
        >
          서버 기록 삭제
        </button>
      </div>
      <HistoryTools />
    </div>
  );
}
export function Scenes() {
  const h = useCenter(),
    d = h.desk,
    r = d.prefs.scene,
    [strength, pick] = useState(r.intensity);
  const change = (patch) => d.save({ scene: { ...r, ...patch } });
  return (
    <div className="dk-body">
      <Pick
        label="배경에 반영할 정보"
        value={r.mode}
        items={options({
          off: "사용 안 함",
          auto: "자동 · 장애, 기온, 시간 순",
          time: "시간대",
          weather: "현재 기온",
          service: "서비스 상태",
        })}
        set={(mode) => change({ mode })}
      />
      {["service", "auto"].includes(r.mode) && (
        <Pick
          label="연결 상태"
          value={r.server || ""}
          empty="전체"
          items={endpoints(h)}
          set={(v) => change({ server: v || null })}
        />
      )}
      <label>
        배경 농도 {strength}%
        <input
          type="range"
          min="0"
          max="50"
          value={strength}
          onChange={(e) => pick(Number(e.target.value))}
          onPointerUp={(e) => change({ intensity: Number(e.currentTarget.value) })}
          onKeyUp={() => change({ intensity: strength })}
        />
      </label>
      <label className="checkbox-label">
        <input type="checkbox" checked={r.accent} onChange={(e) => change({ accent: e.target.checked })} />
        강조색도 변경
      </label>
    </div>
  );
}
export function Scene() {
  const h = useCenter(),
    r = h.desk?.prefs?.scene;
  const weather = useQuery({
    queryKey: ["plus-weather", h.owner],
    queryFn: () => api("weather"),
    enabled: ["weather", "auto"].includes(r?.mode),
    refetchInterval: 600000,
  });
  const tone = sceneColor(r?.mode, h.clockTime, weather.data, failure(h, r?.server));
  useEffect(() => {
    const root = document.querySelector(".startpage");
    if (!root || !tone) return;
    if (r.accent) root.style.setProperty("--orbit-tone", "var(--" + tone + ")");
    return () => root.style.removeProperty("--orbit-tone");
  }, [r, tone]);
  return tone ? (
    <div
      aria-hidden="true"
      className="or-scene"
      style={{ color: "var(--" + tone + ")", opacity: r.intensity / 100 }}
    />
  ) : null;
}
