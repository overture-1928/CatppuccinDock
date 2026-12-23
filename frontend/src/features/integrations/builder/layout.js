export function optimize(tiles, widgets, columns = 2) {
  const taken = tiles.filter((t) => t.locked || t.layer || t.deck);
  const sizes = new Map(widgets.map((w) => ["widget-" + w.id, w]));
  let start = 0;
  return tiles.map((t) => {
    if (t.locked || t.layer || t.deck) return t;
    const w = sizes.get(t.i),
      count = w?.config.blocks?.length || 0;
    const chart = !!(w?.config.free || w?.widget_type.startsWith("prometheus.") || count >= 4);
    const width = columns === 1 ? 12 : chart ? Math.max(6, 12 / columns) : 12 / columns;
    const height = Math.max(
      3,
      Math.min(16, chart ? Math.max(5, Math.ceil(count / 2) + 2) : w?.layout.h || t.h),
    );
    for (let y = start; y <= 120000; y++) {
      for (let x = 0; x <= 12 - width; x++) {
        if (!taken.some((r) => r.x < x + width && x < r.x + r.w && r.y < y + height && y < r.y + r.h)) {
          const next = { ...t, x, y, w: width, h: height };
          taken.push(next);
          start = y;
          return next;
        }
      }
    }
    throw Error("배치할 공간이 없습니다.");
  });
}
export function materialize(group, design, page, uid) {
  const names = new Map(group.parts.map((p) => [p.id, uid()]));
  const k = Math.min(1, design.width / group.width, design.height / group.height);
  const id = uid();
  return group.parts.map((p) => {
    const w = Math.max(12, Math.round(p.w * k)),
      h = Math.max(12, Math.round(p.h * k));
    return {
      ...p,
      id: names.get(p.id),
      page,
      group: id,
      x: Math.min(design.width - w, Math.round(p.x * k)),
      y: Math.min(design.height - h, Math.round(p.y * k)),
      w,
      h,
      dest: names.get(p.dest) || "",
      locked: false,
    };
  });
}
