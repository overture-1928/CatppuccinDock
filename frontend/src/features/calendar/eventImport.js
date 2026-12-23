// Local minute ranges include midnight crossings. Index recurrences by weekday
// or day of month, without materializing every occurrence in the file's range.
const DAY = 86400000;
const at = (day) => Date.parse(day) / DAY;
const weekday = (n) => ((n % 7) + 7) % 7;
const minute = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const key = (day, time, name) => JSON.stringify([day, time, name.trim()]);
export function planEvents(rows, existing) {
  const dated = new Map(),
    weekly = new Map(),
    monthly = new Map();
  for (const event of existing) {
    const n = at(event.day);
    const [index, k] =
      event.repeat === "매주"
        ? [weekly, weekday(n)]
        : event.repeat === "매월"
          ? [monthly, Number(event.day.slice(8))]
          : [dated, n];
    if (!index.has(k)) index.set(k, []);
    index.get(k).push({ n, event, start: minute(event.time) });
  }
  function* near(n) {
    const date = new Date(n * DAY),
      following = new Date((n + 1) * DAY);
    yield* dated.get(n) ?? [];
    yield* weekly.get(weekday(n)) ?? [];
    const day = date.getUTCDate();
    // The calendar clamps end-of-month recurrences to the last available day.
    for (let i = day; i <= (following.getUTCDate() === 1 ? 31 : day); i++) yield* monthly.get(i) ?? [];
  }
  const conflicts = new Set(),
    seen = new Set(),
    spans = [];
  const available = rows.filter((row) => {
    const id = key(row.due, row.time, row.name);
    if (seen.has(id)) return false;
    seen.add(id);
    const day = at(row.due),
      start = minute(row.time);
    let overlap = false;
    for (const delta of [0, -1, 1]) {
      if (delta === 1 && start + row.minutes <= 1440) continue;
      for (const prior of near(day + delta)) {
        if (prior.n > day + delta) continue;
        const override = prior.event.exceptions?.[new Date((day + delta) * DAY).toISOString().slice(0, 10)];
        if (override === null) continue;
        const value = override || prior.event;
        const from = (override ? minute(value.time) : prior.start) + delta * 1440;
        if (from === start && value.title.trim() === row.name.trim()) return false;
        if (from < start + row.minutes && start < from + value.minutes) overlap = true;
        if (overlap && delta !== 0) break;
      }
      if (overlap) break;
    }
    if (overlap) conflicts.add(row);
    const pos = day * 1440 + start;
    spans.push({ at: pos, end: pos + row.minutes, row });
    return true;
  });
  let furthest;
  for (const interval of spans.sort((a, b) => a.at - b.at)) {
    if (furthest && interval.at < furthest.end) {
      conflicts.add(furthest.row);
      conflicts.add(interval.row);
    }
    if (!furthest || interval.end > furthest.end) furthest = interval;
  }
  return { available, conflicts };
}
