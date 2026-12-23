import {DateField} from "../../../shared/ui/DateField";
import {tr} from "../../../shared/lib/locale.js";
import { uid } from "../../apps/kit";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { useCenter, write } from "./useHub";
import { Multi, Picker, Remove } from "../appearance/Customize";
import { api } from "../../../shared/lib/api";
import { appUrl } from "../../../shared/lib/navigation";
import { apps } from "../../apps/catalog";
import { ArrowDown, Play, Plus, ArrowUp } from "lucide-react";

const targets = { discord: "Discord", telegram: "Telegram", ntfy: "ntfy", browser: "브라우저 푸시" };
const presets = (h) => h.settings.presets.map((p) => ({ id: p.name, name: p.name }));
export function Brief() {
  const h = useCenter();
  const q = useQuery({ queryKey: ["briefing", h.owner, h.date], queryFn: () => api("hub/briefing") });
  return (
    <details>
      <summary>일일 브리핑 · {h.extra.briefing || "시간 설정"}</summary>
      <p>{q.data?.message || q.error?.message}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          h.saveExtra({
            briefing: e.target.elements.hour.value,
            zone: h.page.clock.timezone || "Asia/Seoul",
          });
        }}
      >
        <label>
          매일 알림 시각 · {h.page.clock.timezone}
          <DateField type="time" name="hour" defaultValue={h.extra.briefing || ""} />
        </label>
        <div className="hc-row">
          <button>브리핑 저장</button>
          <button type="button" onClick={() => h.saveExtra({ briefing: "" })}>
            {tr("끄기")}
          </button>
        </div>
      </form>
    </details>
  );
}

