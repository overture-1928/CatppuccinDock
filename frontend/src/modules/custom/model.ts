import {region as displayLocale} from "../../shared/lib/locale.js";
import { tableRows } from "./collections"
import { extraFields } from "../sources/list";
import { z } from "zod";
import type { Definition, Instance } from "../../features/widgets/contracts";
import { request } from "../../shared/core/api";
import { bookmarkStatuses } from "../../shared/core/portal";
import { metrics as footer } from "../monitoring/module";
import { sync } from "../proxy/module";
import { weather } from "../weather/module";
import { apps } from "../../features/apps/catalog";
import { services } from "../../features/integrations/providers";

export const colors = {
  mauve: "보라",
  blue: "파랑",
  teal: "청록",
  green: "초록",
  peach: "복숭아",
  red: "빨강",
  yellow: "노랑",
  lavender: "라벤더",
};
type Field = [string, string, string, number?];
export const fields: Record<string, Field[]> = {
  proxmox: [
    ["cpu", "CPU", "%", 1],
    ["memory", "메모리", "%", 1],
    ["storage", "스토리지", "%", 1],
    ["nodes", "온라인 노드", "대"],
    ["vm", "가동 VM", "대"],
    ["lxc", "가동 LXC", "개"],
    ["nodes_offline", "오프라인 노드", "대"],
    ["vm_offline", "중지 VM", "대"],
    ["lxc_offline", "중지 LXC", "개"],
    ["nodes_first", "첫 노드", ""],
    ["vm_first", "첫 VM", ""],
    ["lxc_first", "첫 LXC", ""],
    ["name", "서버 이름", ""],
  ],
  prometheus: [["query", "가동 대상", "개"]],
  adguard: [
    ["queries", "DNS 요청", "건"],
    ["blocked", "차단", "건"],
    ["ratio", "차단율", "%", 1],
    ["latency", "응답 시간", "ms", 1],
  ],
  jellyfin: [
    ["playing", "재생 중", "개"],
    ["sessions", "전체 재생 세션", "개"],
    ["paused", "일시 정지", "개"],
    ["transcoding", "트랜스코딩", "개"],
    ["movies", "영화", "편"],
    ["series", "시리즈", "개"],
    ["episodes", "에피소드", "편"],
    ["music", "음악", "곡"],
  ],
  kuma: [
    ["up", "정상 서비스", "개"],
    ["down", "중단 서비스", "개"],
    ["total", "전체 서비스", "개"],
    ["uptime", "평균 가동률", "%", 1],
    ["maintenance", "점검 중", "개"],
    ["pending", "대기 중", "개"],
    ["unknown", "미확인", "개"],
    ["issue", "첫 이상 항목", ""],
  ],
  status: [
    ["up", "정상 북마크", "개"],
    ["down", "응답 없음", "개"],
    ["pending", "확인 대기", "개"],
    ["total", "전체 북마크", "개"],
    ["ratio", "정상 비율", "%", 1],
  ],
  metric: [
    ["value", "측정값", "", 1],
    ["name", "지표 이름", ""],
    ["state", "측정 상태", ""],
    ["time", "측정 시각", ""],
  ],
  proxy: [
    ["changes", "전체 변경", "건"],
    ["added", "추가", "건"],
    ["changed", "변경", "건"],
    ["removed", "삭제", "건"],
    ["time", "최근 확인", ""],
    ["state", "검토 상태", ""],
  ],
  weather: [
    ["temperature", "현재 기온", "", 1],
    ["location", "지역", ""],
    ["observed", "현지 관측 시각", ""],
  ],
  clock: [
    ["time", "현지 시각", ""],
    ["seconds", "현지 시각 (초)", ""],
    ["date", "현지 날짜", ""],
    ["offset", "UTC 시차", ""],
    ["city", "도시", ""],
  ],
  ...extraFields,
  countdown: [
    ["distance", "디데이", ""],
    ["date", "목표 날짜", ""],
    ["now", "오늘 날짜", ""],
  ],
};
export const tools = apps;
export const native: Record<string, string> = {
  app: "personal.app",
  clock: "personal.clock",
  countdown: "personal.countdown",
  weather: "weather.current",
  metric: "monitoring.metric",
  status: "monitoring.status",
  proxy: "proxy.changes",
};
export const appViews = {
  status: "현재 상태",
  name: "앱 이름",
  description: "앱 설명",
  count: "저장한 항목 수",
  updated: "최근 저장일",
};
export const names: Record<string, string> = {
  formula: "계산식",
  text: "텍스트",
  number: "숫자",
  app: "앱 상태",
  clock: "세계 시계",
  countdown: "디데이",
  ...Object.fromEntries(
    Object.keys(fields)
      .filter((k) => services[k])
      .map((k) => [k, services[k].name]),
  ),
  status: "북마크 상태",
  metric: "모니터링 지표",
  weather: "날씨",
  proxy: "프록시",
};
export type Catalog = Record<string, Definition>;
export type Collection={title:string;fields:string;where:string;equals:string;levels:string;layout:"table"|"cards";columns:number;limit:number}
export type Block = {
  definition?:{key:string;name:string;owner:string}
  measure?:{key:string;widget:string;group:string;slot:number}
  extract?:{side:"left"|"right";path:string;key:string;unit:string};
  visible?:"both"|"summary"|"detail"; alarm_only?:boolean;responsive?:boolean; diagnosis?:string;
  querySource?:string; page?:string; jump?:string; action?:string; target?:string; format?:string; image?:string; warningIcon?:string;
  kind: string;
  conditional?: boolean;
  threshold?: number;
  comparison?: "above" | "below";
  warning?: string;
  view?: keyof typeof appViews;
  label: string;
  color: string;
  icon?: string;
  divider?: boolean;
  wide: boolean;
  span?:number;
  rows?:number;
  field: string;
  server: string;
  content: string;
  amount: number;
  display: "bar" | "number" | "trend";
  maximum: number;
  decimals: number;
  unit: string;
};
export type Presentation={columns:number;size:number;gap:number;padding:number;border:boolean;legend:boolean;font:string};
export type Example={name:string;mode:string;inputs:(number|null)[];output:string};
export type Canvas = { free?: import("../../features/dock/editor/layout").FreeLayout; collection?:Collection; summary?:Presentation; detail?:Presentation; examples?:Example[]; blocks: Block[]; columns: number; window: string; refresh_interval: number };
type Result = {
  rows?: Record<string,string|number|boolean>[];
  value?: number;
  text?: string;
  unit?: string;
  sampled?: boolean;
  measured?: number;
  stale?: boolean;
  samples?: (number | null)[];
  error?: string;
};
export type Values = Record<number, Result>;

