import { blank, fields, metric, type Block } from "../../../modules/custom/model";
import type { Instance, Definition } from "../../widgets/contracts";

import { metricPresets as standard } from "../../widgets/metricPresets";
export function recommend(
  kind: string,
  server: string,
  catalog: Record<string, Definition>,
  title: string,
): Instance {
  const blocks: Block[] =
    kind === "prometheus"
      ? standard.map(([label, content, unit], i) => ({
          ...blank(kind, i, catalog),
          server,
          content,
          label,
          unit,
          decimals: i === 3 ? 0 : 1,
          display: i === 3 ? "number" : "trend",
        }))
      : fields[kind].slice(0, 6).map((f, i) => ({ ...blank(kind, i, catalog), ...metric(f), server }));
  return {
    id: null,
    widget_type: "custom.canvas",
    title: (title + " 종합").slice(0, 80),
    enabled: true,
    schema_version: 1,
    integration_id: null,
    source_id: null,
    layout: { x: 0, y: 0, w: 6, h: 4 },
    config: { blocks, columns: 2, window: "1h", refresh_interval: 60 },
  };
}
