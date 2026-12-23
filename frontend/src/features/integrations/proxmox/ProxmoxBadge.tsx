import { classes } from "../../../shared/core/forms";
import { ChevronRight } from "lucide-react";
import { metricText } from "../proxmox.js";
import type { Connection } from "../../../modules/proxmox/useProxmox";

export default function ProxmoxBadge(props: { integration: Connection; onOpen: (row: Connection) => void }) {
  return (
    <button
      type="button"
      aria-label={`${props.integration.config.name} Proxmox 상세 정보 열기`}
      title={props.integration.error || "Proxmox 상세 정보"}
      className={classes("pve-bookmark-badge", {
        "pve-stale": !!props.integration.error,
      })}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        props.onOpen?.(props.integration);
      }}
    >
      {props.integration.config.metrics.map((metric) => (
        <span key={metric}>{metricText(props.integration.data.summary, metric)}</span>
      ))}
      {!props.integration.config.metrics.length ? <ChevronRight size={13} /> : null}
    </button>
  );
}
