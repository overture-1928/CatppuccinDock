import {tr} from "../../shared/lib/locale.js";
import { useState } from "react";
import { Cell } from "./Builder";
import { useCenter } from "../dock/center/useHub";
import { Readout, endpoints } from "../dock/center/Surface";
import { newKey, format } from "./core";
export function Form({ app }) {
  const h = useCenter(),
    [data, set] = useState({}),
    desk = h.forge.desk;
  if (!app) return <small>입력할 앱을 선택하세요.</small>;
  const cols = app.fields.filter((f) => !f.hidden && !["rollup", "formula"].includes(f.type));
  return (
    <div className="fg">
      <div className="fg-pair">
        {cols.map((f) => (
          <label key={f.id} style={{ gridColumn: f.wide ? "1/-1" : undefined }}>
            {f.name}
            {f.required ? " *" : ""}
            {f.hint && <small>{f.hint}</small>}
            <Cell f={f} value={data[f.id] || ""} set={(v) => set({ ...data, [f.id]: v })} all={desk.apps} />
          </label>
        ))}
      </div>
      <button
        className="hc-main"
        disabled={!cols.some((f) => data[f.id]) || cols.some((f) => f.required && !data[f.id]?.trim())}
        onClick={async () => {
          if (
            await h.forge.save({
              apps: desk.apps.map((a) =>
                a.id !== app.id ? a : { ...a, rows: [...a.rows, { id: newKey(), values: data }] },
              ),
            })
          )
            set({});
        }}
      >
        {tr("기록 제출")}
      </button>
    </div>
  );
}
export function Checklist({ id }) {
  const h = useCenter(),
    tools = h.forge.desk.tools,
    r = tools.routines.find((v) => v.id === id);
  if (!r) return <small>세션 메뉴에서 반복 체크리스트를 먼저 만드세요.</small>;
  const now = Date.now() / 1000;
  const expired = now - r.since >= 86400 * r.period,
    checks = expired ? [] : r.checks;
  function apply(changes) {
    return h.forge.save({
      tools: { ...tools, routines: tools.routines.map((i) => (i.id === id ? { ...i, ...changes } : i)) },
    });
  }
  return (
    <div className="fg">
      <small>
        {r.name} · {checks.length}/{r.items.length} · {r.period}일 주기
      </small>
      {r.items.map((v, i) => (
        <label key={i}>
          <input
            type="checkbox"
            checked={checks.includes(i)}
            onChange={(e) =>
              apply({
                since: expired ? now : r.since,
                checks: e.target.checked ? [...checks, i] : checks.filter((c) => c !== i),
              })
            }
          />
          {v}
        </label>
      ))}
      <button
        disabled={checks.length !== r.items.length}
        onClick={() => apply({ checks: [], since: now, history: [now, ...r.history].slice(0, 64) })}
      >
        완료 기록
      </button>
      {r.history.length > 0 && (
        <details>
          <summary>실행 이력 {r.history.length}{tr("건")}</summary>
          {r.history.map((t) => (
            <div key={t}>{format(t)}</div>
          ))}
        </details>
      )}
    </div>
  );
}
export function Repeat({ provider, filter }) {
  const h = useCenter(),
    [page, go] = useState(0);
  const project = h.forge.desk.tools.projects.find((p) => p.id === filter.project);
  const list = endpoints(h).filter(
    (s) =>
      (!project || project.services.includes(s.id)) &&
      (!provider || s.provider === provider) &&
      (!filter.server || filter.server === s.id),
  );
  const start = Math.min(page, Math.max(0, Math.ceil(list.length / 6) - 1)) * 6;
  return (
    <div className="fg">
      <div className="fg-pair">
        {list.slice(start, start + 6).map((s) => (
          <div key={s.id} className="lab-card">
            <Readout server={s} />
          </div>
        ))}
      </div>
      {list.length > 6 && (
        <div className="hc-row">
          <button disabled={!start} onClick={() => go(start / 6 - 1)}>
            {tr("이전")}
          </button>
          {start + 1}–{start + 6} / {list.length}
          <button disabled={start + 6 >= list.length} onClick={() => go(start / 6 + 1)}>
            {tr("다음")}
          </button>
        </div>
      )}
      {!list.length && <small>조건에 맞는 연결이 없습니다.</small>}
    </div>
  );
}
export function matches(c, filter, h) {
  const services = [c.ref, ...(c.design?.inputs || []).map((v) => v.server)];
  const w = h.board.dashboard.data?.widgets?.find((v) => v.id === c.ref);
  if (w) services.push(w.integration_id, ...(w.config.blocks || []).map((v) => v.server));
  const p = h.forge.desk.tools.projects.find((v) => v.id === filter.project);
  if (p && ["app", "form"].includes(c.kind) && !p.apps.includes(c.ref)) return false;
  if (!services.some((id) => endpoints(h).some((s) => s.id === id))) return true;
  return (
    (!filter.server || services.includes(filter.server)) &&
    (!p || services.some((id) => p.services.includes(id)))
  );
}
export function Filters({ filter, set }) {
  const h = useCenter(),
    servers = endpoints(h);
  return (
    <div className="hc-row lab-filters">
      <select
        aria-label="대시보드 서버"
        value={filter.server}
        onChange={(e) => set({ ...filter, server: e.target.value })}
      >
        <option value="">모든 서버</option>
        {servers.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <select
        aria-label="대시보드 기간"
        value={filter.days}
        onChange={(e) => set({ ...filter, days: +e.target.value })}
      >
        {[1, 7, 14, 30].map((n) => (
          <option key={n} value={n}>
            {tr("최근")} {n}{tr("일")}
          </option>
        ))}
      </select>
      <select
        aria-label="대시보드 프로젝트"
        value={filter.project}
        onChange={(e) => set({ ...filter, project: e.target.value })}
      >
        <option value="">모든 프로젝트</option>
        {h.forge.desk.tools.projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </div>
  );
}
