import { byAttention, countServices, healthLabels, serviceWhen, serviceState } from "../../shared/lib/serviceHealth.js";
import {tr, region as displayLocale} from "../../shared/lib/locale.js";
import { Activity, ChartNoAxesCombined } from "lucide-react";
import { useContext } from "react";
import { z } from "zod";
import type { Module } from "../../features/widgets/contracts";
import { Reading, stat } from "../../features/widgets/Readings";
import { request } from "../../shared/core/api";
import { PortalContext, bookmarkStatuses as statuses } from "../../shared/core/portal";

function StatusList({data}: {data:z.infer<typeof statuses>}) {
  const page = useContext(PortalContext);
  const links = page?.tabs.flatMap(tab => tab.categories.flatMap(group => group.links)) ?? [];
  const rows = links.filter(link => data[link.id])
    .sort((a,b) => byAttention(data[a.id],data[b.id]));
  return <ul className="widget-resources">{rows.map(link => {
    const {detail, checked_at} = data[link.id];
    const state = serviceState(data[link.id]);
    return <li key={link.id}>
      <div>{link.name}{state==="down" && detail && <div>{tr(detail)}</div>}</div>
      <span data-state={state}>{tr(healthLabels[state])}
        {checked_at && " · "+serviceWhen(checked_at,page?.clock)}</span>
    </li>;
  })}</ul>;
}
export const metrics = z.object({ metrics: z.array(z.object({
  id: z.string(), name: z.string(), unit: z.string(), checked_at: z.number().nullable(),
  result: z.object({ available: z.boolean().optional(), state: z.string().optional(), value: z.number().nullish(), points: z.array(z.number().nullable()).optional() }),
})) });

export default {
  id: "monitoring", version: 1,
  widgets: {
    "monitoring.status": {
      icon: Activity,
      summary: {
        fields:{up:"정상 비율", down:"응답 없음", slow:"응답 지연", recovered:"복구됨", pending:"확인 대기"},
        values(value) {
          const all=Object.values(statuses.parse(value));
          const {up,down,slow,recovered,pending}=countServices(all);
          return all.length ? {up:stat(up+recovered,"/ "+all.length+" "+tr("정상")), down:stat(down,tr("응답 없음")), slow:stat(slow,tr("응답 지연")), recovered:stat(recovered,tr("복구됨")), pending:stat(pending,tr("대기"))} : null;
        },
      },
      schemaVersion: 1,
      dataKey: () => "status",
      load: (_, signal) => request("bookmark-status", statuses, { signal }),
      render(value) {
        const data = statuses.parse(value);
        const all = Object.values(data);
        if (!all.length) return <p>모니터링 중인 북마크가 없어요.</p>;
        const {up,down,slow,recovered,pending} = countServices(all);
        const label = [tr("응답 없음")+" "+down, slow && tr("응답 지연")+" "+slow, recovered && tr("복구됨")+" "+recovered,
          pending && tr("확인 대기")+" "+pending].filter(Boolean).join(" · ");
        return <><Reading value={up+recovered} unit={"/ "+all.length+" "+tr("정상")} label={label}/>
          <StatusList data={data}/></>;
      },
    },
    "monitoring.metric": {
      icon: ChartNoAxesCombined,
      summary: {
        fields:{value:"측정값", name:"지표 이름", time:"측정 시각"},
        values(value,item) {
          const row=metrics.parse(value).metrics.find(m => m.id===item.source_id);
          return row?.result.available ? {value:stat(row.result.value ?? row.result.state,row.unit), name:row.name,
            time:row.checked_at ? new Date(row.checked_at*1000).toLocaleTimeString(displayLocale()) : "확인 대기"} : null;
        },
      },
      schemaVersion: 1,
      dataKey: () => "metrics",
      load: (_, signal) => request("footer", metrics, { signal }),
      render(value, item) {
        const row = metrics.parse(value).metrics.find(m => m.id === item.source_id);
        if (!row?.result.available) return <p>측정값을 기다리고 있어요.</p>;
        return <Reading value={row.result.value?.toLocaleString() ?? row.result.state ?? "—"} unit={row.unit}
          label={row.name + (row.checked_at ? " · 측정 "+new Date(row.checked_at*1000).toLocaleString(displayLocale()) : "")}/>;
      },
    },
  },
} satisfies Module;