export function connections(catalog: Catalog, kind: string) {
  if (native[kind]) return catalog[native[kind]]?.sources;
  return Object.values(catalog).find((d) => d.module === kind && d.connections)?.connections;
}

export function supported(catalog: Catalog, kind: string) {
  if (native[kind]) return !!catalog[native[kind]];
  return kind === "formula" || kind === "text" || kind === "number" || !!connections(catalog, kind);
}
export function remote(kind: string) {
  return !!fields[kind] && kind !== "clock" && kind !== "countdown";
}
export function numericBlock(b: Block) {
  return (
    b.kind === "formula" ||
    b.kind === "number" ||
    (remote(b.kind) &&
      !["ci", "last", "location", "observed", "time", "name", "state", "issue"].includes(b.field) &&
      !b.field.endsWith("_first"))
  );
}
export function metric([field, label, unit, decimals = 0]: Field) {
  return { field, label, unit, decimals, display: unit === "%" ? ("bar" as const) : ("number" as const) };
}
export function blank(kind: string, index: number, catalog: Catalog): Block {
  const view: Block = {
    kind,
    label: names[kind],
    color: Object.keys(colors)[index],
    wide: false,
    field: "",
    server: "",
    content: "",
    amount: 0,
    display: "number",
    maximum: 100,
    decimals: 0,
    unit: "",
  };
  if (kind === "text") return { ...view, label: "메모" };
  if (kind === "formula") return { ...view, content: index >= 2 ? "A + B" : index ? "A * 2" : "1 + 1" };
  if (kind === "number") return view;
  if (kind === "app") return { ...view, field: "calendar", label: "캘린더" };
  const servers = Object.keys(connections(catalog, kind) ?? {});
  return {
    ...view,
    ...metric(fields[kind][0]),
    server: servers.length === 1 ? servers[0] : "",
    ...(kind === "clock" ? { content: "Asia/Seoul" } : {}),
    ...(kind === "metric" && servers.length === 1
      ? { label: connections(catalog, kind)![servers[0]].slice(0, 40) }
      : {}),
    ...(kind === "prometheus" ? { content: "sum(up)", display: "trend" } : {}),
  };
}

