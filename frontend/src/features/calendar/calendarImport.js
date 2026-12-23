import { dayAt } from "../../shared/lib/planner.js";

export const calendarBytes = 1024 * 1024;

function utcMillis(iso) {
  const value = Date.parse(iso + "Z");
  if (!Number.isFinite(value) || new Date(value).toISOString().slice(0, 19) !== iso || iso.startsWith("0000"))
    return null;
  return value;
}

// Convert an IANA wall time without applying the browser's own time zone.
// Round-trip verification rejects nonexistent spring-forward times.
export function wallTime(utc, tzid) {
  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone: tzid,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  let guess = utc;
  for (let i = 0; i < 4; i++) {
    const fields = Object.fromEntries(format.formatToParts(guess).map((part) => [part.type, part.value]));
    const actual = utcMillis(
      fields.year +
        "-" +
        fields.month +
        "-" +
        fields.day +
        "T" +
        fields.hour +
        ":" +
        fields.minute +
        ":" +
        fields.second,
    );
    if (actual === null) return null;
    if (actual === utc) return guess;
    guess += utc - actual;
  }
  return null;
}

function dateOf(field, zone, asEvent = false) {
  const parts = field?.value.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/);
  if (!parts) return null;
  const [, y, m, d, h = "00", min = "00", sec = "00", z] = parts;
  const date = y + "-" + m + "-" + d;
  const utc = utcMillis(date + "T" + h + ":" + min + ":" + sec);
  if (utc === null) return null;
  const timed = !!parts[4];
  if (!timed) return { due: date, timed };
  const tzid = field.params.match(/;TZID=(?:"([^"]+)"|([^;]+))/i);
  if (!z && !tzid)
    return asEvent
      ? { due: date, timed, time: h + ":" + min, instant: utc, floating: true }
      : { due: date, timed };
  if (z && tzid) return null;
  try {
    const instant = z ? utc : wallTime(utc, tzid[1] || tzid[2]);
    if (instant === null) return null;
    const due = dayAt(new Date(instant), zone);
    if (!asEvent) return { due, timed };
    const time = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(instant);
    return { due, timed, time, instant, floating: false };
  } catch {
    return null;
  }
}

function durationOf(fields, start, zone) {
  if (fields.has("DTEND")) {
    const end = dateOf(fields.get("DTEND"), zone, true);
    if (!end?.timed || end.floating !== start.floating) return null;
    return (end.instant - start.instant) / 60000;
  }
  if (!fields.has("DURATION")) return 60;
  if (fields.get("DURATION").value === "P1D") return 1440;
  const parts = fields.get("DURATION").value.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  return parts ? Number(parts[1] || 0) * 60 + Number(parts[2] || 0) + Number(parts[3] || 0) / 60 : null;
}

function candidate(fields, kind, zone, asEvent) {
  const status = fields.get("STATUS")?.value.toUpperCase();
  if (["CANCELLED", "COMPLETED"].includes(status) || fields.has("COMPLETED")) return "완료·취소";
  if (["RRULE", "RDATE", "RECURRENCE-ID", "EXRULE", "EXDATE"].some((k) => fields.has(k))) return "반복 일정";
  if (asEvent && kind !== "VEVENT") return "할 일";
  const date = dateOf((kind === "VTODO" && fields.get("DUE")) || fields.get("DTSTART"), zone, asEvent);
  if (!date) return "날짜·시간대 확인 필요";
  const title = fields.get("SUMMARY");
  if (!title || /;ENCODING=/i.test(title.params)) return "제목 확인 필요";
  const name = title.value.replace(/\\([nN,;\\])/g, (_, ch) => (/[nN]/.test(ch) ? " " : ch)).trim();
  // eslint-disable-next-line no-control-regex
  if (!name || Array.from(name).length > 160 || /[\x00-\x1f]/.test(name)) return "제목 확인 필요";
  if (asEvent) {
    if (!date.timed) return "종일 일정";
    const minutes = durationOf(fields, date, zone);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return "소요 시간 확인 필요";
    return {
      name,
      due: date.due,
      time: date.time,
      minutes,
      assumed: !fields.has("DTEND") && !fields.has("DURATION"),
    };
  }
  return { ...date, name, important: /^[1-4]$/.test(fields.get("PRIORITY")?.value || "") };
}

export function parseCalendar(text, zone = "Asia/Seoul", asEvent = false) {
  const error = new Error("올바른 iCalendar(.ics) 파일을 선택하세요.");
  const stack = [],
    rows = [],
    skipped = {};
  let fields,
    calendar = false,
    total = 0;
  const lines = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n");
  for (const line of lines) {
    if (!line.trim()) continue;
    const at = line.indexOf(":");
    if (at < 1) throw error;
    const header = line.slice(0, at);
    const key = header.split(";", 1)[0].toUpperCase(),
      value = line.slice(at + 1);
    if (key === "BEGIN") {
      const type = value.trim().toUpperCase();
      if (!stack.length) {
        if (type !== "VCALENDAR") throw error;
        calendar = true;
      }
      if (stack.length === 1 && ["VEVENT", "VTODO"].includes(type)) {
        if (++total > 2000) throw Error("일정 2,000개 이하의 파일을 선택하세요.");
        fields = new Map();
      }
      stack.push(type);
      continue;
    }
    if (key === "END") {
      const type = stack.pop();
      if (type !== value.trim().toUpperCase()) throw error;
      if (stack.length === 1 && fields) {
        const row = candidate(fields, type, zone, asEvent);
        if (typeof row === "string") skipped[row] = (skipped[row] || 0) + 1;
        else rows.push(row);
        fields = undefined;
      }
      continue;
    }
    if (!stack.length) throw error;
    // Ignore alarms, descriptions, attachments, organizer data and external URLs.
    if (fields && stack.length === 2) fields.set(key, { value, params: header.slice(key.length) });
  }
  if (!calendar || stack.length) throw error;
  return { rows, skipped };
}

export function uniqueTasks(rows, tasks) {
  const key = (row) => JSON.stringify([row.due, row.name.trim()]);
  const seen = new Set(tasks.map(key));
  return rows.filter((row) => {
    if (seen.has(key(row))) return false;
    seen.add(key(row));
    return true;
  });
}