const blank = () => ({
  id: uid(),
  name: "",
  logic: "all",
  probes: [],
  service: "",
  webhook: false,
  minutes: 0,
  channels: [],
  task: false,
  incident: false,
  widget: "",
  preset: "",
});
export function Workflows() {
  const h = useCenter(),
    rows = h.extra.flows ?? [],
    [r, set] = useState(blank);
  const patch = (p) => set({ ...r, ...p });
  const probes = h.probes
    .filter((p) => p.config.mode !== "record")
    .map((p) => ({ id: p.id, name: p.config.name }));
  const options = [...apps, ...h.widgets.map((w) => ({ id: "widget-" + w.id, name: w.name }))];
  const checks = r.probes.map((id) => probes.find((p) => p.id === id)?.name || "삭제된 규칙");
  if (r.service) checks.push((h.services.find((s) => s.id === r.service)?.name || "연결") + " 오류");
  if (r.webhook) checks.push("외부 이벤트");
  const actions = [
    "독 알림",
    r.task && "할 일",
    r.incident && "장애 대응",
    ...r.channels.map((c) => targets[c]),
    r.preset,
    options.find((w) => w.id === r.widget)?.name,
  ].filter(Boolean);
  return (
    <details>
      <summary>조건과 동작 연결 · {rows.length}</summary>
      {rows.map((row) => (
        <div key={row.id} className="hc-row">
          <strong>{row.name}</strong>
          <small>
            {h.rules?.[row.id]?.paused
              ? "점검 또는 입력 대기"
              : h.rules?.[row.id]?.active
                ? "작동 중"
                : "대기"}
          </small>
          <button onClick={() => set(row)}>{tr("편집")}</button>
          <Remove
            label={row.name}
            onClick={() => {
              h.saveExtra({ flows: rows.filter((v) => v !== row) });
              set(blank());
            }}
          />
        </div>
      ))}
      <div className="flow-diagram">
        <div>{checks.join(r.logic === "all" ? " ＋ " : " 또는 ") || "입력 선택"}</div>
        <ArrowDown size={15} />
        <small>{r.minutes || 0}분 유지</small>
        <ArrowDown size={15} />
        <div>{actions.join(" · ")}</div>
      </div>
      <label>
        자동화 이름
        <input value={r.name} onChange={(e) => patch({ name: e.target.value })} maxLength={80} />
      </label>
      <div className="hc-pair">
        <label>
          조건 조합
          <select value={r.logic} onChange={(e) => patch({ logic: e.target.value })}>
            <option value="all">모두 충족</option>
            <option value="any">하나 이상</option>
          </select>
        </label>
        <label>
          유지 시간(분)
          <input
            type="number"
            min={0}
            max={1440}
            value={r.minutes}
            onChange={(e) => patch({ minutes: +e.target.value })}
          />
        </label>
      </div>
      <small>
        아래 측정 규칙에서 경보 기준을 정한 뒤 선택하세요. 측정마다 설정한 유지 시간 이후에 적용합니다.
      </small>
      <Multi items={probes} value={r.probes} limit={10} set={(probes) => patch({ probes })} />
      <Picker
        label="추가 조건 · 서비스 오류"
        items={h.services}
        value={r.service}
        onChange={(service) => patch({ service })}
        placeholder={tr("선택 안 함")}
      />
      <label>
        <input type="checkbox" checked={r.webhook} onChange={(e) => patch({ webhook: e.target.checked })} />
        수신 웹훅 활성 상태
      </label>
      <h3>조건 충족 시</h3>
      <label>
        <input type="checkbox" checked={r.task} onChange={(e) => patch({ task: e.target.checked })} />
        중요 할 일 추가
      </label>
      <label>
        <input type="checkbox" checked={r.incident} onChange={(e) => patch({ incident: e.target.checked })} />
        장애 대응 기록 생성
      </label>
      <div className="hc-pair">
        <Picker
          label="임시 위젯"
          items={options}
          value={r.widget}
          onChange={(widget) => patch({ widget })}
          placeholder={tr("선택 안 함")}
        />
        <Picker
          label="임시 배치"
          items={presets(h)}
          value={r.preset}
          onChange={(preset) => patch({ preset })}
          placeholder={tr("선택 안 함")}
        />
      </div>
      <small>
        메인 독에서 조건이 유지되는 동안만 표시합니다. 외부 전송은 아래에서 채널을 연결하면 작동합니다.
      </small>
      <Multi
        items={Object.entries(targets).map(([id, name]) => ({ id, name }))}
        value={r.channels}
        set={(channels) => patch({ channels })}
      />
      <div className="hc-row">
        <button
          className="hc-main"
          disabled={!checks.length || !r.name.trim()}
          onClick={async () => {
            if (await h.saveExtra({ flows: [...rows.filter((v) => v.id !== r.id), r] })) set(blank());
          }}
        >
          자동화 저장
        </button>
        <button onClick={() => set(blank())}>새로 작성</button>
      </div>
    </details>
  );
}
export function Channels() {
  const h = useCenter();
  const q = useQuery({ queryKey: ["channels", h.owner], queryFn: () => api("hub/channels") });
  const [token, set] = useState("");
  const has = (id) => q.data?.connected.includes(id);
  const send = (id, fn) =>
    h.perform(async () => {
      const result = await write("channels/" + id, await fn(), "PUT");
      if (id === "hook") set(result.token || "");
      await q.refetch();
    });
  async function push() {
    if (!("serviceWorker" in navigator && "PushManager" in window))
      throw Error("Web Push를 지원하는 브라우저에서 연결하세요.");
    if (new URL(appUrl()).pathname.includes("/proxy/"))
      throw Error("코드 서버 프록시에서는 아래의 열린 창 알림을 사용하세요.");
    if ((await Notification.requestPermission()) !== "granted")
      throw Error("브라우저 알림 권한이 필요합니다.");
    const reg = await navigator.serviceWorker.ready;
    const key = Uint8Array.from(atob(q.data.vapid.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
      c.charCodeAt(0),
    );
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    return { endpoint: sub.endpoint };
  }
  return (
    <details>
      <summary>{tr("알림 채널 · 외부 웹훅")}</summary>
      <small>
        Telegram과 ntfy에는 선택한 자동화 이름과 상태가 전송됩니다. Discord는 아래 웹훅 설정을 사용합니다.
      </small>
      {["telegram", "ntfy", "browser", "hook"].map((id) => (
        <div className="hc-card" key={id}>
          <div className="hc-row">
            <strong>
              {targets[id] || "웹훅 수신"} · {has(id) ? "연결됨" : "꺼짐"}
            </strong>
            {has(id) && <button onClick={() => send(id, () => ({}))}>{tr("연결 해제")}</button>}
          </div>
          {id === "browser" ? (
            <button disabled={!q.data} onClick={() => send(id, push)}>
              이 브라우저로 푸시 받기
            </button>
          ) : id === "hook" ? (
            <>
              <small>
                POST {appUrl("api/hub/incoming")}
                <br />
                Authorization: Bearer 발급키
                <br />
                {'{"message":"서버 상태","active":true}'}
                <br />
                복구 시 active를 false로 보내세요.
              </small>
              <button onClick={() => send(id, () => ({ endpoint: "issue" }))}>
                {has(id) ? "기존 키 교체" : "수신 키 발급"}
              </button>
              {token && (
                <label>
                  한 번만 표시되는 수신 키<input value={token} readOnly onFocus={(e) => e.target.select()} />
                </label>
              )}
            </>
          ) : (
            <form
              autoComplete="off"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = e.currentTarget;
                const data = Object.fromEntries(new FormData(f));
                if (await send(id, () => data)) f.reset();
              }}
            >
              <label>
                {id === "telegram" ? "채팅 ID" : "HTTPS 주제 주소"}
                <input name="endpoint" required />
              </label>
              <label>
                {id === "telegram" ? "봇 토큰" : "Bearer 토큰 (선택)"}
                <input type="password" name="secret" required={id === "telegram"} />
              </label>
              <button>{targets[id]} {tr("연결")}</button>
            </form>
          )}
        </div>
      ))}
      <button
        onClick={async () => {
          if (
            !h.extra.localNotify &&
            (!("Notification" in window) || (await Notification.requestPermission()) !== "granted")
          )
            return h.perform(() => {
              throw Error("알림 권한을 확인하세요.");
            });
          await h.saveExtra({ localNotify: !h.extra.localNotify });
        }}
      >
        {tr("열린 창 알림")} {h.extra.localNotify ? "끄기" : "켜기"}
      </button>
    </details>
  );
}

