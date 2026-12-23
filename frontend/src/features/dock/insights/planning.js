import { busyRanges, clockAt, minuteOf } from "../../calendar/calendarSlots.js";
import { shift, nextDate } from "../../apps/math.js";
import { waiting } from "../panels/logic.js";

export function plan(tasks, events, prefs, { day, now, days, start, end, minutes, weekdays }) {
  const selected = [],
    skipped = [];
  const open = tasks
    .filter((t) => !t.done)
    .sort(
      (a, b) =>
        Number(!!b.important) - Number(!!a.important) || (a.due || "9999").localeCompare(b.due || "9999"),
    );
  const dates = [];
  for (let n = 0; n < days; n++) {
    const date = shift(day, n);
    if (weekdays && [0, 6].includes(new Date(date).getUTCDay())) continue;
    const ranges = busyRanges(events, date);
    dates.push({ date, ranges, from: Math.max(minuteOf(start), n ? 0 : Math.ceil(minuteOf(now) / 5) * 5) });
  }
  for (const task of open) {
    if (waiting(prefs, task, tasks).length) {
      skipped.push([task, "선행 작업 대기"]);
      continue;
    }
    if (events.some((e) => e.title === task.name && (e.day > day || (e.day === day && e.time >= now)))) {
      skipped.push([task, "이미 일정 있음"]);
      continue;
    }
    let placed = false;
    for (const d of dates) {
      const free = d.ranges.slice().sort((a, b) => a.from - b.from);
      let from = d.from;
      for (const r of free) {
        if (from + minutes <= r.from) break;
        from = Math.max(from, r.to);
      }
      if (from + minutes > minuteOf(end)) continue;
      const event = {
        day: d.date,
        time: clockAt(from),
        minutes,
        title: task.name,
        repeat: "한 번",
        place: "",
      };
      selected.push({ task, event, late: !!task.due && task.due < d.date });
      d.ranges.push({ from, to: from + minutes });
      placed = true;
      break;
    }
    if (!placed) skipped.push([task, "빈 시간 부족"]);
  }
  return { selected, skipped };
}
export function receipt(text, today) {
  const rows = text
    .normalize("NFKC")
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const date = text.match(/\b(20\d\d)[./년 -]+\s*(\d{1,2})[./월 -]+\s*(\d{1,2})/);
  const day = date && [date[1], date[2].padStart(2, "0"), date[3].padStart(2, "0")].join("-");
  let score = 0,
    amount = "";
  for (const row of rows) {
    const s = row.replace(/\s/g, "");
    if (/소계|부가세|과세|할인|거스름|공급가|거래번호|subtotal|change|vat/i.test(s)) continue;
    const n = /결제금액|받을금액|청구금액|최종|실결제|총액|grandtotal/i.test(s)
      ? 3
      : /총합|합계|총금액|total|승인금액/i.test(s)
        ? 2
        : /원$|₩/.test(s)
          ? 1
          : 0;
    const digits = row.match(/\d[\d,]*/g)?.at(-1);
    const value = Number(digits?.replaceAll(",", ""));
    if (n && n >= score && value > 0 && value <= 1e12) {
      amount = value;
      score = n;
    }
  }
  const title = (
    rows.find((r) => /^(상호|가맹점|매장명)/.test(r)) ||
    rows.find((r) => /[가-힣a-z]/i.test(r) && !/영수증|receipt|승인|카드/i.test(r)) ||
    ""
  )
    .replace(/^(상호명?|가맹점명?|매장명)\s*[:：]?\s*/, "")
    .slice(0, 200);
  const category = /카페|커피|식당|음식|피자|버거|치킨|분식|coffee/i.test(title)
    ? "식비"
    : /마트|편의점|market|cu\b/i.test(title)
      ? "생활"
      : /주유|택시|철도|교통/i.test(title)
        ? "교통"
        : "기타";
  return {
    amount,
    category,
    title,
    day: day && Number.isFinite(Date.parse(day)) && shift(day, 0) === day ? day : today,
    kind: "지출",
  };
}
export function renewals(rows, day) {
  return rows
    .filter((r) => !r.paused)
    .map((r) => ({
      ...r,
      next: nextDate(r.first, day, r.cycle === "연간" ? 12 : 1),
      monthly: r.amount / (r.cycle === "연간" ? 12 : 1),
    }))
    .sort((a, b) => a.next.localeCompare(b.next));
}
export function delivery(p, ops) {
  const data = ops?.services?.[p.server];
  const raw = data?.metrics?.[p.metric];
  const eta = String(data?.metrics?.[p.eta_metric] || "").slice(0, 10);
  const live = !data?.error && raw != null && raw !== "" && !["unknown", "unavailable"].includes(String(raw));
  const status = live ? String(raw).slice(0, 80) : p.status;
  return {
    ...p,
    status,
    eta: /^\d{4}-\d{2}-\d{2}$/.test(eta) && !data?.error ? eta : p.eta,
    live,
    done: /배송\s*완료|^delivered$/i.test(status),
  };
}
