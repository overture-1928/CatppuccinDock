import {tr} from "../../shared/lib/locale.js";
import { ChevronDown, Plus } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import type { FieldEditorProps } from "../../features/widgets/contracts";
import { MetricActions, moveMetric } from "../../features/widgets/Overview";

export const metric = z.object({ name: z.string(), query: z.string(), unit: z.string(), decimals: z.number() });
type Setting = z.infer<typeof metric>;
const extras: Setting[] = [
  { name: "가동 대상", query: "sum(up)", unit: "개", decimals: 0 },
  { name: "중단 대상", query: "count(up) - sum(up)", unit: "개", decimals: 0 },
  { name: "평균 부하", query: "avg(node_load1)", unit: "", decimals: 2 },
  { name: "수신", query: 'sum(rate(node_network_receive_bytes_total{device!="lo"}[5m])) / 1e6', unit: "MB/s", decimals: 1 },
  { name: "송신", query: 'sum(rate(node_network_transmit_bytes_total{device!="lo"}[5m])) / 1e6', unit: "MB/s", decimals: 1 },
];

export function OverviewEditor({ field, value, change, widgets, connectionId }: FieldEditorProps) {
  const [open, setOpen] = useState(-1);
  if (field.type !== "array") return null;
  const rows = value as Setting[];
  const max = field.maxItems ?? 6;
  const presets = [...(field.default ?? []) as Setting[], ...extras];
  const saved = widgets.filter(w => w.widget_type === "prometheus.query" && w.integration_id === connectionId)
    .flatMap(({title,config}) => {
      const parsed = metric.safeParse({...config, name: (title || String(config.query)).slice(0, 32)});
      return parsed.success ? [parsed.data] : [];
    });
  function add(row: Setting) {
    change([...rows, row]);
    setOpen(rows.length);
  }
  return <fieldset className="metric-options">
    <legend>표시 지표 <span>{rows.length} / {max}</span></legend>
    <div>{rows.map((row, index) => {
      const name = row.name || "새 지표";
      const update = (next: Partial<Setting>) => change(rows.map((old, i) => i === index ? {...old, ...next} : old));
      return <div className="metric-row" key={index}>
        <button type="button" className="metric-name" aria-label={name + " 편집"} aria-expanded={open === index}
          onClick={() => setOpen(open === index ? -1 : index)}>
          <span>{name}</span><small>{row.unit}</small><ChevronDown size={14}/>
        </button>
        <MetricActions name={name} index={index} count={rows.length} move={to => {
          change(moveMetric(rows, index, to));
          setOpen(open === index ? to : open === to ? index : open);
        }} remove={() => {
          change(rows.filter((_, i) => i !== index));
          setOpen(open === index ? -1 : open > index ? open - 1 : open);
        }}/>
        <div className="metric-inputs" hidden={open !== index}
          onInvalidCapture={event => { event.currentTarget.hidden = false; setOpen(index); }}>
          <label>지표 이름<input required maxLength={32} pattern=".*\S.*" value={row.name}
            onChange={e => update({name:e.target.value})}/></label>
          <label>{tr("단위")}<input maxLength={16} value={row.unit} onChange={e => update({unit:e.target.value})}/></label>
          <label>소수 자릿수<select value={row.decimals} onChange={e => update({decimals:Number(e.target.value)})}>
            {[0,1,2,3,4,5].map(n => <option key={n}>{n}</option>)}
          </select></label>
          <label>PromQL<textarea required rows={3} maxLength={1024} spellCheck={false} placeholder="sum(up)"
            value={row.query} onChange={e => update({query:e.target.value.replace(/[\r\n\t]/g, " ")})}/></label>
        </div>
      </div>;
    })}</div>
    {rows.length < max && <div className="metric-add">
      <select aria-label="지표 추가" value="" onChange={e => add([...presets, ...saved][Number(e.target.value)])}>
        <option value="" disabled>지표 추가…</option>
        {saved.length > 0 && <optgroup label="이 서버의 저장된 PromQL">
          {saved.map((m, i) => <option value={presets.length + i} key={i}>{m.name}</option>)}
        </optgroup>}
        <optgroup label="기본 지표">
          {presets.map((m, i) => <option value={i} key={i}>{m.name}</option>)}
        </optgroup>
      </select>
      <button type="button" className="secondary-button"
        onClick={() => add({name:"", query:"", unit:"", decimals:1})}><Plus size={15}/>{tr("직접 입력")}</button>
    </div>}
    <small>이름을 눌러 PromQL과 단위를 수정하세요. CPU·메모리·디스크는 node_exporter 전체 평균이며 디스크는 루트 기준입니다. 각 식은 값 하나를 반환해야 합니다.</small>
  </fieldset>;
}
