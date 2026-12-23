export function scheduled(settings, time) {
  return settings.schedules?.find(
    ({ start, end, preset }) =>
      settings.presets.some((p) => p.name === preset) &&
      (start < end ? time >= start && time < end : time >= start || time < end),
  )?.preset;
}

export function routeLink(item, settings, hostname) {
  const route = settings.routes?.[item.id];
  if (!route || item.managed || route.mode === "external") return item;
  if (route.mode === "auto" && route.host.toLowerCase() !== hostname.toLowerCase()) return item;
  return /^https?:\/\//i.test(route.internal) ? { ...item, url: route.internal } : item;
}

export function impacted(edges, root, reverse = false) {
  const reached = new Set([root]);
  // Set iteration includes newly discovered nodes. A cycle can never revisit a node.
  for (const id of reached)
    for (const edge of edges) {
      const { source, target } = edge;
      if ((reverse ? target : source) === id) reached.add(reverse ? source : target);
    }
  reached.delete(root);
  return reached;
}

export function paused(settings, id, now) {
  return settings.maintenance?.some(
    (w) => (w.service === id || w.service === "all") && w.start <= now && now < w.end,
  );
}

export function widgetPages(items, narrow) {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const pages = [];
  for (const slot of sorted) {
    const last = pages.at(-1);
    if (
      !narrow &&
      last?.length === 1 &&
      last[0].w + slot.w <= 12 &&
      slot.i !== "music" &&
      last[0].i !== "music"
    )
      last.push(slot);
    else pages.push([slot]);
  }
  return pages;
}
