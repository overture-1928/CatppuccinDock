import { Activity } from "lucide-react";
import { editor, type Section } from "../../features/settings/sections";

export default [
  { id: "proxmox", name: "내 Proxmox", icon: Activity, view: editor(() => import("../../features/settings/components/ProxmoxSettings")) },
] satisfies Section[];
