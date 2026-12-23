import {FormInput} from "../../../shared/ui/DateField";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../shared/lib/api";
import { write, useCenter } from "../../dock/center/useHub";
import { deploymentRows } from "../../operations/release/engineering";
export const now = () => Math.floor(Date.now() / 1000);
export const seconds = (text) => Math.floor(Date.parse(text) / 1000);
export const minutes = (s) => (s / 60).toLocaleString(displayLocale(), { maximumFractionDigits: 1 }) + "분";
export function external(text) {
  try {
    const url = new URL(text);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    /* Incomplete draft */
  }
  return "";
}
export function Link({ url, children }) {
  const href = external(url);
  return href ? (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {children} ↗
    </a>
  ) : (
    <span>{children}</span>
  );
}
export function useJournal(h) {
  return useQuery({
    queryKey: ["engineering", h?.owner],
    queryFn: () => api("hub/engineering"),
    enabled: !!h?.ready && !h?.forge.masked,
    staleTime: 30000,
    refetchInterval: 60000,
  });
}
export function Journal({ view: Component }) {
  const h = useCenter(),
    cache = useQueryClient(),
    q = useJournal(h);
  if (h.forge.masked) return <small>공유 화면에서는 기록을 숨깁니다.</small>;
  if (q.isError) return <button onClick={() => q.refetch()}>개발 기록 다시 불러오기</button>;
  if (!q.data) return <small>기록을 불러오는 중…</small>;
  function save(patch) {
    return h.perform(async () => {
      try {
        const result = await write("engineering", { ...q.data, ...patch }, "PUT");
        const key = ["engineering", h.owner];
        await cache.cancelQueries({ queryKey: key });
        cache.setQueryData(key, result);
      } catch (e) {
        q.refetch();
        throw e;
      }
    }, "개발 기록을 저장했습니다.");
  }
  return <Component h={h} data={q.data} save={save} />;
}
export function Entries({ rows, id, title, action }) {
  return (
    <label>
      {title}
      <select value={id} onChange={(e) => action(e.target.value)}>
        {rows.map((v) => (
          <option value={v.id} key={v.id}>
            {v.project} · {v.release || v.sha} · {v.env} · {v.build || v.pipeline} ·{" "}
            {new Date(v.at * 1000).toLocaleString(displayLocale())}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Text({ label, val, update, field, kind = "text", max = 150 }) {
  return (
    <label>
      {label}
      <FormInput
        aria-label={label}
        type={kind}
        min={kind === "number" ? 0 : undefined}
        step={kind === "number" ? "any" : undefined}
        maxLength={max}
        value={val[field] ?? ""}
        onChange={(e) =>
          update({
            ...val,
            [field]: kind === "number" && e.target.value !== "" ? Number(e.target.value) : e.target.value,
          })
        }
      />
    </label>
  );
}
export function DeployCalendar({ day, items, zone }) {
  const h = useCenter(),
    q = useJournal(h);
  if (!q.data || h.forge.masked) return null;
  const rows = deploymentRows(q.data.windows, day, zone);
  if (!rows.length) return null;
  const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(-2));
  return (
    <div className="hz-box">
      {rows.map((v) => {
        const overlaps = items.filter(
          (e) => e.time && mins(e.time) < mins(v.until) && mins(e.time) + e.minutes > mins(v.time),
        );
        return (
          <button
            key={v.id}
            type="button"
            onClick={() => {
              h.forge.setJump({ panel: "운영", section: "배포 시간과 임시 환경" });
              h.setPanel("운영");
            }}
          >
            {v.time}–{v.until} · {v.title}
            {overlaps.length ? " · 일정 겹침 " + overlaps.map((i) => i.title).join(", ") : ""}
          </button>
        );
      })}
    </div>
  );
}
