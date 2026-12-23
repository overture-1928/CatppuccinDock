import { months, occurs, onDay, shift } from "../apps/math.js";

export const minuteOf = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const clockAt = (n) =>
  String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");

const validDay = (day) =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  day >= "0001-01-01" &&
  Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().slice(0, 10) === day;

// Offsets use local wall-clock minutes, as do saved calendar entries.
export function busyRanges(events, day, omitId, includeNext = false) {
  if (!validDay(day)) return [];
  const ranges = [];
  for (const offset of includeNext ? [-1, 0, 1] : [-1, 0]) {
    const date = shift(day, offset);
    if (!validDay(date)) continue;
    for (const source of events) {
      if (omitId && source.id === omitId) continue;
      const event = onDay(source, date);
      if (!event) continue;
      const from = minuteOf(event.time) + offset * 1440;
      const to = from + event.minutes;
      if (!includeNext && to <= 0) continue;
      ranges.push({ from, to, event, date });
    }
  }
  return ranges.sort((a, b) => a.from - b.from);
}

function datesToCheck(draft, selected) {
  if (draft.repeat === "한 번") return [draft.day];
  // Always calculate a monthly occurrence from the original date. February
  // should not move subsequent occurrences of the 31st to the 28th.
  const anchor = selected && validDay(selected) && occurs(draft, selected) ? selected : draft.day;
  const delta =
    (Number(anchor.slice(0, 4)) - Number(draft.day.slice(0, 4))) * 12 +
    Number(anchor.slice(5, 7)) -
    Number(draft.day.slice(5, 7));
  const days = [];
  const exceptions = draft.exceptions || {};
  const count = 6 + Object.keys(exceptions).length;
  for (let i = 0; i < count && days.length < 6; i++) {
    const day = draft.repeat === "매월" ? months(draft.day, delta + i) : shift(anchor, i * 7);
    if (!validDay(day)) break;
    if (!Object.hasOwn(exceptions, day)) days.push(day);
  }
  return days;
}

export function calendarReview(events, draft, { omitId, selected, buffer = 0, today, now } = {}) {
  const { day, time, minutes } = draft;
  if (
    !validDay(day) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > 1440
  )
    return null;
  const days = datesToCheck(draft, selected);
  if (!days.length) return null;
  const at = minuteOf(time);
  const conflicts = [],
    blocked = [];
  for (const date of days) {
    for (const range of busyRanges(events, date, omitId, true)) {
      const { from, to, event } = range;
      // A proposed start is blocked strictly between these boundaries.
      const lower = from - minutes - buffer,
        upper = to + buffer;
      if (upper <= 0 || lower >= 1440) continue;
      blocked.push([lower, upper]);
      if (lower < at && at < upper) {
        conflicts.push({ day: date, sourceDay: range.date, event, overlap: from < at + minutes && at < to });
      }
    }
  }
  const earliest = now && today === days[0] ? minuteOf(now) : 0;
  // Merge forbidden start ranges without closing legal touching endpoints.
  const merged = [];
  for (const [from, to] of blocked.sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && last[1] > from) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  const alternatives = [];
  let index = 0;
  const latest = Math.min(1439, Math.max(1440 - minutes, at));
  const step = Math.max(15, Math.min(60, minutes));
  for (let pos = Math.ceil(earliest / 5) * 5; pos <= latest; pos += 5) {
    while (merged[index] && merged[index][1] <= pos) index++;
    if (pos === at || (merged[index] && pos > merged[index][0])) continue;
    alternatives.push(pos);
  }
  const slots = [];
  // Prefer nearby alternatives after the requested start, with at least
  // one earlier option when available.
  const choose = (pos) => {
    if (pos !== undefined && slots.every((t) => Math.abs(t - pos) >= step)) slots.push(pos);
  };
  choose(alternatives.find((pos) => pos > at));
  choose(alternatives.findLast((pos) => pos < at));
  for (const pos of alternatives.sort((a, b) => Math.abs(a - at) - Math.abs(b - at) || b - a)) {
    if (slots.length >= 4) break;
    choose(pos);
  }
  return { days, conflicts, slots: slots.sort((a, b) => a - b).map(clockAt) };
}
