import {region as displayLocale} from "../../shared/lib/locale.js";
import {tr} from "../../shared/lib/locale.js";
import { Box, Cpu, HardDrive, LayoutDashboard, MemoryStick, Monitor, Server } from "lucide-react";
import { openPanel } from "./panel";
import { z } from "zod";
import type { FieldEditorProps, Instance, Module, Renderer } from "../../features/widgets/contracts";
import { MetricActions, moveMetric, Overview } from "../../features/widgets/Overview";
import { Reading, ResourceList, stat } from "../../features/widgets/Readings";
import { request } from "../../shared/core/api";

const resource = z.looseObject({ id: z.string(), name: z.string(), type: z.string(), status: z.string() });
const inventory = z.looseObject({
  error: z.string(), checked_at: z.number().nullable(), config: z.looseObject({ name: z.string(), enabled: z.boolean() }),
  data: z.looseObject({ summary: z.looseObject({
    cpu: z.number().nullable(), memory: z.number().nullable(), storage: z.number().nullable(),
  }).optional(), nodes: z.array(resource), guests: z.array(resource) }),
});

const fields = {cpu:"CPU", memory:"메모리", storage:"스토리지", nodes:"노드", vm:"가상 머신", lxc:"LXC"};
type Key = keyof typeof fields;

function Resources({value, change}: FieldEditorProps) {
  const rows = value as Key[];
  return <fieldset className="metric-options">
    <legend>표시 지표 <span>{rows.length} / 6</span></legend>
    <div>{rows.map((key, index) => <div className="metric-row" key={key}>
      <span className="metric-name">{fields[key]}</span>
      <MetricActions name={fields[key]} index={index} count={rows.length}
        move={to => change(moveMetric(rows, index, to))}
        remove={() => change(rows.filter(item => item !== key))}/>
    </div>)}</div>
    {rows.length < 6 && <div className="metric-add">
      <select aria-label="지표 추가" value="" onChange={e => change([...rows, e.target.value])}>
        <option value="" disabled>지표 추가…</option>
        {(Object.keys(fields) as Key[]).filter(key => !rows.includes(key)).map(key =>
          <option value={key} key={key}>{fields[key]}</option>)}
      </select>
    </div>}
    <small>노드, 가상 머신, LXC는 가동 수와 전체 수를 함께 표시합니다.</small>
  </fieldset>;
}

function overview(value: unknown, item: Instance, detailed: boolean) {
  const {data, config, checked_at, error} = inventory.parse(value);
  if (!config.enabled) return <p>연동이 꺼져 있어요.</p>;
  if (error && !checked_at) return <p role="alert">{error}</p>;
  const rows = (item.config.metrics as Key[]).map(key => {
    const name = fields[key];
    if (key === "nodes" || key === "vm" || key === "lxc") {
      const group = key === "nodes" ? data.nodes : data.guests.filter(g => g.type === (key === "vm" ? "qemu" : "lxc"));
      const up = group.filter(g => ["online","running"].includes(g.status)).length;
      return {name, value: String(up), unit: "/ " + group.length, percent: group.length ? up * 100 / group.length : undefined};
    }
    const percent = data.summary?.[key] ?? undefined;
    return {name, value: percent?.toLocaleString(displayLocale(), {maximumFractionDigits:1}) ?? "—", unit:"%", percent};
  });
  return <>
    {error && <p role="alert">{error} · 마지막 정상 조회 {new Date(checked_at! * 1000).toLocaleString(displayLocale())}</p>}
    {detailed && <small>노드와 게스트는 가동 수 / 전체 수 기준입니다.</small>}
    <Overview rows={rows} detailed={detailed}/>
    {detailed && <button className="resource-details" disabled={!!error} onClick={() => openPanel(item.integration_id!)}>
      {config.name} {tr("상세 정보 열기")}
    </button>}
  </>;
}

