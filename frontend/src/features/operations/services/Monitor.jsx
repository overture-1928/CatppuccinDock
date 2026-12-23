import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import {Guide} from "../../dock/navigation/Guide"
import {bundles} from "../../dock/panels/metrics"
import { Status } from "../../dock/appearance/Scenes";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, TriangleAlert, Clock3, Radio, ClipboardList, Send, RefreshCw } from "lucide-react";
import { fields, numericBlock } from "../../../modules/custom/model";
import { Trend } from "../../integrations/readings";
import { api } from "../../../shared/lib/api.js";
import { useCenter, write } from "../../dock/center/useHub";
import { Picker, Remove } from "../../dock/appearance/Customize";

function useTimestamp() {
  const timeZone = useCenter().page.clock.timezone || "Asia/Seoul";
  return (at) =>
    at
      ? new Date(at * 1000).toLocaleString(displayLocale(), {
          timeZone,
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "확인 대기";
}
const fmt = (n) => (n == null ? "—" : n.toLocaleString(displayLocale(), { maximumFractionDigits: 3 }));
const categories = {
  briefing: ["브리핑", ClipboardList],
  backup: ["백업", CircleCheck],
  alarm: ["경보", TriangleAlert],
  warning: ["주의", TriangleAlert],
  recovery: ["복구", CircleCheck],
  transfer: ["수신", Send],
  activity: ["활동", Clock3],
};
import {useCompanion} from "../../dock/companion/context";
export function Timeline({ activity = false, tasks = [] }) {
  const c=useCompanion();
  const date = useTimestamp();
  const h = useCenter();
  const [filter, select] = useState("all");
  const messages = (activity?h.events:c.alerts||h.events).filter((e) =>
    activity
      ? e.kind !== "transfer" &&
        (filter === "all" ||
          (filter === "issues"
            ? ["alarm", "recovery", "warning"].includes(e.kind)
            : filter === "deploy"
              ? /배포|재시작|재부팅|reboot|restart/.test(e.message)
              : e.kind === "activity"))
      : e.kind !== "activity",
  );
  const down = h.monitors.filter((m) => m.state === "down");
  const issues = h.probes.filter((p) => (p.state.active && !p.state.muted) || p.state.invalid);
  return (
    <>
      <div className="hc-row">
        <h3>{activity ? "최근 30일 활동" : "받은 알림"}</h3>
        {activity && (
          <select aria-label="타임라인 필터" value={filter} onChange={(e) => select(e.target.value)}>
            <option value="all">전체 타임라인</option>
            <option value="issues">장애 · 복구</option>
            <option value="deploy">배포 · 재시작</option>
            <option value="actions">활동만</option>
          </select>
        )}
        {!activity&&h.desk?.prefs&&<button aria-pressed={h.desk.prefs.bundle} onClick={()=>h.desk.save({bundle:!h.desk.prefs.bundle})}>관련 알림 묶기</button>}
        {!activity && messages.some((m) => !m.seen) && (
          <button onClick={() => h.perform(() => write("seen"), "읽음으로 표시했습니다.")}>모두 읽음</button>
        )}
      </div>
      {!activity && (
        <>
          {!!(down.length + issues.length) && (
            <button className="hc-alert" onClick={() => h.setPanel(issues.length ? "자동화" : "상태")}>
              <TriangleAlert size={14} />
              {[...down.map((m) => m.name), ...issues.map((p) => p.config.name)].join(", ")} {tr("확인 필요")}
            </button>
          )}
          {tasks.map((t) => (
            <button
              key={t.id}
              className="hc-task"
              onClick={() => {
                h.setPanel("");
                h.today.edit(t);
              }}
            >
              <ClipboardList size={15} />
              {t.name}
              <small>{t.due}</small>
            </button>
          ))}
        </>
      )}
      {!messages.length && (activity || (!tasks.length && !issues.length && !down.length)) && (
        <p className="hc-empty">{activity ? "아직 기록된 활동이 없습니다." : "새로운 알림이 없습니다."}</p>
      )}
      {bundles(messages,!activity&&h.desk?.prefs?.bundle,h.services).map(group=>{
        const entries=group.map((e) => {
        const [label, Icon] = categories[e.kind] ?? categories.warning;
        return (
          <div className="hc-event hc-row" data-kind={e.kind} data-new={!e.seen} key={e.id}>
            <Icon size={15} />
            <div>
              <small>
                {label} · {date(e.at)}
              </small>
              <p>{e.message}</p>
              {e.kind==="alarm"&&<Guide event={e}/>}
              {e.url && (
                <a href={e.url} target="_blank" rel="noopener noreferrer">
                  {e.url}
                </a>
              )}
            </div>
            <Remove
              label={label}
              onClick={() => h.perform(() => write("events/" + e.id, undefined, "DELETE"), "삭제했습니다.")}
            />
          </div>
        );
      })
      return group.length===1?entries:<details key={group[0].id}><summary>{group[0].message} · 관련 알림 {group.length}{tr("개")}</summary>{entries}</details>
      })}
    </>
  );
}
export function Health() {
  const date = useTimestamp();
  const h = useCenter();
  const alarms = h.events.filter((e) => ["alarm", "recovery", "warning"].includes(e.kind));
  return (
    <>
      <div className="hc-row">
        <h3>{tr("서비스 상태")}</h3>
        <button onClick={() => h.setPanel("자동화")}>
          <Radio size={14} />
          측정 설정
        </button>
      </div>
      {!h.services.length && !h.monitors.length && !h.probes.length && (
        <p className="hc-empty">서비스를 연결하거나 북마크 상태 확인을 켜면 여기에 표시됩니다.</p>
      )}
      {[...h.services]
        .sort((a, b) => Number(b.id === h.activeService) - Number(a.id === h.activeService))
        .map((s) => (
          <div className="hc-row" data-selected={s.id === h.activeService} key={s.id}>
            <strong>{s.name}</strong>
            <small>
              {s.provider} · {date(s.at)}
            </small>
            <Status row={s} />
          </div>
        ))}
      <button onClick={() => h.setPanel("운영")}>장애 영향 · 점검 시간 · 서버 비교 · 인증서</button>
      {h.probes.map((p) => (
        <div className="hc-row" key={p.id}>
          <strong>{p.config.name}</strong>
          <small>{date(p.state.at)}</small>
          <b data-bad={p.state.active || p.state.invalid}>
            {p.state.invalid ? "원본 변경" : fmt(p.state.value)}
          </b>
        </div>
      ))}
      {!!h.monitors.length && <h3>북마크 가동률</h3>}
      {h.monitors.map((m, i) => {
        const measured = m.samples.filter((s) => ["up", "auth", "down"].includes(s));
        return (
          <div className="hc-card" key={i}>
            <div className="hc-row">
              <strong>{m.name}</strong>
              <small>
                {date(m.at)} · {measured.length}회 검사
              </small>
              <b data-bad={m.state === "down"}>
                {measured.length
                  ? ((1 - m.failures.length / measured.length) * 100).toFixed(1) + "%"
                  : "대기"}
              </b>
            </div>
            <div className="hc-samples">
              {m.samples.slice(-80).map((s, j) => (
                <i key={j} data-state={s} />
              ))}
            </div>
            {!!m.failures.length && (
              <details>
                <summary>응답 실패 {m.failures.length}{tr("회")}</summary>
                {m.failures
                  .slice()
                  .reverse()
                  .map((t, j) => (
                    <small key={j}>{date(t)}</small>
                  ))}
              </details>
            )}
          </div>
        );
      })}
      {!!alarms.length && (
        <>
          <h3>경보와 복구 내역</h3>
          {alarms.map((e) => (
            <div className="hc-row" key={e.id}>
              <strong>{e.message}</strong>
              <small>{date(e.at)}</small>
            </div>
          ))}
        </>
      )}
    </>
  );
}
export function metrics(w) {
  if (!w) return [];
  let [kind, part] = w.widget_type.split(".");
  if (kind === "monitoring") kind = part;
  if (kind === "custom")
    return w.config.blocks.flatMap((b, i) =>
      numericBlock(b) ? [{ id: String(i), name: i + 1 + ". " + b.label, unit: b.unit }] : [],
    );
  if (kind === "prometheus")
    return (w.config.metrics?.length ? w.config.metrics : [w.config]).map((v, i) => ({
      id: String(i),
      name: v.name || v.label || v.query,
      unit: v.unit,
    }));
  return (fields[kind] || []).flatMap(([field, name, unit]) =>
    numericBlock({ kind, field }) ? [{ id: field, unit, name: name + (unit ? " (" + unit + ")" : "") }] : [],
  );
}
const modes = { record: "기록만", above: "이상", below: "이하", unavailable: "응답 없음" };
function ProbeView({ row }) {
  const { owner, perform, widgets } = useCenter();
  const date = useTimestamp();
  const { id, config: c, state: s } = row;
  const unit = metrics(widgets.find((w) => w.id === c.widget)).find((m) => m.id === c.field)?.unit ?? "";
  const display = (value) => (value == null ? "—" : fmt(value) + unit);
  const [window, pick] = useState("day");
  const history = useQuery({
    queryKey: ["hub-chart", owner, id, s.at],
    queryFn: () => api("hub/probes/" + id),
    enabled: !s.invalid,
  });
  const series = history.data?.[window] ?? [];
  const width = { day: 600, week: 3600, month: 21600 }[window];
  const valid = series.filter((r) => r[2]).map((r) => r[1] / r[2]);
  const values = series.flatMap(([at, sum, n], i) => [
    ...(i && at - series[i - 1][0] > Math.max(width, c.interval + width) ? [null] : []),
    n ? sum / n : null,
  ]);
  const total = series.reduce((n, v) => n + v[3], 0);
  return (
    <section className="hc-card">
      <div className="hc-row">
        <strong>{c.name}</strong>
        <b data-bad={s.active || s.invalid}>
          {s.invalid
            ? "원본 변경"
            : s.active
              ? "경보 · " + display(s.value)
              : s.at
                ? display(s.value)
                : "측정 대기"}
        </b>
        <button
          title="지금 측정"
          aria-label={c.name + " 지금 측정"}
          onClick={() => perform(() => write("probes/" + id + "/check"), "측정했습니다.")}
        >
          <RefreshCw size={13} />
        </button>
        <Remove
          label={c.name}
          confirm
          onClick={() =>
            perform(() => write("probes/" + id, undefined, "DELETE"), "측정 규칙과 기록을 삭제했습니다.")
          }
        />
      </div>
      <small>
        {date(s.at)} · {c.interval / 60}분 주기 ·{" "}
        {["above", "below"].includes(c.mode) ? display(c.threshold) + " " : ""}
        {modes[c.mode]}
        {c.minutes ? " " + c.minutes + "분 지속" : ""}
        {c.discord ? " · Discord" : ""}
        {c.preset ? " · " + c.preset : ""}
      </small>
      {s.invalid ? (
        <p>원본 위젯이 변경됐습니다. 새 규칙을 등록하세요.</p>
      ) : (
        <>
          <div className="hc-row">
            {[
              ["day", "24시간"],
              ["week", "7일"],
              ["month", "30일"],
            ].map(([v, label]) => (
              <button key={v} aria-pressed={window === v} onClick={() => pick(v)}>
                {label}
              </button>
            ))}
            <small>{total}회 측정</small>
          </div>
          {history.error ? (
            <p role="alert">{history.error.message}</p>
          ) : valid.length >= 2 ? (
            <>
              <Trend label={c.name + " 추이"} values={values} />
              <small>
                {width / 60}분 평균 · 최저 {display(Math.min(...valid))} · 최고 {display(Math.max(...valid))}
              </small>
              <details>
                <summary>구간별 측정값</summary>
                <div className="hc-list">
                  {series
                    .slice()
                    .reverse()
                    .map(([at, sum, n, total]) => (
                      <div className="hc-row" key={at}>
                        <small>{date(at)}</small>
                        <strong>{n ? display(sum / n) : "응답 없음"}</strong>
                        <small>
                          {n}/{total}{tr("회")}
                        </small>
                      </div>
                    ))}
                </div>
              </details>
            </>
          ) : (
            <small>
              {valid.length
                ? "첫 구간 평균 " + display(valid[0]) + " · 다음 구간부터 그래프가 나타납니다."
                : "수집된 값이 없습니다."}
            </small>
          )}
        </>
      )}
    </section>
  );
}
export function Automation() {
  const h = useCenter(),
    client = useQueryClient();
  const [widget, select] = useState(""),
    [field, pick] = useState(""),
    [mode, change] = useState("record"),
    [show, display] = useState(""),
    [preset, apply] = useState("");
  const options = h.widgets.filter((w) => metrics(w).length);
  const selected = options.find((w) => w.id === widget),
    items = metrics(selected);
  const alarm = mode !== "record",
    criterion = items.find((i) => i.id === field);
  async function submit(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const config = {
      name: String(data.get("name")).trim() || (selected.name + " · " + criterion.name).slice(0, 80),
      widget,
      field,
      mode,
      threshold: Number(data.get("threshold")),
      minutes: Number(data.get("minutes")),
      interval: Number(data.get("interval")),
      show: alarm ? show : "",
      preset: alarm ? preset : "",
      discord: data.has("discord"),
    };
    await h.perform(async () => {
      const { id } = await write("probes", config);
      try {
        await write("probes/" + id + "/check");
      } catch (error) {
        if (error.status !== 409) throw error;
      }
    }, "지표 기록을 시작했습니다.");
  }
  async function webhook(url) {
    await h.perform(
      async () => {
        await write("discord", { url }, "PUT");
        await client.invalidateQueries({ queryKey: ["hub", h.owner] });
      },
      url ? "Discord를 연결했습니다." : "Discord 연결을 해제했습니다.",
    );
  }
  return (
    <>
      <h3>{tr("기록과 자동화")}</h3>
      {h.probes.map((p) => (
        <ProbeView row={p} key={p.id} />
      ))}
      <details open={!h.probes.length || undefined}>
        <summary>{tr("측정 규칙 추가")}</summary>
        <small>
          숫자 항목을 선택하면 최대 30일간 서버에 기록됩니다. 조건을 설정하면 경보와 복구 시 각각 한 번
          알립니다.
        </small>
        {options.length ? (
          <form className="hc-column" onSubmit={submit}>
            <label>
              규칙 이름
              <input name="name" maxLength={80} placeholder="위젯과 항목 이름 사용" />
            </label>
            <div className="hc-pair">
              <Picker
                label="기록할 위젯"
                items={options}
                value={widget}
                onChange={(v) => {
                  select(v);
                  pick(metrics(options.find((w) => w.id === v))[0]?.id || "");
                }}
              />
              <Picker label="측정 항목" items={items} value={field} onChange={pick} />
            </div>
            <div className="hc-pair">
              <label>
                수집 주기
                <select name="interval">
                  {[1, 5, 10, 30, 60].map((v) => (
                    <option key={v} value={v * 60}>
                      {v}{tr("분")}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                알림 조건
                <select value={mode} onChange={(e) => change(e.target.value)}>
                  {Object.entries(modes).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {alarm && (
              <>
                <div className="hc-pair">
                  {mode !== "unavailable" && (
                    <label>
                      {tr("기준값")}{criterion?.unit ? " (" + criterion.unit + ")" : ""}
                      <input name="threshold" required type="number" defaultValue="85" step="any" />
                    </label>
                  )}
                  <label>
                    유지 시간 (분)
                    <input type="number" name="minutes" min="0" max="1440" defaultValue="0" required />
                  </label>
                </div>
                <small>경보가 유지되는 동안 북마크에 임시로 표시할 항목을 선택하세요.</small>
                <div className="hc-pair">
                  <Picker
                    label="표시할 위젯"
                    value={show}
                    items={h.widgets}
                    onChange={display}
                    placeholder={tr("변경 없음")}
                  />
                  <Picker
                    label="배치 전환"
                    value={preset}
                    items={h.settings.presets.map((p) => ({ id: p.name, name: p.name }))}
                    onChange={apply}
                    placeholder={tr("변경 없음")}
                  />
                </div>
                {h.discord && (
                  <label>
                    <input type="checkbox" name="discord" />
                    Discord에도 알림 보내기
                  </label>
                )}
              </>
            )}
            <button disabled={!criterion} className="hc-main">
              기록 시작
            </button>
          </form>
        ) : (
          <p>숫자 항목이 있는 위젯을 먼저 추가하세요.</p>
        )}
      </details>
      <details>
        <summary>{tr("Discord 웹훅")} {h.discord ? "· 연결됨" : ""}</summary>
        <form
          className="hc-column"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            await webhook(new FormData(form).get("url"));
            form.reset();
          }}
        >
          <label>
            웹훅 주소
            <input
              type="password"
              name="url"
              required
              autoComplete="off"
              placeholder="https://discord.com/api/webhooks/…"
            />
          </label>
          <small>Discord를 선택한 규칙의 이름, 상태와 측정값이 해당 채널로 전송됩니다.</small>
          <button>웹훅 저장</button>
          {h.discord && (
            <button type="button" onClick={() => webhook("")}>
              {tr("연결 해제")}
            </button>
          )}
        </form>
      </details>
    </>
  );
}
