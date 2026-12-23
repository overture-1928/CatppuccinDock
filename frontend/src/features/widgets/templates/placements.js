export const coordinates = (t) => ({
  i: t.i,
  w: t.w,
  h: t.h,
  x: t.x,
  y: t.y,
  priority: t.priority || "",
  deck: t.deck || "",
  layer: t.layer || 0,
  reading: t.reading || 0,
});
export function restorePlan(rows, plan) {
  if (
    !Array.isArray(plan) ||
    plan.length !== rows.length ||
    new Set(plan.map((r) => r?.i)).size !== rows.length
  )
    return null;
  const restored = [];
  for (const tile of rows) {
    const t = plan.find((t) => t?.i === tile.i);
    if (
      !t ||
      ![t.x, t.y, t.w, t.h].every(Number.isInteger) ||
      t.x < 0 ||
      t.y < 0 ||
      t.w < 3 ||
      t.x + t.w > 12 ||
      t.h < 3 ||
      t.h > 16
    )
      return null;
    restored.push(tile.locked ? tile : { ...tile, ...coordinates(t) });
  }
  return restored;
}
export function prioritize(rows, narrow) {
  if (!rows.some((t) => t.priority)) return rows;
  const limit = narrow ? 1 : 2;
  const ordered = [...rows].sort((a, b) => a.y - b.y || a.x - b.x);
  const keep = ordered.filter((t) => t.priority === "keep");
  const rest = ordered.filter((t) => t.priority !== "keep" && t.priority !== "page");
  const later = ordered.filter((t) => t.priority === "page");
  const room = Math.max(0, limit - keep.length);
  return [...keep, ...rest.slice(0, room), ...rest.slice(room), ...later].map((t, i) => ({
    ...t,
    w: t.priority === "summary" && !narrow ? 6 : t.w,
    h: t.priority === "summary" ? 3 : t.h,
    y: i * 4,
  }));
}
export function roomOptions(rows, item, deck) {
  const sorted = [...rows].sort((a, b) => a.y - b.y || a.x - b.x);
  const candidate = sorted.filter((t) => !t.locked && t.priority !== "keep" && t.i !== "music");
  const target = candidate.filter((t) => !t.deck).at(-1);
  const buddy = candidate.at(-1);
  const small =
    target && sorted.every((t) => t === target || t.y >= target.y + target.h || t.y + t.h <= target.y);
  const bottom = Math.max(0, ...rows.map((t) => t.y + t.h));
  const page = { ...item, x: 0, y: bottom, w: 12, h: item.i === "music" ? 6 : 3 };
  return [
    {
      name: "기존 카드 축소",
      text: small
        ? "마지막 카드를 절반 크기로 줄여 나란히 표시합니다."
        : "잠긴 카드와 기존 두 열을 유지하기 위해 축소할 수 없습니다.",
      rows: small
        ? [
            ...sorted.map((t) => (t === target ? { ...t, x: 0, w: 6, h: 3 } : t)),
            { ...page, x: 6, y: target.y, w: 6 },
          ]
        : null,
    },
    {
      name: "스택으로 묶기",
      text: "같은 자리에서 화살표나 스와이프로 두 카드를 전환합니다.",
      rows: buddy
        ? [
            ...sorted.map((t) => (t === buddy ? { ...t, deck: t.deck || deck } : t)),
            { ...page, deck: buddy.deck || deck },
          ]
        : null,
    },
    {
      name: "다음 페이지",
      text: "기존 크기를 유지하고 페이지 이동으로 엽니다.",
      rows: [...sorted, { ...page, priority: "page" }],
    },
  ];
}

export const readingOrder = (a, b) => (a.reading || 10001) - (b.reading || 10001) || a.y - b.y || a.x - b.x;
export const paintOrder = (a, b) => (a.layer || 0) - (b.layer || 0) || readingOrder(a, b);
export function layers(rows, enable = true) {
  const order = [...rows].sort(readingOrder);
  const stack = [...rows].sort(paintOrder);
  const positions = new Map(order.map((r, i) => [r.i, i + 1]));
  const depth = new Map(stack.map((r, i) => [r.i, i + 1]));
  return rows.map((r) => ({
    ...r,
    layer: enable ? depth.get(r.i) : 0,
    reading: enable ? positions.get(r.i) : 0,
  }));
}
export function moveLayer(rows, id, field, delta) {
  const normalized = layers(rows);
  const selected = normalized.find((r) => r.i === id);
  if (!selected || selected.locked) return rows;
  const other = normalized.find((r) => r[field] === selected[field] + delta);
  if (!other) return rows;
  return normalized.map((r) =>
    r === selected ? { ...r, [field]: other[field] } : r === other ? { ...r, [field]: selected[field] } : r,
  );
}
