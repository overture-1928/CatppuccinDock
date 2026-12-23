export const defaults = { tab: "", category: "", tag: "", domain: "", scope: "all", order: "rank" };
export function hostFor(link) {
  try {
    return new URL(link.url).hostname;
  } catch {
    return "";
  }
}
export function scopesFor(tabs, filters) {
  const choices = tabs.filter((t) => !filters.tab || filters.tab === t.id);
  const categories = choices.flatMap((t) =>
    t.categories.map((c) => ({ id: c.id, label: filters.tab ? c.name : t.name + " / " + c.name })),
  );
  const links = choices.flatMap((t) =>
    t.categories.filter((c) => !filters.category || filters.category === c.id).flatMap((c) => c.links),
  );
  const unique = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
  return {
    categories,
    tags: unique(links.flatMap((l) => l.tags || [])),
    domains: unique(links.map(hostFor)),
  };
}
export function filterLinks(matches, f, { saved = null, recent = [], statuses = {}, monitors = [], bindings = {} } = {}) {
  const order = new Map(recent.map((id, i) => [id, i]));
  const state = new Map();
  for (const monitor of monitors) for (const id of monitor.links || []) state.set(id, monitor.state);
  const filtered = matches.filter((l) => {
    if (
      (f.tab && l.tabId !== f.tab) ||
      (f.category && l.categoryId !== f.category) ||
      (f.tag && !l.tags?.includes(f.tag)) ||
      (f.domain && hostFor(l) !== f.domain)
    )
      return false;
    const status = statuses[l.id]?.state || state.get(l.id);
    switch (f.scope) {
      case "untagged":
        return !l.tags?.length;
      case "starred":
        return l.favorite;
      case "later":
        return saved?.has(l.id);
      case "unsaved":
        return saved && !saved.has(l.id);
      case "recent":
        return order.has(l.id);
      case "linked":
        return !!bindings[l.id]?.length || !!bindings[l.id]?.server;
      case "down":
        return status === "down";
      case "up":
        return status === "up" || status === "auth";
      case "unknown":
        return !["up", "down", "auth"].includes(status);
      default:
        return true;
    }
  });
  if (saved && f.scope === "later" && f.order === "rank") {
    const positions = new Map(Array.from(saved, (key, i) => [key, i]));
    filtered.sort((a,b) => positions.get(a.id) - positions.get(b.id));
  }
  if (f.order === "name") filtered.sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true }));
  if (f.order === "recent" || (f.scope === "recent" && f.order === "rank"))
    filtered.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  return filtered;
}