// The same placement calculation drives the miniature, the live editor and the two outer grids.
export function placement(card: Canvas, width: number) {
  const cols = Math.max(1, Math.min(card.columns, Math.floor((width + 10) / 90)));
  // Match the sparse CSS grid auto-placement algorithm used by the editor.
  const occupied=new Set<number>()
  let cursor=0,last=0
  for(const block of card.blocks){
    const span=block.wide?cols:Math.min(cols,block.span||1)
    while(cursor%cols+span>cols||Array.from({length:span},(_,i)=>cursor+i).some(i=>occupied.has(i)))cursor++
    for(let y=0;y<(block.rows||1);y++){
      for(let x=0;x<span;x++)occupied.add(cursor+y*cols+x)
    }
    last=Math.max(last,cursor+((block.rows||1)-1)*cols+span)
    cursor+=span
  }
  return { cols, rows: Math.max(1, Math.ceil(last / cols)) };
}

export function gridHeight(item: Instance, width: number, row: number) {
  const free=(item.config as Canvas).free;
  if(free)return Math.min(12,Math.max(3,Math.ceil((62+(free.pages.length>1?28:0)+free.height*Math.min(1,Math.max(0,width-26)/free.width))/(row+8))));
  const { rows } = placement(item.config as Canvas, width - 26);
  return Math.min(12, Math.max(3, Math.ceil((64 + rows * 59 + 8) / (row + 8))));
}

const resource = z.object({ name: z.string().optional(), type: z.string(), status: z.string() });
const pve = z.object({
  error: z.string(),
  config: z.object({ name: z.string().optional(), enabled: z.boolean() }),
  data: z.object({
    summary: z.record(z.string(), z.unknown()).optional(),
    nodes: z.array(resource),
    guests: z.array(resource),
  }),
});
const monitors = z.object({
  monitors: z.array(
    z.object({ name: z.string().optional(), status: z.string(), uptime: z.number().nullable() }),
  ),
});
const batch = z.object({
  metrics: z.array(
    z.union([z.object({ error: z.string() }), z.object({ values: z.array(z.number().nullable()) })]),
  ),
});
const numeric = z.record(z.string(), z.union([z.number(), z.array(z.number())]));
const empty = { error: "데이터 없음" };
function single(value: unknown): Result {
  return typeof value === "number" && Number.isFinite(value) ? { value } : empty;
}
export function sourceResult(kind: string, data: unknown): (field: string) => Result {
  if (extraFields[kind]) {
    const parsed = z
      .object({
        metrics: z.record(z.string(), z.union([z.number(), z.string()])),
        unit: z.string().optional(),
      })
      .parse(data);
    return (field) => {
      const v = parsed.metrics[field];
      return typeof v === "string"
        ? { text: v }
        : { ...single(v), unit: field === "value" ? parsed.unit : undefined };
    };
  }
  if (kind === "proxmox") {
    const result = pve.parse(data);
    const { nodes, guests, summary } = result.data;
    if (!result.config.enabled || result.error) return () => ({ error: result.error || "꺼진 서버" });
    return (field) => {
      if (field === "name") return { text: result.config.name };
      const [group, mode] = field.split("_");
      if (["nodes", "vm", "lxc"].includes(group)) {
        const rows =
          group === "nodes" ? nodes : guests.filter((g) => g.type === (group === "vm" ? "qemu" : "lxc"));
        if (mode === "first") return { text: rows[0]?.name || "항목 없음" };
        const up = rows.filter((g) => ["online", "running"].includes(g.status)).length;
        return single(mode === "offline" ? rows.length - up : up);
      }
      return single(summary?.[field]);
    };
  }
  if (kind === "kuma") {
    const rows = monitors.parse(data).monitors;
    const rates = rows.map((m) => m.uptime).filter((n) => n !== null);
    return (field) =>
      field === "issue"
        ? { text: rows.find((m) => m.status !== "up")?.name ?? (rows.length ? "모두 정상" : "항목 없음") }
        : field === "uptime"
          ? single(rates.reduce((a, b) => a + b, 0) / rates.length)
          : single(field === "total" ? rows.length : rows.filter((m) => m.status === field).length);
  }
  const values = numeric.parse(data);
  return (field) => ({
    ...single(field === "sessions" ? Number(values.playing) + Number(values.paused) : values[field]),
    samples: field === "queries" && Array.isArray(values.trend) ? values.trend : undefined,
  });
}

