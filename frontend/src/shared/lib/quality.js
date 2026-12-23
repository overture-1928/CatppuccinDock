export function summaryOf(points) {
  let low, high, jump;
  let prev;
  for (const [at, v] of points) {
    if (!Number.isFinite(v)) continue;
    if (!low || v < low.v) low = { at, v };
    if (!high || v > high.v) high = { at, v };
    if (prev && (!jump || Math.abs(v - prev.v) > Math.abs(jump.delta)))
      jump = { from: prev.at, to: at, delta: v - prev.v };
    prev = { at, v };
  }
  return { low, high, jump };
}
const brightness = (rgb) =>
  rgb.slice(0, 3).reduce((s, c, i) => {
    const n = c / 255;
    return s + [0.2126, 0.7152, 0.0722][i] * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
  }, 0);
export function contrast(fg, bg) {
  const a = brightness(fg),
    b = brightness(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
export function mix(fg, bg) {
  const alpha = (fg[3] ?? 255) / 255;
  return fg.slice(0, 3).map((v, i) => v * alpha + bg[i] * (1 - alpha));
}
export function confusion(a, b) {
  const simulate = ([r, g, b]) => [0.625 * r + 0.375 * g, 0.7 * r + 0.3 * g, 0.3 * g + 0.7 * b];
  const target = simulate(a);
  return Math.hypot(...simulate(b).map((v, i) => target[i] - v));
}
