import { Review } from "../release/GitPlan";
const int = (n, a, b, fallback) => (Number.isInteger(n) ? Math.min(b, Math.max(a, n)) : fallback);
function layout(p, base) {
  const w = int(p.w, 3, 12, base.w);
  return {
    w,
    h: int(p.h, 3, 12, base.h),
    x: int(p.x, 0, 12 - w, Math.min(base.x, 12 - w)),
    y: int(p.y, 0, 120000, base.y),
  };
}
export function AiReview({ h, p, mode, offer }) {
  let widgets = [];
  const board = h.board.dashboard.data.widgets;
  if (mode === "revise") {
    if (!offer?.id || JSON.stringify(board.find((w) => w.id === offer.id)) !== JSON.stringify(offer))
      return <small>위젯이 변경되었습니다. 다시 분석하세요.</small>;
    const w = { ...offer, layout: layout(p, offer.layout), config: { ...offer.config } };
    delete w.id;
    if (typeof p.enabled === "boolean") w.enabled = p.enabled;
    if ("refresh_interval" in w.config)
      w.config.refresh_interval = int(p.refresh, 15, 86400, w.config.refresh_interval);
    if (Array.isArray(p.labels) && w.config.blocks)
      w.config.blocks = w.config.blocks.map((b, i) =>
        typeof p.labels[i] === "string" ? { ...b, label: p.labels[i].slice(0, 40) } : b,
      );
    widgets = [w];
  } else if (Array.isArray(p.cards) && Array.isArray(offer)) {
    const names = new Set(board.map((w) => w.title));
    for (const c of p.cards.slice(0, 8)) {
      if (!Array.isArray(c?.metrics) || typeof c.title !== "string" || !c.title.trim()) continue;
      const blocks = [...new Set(c.metrics)]
        .filter(Number.isInteger)
        .map((i) => offer[i])
        .filter(Boolean)
        .slice(0, 6);
      if (!blocks.length) continue;
      let title = c.title.trim().slice(0, 70),
        i = 1;
      while (names.has(title)) title = c.title.slice(0, 70) + " " + ++i;
      names.add(title);
      const box = layout(c, { x: 0, y: 0, w: 6, h: 5 });
      for (const b of [...board, ...widgets].map((w) => w.layout).sort((a, b) => a.y - b.y))
        if (box.x < b.x + b.w && b.x < box.x + box.w && box.y < b.y + b.h && b.y < box.y + box.h)
          box.y = b.y + b.h;
      widgets.push({ title, layout: box, widget_type: "custom.canvas", config: { blocks } });
    }
  }
  const summary = (w) =>
    [
      w.layout.x,
      w.layout.y,
      w.layout.w + "×" + w.layout.h,
      w.enabled === false ? "숨김" : "표시",
      w.config.refresh_interval && w.config.refresh_interval + "초",
      ...(w.config.blocks?.map((b) => b.label) || []),
    ]
      .filter((v) => v != null)
      .join(" · ");
  if (!widgets.length) return <small>등록된 지표로 만들 수 있는 위젯이 없습니다.</small>;
  return (
    <div className="wa-stack">
      {widgets.map((w) => (
        <article key={w.title}>
          <strong>{w.title}</strong>
          {mode === "revise" && <small>기존 · {summary(offer)}</small>}
          <small>제안 · {summary(w)}</small>
        </article>
      ))}
      <Review h={h} source={JSON.stringify({ widgets })} />
    </div>
  );
}
