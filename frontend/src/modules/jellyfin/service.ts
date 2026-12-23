import { Clapperboard } from "lucide-react";
import type { Service } from "../../features/integrations/providers";

export default {
  name: "Jellyfin", icon: Clapperboard,
  description: "보관함 항목 수와 재생 중인 세션 수를 확인합니다.",
  placeholder: "https://media.example.com",
  auth: "api-key", secret: "API 키",
} satisfies Service;
