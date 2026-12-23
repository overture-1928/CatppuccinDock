import {tr} from "../../shared/lib/locale.js";
import { z } from "zod";
import type { Module } from "../../features/widgets/contracts";
import { reading } from "../../features/integrations/readings";
import { stat } from "../../features/widgets/Readings";

const labels = { up:"정상", down:"중단", maintenance:"점검", pending:"대기", unknown:"미확인" };
const result = z.object({ monitors: z.array(z.object({ name:z.string(), status:z.enum(labelsKeys()), uptime:z.number().nullable() })) });
function labelsKeys() { return Object.keys(labels) as (keyof typeof labels)[]; }
export default {
  id: "kuma", version: 1,
  widgets: {
    "kuma.status": reading("kuma", result, ({monitors}, {config}) => {
      const rows = monitors.filter(row => !config.issues_only || row.status !== "up").slice(0,Number(config.limit));
      return <>
        <strong>{tr("정상")} {monitors.filter(row => row.status === "up").length} / {monitors.length}</strong>
        {!rows.length && <p>{monitors.length ? "모두 정상입니다." : "상태 페이지에 서비스가 없습니다."}</p>}
        <ul className="widget-resources">{rows.map((row, index) =>
          <li key={row.name + index}><span>{row.name}</span><span data-state={row.status}>{labels[row.status]}
            {config.show_uptime && row.uptime !== null ? " · " + row.uptime.toFixed(2) + "%" : ""}</span></li>)}</ul>
      </>;
    }, {up:"정상 비율", down:"중단 수", maintenance:"점검 수", issue:"첫 이상 항목"}, ({monitors}) => ({
      up:stat(monitors.filter(m => m.status==="up").length,"/ "+monitors.length+" 정상"),
      down:stat(monitors.filter(m => m.status==="down").length,"중단"),
      maintenance:stat(monitors.filter(m => m.status==="maintenance").length,"점검"),
      issue:monitors.find(m => m.status!=="up")?.name ?? (monitors.length ? "모두 정상" : "항목 없음"),
    })),
  },
} satisfies Module;
