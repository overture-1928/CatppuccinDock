import { Activity } from "lucide-react";
import type { Service } from "../../features/integrations/providers";

export default {
  name: "Uptime Kuma", icon: Activity,
  description: "공개 상태 페이지에서 서비스별 상태와 24시간 가동률을 확인합니다.",
  placeholder: "https://status.example.com",
  auth: "none", statusPage: true,
} satisfies Service;
