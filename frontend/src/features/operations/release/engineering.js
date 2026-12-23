const group = (rows, key) => {
  const m = new Map();
  for (const row of rows) {
    const k = key(row);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(row);
  }
  return [...m.values()];
};
const total = (rows, key) => rows.reduce((n, v) => n + (v[key] || 0), 0);
const unique = (rows) => [...new Set(rows.filter(Boolean))];
export function failures(jobs) {
  const tests = new Map();
  const attempts = group(jobs, (j) => JSON.stringify([j.project, j.env, j.pipeline, j.sha]));
  for (const rows of attempts) {
    const ordered = rows.slice().sort((a, b) => a.at - b.at);
    const names = unique(rows.flatMap((v) => Object.keys(v.tests)));
    for (const name of names) {
      const observed = ordered.filter((v) => ["pass", "fail"].includes(v.tests[name]));
      if (!observed.length) continue;
      const { env, project, pipeline, sha } = observed[0];
      const key = JSON.stringify([env, project, pipeline, name]);
      const entry = tests.get(key) || { name, env, project, pipeline, observations: 0, flaky: [], loss: 0 };
      entry.observations++;
      if (observed.some((v) => v.tests[name] === "pass") && observed.some((v) => v.tests[name] === "fail")) {
        entry.flaky.push(sha);
        entry.loss += total(observed.slice(1), "queue");
      }
      tests.set(key, entry);
    }
  }
  return [...tests.values()].filter((v) => v.flaky.length).sort((a, b) => b.loss - a.loss);
}
export function buildCosts(jobs) {
  return group(jobs, (v) => JSON.stringify([v.project, v.pipeline]))
    .map((rows) => {
      const hits = rows.filter((v) => v.hit),
        miss = rows.filter((v) => !v.hit);
      const avg = (r) => (r.length ? total(r, "duration") / r.length : null);
      const saved = hits.length && miss.length ? Math.max(0, (avg(miss) - avg(hits)) * miss.length) : null;
      return {
        project: rows[0].project,
        name: rows[0].pipeline,
        count: rows.length,
        seconds: total(rows, "duration"),
        cost: rows.reduce((s, r) => s + (r.duration * r.hourly) / 3600, 0),
        queue: total(rows, "queue"),
        hits: hits.length,
        mb: total(rows, "cache_mb"),
        saved,
      };
    })
    .sort((a, b) => b.queue - a.queue || b.cost - a.cost);
}
export function canary(a, b, min = 100) {
  if (
    !a ||
    !b ||
    a.id === b.id ||
    a.project !== b.project ||
    a.env !== b.env ||
    (a.release || a.sha) === (b.release || b.sha)
  )
    return "같은 프로젝트와 환경의 서로 다른 버전을 선택하세요.";
  if (Math.max(a.at - a.sample_minutes * 60, b.at - b.sample_minutes * 60) >= Math.min(a.at, b.at))
    return "판단 유보 · 관측 구간이 겹치지 않습니다.";
  if (Math.min(a.requests, b.requests) < min) return "판단 유보 · 표본 부족";
  if (Math.min(a.requests, b.requests) / (a.requests + b.requests) < 0.1) return "판단 유보 · 트래픽 편중";
  const error = (b.errors / b.requests - a.errors / a.requests) * 100;
  return (
    "오류율 차이 " + error.toFixed(2) + "%p · 응답 시간 차이 " + (b.latency - a.latency).toFixed(1) + "ms"
  );
}
export function impact(jobs, a, b) {
  if (!a || !b || a.id === b.id || a.project !== b.project) return [];
  const ordered = jobs.slice().sort((x, y) => x.at - y.at || x.id.localeCompare(y.id));
  const pair = [ordered.indexOf(a), ordered.indexOf(b)].sort((x, y) => x - y);
  const rows = ordered.slice(pair[0] + 1, pair[1] + 1).filter((r) => r.project === a.project);
  return unique(rows.flatMap((v) => (v.links.length ? v.links : ["*"]))).map((id) => {
    const items = rows.filter((v) => (id === "*" ? !v.links.length : v.links.includes(id)));
    return {
      id,
      issues: unique(items.map((v) => v.issue)),
      files: unique(items.flatMap((v) => v.files)),
      notes: unique(items.map((v) => v.note)),
      checks: unique(items.flatMap((v) => Object.keys(v.tests).filter((k) => v.tests[k] === "fail"))),
    };
  });
}
export function contractChecks(rows) {
  return rows
    .filter((v) => v.environment === "계약")
    .map((v) => ({
      ...v,
      checks: ["개발", "시험", "운영"].map((env) => {
        const item = rows.find((r) => r.environment === env && r.project === v.project && r.key === v.key);
        if (!item || !item.present) return "누락";
        if (item.kind !== v.kind) return "타입 불일치";
        if (v.kind !== "비밀" && v.version && v.version !== item.version) return "버전 차이";
        return "일치";
      }),
    }));
}
export function fileDelta(read, files) {
  return unique([...Object.keys(files), ...Object.keys(read?.files || {})]).filter(
    (k) => read?.files[k] !== files[k],
  );
}
export function previewState(row, now) {
  if (row.status !== "open") return "정리 후보";
  return row.expiry < now ? "만료 · 작업 진행 중" : "작업 중";
}
export const windowEnd = (w) => w.start + w.build + w.approval + w.maintenance + w.rollback;
export function deploymentRows(windows, day, zone) {
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone || "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return windows.flatMap((w) => {
    const a = fmt.format(new Date(w.start * 1000)),
      b = fmt.format(new Date(windowEnd(w) * 1000));
    if (day < a.slice(0, 10) || day > b.slice(0, 10)) return [];
    const start = a.startsWith(day) ? a.slice(-5) : "00:00";
    const end = b.startsWith(day) ? b.slice(-5) : "24:00";
    return [{ id: w.id, title: "배포 · " + w.title, time: start, until: end }];
  });
}
