import { lazy, Suspense } from "react";
import type { Section } from "../settings/sections";
import { services } from "./providers";

const Settings = lazy(() => import("./ServiceSettings"));

export function serviceSection(id: string): Section {
  const { icon, name } = services[id];
  return { id, icon, name, group: "integrations", view: () =>
    <Suspense fallback={<p role="status">연결을 불러오는 중…</p>}><Settings provider={id}/></Suspense> };
}
