import {region as displayLocale} from "../../shared/lib/locale.js";
import { ChartNoAxesCombined } from "lucide-react";
import { z } from "zod";
import { fetchReading, evaluateSelection } from "../../features/integrations/readings";
import type { Instance, Renderer } from "../../features/widgets/contracts";
import { Overview } from "../../features/widgets/Overview";
import { metric, OverviewEditor } from "./OverviewEditor";

const result = z.object({
  metrics: z.array(
    z.union([
      z.object({
        values: z.array(z.number().nullable()),
        measured: z.number().optional(),
        warning: z.string().optional(),
      }),
      z.object({ error: z.string() }),
    ]),
  ),
});

function content(data: unknown, item: Instance, detailed: boolean) {
  const response = result.parse(data);
  const rows = metric
    .array()
    .parse(item.config.metrics)
    .map(({ name, decimals, unit }, index) => {
      const reading = response.metrics[index];
      const samples = reading && "values" in reading ? reading.values : [];
      const current = samples.at(-1);
      const error =
        reading && "error" in reading ? reading.error : current == null ? "데이터 없음" : undefined;
      return {
        name,
        unit,
        samples,
        error,
        warning: reading && "values" in reading ? reading.warning : undefined,
        percent: unit === "%" && current != null ? current : undefined,
        value:
          current?.toLocaleString(displayLocale(), {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          }) ?? "—",
      };
    });
  return (
    <>
      {detailed && (
        <small>
          {
            { instant: "현재 값", "1h": "최근 1시간", "6h": "최근 6시간", "24h": "최근 24시간" }[
              String(item.config.window)
            ]
          }
        </small>
      )}
      <Overview rows={rows} detailed={detailed} />
    </>
  );
}

export const overview: Renderer = {
  icon: ChartNoAxesCombined,
  description: "CPU · 메모리 · 디스크 등 최대 6개 지표",
  schemaVersion: 1,
  fieldEditors: { metrics: OverviewEditor },
  dataKey: (item) =>
    JSON.stringify([
      item.integration_id,
      "overview",
      item.config.window,
      metric
        .array()
        .parse(item.config.metrics)
        .map((m) => m.query),
    ]),
  load: async (item, signal, previous) => {
    if(item.config._bound) return evaluateSelection(item,result,metric.array().parse(item.config.metrics).map(m=>m.query),signal)
    const response = await fetchReading(
      "integrations/prometheus/" +
        encodeURIComponent(item.integration_id!) +
        "/refresh?widget_id=" +
        encodeURIComponent(item.id!) + (item.config._range?"&window="+encodeURIComponent(String(item.config._range)):""),
      result,
      signal,
    );
    const before = result.safeParse(previous).data;
    const now = Date.now();
    const time =
      "_last_good" in response && typeof response._last_good === "number" ? response._last_good * 1000 : now;
    return {
      ...response,
      metrics: response.metrics.map((metric, i) => {
        if ("values" in metric) return { ...metric, measured: time };
        const prior = before?.metrics[i];
        if (!prior || !("values" in prior) || !prior.measured || now - prior.measured > 86400000)
          return metric;
        return {
          ...prior,
          warning:
            "마지막 정상 " + new Date(prior.measured).toLocaleTimeString(displayLocale()) + " · " + metric.error,
        };
      }),
    };
  },
  compact: (value, item) => content(value, item, false),
  render: (value, item) => content(value, item, true),
};
