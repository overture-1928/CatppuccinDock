import { shift } from "../../apps/math.js";
import { busyRanges, minuteOf as minute, clockAt as clock } from "../../calendar/calendarSlots.js";
import { impacted } from "./rules.js";

export function forecast(rows, limit) {
  const series = rows
    .filter(([t, n]) => Number.isFinite(t) && Number.isFinite(n))
    .sort((a, b) => a[0] - b[0]);
  if (series.length < 3) return null;
  const mean = series.reduce((sum, r) => sum + r[0], 0) / series.length;
  const den = series.reduce((sum, [x]) => sum + (x - mean) ** 2, 0);
  if (!den) return null;
  const slope = (86400 * series.reduce((sum, [x, y]) => sum + (x - mean) * y, 0)) / den;
  const current = series.at(-1)[1];
  return {
    slope,
    current,
    days: current >= limit ? 0 : slope > 0 ? Math.ceil((limit - current) / slope) : null,
  };
}
export function clusters(services, deps) {
  const failed = services.filter((r) => r.error),
    all = new Set(failed.map((s) => s.id)),
    pending = new Set(all),
    out = [];
  for (const s of failed) {
    if (!pending.delete(s.id)) continue;
    const ids = new Set([s.id]);
    for (const id of ids)
      for (const k of [...impacted(deps, id), ...impacted(deps, id, true)]) if (pending.delete(k)) ids.add(k);
    const rows = failed.filter((s) => ids.has(s.id));
    const roots = rows.filter((r) => ![...impacted(deps, r.id, true)].some((id) => all.has(id)));
    out.push({ rows, roots });
  }
  return out;
}
export function parseRule(text) {
  const down = /장애|중단|응답\s*없|다운/.test(text);
  const amount = text.match(/(\d+(?:\.\d+)?)\s*%?\s*(이상|이하|>=|<=)/);
  const minutes = text.match(/(\d+)\s*(분|시간)/);
  if (!down && !amount) return null;
  const duration = minutes ? Number(minutes[1]) * (minutes[2] === "시간" ? 60 : 1) : 0;
  if (duration > 1440) return null;
  return {
    mode: down ? "unavailable" : /이하|<=/.test(amount[2]) ? "below" : "above",
    threshold: down ? 0 : Number(amount[1]),
    minutes: duration,
    interval: 60,
  };
}
export function simulate(rows, rule, width) {
  let since = null,
    previous = null,
    active = false,
    results = [];
  for (const [at, total, n, count] of rows) {
    if (previous != null && at - previous > width * 1.5) {
      since = null;
      active = false;
    }
    previous = at;
    if (!n && active && rule.mode !== "unavailable") continue;
    const meets =
      rule.mode === "unavailable"
        ? count > 0 && !n
        : n > 0 && (rule.mode === "above" ? total / n >= rule.threshold : total / n <= rule.threshold);
    if (!meets) {
      active = false;
      since = null;
      continue;
    }
    since ??= at;
    if (!active && at - since >= rule.minutes * 60) {
      results.push(at);
      active = true;
    }
  }
  return results;
}
export function freeSlots(events, start, minutes, first, last, now = "00:00") {
  if (!start || !first || !last || !Number.isInteger(minutes) || minutes < 5 || minutes > 720) return [];
  const slots = [];
  for (let i = 0; i < 7 && slots.length < 14; i++) {
    const day = shift(start, i);
    if(day.startsWith("+"))break;
    const busy = busyRanges(events, day).map(({from,to})=>[from,to]);
    for (
      let n = Math.max(i ? 0 : minute(now), minute(first));
      n + minutes <= minute(last) && slots.length < 14;
    ) {
      const match = busy.find(([a, b]) => n < b && n + minutes > a);
      if (match) n = match[1];
      else {
        slots.push({ day, time: clock(n), minutes });
        n += minutes;
      }
    }
  }
  return slots;
}
