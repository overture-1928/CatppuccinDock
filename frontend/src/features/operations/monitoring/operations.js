const H = 3600;
export function estimate(hours, info, goal, now) {
  const interval = info?.interval || 300;
  const history = info?.history || [];
  const hour = Math.floor(now / H) * H;
  function aggregate(span) {
    const since = now - span * H;
    const direct = span <= 24 && history.length && history[0].at <= since + interval;
    let count = 0,
      bad = 0,
      coverage = 0,
      reliable = 0,
      reliableBad = 0,
      observed = 0;
    const cells = [];
    if (direct) {
      const points = history.filter((r) => r.at > since && r.at <= now).sort((a, b) => a.at - b.at);
      let last = since;
      for (const p of points) {
        count++;
        bad += Number(p.state === "down");
        observed += Math.min(interval, p.at - last);
        last = p.at;
      }
      coverage = observed / (span * H);
    } else {
      for (let t = hour - span * H; t < hour; t += H) {
        const [n, failed, ms] = hours[t] || [0, 0, 0];
        const fill = Math.min(1, (n * interval) / H);
        const ok = fill >= 0.75 && interval <= H;
        if (ok) {
          reliable += n;
          reliableBad += failed;
        }
        cells.push({ at: t, count: n, failed, latency: n ? ms / n : null, fill, ok });
        count += n;
        bad += failed;
        coverage += fill / span;
      }
    }
    return { count, bad, coverage, rate: count ? bad / count : null, cells, direct, reliable, reliableBad };
  }
  const month = aggregate(720);
  const remaining = month.count ? 43200 * (1 - goal / 100 - month.rate) : null;
  const windows = [1, 6, 24].map((span) => {
    const data = aggregate(span);
    const valid = remaining != null && month.coverage >= 0.75 && data.coverage >= 0.75 && interval <= H;
    const at = !valid
      ? null
      : remaining <= 0
        ? now
        : data.rate > 0
          ? now + (remaining * 60) / data.rate
          : null;
    return { ...data, span, at, valid };
  });
  const day = windows[2];
  const cells = day.cells.length
    ? day.cells
    : Array.from({ length: 24 }, (_, i) => {
        const t = hour - (24 - i) * H;
        const [n, bad, latency] = hours[t] || [0, 0, 0];
        const fill = Math.min(1, (n * interval) / H);
        return {
          at: t,
          count: n,
          failed: bad,
          latency: n ? latency / n : null,
          fill,
          ok: interval <= H && fill >= 0.75,
        };
      });
  return { remaining, month, windows, cells };
}
export function recoveryKey(message) {
  const match = message.match(/^(.+) · (연결 실패|연결 복구|조건 충족|정상 복귀)(?: · .*|$)/);
  return match ? match[1] + " / " + (match[2].startsWith("연결") ? "service" : "probe") : null;
}
export function workQueue(events, tasks, responses = {}) {
  const recovered = new Map(),
    statuses = new Map(tasks.map((t) => [t.id, t.done]));
  for (const e of events)
    if (e.kind === "recovery") {
      const k = recoveryKey(e.message);
      if (k) recovered.set(k, Math.max(e.at, recovered.get(k) || 0));
    }
  return events
    .filter((e) => e.kind !== "activity")
    .map((e) => {
      const prefs = responses[e.id];
      const recoveredAt = e.kind === "alarm" && recovered.get(recoveryKey(e.message));
      const finished = !!(prefs?.done || (prefs?.task && statuses.get(prefs.task)) || recoveredAt > e.at);
      const category =
        prefs?.category ||
        (["warning", "alarm"].includes(e.kind)
          ? "action"
          : /답변|확인 요청|승인 요청|회신|초대/.test(e.message)
            ? "answer"
            : "info");
      return { ...e, category, finished, recoveredAt: recoveredAt > e.at ? recoveredAt : null, prefs };
    });
}

export function pickInterval(first, last, a, b) {
  const scale = (f) => Math.round(first + (last - first) * f);
  return Math.abs(b - a) < 0.012 || first === last
    ? [scale(b)]
    : [scale(Math.min(a, b)), scale(Math.max(a, b))];
}
export function logEvents(lines, at) {
  return lines.flatMap((line) => {
    const time =
      Date.parse(new Date(at * 1000).toISOString().slice(0, 10) + "T" + line.slice(0, 8) + "Z") / 1000;
    if (!Number.isFinite(time)) return [];
    return [
      {
        at: time > at + 43200 ? time - 86400 : time < at - 43200 ? time + 86400 : time,
        kind: "로그",
        message: line.slice(15),
      },
    ];
  });
}
export function metricMap(rows, field, samples, now) {
  const data = new Map(rows),
    end = Math.floor(now / H) * H;
  return Array.from({ length: 24 }, (_, i) => {
    const t = end - (24 - i) * H,
      value = data.get(t)?.[field],
      count = samples?.[t]?.[field] || 0;
    const ok = Number.isFinite(value) && count > 0;
    return { t, value, count, ok };
  });
}
