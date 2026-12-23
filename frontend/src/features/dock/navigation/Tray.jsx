import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useState, lazy, Suspense } from "react";
import { Inbox, X, CheckCheck } from "lucide-react";
import { useCenter } from "../center/useHub";
import { transferRows } from "./useTray";
const Layer = lazy(() => import("./Layer"));
export function TrayLayer() {
  const h = useCenter();
  return h.desk.tray.layer && h.desk.prefs ? (
    <Suspense fallback={null}>
      <Layer key={h.desk.tray.layer.kind} />
    </Suspense>
  ) : null;
}
export function TrayBar() {
  const h = useCenter(),
    t = h.desk.tray,
    [drag, set] = useState(false);
  useEffect(() => {
    let timer;
    const stop = () => {
      clearTimeout(timer);
      set(false);
    };
    function start(e) {
      if (
        ![...e.dataTransfer.types].some((k) =>
          ["Files", "text/plain", "text/uri-list", "application/x-dock-item"].includes(k),
        )
      )
        return;
      clearTimeout(timer);
      timer = setTimeout(stop, 420);
      set(true);
    }
    window.addEventListener("dragover", start);
    window.addEventListener("drop", stop, true);
    window.addEventListener("dragend", stop);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("dragover", start);
      window.removeEventListener("drop", stop, true);
      window.removeEventListener("dragend", stop);
    };
  }, []);
  if (!h.desk.prefs || h.forge.masked) return null;
  const count = t.links.length + t.widgets.length;
  if (drag)
    return (
      <span
        className="hz-drop"
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          t.add(transferRows(e.dataTransfer));
          set(false);
        }}
      >
        <Inbox size={15} /> 보관함에 놓기
      </span>
    );
  const tasks = [...t.jobs, ...h.forge.media.queue];
  if (!count && !t.basket.length && !tasks.length) return null;
  return (
    <div className="hz-tray">
      {!!tasks.length && (
        <button aria-label={tr("진행 중인 작업")} onClick={() => t.open({ kind: "jobs" })}>
          {tr("작업")} {tasks.filter((x) => x.status === "완료").length}/{tasks.length}
          {tasks.some((x) => x.status === "오류") ? " · 오류" : ""}
        </button>
      )}
      {!!count && (
        <>
          {t.links.length>0&&!h.forge.masked&&!h.shield ? <button type="button" aria-label={tr("선택한 북마크 편집")} title={tr("선택한 북마크 편집")}
            onClick={()=>h.openSearch({selectLinks:t.links})}><CheckCheck size={14}/> {count}{tr("개")}</button> :
          <span><CheckCheck size={14} /> {count}{tr("개")}</span>}
          {t.links.length ? (
            <>
              <button onClick={() => t.open({ kind: "move" })}>{tr("이동")}</button>
              <button onClick={() => t.open({ kind: "group" })}>{tr("태그로 묶기")}</button>
            </>
          ) : (
            <>
              <button onClick={() => t.open({ kind: "compare" })}>위젯 비교</button>
              <button onClick={() => t.open({ kind: "mark" })}>기준 설정</button>
            </>
          )}
          <button aria-label="전체 선택 해제" onClick={() => t.select([])}>
            <X size={14} />
          </button>
        </>
      )}
      {!!t.basket.length && (
        <button onClick={() => t.open({ kind: "basket" })}>
          <Inbox size={14} />
          {tr("보관함")} {t.basket.length}
        </button>
      )}
    </div>
  );
}
