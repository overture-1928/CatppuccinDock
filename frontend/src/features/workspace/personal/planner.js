import { busyRanges, minuteOf, clockAt } from "../../calendar/calendarSlots.js";
import { shift, changeOccurrence, onDay, DAY } from "../../apps/math.js";
export function openings(rows, day, start, end, buffer, minimum) {
  const occupied = busyRanges(rows, day, null, true);
  const slots = [];
  let cursor = start;
  for (const busy of occupied) {
    const stop = Math.min(busy.from - buffer, end);
    if (stop - cursor >= minimum) slots.push([cursor, stop]);
    cursor = Math.max(cursor, busy.to + buffer);
  }
  if (end - cursor >= minimum) slots.push([cursor, end]);
  return slots;
}
export function replan(rows, source, day, time, target, selected, moves, uid) {
  const original = rows.find((r) => r.id === target);
  const focused = original && onDay(original, source);
  if (!focused || !day || !time) return null;
  const delta =
    ((Date.parse(day) - Date.parse(source)) / DAY) * 1440 + minuteOf(time) - minuteOf(focused.time);
  if (!Number.isFinite(delta)) return null;
  const changed = [],
    extra = [];
  const plan = rows
    .map((row) => {
      if (row.id !== target && !selected.includes(row.id)) return row;
      const r = onDay(row, source);
      if (!r) return row;
      const total = minuteOf(r.time) + delta;
      const day = shift(source, Math.floor(total / 1440)),
        time = clockAt(((total % 1440) + 1440) % 1440);
      const piece = { time, title: r.title, minutes: r.minutes, place: r.place || "" };
      let next;
      if (row.repeat === "한 번") next = { ...row, day, time };
      else if (day === source) next = changeOccurrence(row, source, piece);
      else {
        next = changeOccurrence(row, source, null);
        extra.push({ ...piece, day, id: uid(), repeat: "한 번" });
      }
      changed.push({
        id: r.id,
        result: next.exceptions?.[source] === null ? extra.at(-1).id : r.id,
        title: r.title,
        before: r.time,
        time,
        day,
        minutes: r.minutes,
      });
      return next;
    })
    .concat(extra);
  const warnings = [];
  for (const r of changed) {
    const spec = moves[r.id] || { after: [], travel: 0 },
      at = minuteOf(r.time);
    const range = busyRanges(plan, r.day, null, true).filter(
      (v) => v.event.id !== r.result || v.date !== r.day,
    );
    for (const other of range) {
      if (other.from < at + r.minutes && other.to > at)
        warnings.push(r.title + " · 겹침 · " + other.event.title);
      else if (other.to <= at && other.to > at - spec.travel)
        warnings.push(
          r.title +
            " · " +
            other.event.title +
            " 뒤 이동 " +
            (at - other.to) +
            "분 / 필요 " +
            spec.travel +
            "분",
        );
    }
    for (const key of spec.after) {
      const related = changed.find((c) => c.id === key);
      const row = plan.find((v) => v.id === (related?.result || key));
      const depDay = related?.day || (row?.repeat === "한 번" ? row.day : source);
      const event = row && onDay(row, depDay);
      if (
        !event ||
        Date.parse(depDay) + (minuteOf(event.time) + event.minutes + spec.travel) * 60000 >
          Date.parse(r.day) + at * 60000
      )
        warnings.push(r.title + " · 선행 일정 확인 · " + (row?.title || "연결 끊김"));
    }
  }
  return { changed, warnings: [...new Set(warnings)], plan };
}

