export function references(w) {
  return [w?.integration_id, w?.config?.server, ...(w?.config?.blocks || []).map((v) => v.server)].filter(
    Boolean,
  );
}
export function matches(d, time, place, app) {
  const inside =
    !d.start ||
    d.start === d.end ||
    (d.start < d.end ? time >= d.start && time < d.end : time >= d.start || time < d.end);
  return d.automatic && inside && (!d.place || place === d.place) && (!d.app || app === d.app);
}
export function filtered(w, filter, profiles) {
  if (filter.profile) return profiles.some((p) => p.id === filter.profile && p.widgets.includes(w?.id));
  if (!filter.cluster && !filter.server) return true;
  const ids = references(w);
  const members = profiles.filter((p) => !filter.cluster || p.cluster === filter.cluster);
  return (
    (!filter.server ||
      ids.includes(filter.server) ||
      members.some((p) => p.servers.includes(filter.server) && p.widgets.includes(w?.id))) &&
    (!filter.cluster ||
      members.some((p) => p.servers.some((s) => ids.includes(s)) || p.widgets.includes(w?.id)))
  );
}
