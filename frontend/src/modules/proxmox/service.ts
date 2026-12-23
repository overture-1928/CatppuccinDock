import { Boxes } from "lucide-react";
import type { Service } from "../../features/integrations/providers";

export default {
  name: "Proxmox VE", icon: Boxes,
  description: "HTTPS로 서버를 연결합니다. 새 연결은 조회 전용이며 노드 범위와 제어 권한은 설정에서 관리할 수 있습니다.",
  placeholder: "https://pve.example.com:8006",
  auth: "proxmox", secret: "API 토큰 비밀값",
} satisfies Service;