const formats = new Map();
export function atZone(ms, zone) {
  if (!formats.has(zone))
    formats.set(
      zone,
      new Intl.DateTimeFormat("en-CA", {
        timeZone: zone,
        hourCycle: "h23",
        hour: "2-digit",
        minute: "2-digit",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }),
    );
  const map = Object.fromEntries(
    formats
      .get(zone)
      .formatToParts(ms)
      .map((p) => [p.type, p.value]),
  );
  const day = map.year + "-" + map.month + "-" + map.day,
    time = map.hour + ":" + map.minute;
  return { day, time, offset: Math.round((Date.parse(day + "T" + time + "Z") - ms) / 60000) };
}
export function instant(day, time, zone) {
  const base = Date.parse(day + "T" + time + "Z");
  if (!Number.isFinite(base)) return null;
  for (const offset of new Set([-1, 0, 1].map((n) => atZone(base + n * DAY, zone).offset))) {
    const ms = base - offset * 60000,
      local = atZone(ms, zone);
    if (local.day === day && local.time === time) return ms;
  }
  return null;
}
export function teamTime(day, time, zone, cities) {
  const point = instant(day, time, zone);
  if (point === null) return null;
  return cities.map((c) => {
    const v = atZone(point, c.zone),
      m = minuteOf(v.time),
      a = minuteOf(c.start),
      b = minuteOf(c.end);
    return { ...v, zone: c.zone, working: a <= b ? m >= a && m < b : m >= a || m < b };
  });
}
export function teamSlots(day, zone, cities) {
  const slots = [];
  for (let i = 0; i < 1440; i += 30) {
    const time = clockAt(i),
      start = teamTime(day, time, zone, cities);
    if (
      start?.every((v) => v.working) &&
      teamTime(day, clockAt(i + 29), zone, cities)?.every((v) => v.working)
    )
      slots.push(time);
  }
  return slots;
}
export function distribution(estimates, kind) {
  const rows = Object.values(estimates).filter(
    (v) => v.spent > 0 && v.kind.trim().toLowerCase() === kind.trim().toLowerCase(),
  );
  const quantile = (values, p) => values.sort((a, b) => a - b)[Math.round(p * (values.length - 1))];
  const actual = rows.map((v) => v.spent),
    ratio = rows.map((v) => v.spent / v.planned);
  return rows.length
    ? {
        n: rows.length,
        low: quantile(actual, 0.25),
        high: quantile(actual, 0.75),
        factor: quantile(ratio, 0.5),
      }
    : null;
}

// Resource-constrained earliest-start scheduling with a serial queue per assigned person.
export function timeline(rows, work, order = []) {
  const pending = new Map(rows.filter((v) => v.stage !== "완료").map((v) => [v.id, v]));
  const complete = new Map(rows.filter((v) => v.stage === "완료").map((v) => [v.id, { end: 0 }]));
  const assigned = new Map(),
    result = [];
  const rank = new Map(order.map((key, i) => [key, i]));
  const byEnd = (a, b) => b.end - a.end;
  const spec = new Map(
    [...pending].map(([id]) => [id, { assignee: "", after: [], minutes: 60, ...work[id] }]),
  );
  while (pending.size) {
    let best;
    for (const [id, r] of pending) {
      const info = spec.get(id),
        deps = info.after.map((k) => complete.get(k));
      if (deps.some((v) => !v)) continue;
      const prior = assigned.get(info.assignee);
      if (prior) deps.push(prior);
      const parent = deps.sort(byEnd)[0],
        start = parent?.end || 0;
      const priority = rank.get(id) ?? rows.length;
      if (!best || best.start > start || (best.start === start && best.priority > priority))
        best = {
          id,
          title: r.title,
          start,
          end: start + info.minutes,
          parent: parent?.id,
          priority,
          assignee: info.assignee,
          blocked: info.blocked,
        };
    }
    if (!best) break;
    complete.set(best.id, best);
    pending.delete(best.id);
    if (best.assignee) assigned.set(best.assignee, best);
    result.push(best);
  }
  const end = [...result].sort(byEnd)[0]?.end || 0,
    critical = new Set();
  for (const finish of result.filter((v) => v.end === end))
    for (let v = finish; v?.id; v = complete.get(v.parent)) critical.add(v.id);
  return { result, critical, end, unresolved: [...pending.values()] };
}
