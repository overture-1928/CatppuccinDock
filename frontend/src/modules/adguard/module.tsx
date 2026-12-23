import {region as displayLocale} from "../../shared/lib/locale.js";
import { z } from "zod";
import type { Module } from "../../features/widgets/contracts";
import { reading, Trend } from "../../features/integrations/readings";
import { Reading, stat } from "../../features/widgets/Readings";

const result = z.object({ queries:z.number(), blocked:z.number(), ratio:z.number(), latency:z.number(), trend:z.array(z.number()) });
const metrics = {queries:["DNS 요청","건"], blocked:["차단","건"], ratio:["차단 비율","%"], latency:["응답 시간","ms"]};
export default {
  id: "adguard", version: 1,
  widgets: {
    "adguard.dns": reading("adguard", result, (data, {config}) => {
      const key = config.metric as keyof typeof metrics;
      return <div className="dns-reading">
        <Reading value={data[key].toLocaleString(displayLocale(),{maximumFractionDigits:2})} unit={metrics[key][1]} label={metrics[key][0]}/>
        {config.show_trend === true && <Trend values={data.trend} label="DNS 요청 추이"/>}
        <span>요청 {data.queries.toLocaleString()} · 차단 {data.blocked.toLocaleString()}</span>
        <p>차단 비율 {data.ratio.toLocaleString()}% · 응답 시간 {data.latency.toLocaleString()}ms</p>
      </div>;
    }, {metric:"선택한 지표 따르기", queries:"DNS 요청", blocked:"차단 수", ratio:"차단 비율", latency:"응답 시간", trend:"요청 추이"},
    (data,{config}) => {
      const metric = config.metric as keyof typeof metrics;
      return {
        metric:stat(data[metric], metrics[metric][1]), queries:stat(data.queries, "요청"), blocked:stat(data.blocked, "차단"),
        ratio:stat(data.ratio,"%"), latency:stat(data.latency,"ms"), trend:<Trend values={data.trend} label="DNS 요청 추이"/>,
      };
    }),
  },
} satisfies Module;
