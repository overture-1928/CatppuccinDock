import type { Instance } from "../../features/widgets/contracts";
import {
  appViews,
  blank,
  fields,
  metric,
  native,
  supported,
  tools,
  type Block,
  type Canvas,
  type Catalog,
} from "./model";

const presets: Record<string, string[]> = {
  "adguard.dns": ["queries", "blocked", "ratio", "latency"],
  "jellyfin.library": ["movies", "series", "episodes", "music", "playing", "transcoding"],
  "jellyfin.playback": ["playing", "paused", "transcoding"],
  "kuma.status": ["up", "down", "maintenance", "uptime"],
  "monitoring.status": ["up", "down", "pending", "ratio"],
  "monitoring.metric": ["value", "time"],
  "weather.current": ["temperature", "location", "observed"],
  "proxy.changes": ["changes", "added", "changed", "removed"],
};

function kindOf(type: string) {
  if (type === "personal.note") return "text";
  return Object.keys(native).find((k) => native[k] === type) ?? type.split(".")[0];
}

export function customizable(type: string, catalog: Catalog) {
  const kind = kindOf(type);
  return !!catalog[type] && (kind in fields || kind === "text" || kind === "app") && supported(catalog, kind);
}

// Expand a native widget into independent blocks. Copy only data selectors and
// presentation, never an instance id, credentials, placement or measured values.
export function template(source: Instance, catalog: Catalog): Canvas {
  if (source.widget_type === "custom.canvas") return source.config as Canvas;
  const { widget_type: type, config: c } = source;
  const kind = kindOf(type);
  const [, part] = type.split(".");
  const server = source.integration_id || source.source_id;
  const selected = Array.isArray(c.summary_fields) ? c.summary_fields.map(String) : [];
  const blocks: Block[] = [];
  function add(key: string, patch: Partial<Block> = {}) {
    const b = blank(kind, blocks.length, catalog);
    const field = fields[kind]?.find((f) => f[0] === key);
    if (!field && kind !== "app" && kind !== "text") return;
    blocks.push({ ...b, ...(field && metric(field)), server: server || b.server, ...patch });
  }
  if (kind === "text") {
    add("", {
      label: source.title.slice(0, 40) || "메모",
      content: String(c.text || ""),
      color: String(c.color || "mauve"),
      wide: true,
    });
  } else if (kind === "app") {
    const app = tools.find((t) => t.id === c.target_app) ?? tools[0];
    for (const key of selected.length ? selected : ["status"]) {
      if (!Object.hasOwn(appViews, key)) continue;
      const view = key as keyof typeof appViews;
      if (app.local && (view === "updated" || view === "count")) continue;
      add("", { field: app.id, view, label: view === "status" ? app.name : appViews[view] });
    }
    if (!blocks.length) add("", { field: app.id, label: app.name });
  } else if (kind === "prometheus") {
    const queries = Array.isArray(c.metrics) ? c.metrics : [{ ...c, name: source.title || "조회 값" }];
    for (const q of queries)
      add("query", {
        label: String(q.name ?? "").slice(0, 40),
        content: String(q.query ?? ""),
        unit: String(q.unit ?? ""),
        decimals: Number(q.decimals ?? 1),
        display: c.window === "instant" ? "number" : "trend",
      });
  } else if (kind === "proxmox") {
    const keys = Array.isArray(c.metrics) ? c.metrics : selected.length ? selected : [part];
    for (const key of keys) {
      const field = key === "running" ? part : ["offline", "first"].includes(key) ? part + "_" + key : key;
      add(field, c.display === "number" ? { display: "number" } : {});
    }
  } else if (kind === "clock" || kind === "countdown") {
    const clock = kind === "clock";
    for (const field of selected.length ? selected : [clock ? "time" : "distance"])
      add(field === "time" && c.seconds ? "seconds" : field, {
        content: String((clock ? c.zone : c.target_date) || ""),
      });
  } else {
    const defaults = presets[type] ?? fields[kind].map((f) => f[0]);
    const main = String(c.metric ?? "");
    const focus = selected.map((k) =>
      k === "metric"
        ? main
        : k === "sessions" && !c.include_paused
          ? "playing"
          : k === "trend"
            ? "queries"
            : k,
    );
    if (!focus.length && main) focus.push(main);
    if (!focus.length && c.include_paused) focus.push("sessions");
    if (!focus.length && c.issues_only) focus.push("issue");
    const fieldsToUse = [...new Set([...focus, ...defaults])];
    for (const field of fieldsToUse) {
      if (field === "uptime" && c.show_uptime === false) continue;
      if (field === "playing" && focus.includes("sessions")) continue;
      if (field === "queries" && (c.show_trend || selected.includes("trend")))
        add(field, { display: "trend" });
      else if (kind === "metric" && field === "value" && server)
        add(field, { label: catalog[type]?.sources?.[server]?.slice(0, 40) || "측정값" });
      else add(field);
    }
  }
  const refresh = Number(c.refresh_interval);
  return {
    blocks,
    columns: blocks.length === 3 || blocks.length > 4 ? 3 : 2,
    window: String(c.window || "1h"),
    refresh_interval: Number.isInteger(refresh) && refresh >= 10 && refresh <= 86400 ? refresh : 60,
  };
}
