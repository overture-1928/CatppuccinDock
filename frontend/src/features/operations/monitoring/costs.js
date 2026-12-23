export function forecast(v, days, include = true) {
  const bytes = include ? v.daily * days : v.bytes;
  return { bytes: Math.round(bytes), readMs: v.bytes ? (v.readMs * bytes) / v.bytes : null };
}
export function simulate(jobs, slots, shift, offset) {
  const free = Array(slots).fill(0);
  const queue = jobs
    .flatMap((job, i) =>
      (job.samples || []).map((r) => ({ ...r, i, due: r.due + (i === shift ? offset : 0) })),
    )
    .sort((a, b) => a.due - b.due);
  const prev = new Map();
  let total = 0,
    max = 0,
    delayed = 0;
  for (const r of queue) {
    const lane = free.indexOf(Math.min(...free));
    const start = Math.max(free[lane], r.due, prev.get(r.i) || 0);
    const wait = start - r.due;
    free[lane] = start + r.seconds;
    prev.set(r.i, free[lane]);
    if (wait > 0.001) delayed++;
    total += wait;
    max = Math.max(max, wait);
  }
  return { count: queue.length, avg: total / Math.max(1, queue.length), max, delayed };
}
