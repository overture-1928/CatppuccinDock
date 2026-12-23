import { Activity, SlidersHorizontal } from "lucide-react";
import { editor, type Section } from "../../features/settings/sections";

export default [
  { id: "footer", name: "하단바 · 모니터링", icon: SlidersHorizontal, adminOnly: true, view: editor(() => import("../../features/settings/components/FooterSettings")) },
  { id: "monitoring", name: "서비스 상태", icon: Activity, adminOnly: true, view: editor(() => import("../../features/settings/components/MonitorManager")) },
] satisfies Section[];
