export function calendarDate(date, timezone = 'Asia/Seoul') {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(date);
  const read = key => Number(parts.find(part => part.type === key).value);
  return { year: read('year'), month: read('month'), day: read('day') };
}
export function monthDays(year, month) {
  const first = new Date(0);
  first.setUTCFullYear(year, month - 1, 1);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(first);
    date.setUTCDate(1 - first.getUTCDay() + index);
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), key: date.toISOString().slice(0, 10) };
  });
}

export const DAY = 86400000;
export const shift = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
export function months(day, n) {
  const d = new Date(day);
  const date = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(date, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString().slice(0, 10);
}

// ISO calendar days are independent of the browser's time zone. Keep the
// selection inside the same four-digit year range as the task date field.
export function calendarStep(day, key, year = false) {
  const weekday = new Date(day).getUTCDay();
  const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday };
  const period = year ? 12 : 1;
  let next;
  if (key === "PageUp" || key === "PageDown") next = months(day, key === "PageUp" ? -period : period);
  else if (Object.hasOwn(offsets, key)) next = shift(day, offsets[key]);
  else return null;
  return next.startsWith("+") || next < "0001-01-01" ? day : next;
}

export function dueChoices(today) {
  const weekday = new Date(today).getUTCDay();
  return [
    ["오늘", today],
    ["내일", shift(today, 1)],
    ["다음 월요일", shift(today, (8 - weekday) % 7 || 7)],
    ["기한 없음", ""],
  ].filter(([, date], i, choices) => choices.findIndex(([, value]) => value === date) === i);
}
