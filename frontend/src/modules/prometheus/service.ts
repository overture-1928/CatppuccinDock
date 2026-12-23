import { ChartSpline } from "lucide-react";
import type { Service } from "../../features/integrations/providers";

export default {
  name: "Prometheus", icon: ChartSpline,
  description: "종합 위젯으로 여러 지표를 비교하거나 PromQL로 시간별 추이를 확인합니다.",
  placeholder: "https://prometheus.example.com",
  auth: "optional-bearer", secret: "Bearer 토큰",
} satisfies Service;
