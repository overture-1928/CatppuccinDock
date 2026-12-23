import {region as displayLocale} from "../../shared/lib/locale.js";
import { Network } from "lucide-react";
import { z } from "zod";
import type { Module } from "../../features/widgets/contracts";
import { request } from "../../shared/core/api";
import { Reading, stat } from "../../features/widgets/Readings";

const labels = {added:"추가", removed:"삭제", changed:"변경"};
const change = z.object({id:z.string(), name:z.string(), kind:z.enum(["added","removed","changed"]), previous_name:z.string().nullish()});
export const sync = z.object({ enabled: z.boolean(), error: z.string(), changes: z.array(change), checked_at: z.number().nullable() });

export default {
  id: "proxy", version: 1,
  widgets: {
    "proxy.changes": {
      icon: Network,
      summary: {
        fields:{changes:"변경 수", time:"최근 확인", state:"검토 상태"},
        values(value) {
          const data=sync.parse(value);
          return data.enabled && data.checked_at && !data.error ? {changes:stat(data.changes.length,"건"),
            time:new Date(data.checked_at*1000).toLocaleTimeString(displayLocale()), state:data.changes.length ? "검토 필요" : "변경 없음"} : null;
        },
      },
      schemaVersion: 1,
      dataKey: item => String(item.source_id),
      load: (item, signal) => request(`admin/proxy-sources/${encodeURIComponent(item.source_id!)}/sync`, sync, { signal }),
      render(value) {
        const data = sync.parse(value);
        if (!data.enabled || !data.checked_at || data.error) return <p>{data.error || (data.enabled ? "확인 대기 중" : "변경 감지 꺼짐")}</p>;
        return <>
          <Reading value={data.changes.length} unit="건" label={"최근 확인 · "+new Date(data.checked_at*1000).toLocaleString(displayLocale())}/>
          <ul className="widget-resources">{data.changes.map(row => <li key={row.id}>
            <span>{row.kind==="changed" && row.previous_name && row.previous_name+" → "}{row.name}</span>
            <span>{labels[row.kind]}</span>
          </li>)}</ul>
        </>;
      },
    },
  },
} satisfies Module;
