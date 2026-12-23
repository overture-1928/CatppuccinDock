import {tr} from "../lib/locale.js"
import { useMutation } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { logout } from "../lib/api.js";

export default function LogoutButton({ compact = false }) {
  const exit = useMutation({ mutationFn: logout });
  return <>
    <button className={"logout-button" + (compact ? " logout-compact" : "")}
      title={tr("로그아웃")} aria-label={tr("로그아웃")} disabled={exit.isPending} onClick={() => exit.mutate()}>
      <LogOut size={16}/>{!compact && <span>{exit.isPending ? "로그아웃 중…" : tr("로그아웃")}</span>}
    </button>
    {exit.error && <span className="logout-error" role="alert">로그아웃하지 못했어요. 다시 시도해 주세요.</span>}
  </>;
}
