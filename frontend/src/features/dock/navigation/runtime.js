import { useEffect, useSyncExternalStore } from "react";
import { stored, remember } from "../../../shared/core/storage";
export function recovering() {
  return new URLSearchParams(location.search).get("safe") === "1";
}
const safeKey = (owner) => "dock:resume:" + owner;
const load = (key, fallback) => {
  try {
    return JSON.parse(stored(key)) || fallback;
  } catch {
    return fallback;
  }
};
export const lastBoot = (owner) => load(safeKey(owner), {});
export const safeFlags = () =>
  new Set((new URLSearchParams(location.search).get("checks") || "").split(",").filter(Boolean));
export function recoverySettings(settings) {
  if (!recovering()) return settings;
  const enabled = safeFlags();
  return {
    ...settings,
    plugins: enabled.has("plugins") ? settings.plugins : [],
    ...(!enabled.has("theme") && { colors: {}, theme_colors: {}, extra: { ...settings.extra, styles: null } }),
  };
}
const records = new Map();
const build = () =>
  ((document.querySelector("script[type=module]")?.src || "").split("/").pop().split(".")[0] || "dev")
    .replace(/[^\w-]/g, "")
    .slice(0, 48);
export function runtime(owner) {
  if (records.has(owner)) return records.get(owner);
  const key = "dock:runtime:" + owner,
    version = build(),
    state = load(key, {});
  const listeners = new Set();
  let value = {
    ...state,
    stops: state.stops || {},
    events: state.events || [],
    build: version,
    guard: state.guard !== false,
  };
  function update(patch) {
    value = { ...value, ...patch };
    remember(key, JSON.stringify(value));
    listeners.forEach((cb) => cb());
  }
  const starts = {},
    failures = new Map();
  function sample(kind, elapsed) {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > 86400000) return;
    const row = { kind, at: Date.now(), ms: Math.round(elapsed * 10) / 10, build: version };
    update({ events: [row, ...value.events].slice(0, 200) });
  }
  function stop(id, reason) {
    const stops = { ...value.stops };
    if (reason) stops[id] = { reason, at: Date.now() };
    else delete stops[id];
    failures.delete(id);
    update({ stops });
  }
  const data = {
    read: () => value,
    subscribe: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    sample,
    stop,
    update,
    start(kind) {
      starts[kind] = performance.now();
    },
    paint(kind) {
      const start = starts[kind];
      if (start == null) return;
      delete starts[kind];
      requestAnimationFrame(() => requestAnimationFrame(() => sample(kind, performance.now() - start)));
    },
    outcome(id, ok, at) {
      if (!id || !at) return;
      const previous = failures.get(id);
      if (previous?.at === at) return;
      const count = ok ? 0 : (previous?.count || 0) + 1;
      failures.set(id, { at, count });
      if (count >= 3 && value.guard && !value.stops[id]) stop(id, "연속 세 번 조회 실패");
    },
  };
  records.set(owner, data);
  return data;
}
export function useRuntime(owner) {
  const store = runtime(owner);
  return useSyncExternalStore(store.subscribe, store.read);
}
export function useStart(owner, tab, ready) {
  useEffect(() => {
    const s = runtime(owner);
    if (!ready) return;
    if (!s.loaded) {
      s.loaded = true;
      requestAnimationFrame(() => requestAnimationFrame(() => s.sample("home", performance.now())));
    }
    s.paint("tab");
    if (recovering()) return;
    const timer = setTimeout(() => {
      const previous = lastBoot(owner);
      if (previous.tab !== tab || previous.build !== s.read().build)
        remember(
          safeKey(owner),
          JSON.stringify({ tab, at: Date.now(), build: s.read().build, previous: previous.tab }),
        );
    }, 6000);
    return () => clearTimeout(timer);
  }, [owner, tab, ready]);
}
export function metrics(events, build) {
  const result = {};
  for (const kind of ["home", "tab", "search", "widget"]) {
    const rows = events
      .filter((e) => e.build === build && e.kind === kind)
      .map((v) => v.ms)
      .sort((a, b) => a - b);
    const at = (f) => rows[Math.ceil(rows.length * f) - 1];
    if (rows.length) result[kind] = { median: at(0.5), p95: at(0.95), count: rows.length };
  }
  return result;
}
export function useWatchReading(owner, id, query, failed) {
  const s = runtime(owner);
  const at = Math.max(query.dataUpdatedAt, query.errorUpdatedAt);
  useEffect(() => {
    s.outcome(id, !failed, at);
  }, [id, failed, at, s]);
  useEffect(() => {
    if (!query.isFetching || !id) return;
    const timer = setTimeout(() => {
      if (s.read().guard && document.visibilityState === "visible") s.stop(id, "30초 이상 응답 대기");
    }, 30000);
    return () => clearTimeout(timer);
  }, [s, id, query.isFetching]);
}
