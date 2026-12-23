import { z } from "zod";
import { useId, type ReactNode } from "react";
import { request } from "../../shared/core/api";
import type { Instance, Renderer, Summary } from "../widgets/contracts";

export async function fetchReading<T>(path:string, schema:z.ZodType<T>, signal:AbortSignal) {
  const result = await request(path + (path.includes("?")?"&":"?")+"last_good=true", z.looseObject({_last_good:z.number().optional(), _warning:z.string().optional(), _issue:z.string().optional(), _retry_in:z.number().optional()}), {method:"POST",signal});
  const data = schema.parse(result);
  return result._last_good ? {...data, _last_good:result._last_good, _warning:result._warning, _issue:result._issue, _retry_in:result._retry_in} : data;
}

export function evaluateSelection<T>(item:Instance,schema:z.ZodType<T>,queries:string[],signal:AbortSignal){
 return request("integrations/prometheus/"+encodeURIComponent(item.integration_id!)+"/evaluate",schema,{
   method:"POST",signal,body:JSON.stringify({queries,window:item.config.window,series:item.widget_type==="prometheus.query"})
 })
}

export function reading<T>(provider: string, schema: z.ZodType<T>, render: (data: T, item: Instance) => ReactNode,
  fields: Summary["fields"], values: (data:T, item:Instance)=>ReturnType<Summary["values"]>): Renderer {
  return {
    schemaVersion: 1,
    summary: { fields, values: (data, item) => values(schema.parse(data), item) },
    dataKey: item => JSON.stringify([item.integration_id, item.config.query, item.config.window]),
    load: (item, signal) => provider==="prometheus"&&item.config._bound
      ? evaluateSelection(item,schema,[String(item.config.query)],signal)
      : fetchReading("integrations/" + provider + "/" + encodeURIComponent(item.integration_id!) +
      "/refresh" + (item.config._switched?"":"?widget_id="+encodeURIComponent(item.id!)) + (provider==="prometheus"&&item.config._range?"&window="+encodeURIComponent(String(item.config._range)):""), schema, signal),
    render: (data, item) => render(schema.parse(data), item),
  };
}

export function Trend({ values, label }: { values: (number | null)[]; label: string }) {
  const id = useId();
  const valid = values.filter(value => value !== null);
  if (valid.length < 2) return null;
  const min = Math.min(...valid), max = Math.max(...valid);
  const coords = values.map((value, i) => {
    if (value === null) return "";
    const x = 200 * i / (values.length - 1);
    const y = max === min ? 20 : 37 - 34 * (value - min) / (max - min);
    return (i && values[i - 1] !== null ? "L" : "M") + x + " " + y;
  });
  const path = coords.join(" ");
  return <svg className="reading-trend" viewBox="0 0 200 40" preserveAspectRatio="none" role="img" aria-label={label}>
    {!values.includes(null) && <>
      <defs><linearGradient id={id} x2="0" y2="1">
        <stop stopColor="currentColor" stopOpacity=".24"/>
        <stop offset="1" stopColor="currentColor" stopOpacity="0"/>
      </linearGradient></defs>
      <path d={path + " L200 40 H0 Z"} fill={"url(#" + id + ")"}/>
    </>}
    <path d={path} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" fill="none" vectorEffect="non-scaling-stroke"/>
  </svg>;
}
