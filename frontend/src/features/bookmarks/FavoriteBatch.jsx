import { useState } from "react";
import { Star, StarOff, Undo2 } from "lucide-react";
import { useCenter } from "../dock/center/useHub";
import { tr } from "../../shared/lib/locale";
import { ask } from "../../shared/core/confirm";
import "./favorite-shelf.css";

export function FavoriteBatch({ rows, favorite, disabled = false }) {
  const hub = useCenter();
  const { state, setMany } = favorite;
  const [last, remember] = useState(null);
  const [message, say] = useState("");
  const add = rows.filter(row => !row.favorite).map(row => row.id);
  const remove = rows.filter(row => row.favorite).map(row => row.id);
  const locked = !!state.busy || state.conflict || disabled;
  async function apply(ids, value, undo = false) {
    if (!ids.length || locked) return;
    if (!value && !undo && !await ask(ids.length + tr("개를 즐겨찾기에서 해제할까요? 북마크는 그대로 유지됩니다."))) return;
    say("");
    if (await setMany(ids, value)) {
      remember(undo ? null : {ids, value});
      say(undo ? tr("즐겨찾기 변경을 취소했습니다.") :
        ids.length + tr(value ? "개를 즐겨찾기에 추가했습니다." : "개를 즐겨찾기에서 해제했습니다."));
    }
  }
  async function refresh() {
    if (state.busy) return;
    state.busy = "refresh";
    try {
      await hub.reloadPortal();
      state.conflict = false;
      state.error = "";
      remember(null);
      say(tr("최신 상태를 불러왔습니다. 선택을 확인하세요."));
    } catch (error) { state.error = error.message; }
    finally { state.busy = ""; }
  }
  return <div className="favorite-batch" role="group" aria-label={tr("즐겨찾기 일괄 편집")}>
    <div className="favorite-tools">
      <button disabled={locked || !add.length} onClick={()=>apply(add,true)}>
        <Star size={15}/>{add.length}{tr("개 추가")}</button>
      <button disabled={locked || !remove.length} onClick={()=>apply(remove,false)}>
        <StarOff size={15}/>{remove.length}{tr("개 해제")}</button>
    </div>
    {state.error ? <div className="favorite-tools" role="alert">
      <small>{tr(state.error)}</small>
      {state.conflict && <button disabled={!!state.busy} onClick={refresh}>{tr("다시 불러오기")}</button>}
    </div> : (message || last) && <div className="favorite-tools" role="status">
      <small>{message}</small>
      {last && <button disabled={locked} onClick={()=>apply(last.ids,!last.value,true)}>
        <Undo2 size={14}/>{tr("실행 취소")}</button>}
    </div>}
  </div>;
}