function renderer(key: "cpu" | "memory" | "storage" | "nodes" | "lxc" | "qemu"): Renderer {
  const resources = key==="nodes" || key==="qemu" || key==="lxc";
  const labels = {cpu:"CPU", memory:"메모리", storage:"스토리지"};
  const fields: Record<string,string> = resources
    ? {running:"가동 수", first:"첫 리소스", offline:"중지 수", name:"서버 이름"}
    : {[key]:labels[key], ...labels, name:"서버 이름"};
  return {
    icon: { cpu: Cpu, memory: MemoryStick, storage: HardDrive, nodes: Server, qemu: Monitor, lxc: Box }[key],
    schemaVersion: 1,
    summary: {
      fields,
      values(value) {
        const {config,data,error,checked_at} = inventory.parse(value);
        if (!config.enabled) return null;
        if (error && !checked_at) return error;
        if (resources) {
          const rows = key==="nodes" ? data.nodes : data.guests.filter(row => row.type===key);
          const up = rows.filter(r => ["online","running"].includes(r.status)).length;
          return {running:stat(up,"/ "+rows.length+" 가동"), offline:stat(rows.length-up,"중지"),
            first:rows[0]?.name || "항목 없음", name:config.name};
        }
        const usage = (metric:keyof typeof labels) => stat(data.summary?.[metric],metric===key ? "%" : "% "+labels[metric]);
        return {cpu:usage("cpu"), memory:usage("memory"), storage:usage("storage"), name:config.name};
      },
    },
    dataKey: item => String(item.integration_id),
    load: (item, signal) => request(`integrations/proxmox/${encodeURIComponent(item.integration_id!)}/refresh`, inventory, { method: "POST", signal }),
    render(value, item) {
      const { data, config, error, checked_at } = inventory.parse(value);
      if (!config.enabled) return <p>연동이 꺼져 있어요.</p>;
      if (error && !checked_at) return <p role="alert">{error}</p>;
      const warning = error && <p role="alert">
        {error} · 마지막 정상 조회 {new Date(checked_at! * 1000).toLocaleString(displayLocale())}
      </p>;
      if (key === "nodes" || key === "qemu" || key === "lxc") {
        const rows = key === "nodes" ? data.nodes : data.guests.filter(row => row.type === key);
        return <>
          {warning}
          <button className="resource-details" disabled={!!error} onClick={() => openPanel(item.integration_id!)}>
            {config.name} {tr("상세 정보 열기")}
          </button>
          <ResourceList rows={rows}/>
        </>;
      }
      const percent = data.summary?.[key];
      return <>{warning}{percent == null ? <p>측정값을 기다리고 있어요.</p>
        : <Reading value={percent} unit="%" label={config.name} meter={item.config.display !== "number"}/>}
        <ul className="widget-resources">{(Object.keys(labels) as (keyof typeof labels)[]).map(metric =>
          <li key={metric}>{labels[metric]}<span>{data.summary?.[metric] ?? "—"}%</span></li>)}</ul>
        <button className="resource-details" disabled={!!error} onClick={() => openPanel(item.integration_id!)}>
          {config.name} {tr("상세 정보 열기")}
        </button>
      </>;
    },
  };
}

export default {
  id: "proxmox", version: 1,
  widgets: {
    "proxmox.overview": {
      icon: LayoutDashboard, description: "CPU · 메모리 · 스토리지 · 노드 · VM · LXC", schemaVersion: 1, fieldEditors: {metrics:Resources},
      dataKey: item => String(item.integration_id),
      load: (item, signal) => request(`integrations/proxmox/${encodeURIComponent(item.integration_id!)}/refresh`, inventory, { method: "POST", signal }),
      compact: (value, item) => overview(value, item, false),
      render: (value, item) => overview(value, item, true),
    },
    "proxmox.cpu": renderer("cpu"), "proxmox.memory": renderer("memory"),
    "proxmox.storage": renderer("storage"), "proxmox.nodes": renderer("nodes"),
    "proxmox.vm": renderer("qemu"), "proxmox.lxc": renderer("lxc"),
  },
} satisfies Module;
