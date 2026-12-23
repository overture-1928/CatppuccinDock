import {region} from "./locale.js"
let timeFormatter, lastZone, lastHour12;
export function formatClock(date, clock = {}) {
  const hour12 = clock.format === '12h';
  const timeZone = clock.timezone || 'Asia/Seoul';
  if (!timeFormatter || timeZone !== lastZone || hour12 !== lastHour12) {
    timeFormatter = new Intl.DateTimeFormat(hour12 ? 'en-US' : 'en-GB', {
      hour: '2-digit', minute: '2-digit', hourCycle: hour12 ? 'h12' : 'h23', timeZone,
    });
    lastZone = timeZone;
    lastHour12 = hour12;
  }
  return timeFormatter.format(date);
}

export function formatDate(date, clock = {}) {
  return new Intl.DateTimeFormat(region(), {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    timeZone: clock.timezone || 'Asia/Seoul',
  }).format(date);
}
