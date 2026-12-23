import {region as displayLocale} from "../../shared/lib/locale.js";
import { DAY, months, shift } from "../../shared/lib/calendar.js";
export { DAY, months, shift };
export function nextDate(start, today, cycle = 1) {
  if (start >= today) return start;
  const gap =
    (+today.slice(0, 4) - Number(start.slice(0, 4))) * 12 +
    Number(today.slice(5, 7)) -
    Number(start.slice(5, 7));
  const n = Math.floor(gap / cycle) * cycle;
  const next = months(start, n);
  return next >= today ? next : months(start, n + cycle);
}
export function matchesRecurrence(event, day) {
  if (event.day > day) return false;
  if (event.repeat === "매주") return (Date.parse(day) - Date.parse(event.day)) % (7 * DAY) === 0;
  if (event.repeat === "매월") return nextDate(event.day, day) === day;
  return event.day === day;
}
export function occurs(event, day) {
  return matchesRecurrence(event,day) && event.exceptions?.[day] !== null;
}
export function onDay(event, day) {
  if(!occurs(event,day))return null;
  const patch=event.exceptions?.[day];
  return patch ? {...event,...patch} : event;
}
export function changeOccurrence(event,day,value) {
  const exceptions = {...event.exceptions};
  if(value===undefined)delete exceptions[day];
  else exceptions[day]=value;
  const result={...event,exceptions};
  if(!Object.keys(exceptions).length)delete result.exceptions;
  return result;
}
export function streak(days, today) {
  const completed = new Set(days);
  let d = completed.has(today) ? today : shift(today, -1),
    count = 0;
  while (completed.has(d)) {
    count++;
    d = shift(d, -1);
  }
  return count;
}
export const lines = (s) =>
  s
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
export const unique = (items) => [...new Set(items)];
export const sum = (rows, fn) => rows.reduce((total, v, i) => total + fn(v, i), 0);
export const kr = (n) => Math.round(n).toLocaleString(displayLocale());
export const won = (n) => kr(n) + "원";
export function totalBy(rows, key, value) {
  const map = new Map();
  for (const row of rows) map.set(key(row), (map.get(key(row)) || 0) + value(row));
  return Array.from(map).sort((a, b) => b[1] - a[1]);
}
export function splitExpenses(rows) {
  const net = new Map();
  const add = (k, n) => net.set(k, (net.get(k) || 0) + n);
  for (const row of rows) {
    const people = unique(
      row.people
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    );
    add(row.paid, row.amount);
    people.forEach((p, i) =>
      add(p, -Math.floor(row.amount / people.length) - Number(i < row.amount % people.length)),
    );
  }
  const debt = [],
    credit = [],
    payments = [];
  for (const [name, n] of net) if (n) (n > 0 ? credit : debt).push({ name, amount: Math.abs(n) });
  while (debt.length && credit.length) {
    const from = debt[0],
      to = credit[0],
      amount = Math.min(from.amount, to.amount);
    payments.push({ from: from.name, to: to.name, amount });
    if (!(from.amount -= amount)) debt.shift();
    if (!(to.amount -= amount)) credit.shift();
  }
  return payments;
}
export function dependencyChain(nodes, node) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const chain = [];
  let parent = byId.get(node.parent);
  const visited = new Set([node.id]);
  while (parent && !visited.has(parent.id)) {
    chain.unshift(parent);
    visited.add(parent.id);
    parent = byId.get(parent.parent);
  }
  return chain;
}
export function scoreOptions(row) {
  const criteria = lines(row.criteria)
    .slice(0, 20)
    .map((s) => {
      const [label, n] = s.split("|");
      return { label, weight: Math.max(1, Math.min(100, Number(n) || 1)) };
    });
  const options = lines(row.options)
    .slice(0, 20)
    .map((name, i) => ({
      name,
      index: i,
      score:
        (sum(criteria, (c, j) => c.weight * (row.scores[i + "_" + j] || 3)) * 20) /
        (sum(criteria, (c) => c.weight) || 1),
    }));
  return { criteria, options };
}
export function ingredient(line, ratio) {
  const [title, quantity, unit] = line.split("|").map((s) => s.trim());
  return {
    title,
    quantity:
      quantity && Number.isFinite(Number(quantity))
        ? Number((Number(quantity) * ratio).toFixed(3)) + (unit || "")
        : quantity || "적당량",
  };
}
