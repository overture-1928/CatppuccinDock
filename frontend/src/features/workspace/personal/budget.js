export function sourcesFor(item) {
  const kind = item.widget_type.split(".")[0];
  if (kind === "custom") {
    const rows = (item.config.blocks || []).filter((b) => b.server || ["weather", "status"].includes(b.kind));
    return [
      ...new Set(
        rows.map(
          (b) => b.kind + "/" + b.server + (b.kind === "prometheus" && b.extract ? "/" + b.content : ""),
        ),
      ),
    ];
  }
  if (
    kind === "personal" &&
    ["personal.note", "personal.clock", "personal.countdown"].includes(item.widget_type)
  )
    return [];
  return [kind + "/" + (item.integration_id || item.source_id || "")];
}
export function readingCost(cards) {
  const bySource = new Map(),
    seen = new Map();
  for (const { item, key } of cards) {
    const rate = 60 / Math.max(10, Number(item.config.refresh_interval) || 60);
    const previous = seen.get(key) || 0;
    for (const source of sourcesFor(item)) {
      const [kind, id] = source.split("/");
      const k = kind + "/" + id;
      const v = bySource.get(k) || { kind, id, calls: 0, overlap: 0 };
      v.overlap += Math.min(previous, rate);
      v.calls += Math.max(0, rate - previous);
      bySource.set(k, v);
    }
    seen.set(key, Math.max(rate, previous));
  }
  return [...bySource.values()];
}
function visible(id) {
  if (typeof document === "undefined" || document.hidden || !id) return false;
  const roots = [
    document.getElementById("widget-" + id),
    ...document.querySelectorAll('[data-tile="widget-' + CSS.escape(id) + '"]'),
  ];
  return roots.some((el) => {
    if (!el || el.closest("[inert],[hidden]")) return false;
    const box = el.getBoundingClientRect();
    return (
      box.width &&
      box.height &&
      box.top < innerHeight &&
      box.left < innerWidth &&
      box.bottom > 0 &&
      box.right > 0
    );
  });
}
export function makeBudget() {
  let jobs = [],
    recent = [],
    timer,
    policy = {};
  function schedule() {
    clearTimeout(timer);
    if (!jobs.length) return;
    const now = Date.now(),
      limit = policy.limit || 0;
    recent = recent.filter((r) => now - r.at < 60000);
    const score = (j) =>
      Number(visible(j.id)) * 4 + Number(!!policy.important?.includes(j.id)) * 2 + (now - j.at) / 60000;
    jobs.sort((a, b) => score(b) - score(a));
    while (jobs.length) {
      const used = recent.reduce((s, r) => s + r.cost, 0);
      const job = jobs[0];
      if (limit && used + job.cost > limit) {
        timer = setTimeout(schedule, Math.max(20, recent[0].at + 60002 - now));
        return;
      }
      jobs.shift();
      recent.push({ at: now, cost: job.cost });
      job.signal.removeEventListener("abort", job.cancel);
      if (!job.signal.aborted) job.start();
    }
  }
  return {
    configure(value) {
      policy = value;
      for (const job of jobs) job.cost = Math.min(value.limit || Infinity, job.units);
      schedule();
    },
    read(item, signal, fn) {
      const units = sourcesFor(item).length;
      if (!policy.limit || !units) return fn();
      return new Promise((resolve, reject) => {
        const job = {
          id: item.id,
          at: Date.now(),
          units,
          cost: Math.min(policy.limit, units),
          signal,
          start: () => resolve(fn()),
          cancel: () => {
            jobs = jobs.filter((j) => j !== job);
            reject(signal.reason);
            schedule();
          },
        };
        if (signal.aborted) return job.cancel();
        signal.addEventListener("abort", job.cancel, { once: true });
        jobs.push(job);
        clearTimeout(timer);
        timer = setTimeout(schedule, 25);
      });
    },
  };
}
