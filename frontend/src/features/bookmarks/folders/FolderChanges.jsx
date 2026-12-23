import { ask } from "../../../shared/core/confirm";
import { tr } from "../../../shared/lib/locale";

function describe(move) {
  return move.name + " · " + move.count + tr("개") + (move.empty ? " (" + tr("빈 폴더 해제") + ")" : "");
}

export function FolderChanges({ plan }) {
  if (plan.error) return <small role="status">{tr(plan.error)}</small>;
  if (!plan.moves.length) return null;
  return <small role="status" className="folder-moves">{tr("다른 폴더에서 가져오기")} · {plan.moves.map(describe).join(", ")}</small>;
}

export async function saveFolder(hub, plan) {
  if (hub.pending || plan.error || plan.unchanged) return false;
  if (plan.moves.length && !await ask(tr("다른 폴더에서 이 북마크를 옮길까요?") + " " + plan.moves.map(describe).join(", "))) return false;
  return hub.save({ folders: plan.folders });
}
