import {region as displayLocale} from "../../../shared/lib/locale.js";
export const localStamp = (at = Date.now()) =>
  new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
export const stamp = (at) =>
  new Date(at * 1000).toLocaleString(displayLocale(), { dateStyle: "short", timeStyle: "short" });
export const allLinks = (page) =>
  page.tabs.flatMap((t) =>
    t.categories.flatMap((c) =>
      c.links.map((l) => ({ ...l, category: c.id, location: t.name + " / " + c.name })),
    ),
  );
export function matching(rule, links, visits, statuses) {
  return links.filter((l) => {
    let state = statuses?.[l.id]?.state;
    state = state === "auth" ? "up" : ["up", "down"].includes(state) ? state : "unknown";
    return (
      (!rule.favorite || l.favorite) &&
      (!rule.tag || l.tags?.includes(rule.tag)) &&
      (!rule.term || (l.name + " " + l.url).toLowerCase().includes(rule.term.toLowerCase())) &&
      (visits[l.id]?.[0] || 0) >= rule.visits &&
      (rule.state === "all" || rule.state === state)
    );
  });
}
export function parseCommand(input, day, now = Date.now()) {
  const value = input.trim();
  const delay = value.match(/^(\d{1,4})\s*(분|시간|일)\s*(?:뒤|후)(?:에)?(?:\s+(.{1,80}))?$/);
  if (delay && +delay[1])
    return {
      at: Math.floor(now / 1000) + Number(delay[1]) * { 분: 60, 시간: 3600, 일: 86400 }[delay[2]],
      label: delay[3] || "알림",
    };
  const m = value.match(
    /^(오늘|내일|모레|\d{4}-\d{2}-\d{2})\s*(오전|오후)?\s*(\d{1,2})(?:시(?:\s*(\d{1,2})분)?|:(\d{2}))\s+(.{1,80})$/,
  );
  if (!m || !day) return null;
  const date = m[1].includes("-") ? m[1] : day;
  const base = Date.parse(date);
  if (!Number.isFinite(base) || new Date(base).toISOString().slice(0, 10) !== date) return null;
  const hours = Number(m[3]),
    minutes = Number(m[4] || m[5] || 0);
  if (hours > 23 || minutes > 59 || (m[2] && (!hours || hours > 12))) return null;
  const hour = m[2] ? (hours % 12) + (m[2] === "오후" ? 12 : 0) : hours;
  return {
    day: new Date(base + ({ 내일: 1, 모레: 2 }[m[1]] || 0) * 86400000).toISOString().slice(0, 10),
    time: String(hour).padStart(2, "0") + ":" + String(minutes).padStart(2, "0"),
    title: m[6],
    minutes: 60,
    repeat: "한 번",
  };
}
export function waiting(prefs, task, tasks) {
  return (prefs?.plans[task.id]?.after || []).filter((k) => !tasks.find((t) => t.id === k)?.done);
}

export const jelly = (id) => /^(?:jf|koel):[a-zA-Z0-9_-]{1,48}:[a-fA-F0-9-]{1,40}$/.test(id);
export function lyrics(raw) {
  const offset = Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0) / 1000;
  return raw
    .split(/\r?\n/)
    .flatMap((line) => {
      const tags = [...line.matchAll(/\[(\d{1,3}):([0-5]\d(?:\.\d{1,3})?)\]/g)];
      const text = line.slice(line.lastIndexOf("]") + 1).trim();
      return text
        ? tags.map((m) => ({ time: Math.max(0, 60 * Number(m[1]) + Number(m[2]) - offset), text }))
        : [];
    })
    .sort((a, b) => a.time - b.time)
    .slice(0, 3000);
}
export function suitable(mix, tab, now) {
  return (
    (!mix.tab || mix.tab === tab) &&
    (mix.start === mix.end ||
      (mix.start < mix.end ? mix.start <= now && now < mix.end : now >= mix.start || now < mix.end))
  );
}
