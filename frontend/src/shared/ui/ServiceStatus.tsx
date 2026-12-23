import type { z } from "zod";
import type { bookmarkStatuses, StartPage } from "../core/portal";
import { tr } from "../lib/locale.js";
import { healthLabels, responseTime, serviceClock, serviceState } from "../lib/serviceHealth.js";

export type Status = z.infer<typeof bookmarkStatuses>[string];
export default function ServiceStatus({ status, clock }: { status?: Status; clock:StartPage["clock"] }) {
  if (!status) return null;
  const state = serviceState(status);
  const change = state === "slow" || state === "recovered" ? state : undefined;
  const label = tr(healthLabels[state]);
  const title = [label, responseTime(status.elapsed_ms),
    state==="slow" && status.median_ms != null && tr("평소")+" "+responseTime(status.median_ms),
    tr(status.detail || ""), serviceClock(status.checked_at,clock,true)].filter(Boolean).join(" · ");
  return <i className={"service-status-dot service-status-" + (change ? "up" : state)} data-change={change} role="img" aria-label={label} title={title}/>;
}