export function Macros() {
  const h = useCenter(),
    rows = h.extra.macros ?? [],
    navigate = useNavigate();
  const [steps, set] = useState([]),
    [kind, pick] = useState("app"),
    [value, choose] = useState(""),
    [name, title] = useState("");
  const names = {
    app: "앱 열기",
    preset: "배치 적용",
    tab: "북마크 탭 열기",
    timer: "타이머 시작",
    focus: "집중 모드",
  };
  const choices = macroTargets(h);
  const label = (s) =>
    names[s.kind] + " · " + (choices[s.kind].find((v) => v.id === s.value)?.name || "삭제됨");
  const run = (row) => runMacro(h, navigate, row);
  return (
    <details>
      <summary>실행 매크로 · {rows.length}</summary>
      {rows.map((r) => (
        <div className="hc-card" key={r.name}>
          <div className="hc-row">
            <strong>{r.name}</strong>
            <button
              onClick={() =>
                run(r).catch((e) =>
                  h.perform(() => {
                    throw e;
                  }),
                )
              }
            >
              <Play size={14} />
              {tr("실행")}
            </button>
            <button
              onClick={() => {
                set(r.steps);
                title(r.name);
              }}
            >
              {tr("편집")}
            </button>
            <Remove label={r.name} onClick={() => h.saveExtra({ macros: rows.filter((v) => v !== r) })} />
          </div>
          <small>{r.steps.map(label).join(" → ")}</small>
        </div>
      ))}
      <label>
        매크로 이름
        <input maxLength={80} value={name} onChange={(e) => title(e.target.value)} />
      </label>
      {steps.map((s, i) => (
        <div className="hc-row" key={i}>
          <strong>
            {i + 1}. {label(s)}
          </strong>
          <button
            disabled={!i}
            aria-label={tr("위로")}
            onClick={() => {
              const a = steps.slice();
              a.splice(i, 1);
              a.splice(i - 1, 0, s);
              set(a);
            }}
          >
            <ArrowUp size={13} />
          </button>
          <Remove label={tr("단계")} onClick={() => set(steps.filter((_, n) => n !== i))} />
        </div>
      ))}
      <div className="hc-pair">
        <label>
          {tr("동작")}
          <select
            value={kind}
            onChange={(e) => {
              pick(e.target.value);
              choose("");
            }}
          >
            {Object.entries(names).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <Picker label="대상" items={choices[kind]} value={value} onChange={choose} />
      </div>
      {kind === "timer" && <small>남은 시간은 하단바 편집에서 타이머를 켜면 표시됩니다.</small>}
      <div className="hc-row">
        <button disabled={!value || steps.length >= 10} onClick={() => set([...steps, { kind, value }])}>
          <Plus size={14} />
          단계 추가
        </button>
        <button
          className="hc-main"
          disabled={!name.trim() || !steps.length}
          onClick={async () => {
            if (await h.saveExtra({ macros: [...rows.filter((v) => v.name !== name), { name, steps }] })) {
              set([]);
              title("");
            }
          }}
        >
          매크로 저장
        </button>
      </div>
    </details>
  );
}

function macroTargets(h) {
  return {
    app: apps,
    preset: presets(h),
    tab: h.page.tabs,
    timer: [5, 15, 25, 45, 60].map((v) => ({ id: String(v), name: v + "분" })),
    focus: [
      { id: "on", name: "켜기" },
      { id: "off", name: "끄기" },
    ],
  };
}
export async function runMacro(h, navigate, row) {
  const choices = macroTargets(h);
  let current = h.board.bookmarks.query.data;
  for (const s of row.steps) {
    if (!choices[s.kind].some((v) => v.id === s.value))
      throw Error("삭제된 단계가 있습니다. 매크로를 다시 확인하세요.");
    if (s.kind === "app") navigate("?app=" + encodeURIComponent(s.value));
    if (s.kind === "tab") h.selectTab(h.page.tabs.findIndex((t) => t.id === s.value));
    if (s.kind === "timer") {
      const duration = Number(s.value),
        key = "dock:focus:" + h.owner;
      localStorage.setItem(
        key,
        JSON.stringify({ duration, remaining: duration * 60, end: Date.now() + duration * 60000 }),
      );
      window.dispatchEvent(new StorageEvent("storage", { key }));
    }
    if (s.kind === "preset")
      current = await h.board.bookmarks.update.mutateAsync({
        revision: current.revision,
        tiles: h.settings.presets.find((p) => p.name === s.value).tiles,
      });
    if (s.kind === "focus") await h.save({ focus: s.value === "on" });
  }
  h.setPanel("");
}
