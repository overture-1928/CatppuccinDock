import { Monitor, Moon, Sun } from "lucide-react";
import { useThemePreference, setTheme } from "../core/theme";
import { tr } from "../lib/locale";
import "./theme-mode.css";

const modes = [
  ["system", Monitor, "시스템 설정"],
  ["latte", Sun, "라이트 모드"],
  ["mocha", Moon, "다크 모드"],
] as const;

export default function ThemeMode({ dirty = {} }: { dirty?: Partial<Record<"latte" | "mocha",boolean>> }) {
  const preference = useThemePreference();
  return <div className="device-theme" role="group" aria-label={tr("이 기기의 화면 모드")}>
    {modes.map(([key,Icon,label])=>{
      const unsaved = key !== "system" && dirty[key];
      return <button type="button" key={key} aria-pressed={preference===key}
        aria-description={unsaved ? tr("색상 미저장") : undefined}
        data-unsaved={unsaved || undefined} onClick={()=>setTheme(key)}>
        <Icon size={15}/>{tr(label)}
      </button>;
    })}
  </div>;
}
