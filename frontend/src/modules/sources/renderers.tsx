import {region as displayLocale} from "../../shared/lib/locale.js";
import {lazy,Suspense} from "react";
const Details=lazy(()=>import("../../features/bookmarks/sites/Linked"));
import { z } from "zod";
import { extended, extraFields } from "./list";
import { reading } from "../../features/integrations/readings";
import { stat } from "../../features/widgets/Readings";
import { appUrl } from "../../shared/lib/navigation.js";
import type { Module } from "../../features/widgets/contracts";
const payload = z.object({
  metrics: z.record(z.string(), z.union([z.number(), z.string()])),
  details: z.array(z.string()),
  records: z.array(z.record(z.string(),z.unknown())).optional(),
  unit: z.string().optional(),
  photos: z.array(z.string()).optional(),
  url: z
    .string()
    .regex(/^https?:\/\//)
    .optional(),
});
export const adapters: Module[] = Object.entries(extended).map(([id, source]) => {
  const fields = extraFields[id];
  const rows = (data: z.infer<typeof payload>) =>
    fields.map(([key, label, unit, digits]) => {
      const n = data.metrics[key];
      const value =
        typeof n === "number"
          ? id === "vaultwarden" && key === "online"
            ? "정상"
            : n.toLocaleString(displayLocale(), { maximumFractionDigits: digits ?? 0 })
          : n;
      return { key, label, value, unit: key === "value" ? data.unit || unit : unit };
    });
  const renderer = reading(
    id,
    payload,
    (data, item) => (
      <>
        <ul className="widget-resources">
          {rows(data).filter(r=>id!=="mapped"||r.value!=null).map((r) => (
            <li key={r.key}>
              <span>{r.label}</span>
              <strong>
                {r.value ?? "—"} {r.value != null ? r.unit : ""}
              </strong>
            </li>
          ))}
        </ul>
        {data.records && item.integration_id && <Suspense fallback={null}><Details key={item.integration_id} provider={id} server={item.integration_id} records={data.records}/></Suspense>}
        {data.photos?.map((p) => (
          <img
            key={p}
            width="76"
            height="76"
            style={{ objectFit: "cover", borderRadius: 6, margin: 3 }}
            alt="최근 사진"
            loading="lazy"
            src={appUrl("api/integrations/immich/" + item.integration_id + "/thumbnail/" + p)}
          />
        ))}
        {data.url && (
          <a href={data.url} target="_blank" rel="noopener noreferrer">
            {id === "grafana" ? "Grafana에서 열기" : "금고 열기"} ↗
          </a>
        )}
        {data.details.map((s, i) => (
          <p key={i}>{s}</p>
        ))}
      </>
    ),
    Object.fromEntries(fields.map(([k, label]) => [k, label])),
    (data) => Object.fromEntries(rows(data).map((r) => [r.key, stat(r.value, r.unit + " " + r.label)])),
  );
  return { id, version: 1, widgets: { [id + ".summary"]: { ...renderer, icon: source.icon } } };
});
