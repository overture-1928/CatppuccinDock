export const linksOf = (page) =>
  page.tabs.flatMap((tab) =>
    tab.categories.flatMap((group) =>
      group.links.map((link) => ({ ...link, path: tab.name + " / " + group.name })),
    ),
  );
export const token = "{value}";
export const normalize = (text) => text.trim().normalize("NFC").toLowerCase();
export function address(input) {
  if (
    !/^https?:\/\/[^/\\?#\s]+(?:[/?#][^\\\s]*)?$/.test(input) ||
    /[{}]/.test(input.split(/[?#]/)[0].split("/")[2])
  )
    return null;
  try {
    const url = new URL(input);
    return url.hostname && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}
export function destination(template, value = "") {
  const term = value.trim();
  if (template.includes(token) && (!term || /^\.{1,2}$/.test(term))) return "";
  try {
    return address(template.replaceAll(token, encodeURIComponent(term)))?.href || "";
  } catch {
    return "";
  }
}
export function relocate(links, from, to) {
  const before = address(from.trim()),
    after = address(to.trim());
  if (!before || !after || [from, to].some((s) => /[?#]/.test(s))) return null;
  const prefix = before.pathname.replace(/\/$/, ""),
    target = after.pathname.replace(/\/$/, "");
  return links.flatMap((link) => {
    const url = address(link.url);
    if (
      link.managed ||
      url?.origin !== before.origin ||
      !(url.pathname === prefix || url.pathname.startsWith(prefix + "/"))
    )
      return [];
    const path = target + url.pathname.slice(prefix.length);
    const next = after.origin + (path || "/") + url.href.slice((url.origin + url.pathname).length);
    return next === url.href ? [] : [{ ...link, next }];
  });
}
export function toggleGroup(ids, key, aliases, links) {
  const group = aliases[key];
  const all = group ? links.filter((l) => aliases[l.id] === group).map((l) => l.id) : [key];
  return ids.includes(key) ? ids.filter((id) => !all.includes(id)) : [...new Set([...ids, ...all])];
}
export function nextDestination(rows, current) {
  const observations = rows.filter((r) => r.destination).sort((a, b) => b.at - a.at);
  const last = observations[0];
  if (!last || last.destination === address(current)?.href || !address(last.destination)) return null;
  const same = observations.filter((r) => r.destination === last.destination);
  const repeat =
    observations[1]?.destination === last.destination && same.some((r) => last.at - r.at >= 3600);
  return { url: last.destination, count: same.length, repeat };
}
export function readStatus(rule, visited, archived, now) {
  if (rule.state !== "waiting") return rule.state;
  if (
    (rule.condition === "visit" && visited >= rule.since) ||
    (rule.condition === "archive" && archived >= rule.since)
  )
    return "done";
  return now > rule.until ? "overdue" : "waiting";
}
