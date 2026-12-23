import { shift, months, nextDate } from "../../apps/math.js";
const clean = (s) => s.trim().toLowerCase().replace(/\s+/g, "");
function amount(s) {
  const t = s.trim().replace(/[,₩원 ]/g, "");
  return !t ? 0 : /^[+-]?\d+$/.test(t) && Math.abs(+t) <= 10 ** 12 ? +t : NaN;
}
export function reconcile(data, map, bank, ledger, subs) {
  const [columns, ...rows] = data;
  const seen = new Set(),
    used = new Set();
  const indexed = new Map(ledger.filter((v) => v.bank === bank && v.reference).map((v) => [v.reference, v]));
  return rows.map((row, index) => {
    const value = (key) => (row[columns.indexOf(map[key])] || "").trim();
    const title = value("title"),
      raw = value("date"),
      ref = value("reference");
    const parsed = raw.match(/^(\d{4})[.\-/]?(\d\d?)[.\-/]?(\d\d?)(?:\s|T|$)/);
    const day = parsed ? parsed[1] + "-" + parsed[2].padStart(2, "0") + "-" + parsed[3].padStart(2, "0") : "";
    const delta = map.amount ? amount(value("amount")) : amount(value("income")) - amount(value("out"));
    const kind = delta < 0 ? "지출" : "수입";
    const key = ref || [day, title, delta].join("/");
    const entry = { title, bank, day, kind, amount: Math.abs(delta), category: "통장", reference: ref };
    const invalid =
      !day ||
      !Number.isFinite(Date.parse(day)) ||
      shift(day, 0) !== day ||
      !title ||
      !Number.isSafeInteger(delta) ||
      !delta ||
      ref.length > 200 ||
      title.length > 200;
    if (invalid) return { index, title: raw + " · " + title, issue: "날짜, 내용 또는 원 단위 금액 오류" };
    const repeated = seen.has(key);
    seen.add(key);
    const existing = ref && indexed.get(ref);
    if (existing)
      return {
        index,
        entry,
        issue:
          existing.amount === entry.amount && existing.kind === kind && existing.day === day
            ? "가져온 거래 번호"
            : "같은 거래 번호의 금액 또는 날짜가 다름",
      };
    const candidates = ledger.filter((v) => v.day === day && v.amount === entry.amount);
    const same = candidates.filter(
      (v) =>
        v.kind === kind && clean(v.title) === clean(title) && (!v.bank || v.bank === bank) && !used.has(v.id),
    );
    const matched = same.length === 1 ? same[0] : null;
    if (matched) used.add(matched.id);
    const transfer = candidates.find(
      (v) => v.bank && v.bank !== bank && v.kind !== kind && v.kind !== "예산",
    );
    const subscription =
      kind === "지출" &&
      subs.find(
        (v) =>
          !v.paused &&
          v.amount === entry.amount &&
          nextDate(v.first, day, v.cycle === "월간" ? 1 : 12) === day,
      );
    if (subscription) entry.category = "구독";
    if (transfer) entry.category = "이체";
    const reason = repeated
      ? "파일 내 중복 후보"
      : matched
        ? "기존 내역 일치"
        : transfer
          ? "다른 통장 이체 후보"
          : subscription
            ? "정기 결제 후보"
            : candidates.length
              ? "날짜·금액 일치 후보"
              : "새 내역";
    return {
      entry,
      index,
      reason,
      detail:
        matched?.title ||
        transfer?.title ||
        subscription?.title ||
        candidates
          .map((r) => r.title)
          .slice(0, 3)
          .join(", "),
      uncertain: repeated || (!matched && (!!transfer || !!subscription || !!candidates.length)),
      add: !repeated && !matched && !transfer && !subscription && !candidates.length,
    };
  });
}
export function cash(account, until, scenario) {
  const list = [];
  for (const payment of account.payments) {
    let day = payment.day;
    if (!day) continue;
    let count = 0;
    if (payment.monthly && day < account.day) {
      count = Math.max(
        0,
        (+account.day.slice(0, 4) - +day.slice(0, 4)) * 12 + (+account.day.slice(5, 7) - +day.slice(5, 7)),
      );
      day = months(payment.day, count);
    }
    while (day <= until && count < 120000) {
      const key = payment.id + "/" + day;
      if (day >= account.day) list.push({ ...payment, key, day: key === scenario?.key ? scenario.day : day });
      if (!payment.monthly) break;
      day = months(payment.day, ++count);
    }
  }
  let balance = account.balance,
    minimum = balance;
  const entries = list
    .sort((a, b) => a.day.localeCompare(b.day) || a.amount - b.amount)
    .map((v) => {
      balance += v.amount;
      minimum = Math.min(minimum, balance);
      return { ...v, balance };
    });
  return { entries, balance, minimum };
}
export function replacement(v, today) {
  const calendar = v.days ? shift(v.start, v.days) : null;
  const left = v.limit - (v.current - v.initial);
  const estimated = v.limit
    ? left <= 0
      ? today
      : v.daily > 0 && left / v.daily <= 36500
        ? shift(today, Math.ceil(left / v.daily))
        : null
    : null;
  const due = [estimated, calendar].filter(Boolean).sort()[0];
  return { calendar, estimated, due, left, ready: !!due && due <= today };
}
export function ingredients(recipe, people, foods) {
  const required = new Map();
  for (const line of recipe.ingredients.split("\n").filter((x) => x.trim())) {
    const [name, n, unit = ""] = line.split("|").map((s) => s.trim());
    const key = JSON.stringify([name, unit]),
      need = (+n * people) / recipe.servings;
    if (!(need > 0) || !Number.isFinite(need)) return [];
    const current = required.get(key);
    if (current) current.need += need;
    else required.set(key, { name, unit, need });
  }
  return [...required.values()].map((row) => {
    const foodsFor = foods
      .filter((v) => v.name === row.name && v.unit === row.unit)
      .sort((a, b) => a.due.localeCompare(b.due));
    const stock = foodsFor.reduce((n, v) => n + v.amount, 0);
    return { ...row, due: foodsFor[0]?.due, stock, missing: Math.max(0, row.need - stock) };
  });
}
