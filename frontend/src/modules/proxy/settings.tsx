import { RefreshCw, Download } from "lucide-react";
import { editor, type Section } from "../../features/settings/sections";

export default [
  { id: "sync", name: "프록시 변경 감지", icon: RefreshCw, adminOnly: true, view: editor(() => import("../../features/settings/components/ProxySyncManager")) },
  { id: "import", name: "API 링크 가져오기", icon: Download, adminOnly: true, view: editor(() => import("../../features/settings/components/ProxyImport")) },
] satisfies Section[];
