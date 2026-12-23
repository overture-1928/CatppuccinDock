import { textMatcher } from "../../shared/lib/textMatcher.js";

// One entry per bookmark. Only compare the last visit, never individual browsing events.
export function matchVisits(items, links, query, scope, order, now) {
  const matches = textMatcher(query);
  const rows = items.filter(row => {
    const link = links.get(row.id);
    if (!link) return false;
    if (scope === "week" && row.at < now - 7 * 86400) return false;
    if (scope === "older" && row.at >= now - 30 * 86400) return false;
    if (scope === "once" && row.count !== 1) return false;
    if (scope === "others" && link.favorite) return false;
    return matches([link.name, link.location, link.url, ...(link.tags || [])].join(" "));
  });
  if (order === "often") rows.sort((a, b) => b.count - a.count || b.at - a.at);
  else if (order === "oldest") rows.sort((a, b) => a.at - b.at);
  return rows;
}

export function stepLink(key, index, length) {
  if (length < 1) return -1;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  if (key === "ArrowLeft") return index < 0 ? length - 1 : Math.max(0, index - 1);
  if (key === "ArrowRight") return Math.min(length - 1, index + 1);
  return -1;
}

// The shelf is a single horizontal row. Only measure the two viewport boundaries.
export function visibleLinks(children, bounds) {
  function firstWhere(test) {
    let lo = 0, hi = children.length;
    while (lo < hi) {
      const middle = Math.floor((lo + hi) / 2);
      if (test(children[middle].getBoundingClientRect())) hi = middle;
      else lo = middle + 1;
    }
    return lo;
  }
  const start = firstWhere(box => box.right > bounds.left + 1);
  const end = firstWhere(box => box.left >= bounds.right - 1);
  return start < end ? {start: start + 1, end} : {start: 0, end: 0};
}
