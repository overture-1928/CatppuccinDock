import {region as displayLocale} from "../../shared/lib/locale.js";
import {tr} from "../../shared/lib/locale.js";
import { z } from "zod";
import type { Module } from "../../features/widgets/contracts";
import { reading, Trend } from "../../features/integrations/readings";
import { stat } from "../../features/widgets/Readings";
import { overview } from "./overview";

const result = z.object({series:z.array(z.object({label:z.string(), values:z.array(z.number().nullable())}))});
export default {
  id: "prometheus", version: 1,
  widgets: {
    "prometheus.overview": overview,
    "prometheus.query": reading("prometheus", result, ({series}, {config}) => {
      if (!series.length) return <p>표시할 값이 없습니다. PromQL 식과 기간을 확인하세요.</p>;
      const decimals = Number(config.decimals);
      return series.slice(0, Number(config.limit)).map(({label, values}, index) => {
        const samples = values.filter(v => v!==null);
        const format = (n:number) => n.toFixed(decimals) + String(config.unit);
        return <div className="series-reading" key={label + index}>
          <div><span>{label || String(config.query)}</span>
            <strong>{values.at(-1)?.toLocaleString(displayLocale(),{minimumFractionDigits:decimals,maximumFractionDigits:decimals})}
              <small>{String(config.unit)}</small></strong></div>
          <Trend values={values} label={label + " 추이"}/>
          {samples.length>1 && <div className="series-stats">
            <span>{tr("최소")} {format(Math.min(...samples))}</span>
            <span>{tr("평균")} {format(samples.reduce((a,b) => a+b,0)/samples.length)}</span>
            <span>최대 {format(Math.max(...samples))}</span>
          </div>}
        </div>;
      });
    }, {value:"현재 값", label:"시계열 이름", trend:"변화 추이", mean:"평균", peak:"최댓값", count:"시계열 수"},
    ({series},{config}) => {
      const first = series[0];
      if (!first) return null;
      const values = first.values.filter(v => v != null);
      const format = (value: number | null | undefined) => stat(value?.toFixed(Number(config.decimals)),String(config.unit));
      return {
        value:format(first.values.at(-1)), label:first.label || String(config.query), count:stat(series.length,"시계열"),
        trend:values.length>1 ? <Trend values={first.values} label="시계열 추이"/> : "추이 없음",
        mean:format(values.length ? values.reduce((a,b) => a+b,0)/values.length : null),
        peak:format(values.length ? Math.max(...values) : null),
      };
    }),
  },
} satisfies Module;
