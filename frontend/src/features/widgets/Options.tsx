import {DateField, FormInput} from "../../shared/ui/DateField";
import {tr} from "../../shared/lib/locale.js";
import { apps } from "../apps/catalog";
import type { Field } from "./contracts";

export function initialValue(field: Field, value?: unknown): unknown {
  const current = value ?? field.default;
  if (field.type === "object") {
    const obj = (current ?? {}) as Record<string, unknown>;
    return initialOptions(field.properties, obj);
  }
  if (field.type === "array") {
    const items = Array.isArray(current) ? current : [];
    return items.map(item => initialValue(field.items, item));
  }
  return current ?? field.enum?.[0] ?? (field.type === "boolean" ? false : "");
}

export function initialOptions(fields: Record<string, Field>, values: Record<string, unknown> = {}): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, initialValue(field, values[name])]));
}

type Props = { field: Field; name: string; value: unknown; change: (value: unknown) => void };
export function Option({ name, field, value, change }: Props) {
  const label = tr(field.title || name);
  if (field.type === "object") {
    const obj = value as Record<string, unknown>;
    return <fieldset className="option-group"><legend>{label}</legend>
      {Object.entries(field.properties).map(([key, child]) =>
        <Option key={key} name={key} field={child} value={obj[key]} change={next => change({ ...obj, [key]: next })}/>)}
    </fieldset>;
  }
  if (field.type === "array") {
    const list = value as unknown[];
    if (field.items.type === "string" && field.items.enum) {
      return <label>{label}<select multiple value={list.map(String)} required={!!field.minItems}
        onChange={e => change(Array.from(e.currentTarget.selectedOptions, option => option.value))}>
        {field.items.enum.map(item => <option key={item}>{item}</option>)}
      </select></label>;
    }
    return <fieldset className="option-group"><legend>{label}</legend>
      {list.map((item, index) => <div key={index}>
        <Option field={field.items} name={String(index + 1)} value={item}
          change={next => change(list.map((v, i) => i === index ? next : v))}/>
        <button type="button" className="secondary-button" disabled={list.length <= (field.minItems ?? 0)}
          onClick={() => change(list.filter((_, i) => i !== index))}>{tr("항목 삭제")}</button>
      </div>)}
      <button type="button" className="secondary-button" disabled={list.length >= (field.maxItems ?? 100)}
        onClick={() => change([...list, initialValue(field.items)])}>{tr("항목 추가")}</button>
    </fieldset>;
  }
  if (name==="target_date" && field.type==="string") return <label>{label}
    <DateField type="date" required max="9999-12-31" value={String(value)} onChange={e=>change(e.target.value)}/>
  </label>;
  if (field.enum && name==="target_app") return <label>{label}
    <select value={String(value)} onChange={event=>change(event.target.value)}>
      {apps.filter(a=>field.enum?.includes(a.id)).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
  </label>;
  if (field.enum) return <label>{label}
    <select value={String(value)} onChange={event => change(event.target.value)}>
      {field.enum.map(option => <option key={option} value={option}>{tr(({ bar: "막대", number: "숫자", ratio: "차단 비율", queries: "DNS 요청", blocked: "차단 수",
        latency: "응답 시간", movies: "영화", series: "시리즈", episodes: "에피소드", music: "음악",
        mauve: "보라", peach: "복숭아", green: "초록", blue: "파랑", instant: "현재 값", "1h": "최근 1시간", "6h": "최근 6시간", "24h": "최근 24시간" } as Record<string,string>)[option] || option)}</option>)}
    </select>
  </label>;
  if (field.type === "boolean") return <label className="checkbox-label">
    <input type="checkbox" checked={Boolean(value)} onChange={event => change(event.target.checked)}/>{label}
  </label>;
  if (field.type === "string" && name === "text") return <label>{label}
    <textarea required rows={5} maxLength={field.maxLength} value={String(value)} onChange={event => change(event.target.value)}/>
  </label>;
  const text = field.type === "string";
  return <label>{label}
    <FormInput type={text ? field.format==="date"?"date":field.format ? "url" : "text" : "number"} min={field.minimum} max={field.maximum}
      minLength={field.minLength} maxLength={field.maxLength} required={!text || !!field.minLength}
      step={field.type === "number" ? "any" : undefined} value={String(value)}
      onChange={event => change(text || event.target.value === "" ? event.target.value : event.target.valueAsNumber)}/>
  </label>;
}
