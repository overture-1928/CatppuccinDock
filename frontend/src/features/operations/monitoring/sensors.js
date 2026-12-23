export const kinds = {
  temperature: ["온도", "°C"],
  humidity: ["습도", "%"],
  light: ["조명", ""],
  noise: ["소음", "dB"],
  lux: ["조도", "lx"],
  watts: ["콘센트", "W"],
  solar: ["태양광 발전", "W"],
  load: ["집 전체 소비", "W"],
  battery: ["저장 전력", "Wh"],
  forecast: ["시간별 예상 발전", "W"],
  water: ["누적 수도", "L"],
  washer: ["세탁기", "W"],
  dryer: ["건조기", "W"],
  moisture: ["토양 수분", "%"],
  media: ["음악 기기", ""],
  charge: ["충전 전력", "W"],
  state: ["동작 상태", ""],
};
export const typeItems = Object.entries(kinds).map(([id, [name, unit]]) => ({
  id,
  name: name + (unit ? " · " + unit : ""),
}));
export const display = (s, v) =>
  !v
    ? "—"
    : s.type === "light"
      ? v.value
        ? "켜짐"
        : "꺼짐"
      : Number(v.value.toFixed(2)) + " " + kinds[s.type][1];
export function series({ home, live }) {
  const map = Object.fromEntries(
    home.sensors.map((s) => [s.id, new Map((live[s.id] || []).map(([at, value]) => [at, { at, value }]))]),
  );
  for (const r of home.readings) map[r.sensor]?.set(r.at, r);
  return Object.fromEntries(
    Object.entries(map).map(([id, v]) => [id, Array.from(v.values()).sort((a, b) => a.at - b.at)]),
  );
}
export function status(s, list, now) {
  const last = list.findLast((v) => v.at <= now);
  if (!last) return { state: "미수신" };
  const battery = list.findLast((v) => v.at <= now && v.battery != null)?.battery;
  const span = s.every * 60 * 2;
  let start = last.at;
  for (let i = list.lastIndexOf(last) - 1; i >= 0; i--) {
    const r = list[i];
    if (r.value !== last.value || start - r.at > span) break;
    start = r.at;
  }
  const fixed = last.at - start;
  return {
    last,
    battery,
    fixed,
    state:
      now - last.at > span
        ? "수신 끊김"
        : battery <= 20
          ? "배터리 낮음"
          : fixed >= Math.max(3600, span * 2)
            ? "수신 중 · 값 고정"
            : "정상",
  };
}
const avg = (a) => (a.length ? a.reduce((total, r) => total + r.value, 0) / a.length : null);
const inPeriod = (v, spans) => spans.some((r) => r.at <= v.at && v.at <= r.end);
export function standby(list, spans, now) {
  const group = (v) => inPeriod(v, spans) || new Date(v.at * 1000).getHours() < 6;
  const recent = list.filter((v) => v.at <= now && v.at > now - 86400 && group(v)),
    old = list.filter((v) => v.at <= now - 86400 && group(v));
  const before = avg(old),
    current = avg(recent);
  return { current, before, extra: current != null && before != null ? current - before : null };
}
export function opportunities(data, sensors, now, watt, hours, reserve) {
  const values = (kind) =>
    sensors
      .filter((s) => s.type === kind)
      .flatMap((s) => data[s.id])
      .sort((a, b) => a.at - b.at);
  const forecasts = values("forecast"),
    actual = values("solar").filter((v) => v.at <= now),
    load = values("load").filter((v) => v.at <= now);
  const available = Math.max(
    0,
    (values("battery").findLast((v) => v.at <= now && now - v.at <= 86400)?.value || 0) - reserve,
  );
  const hour = (t) => new Date(t * 1000).getHours();
  const history = (rows, t) => avg(rows.filter((v) => hour(v.at) === hour(t)));
  const slots = Array.from({ length: 48 }, (_, n) => {
    const start = new Date(now * 1000);
    start.setMinutes(0, 0, 0);
    const t = start.getTime() / 1000 + (n + 1) * 3600;
    const estimate = avg(forecasts.filter((v) => v.at >= t && v.at < t + 3600)),
      gen = estimate ?? history(actual, t),
      usage = history(load, t);
    return { at: t, estimated: estimate === null, net: gen != null && usage != null ? gen - usage : null };
  });
  return slots
    .flatMap(({ at }, i) => {
      const window = slots.slice(i, i + hours);
      if (window.length < hours || window.some((s) => s.net === null)) return [];
      const need = window.reduce((n, s) => n + Math.max(0, watt - s.net), 0);
      return [
        {
          at,
          estimated: window.some((s) => s.estimated),
          battery: Math.min(need, available),
          grid: Math.max(0, need - available),
        },
      ];
    })
    .sort((a, b) => a.grid - b.grid || a.battery - b.battery || a.at - b.at)
    .slice(0, 6);
}
export function water(list, spans, minutes) {
  const hours = {},
    warnings = [],
    resets = [];
  let run = 0;
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1],
      b = list[i],
      delta = b.value - a.value;
    if (delta < 0) {
      resets.push(b.at);
      run = 0;
      continue;
    }
    if (b.at <= a.at) continue;
    const gap = b.at - a.at;
    if (gap > 86400) {
      run = 0;
      continue;
    }
    let t = a.at;
    while (t < b.at) {
      const h = new Date(t * 1000);
      const bucket = t - h.getMinutes() * 60 - h.getSeconds(),
        end = Math.min(b.at, bucket + 3600);
      hours[bucket] = (hours[bucket] || 0) + (delta * (end - t)) / gap;
      t = end;
    }
    if (delta > 0 && gap <= minutes * 120 && spans.some((n) => n.at <= a.at && n.end >= b.at)) {
      if (++run === 2) warnings.push(b.at);
    } else run = 0;
  }
  return { hours, warnings, resets };
}
export function finished(list, minutes) {
  let on = false,
    first = null;
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (i && r.at - list[i - 1].at > minutes * 120) {
      on = false;
      first = null;
    }
    if (r.state === "done") {
      first = r;
      on = true;
      continue;
    }
    if (r.state === "running" || r.value >= 12) {
      on = true;
      first = null;
    } else if (on && r.value <= 4) {
      first ??= r;
    } else first = null;
  }
  const last = list.at(-1);
  return first && (first.state === "done" || last.at - first.at >= 120) ? first : null;
}
export function conflicts(records, seconds) {
  const events = records.filter((r) => r.kind === "command").sort((a, b) => a.at - b.at),
    pairs = [];
  for (let i = 1; i < events.length; i++) {
    const b = events[i];
    for (let j = i - 1; j >= 0; j--) {
      const a = events[j];
      if (b.at - a.at > seconds) break;
      if (a.sensor === b.sensor && a.on !== b.on && a.text !== b.text) {
        pairs.push({ a, b, gap: b.at - a.at });
        break;
      }
    }
  }
  return pairs;
}
