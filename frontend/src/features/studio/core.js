import {region as displayLocale} from "../../shared/lib/locale.js";
import { useTransfers } from "./lab/vault";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../shared/lib/api";
import { calculate } from "../../modules/custom/formula";
import { apps } from "../apps/catalog";

export const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, "0")).join("");
export function useForge(owner, enabled, open, perform) {
  const client = useQueryClient(),
    key = ["forge", owner];
  const desk = useQuery({
    queryKey: key,
    queryFn: () => api("hub/forge"),
    enabled,
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: () => (document.querySelector("dialog[open]") ? false : 90000),
  });
  const [capture, setCapture] = useState("");
  const [boardId, chooseBoard] = useState(""),
    [inspect, inspectWidget] = useState(""),
    [jump, setJump] = useState(null);
  const [selected, setSelected] = useState(""),
    [channels, send] = useState({}),
    [masked, mask] = useState(false),
    [draft, suggest] = useState(null);
  const graphs = useQuery({
    queryKey: ["graphs", owner],
    queryFn: () => api("hub/graphs"),
    enabled,
    refetchOnWindowFocus: false,
    refetchInterval: (q) =>
      document.querySelector(".fg-canvas") ? false : q.state.data?.runs?.some((v) => !v.done) ? 5000 : 45000,
  });
  const save = (patch) =>
    perform(async () => {
      if (!desk.data) throw Error("계정 정보를 불러오세요.");
      try {
        const result = await api("hub/forge", {
          method: "PUT",
          body: JSON.stringify({ ...desk.data, ...patch }),
        });
        client.setQueryData(key, result);
      } catch (e) {
        if (e.status === 409) desk.refetch();
        throw e;
      }
    });
  const launch = (id) => {
    setSelected(id);
    open("내 앱");
  };
  const media = useTransfers(owner);
  return {
    media,
    capture,
    setCapture,
    boardId,
    chooseBoard,
    inspect,
    inspectWidget,
    jump,
    setJump,
    openBoard: (id) => {
      chooseBoard(id);
      open("대시보드");
    },
    desk: desk.data,
    deskError: desk.error,
    selected,
    setSelected,
    channels,
    send,
    masked,
    mask,
    save,
    refresh: desk.refetch,
    launch,
    graphs,
    draft,
    suggest,
  };
}
export function pin(h, term = "", source = "all", title = "",lens) {
  h.setPanel("");
  h.board.showWidgets(false);
  h.board.setIntent({
    action: "create",
    picker: {
      bookmark: true,
      seed: {
        id: null,
        widget_type: "hub.view",
        title: (title || term || "검색 결과").slice(0, 70),
        config: { ...(lens?{lens}:{}),source, term: term.slice(0, 100), send: "", receive: "", refresh_interval: 60 },
        enabled: true,
        schema_version: 1,
        source_id: null,
        integration_id: null,
        layout: { x: 0, y: 0, w: 6, h: 4 },
      },
    },
  });
}
export function values(a, row, all) {
  const nums = [];
  return a.fields.map((f) => {
    const value = row.values[f.id] || "";
    const num =
      f.type === "formula"
        ? calculate(f.option, nums)
        : f.type === "number" && value
          ? Number(value)
          : f.type === "check"
            ? Number(value || 0)
            : undefined;
    if (f.type === "rollup") {
      const [id, relation, target, op] = f.option.split(":");
      const a2 = all.find((o) => o.id === id);
      const group = a2?.rows.filter((r) => r.values[relation] === row.id) ?? [];
      const data = group
        .map((r) => r.values[target])
        .filter((v) => v != null && v !== "")
        .map(Number)
        .filter(Number.isFinite);
      const sum = data.reduce((x, y) => x + y, 0);
      const n = !a2
        ? undefined
        : op === "count"
          ? group.length
          : op === "sum"
            ? sum
            : !data.length
              ? undefined
              : op === "mean"
                ? sum / data.length
                : op === "min"
                  ? Math.min(...data)
                  : Math.max(...data);
      nums.push(n);
      return { f, label: n == null ? "—" : String(Number(n.toFixed(5))), num: n };
    }
    nums.push(num);
    let label = value;
    if (f.type === "formula") label = num == null ? "—" : String(Number(num.toFixed(5)));
    if (f.type === "check") label = num ? "완료" : "미완료";
    if (f.type === "link") {
      const target = all.find((o) => o.id === f.option),
        linked = target?.rows.find((i) => i.id === value);
      label = linked ? recordName(linked, target) : value ? "연결 끊김" : "";
    }
    return { f, label, num };
  });
}
export function recordName(r, a) {
  return a.fields.map((i) => r.values[i.id]).find((v) => v && !v.startsWith("data:")) || r.id.slice(0, 7);
}
export function useIndex(h, on = true) {
  return useQuery({
    queryKey: ["forge-index", h?.owner],
    enabled: !!h?.ready && on,
    queryFn: () => api("hub/forge/index"),
    staleTime: 10000,
    refetchInterval: 60000,
  });
}
export function catalog(h, index = [], source = "all") {
  const list = [],
    all = h.forge.desk?.apps || [];
  if (["all", "links"].includes(source))
    for (const t of h.page.tabs)
      for (const c of t.categories)
        for (const b of c.links)
          list.push({
            id: b.id,
            source: "북마크",
            title: b.name,
            detail: [t.name, c.name, b.url].join(" · "),
            url: b.url,
            open: () => window.open(b.url, "_blank", "noopener,noreferrer"),
          });
  if (["all", "widgets"].includes(source))
    for (const w of h.board.dashboard.data?.widgets || [])
      list.push({
        id: w.id,
        source: "위젯",
        title: w.title || w.widget_type,
        detail: w.config?.text || w.config?.content || w.widget_type,
        open: () => {
          h.setPanel("");
          h.switchSurface("widgets");
        },
      });
  for (const a of all)
    if (source === "all" || source === a.id)
      for (const r of a.rows) {
        const cells = values(a, r, all).filter((c) => c.f.type !== "image");
        list.push({
          id: r.id,
          ref:"my:"+a.id+":"+r.id,
          source: a.name,
          title: cells[0]?.label || recordName(r, a),
          detail: cells
            .slice(1)
            .map((c) => c.f.name + " " + c.label)
            .join(" · "),
          open: () => h.forge.launch(a.id),
        });
      }
  for (const r of index)
    if (["all", "records", r.app].includes(source))
      list.push({
        ...r,
        source: apps.find((a) => a.id === r.app)?.name || r.app,
        open: () => {
          h.setPanel("");
          h.openTool(r.app);
        },
      });
  return list;
}
export const filter = (list, term) => {
  const words = term.toLocaleLowerCase().trim().split(/\s+/);
  return list.filter((r) =>
    words.every((w) => [r.title, r.detail, r.source].join(" ").toLocaleLowerCase().includes(w)),
  );
};
export const clip = (r) => ({
  title: r.title.trim().slice(0, 80) || "항목",
  detail: String(r.detail || "").slice(0, 3000),
  source: r.source.slice(0, 80),
});
export const loadDesk = (h) => h.forge.desk;
export const describe = (v) => String(v?.name || v?.title || v);
export const format = (at) =>
  new Date(at * 1000).toLocaleString(displayLocale(), {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
