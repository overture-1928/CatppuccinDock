export const day = (at = new Date()) =>
  new Date(+at - at.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const dates = (a, b) => a.day.localeCompare(b.day);
export function week(date) {
  const d = new Date(date + "T12:00:00");
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return day(d);
}
export const similar = (a, b) =>
  a.signature.split("").reduce((n, ch, i) => n + Number(b.signature[i] !== ch), 0) <= 6;
export function project(points) {
  const lat = points.map((v) => v.lat),
    lon = points.map((v) => v.lon),
    x = (Math.min(...lon) + Math.max(...lon)) / 2,
    y = (Math.min(...lat) + Math.max(...lat)) / 2;
  const scale = Math.max(0.001, Math.cos((y * Math.PI) / 180));
  const zoom = Math.min(
    390 / Math.max(0.001, (Math.max(...lon) - Math.min(...lon)) * scale),
    180 / Math.max(0.001, Math.max(...lat) - Math.min(...lat)),
  );
  return points.map((v) => ({ ...v, x: 240 + (v.lon - x) * zoom * scale, y: 120 - (v.lat - y) * zoom }));
}
export function songs(m, catalog, liked, recent) {
  const source =
    m.source === "좋아요"
      ? liked
      : m.source === "최근"
        ? recent
        : m.source === "숨은 곡"
          ? catalog.filter((t) => !recent.some((v) => v.id === t.id))
          : catalog;
  return source
    .filter(
      (t) =>
        (!m.genre || t.genre === m.genre) &&
        (!m.artist || [t.artist, t.title].join(" ").toLowerCase().includes(m.artist.toLowerCase())),
    )
    .slice(0, m.limit);
}
export function onAir(slots, hhmm) {
  const ordered = [...slots].sort((a, b) => a.start.localeCompare(b.start));
  return ordered.filter((v) => v.start <= hhmm).at(-1) || ordered.at(-1);
}