export function blockKey(b: Block, window: string) {
  return JSON.stringify([b.kind, b.server, b.field, ...(b.extract?[b.extract.path]:[]), ...(b.kind === "prometheus" ? [window, b.content] : [])]);
}

export function sourceKey(card: Canvas) {
  return JSON.stringify(card.blocks.map((b) => blockKey(b, card.window)));
}

function checked(at: number | null) {
  return at ? new Date(at * 1000).toLocaleTimeString(displayLocale()) : "확인 대기";
}

// Fetch once per endpoint even if a card uses several fields or footer metrics.
async function readSource(kind: string, server: string, signal: AbortSignal, origin: string): Promise<(b: Block) => Result> {
  if (kind === "status") {
    const all = Object.values(await request("bookmark-status", bookmarkStatuses, { signal }));
    const total = all.length;
    const up = all.filter((s) => s.state === "up").length;
    const down = all.filter((s) => s.state === "down").length;
    const counts: Record<string, number> = {
      up,
      down,
      total,
      pending: total - up - down,
      ratio: (100 * up) / total,
    };
    return ({ field }) => single(counts[field]);
  }
  if (kind === "metric") {
    const { metrics } = await request("footer", footer, { signal });
    return ({ field, server }) => {
      const row = metrics.find((r) => r.id === server);
      if (!row) return { error: "데이터 소스를 확인하세요." };
      const { result } = row;
      if (field === "name") return { text: row.name };
      if (field === "time") return { text: checked(row.checked_at) };
      if (field === "state") return { text: result.state || "확인 대기" };
      if (!result.available) return { error: "측정 대기 중" };
      if (result.value == null && result.state) return { text: result.state };
      return { ...single(result.value), unit: row.unit, samples: result.points };
    };
  }
  if (kind === "weather") {
    const data = await request("weather", weather, { signal });
    return ({ field }) => {
      if (!data.available) return { error: "날씨를 불러올 수 없어요." };
      if (field === "location") return { text: data.resolved_location || data.location || "지역 미지정" };
      if (field === "observed") return { text: data.observed_at?.replace("T", " ") || "관측 시각 미제공" };
      return { ...single(data.temperature), unit: "°" + (data.scale || "C") };
    };
  }
  const id = encodeURIComponent(server);
  if (kind === "proxy") {
    const data = await request("admin/proxy-sources/" + id + "/sync", sync, { signal });
    return ({ field }) => {
      if (!data.enabled || data.error || !data.checked_at)
        return { error: data.error || (data.enabled ? "확인 대기 중" : "변경 감지 꺼짐") };
      if (field === "time") return { text: checked(data.checked_at) };
      if (field === "state") return { text: data.changes.length ? "검토 필요" : "변경 없음" };
      return single(data.changes.filter((c) => field === "changes" || field === c.kind).length);
    };
  }
  const payload=await request("integrations/" + kind + "/" + id + "/refresh"+origin, z.unknown(), { method: "POST", signal })
  const read=sourceResult(kind,payload)
  return ({field,extract})=>{
    const result=read(field)
    if(!extract)return result
    const rows=tableRows(payload,extract.path)
    return rows&&!result.error?{...result,rows}:result
  };
}

