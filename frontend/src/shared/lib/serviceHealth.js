import { textMatcher } from "./textMatcher.js";
import { formatClock } from "./clock.js";
import { dayAt } from "./planner.js";
import { tr } from "./locale.js";

export const healthLabels = {down:"응답 없음", slow:"응답 지연", recovered:"복구됨", pending:"확인 대기", up:"정상"};
export const healthOrder = Object.keys(healthLabels);

/** @returns {keyof typeof healthLabels} */
export function serviceState(status) {
  if (status.state === "down") return "down";
  if (status.state !== "up" && status.state !== "auth") return "pending";
  if (status.change === "slow" || status.change === "recovered") return status.change;
  return "up";
}

export function serviceClock(at, clock = {}, full = false) {
  if (!Number.isFinite(at)) return "";
  const date = new Date(at * 1000);
  return (full ? dayAt(date, String(clock.timezone || "Asia/Seoul")) + " " : "") + formatClock(date, clock);
}

// A clock alone would make a stale result look like a check made today.
export function serviceWhen(at, clock = {}, now = new Date()) {
  if (!Number.isFinite(at)) return "";
  const zone = String(clock.timezone || "Asia/Seoul");
  const date = dayAt(new Date(at*1000),zone);
  const today = dayAt(now,zone);
  if (today === date) return serviceClock(at,clock);
  return date.slice(today.slice(0,4)===date.slice(0,4) ? 5 : 0).replaceAll("-",".");
}

export function responseTime(ms) {
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms) + " ms" : "";
}

export function countServices(rows) {
  const totals = {down:0, slow:0, recovered:0, pending:0, up:0};
  for (const row of rows) totals[serviceState(row)]++;
  return totals;
}

export function byAttention(a,b) {
  return healthOrder.indexOf(serviceState(a)) - healthOrder.indexOf(serviceState(b));
}

export function serviceView(services, query, scope, order, locale) {
  const matches = textMatcher(query);
  const results = query.trim() ? services.filter(({link,location}) => {
    let host = "";
    try { host = new URL(link.url).hostname; } catch { /* Relative address */ }
    return matches([link.name, host, location, ...(Array.isArray(link.tags) ? link.tags.map(tag=>"#"+tag) : [])].join(" "));
  }) : services;
  const rows = results.filter(s => scope === "all" || scope === serviceState(s));
  const compare = new Intl.Collator(locale, {numeric:true, sensitivity:"base"}).compare;
  rows.sort((a,b) => {
    if (order === "name") return compare(a.link.name,b.link.name);
    if (order === "latency") return (b.elapsed_ms ?? -1) - (a.elapsed_ms ?? -1) || byAttention(a,b);
    if (order === "recent") return (b.checked_at ?? -1) - (a.checked_at ?? -1) || byAttention(a,b);
    return byAttention(a,b);
  });
  return {rows, totals:{all:results.length,...countServices(results)}};
}

// A shared report intentionally excludes target addresses, paths and probe details.
export function serviceReport(rows,clock) {
  return rows.map(s => [
    s.link.name.replace(/[\r\n\t]+/g," "), tr(healthLabels[serviceState(s)]),
    responseTime(s.elapsed_ms), serviceClock(s.checked_at,clock,true),
  ].filter(Boolean).join(" · ")).join("\n");
}
