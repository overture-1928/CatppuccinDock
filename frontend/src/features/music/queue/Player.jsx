import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog } from "../../../shared/core/forms";
import { api } from "../../../shared/lib/api";
import { validId, mergeTracks } from "../music";
import { Cloud, X } from "lucide-react";
export function SharedQueue({ owner, active, queue, controls, start }) {
  const dialog = useRef(null);
  const [open, set] = useState(false),
    [busy, wait] = useState(false),
    [message, note] = useState("");
  useLayoutEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  const path = "hub/studio-tools/queue";
  const q = useQuery({
    queryKey: ["music-queue", owner],
    enabled: open,
    queryFn: () => api(path),
    refetchInterval: open ? 15000 : false,
  });
  const data = q.data || {},
    list = data.tracks || [];
  const tracks = mergeTracks([...(active ? [active] : []), ...queue].filter((t) => !t.file && validId(t.id)))
    .slice(0, 200)
    .map((t) => ({ id: t.id, title: t.title.slice(0, 240), artist: (t.artist || "").slice(0, 160) }));
  async function save(append, empty = false) {
    wait(true);
    note("");
    try {
      const current = active && validId(active.id) ? active.id : "";
      const seconds = current ? Math.min(604800, Math.floor(controls.current?.position() || 0)) : 0;
      await api(path, {
        method: "PUT",
        body: JSON.stringify({
          append,
          revision: data.revision || "",
          current,
          seconds,
          tracks: empty ? [] : tracks,
        }),
      });
      note(empty ? "기기 간 목록을 비웠습니다." : "기기 간 재생목록을 저장했습니다.");
    } catch (e) {
      note(e.message);
    } finally {
      await q.refetch();
      wait(false);
    }
  }
  return (
    <>
      <button
        type="button"
        aria-label={tr("기기 간 재생목록")}
        title={tr("기기 간 재생목록")}
        onClick={() => {
          set(true);
          note("");
        }}
      >
        <Cloud size={16} />
      </button>
      {open && (
        <Dialog
          ref={dialog}
          className="editor-dialog widget-editor nx-queue"
          aria-label={tr("기기 간 재생목록")}
          blocked={busy}
          onCancel={() => set(false)}
        >
          <div className="card-heading">
            <h2>{tr("기기 간 재생목록")}</h2>
            <button className="icon-button" onClick={() => set(false)} aria-label={tr("닫기")}>
              <X size={16} />
            </button>
          </div>
          <div className="pd-stack">
            <small>
              같은 계정에서 이용할 수 있습니다. YouTube 곡과 현재 위치만 저장합니다. 기기에 있는 파일은
              전송되지 않습니다.
            </small>
            <div className="pd-row">
              <button disabled={busy || !tracks.length || !q.data} onClick={() => save(false)}>
                현재 목록과 위치 저장
              </button>
              <button disabled={busy || !tracks.length || !q.data} onClick={() => save(true)}>
                곡 합치기
              </button>
              <button
                disabled={busy || !list.length}
                onClick={async () => {
                  if (await askUser("기기 간 재생목록을 비울까요?")) save(false, true);
                }}
              >
                목록 비우기
              </button>
            </div>
            <span role="status">{q.error?.message || message}</span>
            <strong>다른 기기와 공유한 곡 · {list.length}</strong>
            {list.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  start(
                    { ...t, genre: "YouTube" },
                    list.map((x) => ({ ...x, genre: "YouTube" })),
                    t.id === data.current ? data.seconds : 0,
                  );
                  set(false);
                }}
              >
                {t.title}{" "}
                {data.current === t.id
                  ? " · 이어 듣기 " + Math.floor(data.seconds / 60) + "분 " + (data.seconds % 60) + "초"
                  : " · 재생"}
              </button>
            ))}
          </div>
        </Dialog>
      )}
    </>
  );
}
