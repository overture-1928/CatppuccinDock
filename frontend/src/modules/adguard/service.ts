import { ShieldCheck } from "lucide-react";
import type { Service } from "../../features/integrations/providers";

export default {
  name: "AdGuard Home", icon: ShieldCheck,
  description: "DNS 요청, 광고 차단 비율과 응답 시간을 확인합니다.",
  placeholder: "https://dns.example.com",
  auth: "basic", secret: "비밀번호",
} satisfies Service;