export async function load(card: Canvas, signal: AbortSignal, previous: Values = {}, canvasId=""): Promise<Values> {
  const origin=canvasId?"?canvas_id="+encodeURIComponent(canvasId):"";
  const values: Values = {};
  const groups = new Map<string, number[]>();
  card.blocks.forEach(({ kind, server }, index) => {
    if (!remote(kind)) return;
    if (!server && kind !== "weather" && kind !== "status") {
      values[index] = { error: native[kind] ? "데이터 소스를 선택하세요." : "서버를 선택하세요." };
      return;
    }
    const key = kind==="prometheus"&&card.blocks[index].extract?"labels/"+index:kind === "metric" ? "footer" : kind + "/" + server;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(index);
  });
  await Promise.all(
    [...groups.values()].map(async (ids) => {
      const { kind, server } = card.blocks[ids[0]];
      try {
        if(kind==="prometheus"&&card.blocks[ids[0]].extract){
          const block=card.blocks[ids[0]]
          const data=await request("integrations/prometheus/"+encodeURIComponent(server)+"/evaluate"+origin,z.object({series:z.array(z.object({labels:z.record(z.string(),z.string()),values:z.array(z.number().nullable())}))}),{
            method:"POST",signal,body:JSON.stringify({series:true,labels:true,queries:[block.content],window:"instant"})
          })
          const rows=data.series.map(s=>({...s.labels,value:s.values.at(-1)}))
          values[ids[0]]={text:rows.length+"개 시계열",rows:tableRows(rows,"")}
        }else if (kind === "prometheus") {
          const queries = ids.map((i) => card.blocks[i].content);
          const { metrics } = await request(
            "integrations/prometheus/" + encodeURIComponent(server) + "/evaluate"+origin,
            batch,
            {
              method: "POST",
              signal,
              body: JSON.stringify({ window: card.window, queries }),
            },
          );
          ids.forEach((id, i) => {
            const m = metrics[i];
            const last = previous[id];
            values[id] = !m
              ? empty
              : "error" in m
                ? last?.measured && Date.now() - last.measured < 86400000
                  ? { ...last, stale: true, error: m.error }
                  : m
                : { ...single(m.values.at(-1)), samples: m.values };
          });
        } else {
          const read = await readSource(kind, server, signal,origin);
          ids.forEach((i) => {
            values[i] = read(card.blocks[i]);
          });
        }
      } catch (error) {
        if (signal.aborted) throw error;
        const message =
          error instanceof Error && !(error instanceof z.ZodError) ? error.message : "응답을 확인하세요.";
        const revoked =
          error &&
          typeof error === "object" &&
          "status" in error &&
          [401, 403, 404, 409, 422].includes(Number(error.status));
        for (const id of ids) {
          const last = previous[id];
          values[id] =
            !revoked && last?.measured && Date.now() - last.measured < 86400000
              ? { ...last, stale: true, error: message }
              : { error: message };
        }
      }
    }),
  );
  // Never combine server history with samples collected in this account's query cache.
  card.blocks.forEach((_, i) => {
    const result = values[i],
      last = previous[i];
    if (result && !result.error) result.measured = Date.now();
    if (result?.stale || result?.value == null || (result.samples?.filter((n) => n != null).length ?? 0) >= 2)
      return;
    const past = last?.sampled && last.unit === result.unit ? (last.samples ?? []) : [];
    result.samples = [...past.slice(-59), result.value];
    result.sampled = true;
  });
  return values;
}
