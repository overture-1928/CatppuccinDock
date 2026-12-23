import {accountFetch} from "../../../shared/lib/accountRequests.js";
import {upload} from "../../workspace/transfer/transfer"
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { appUrl } from "../../../shared/lib/navigation";
import { blob } from "../../dock/center/Bridge";
export async function files(owner, mode = "list", item) {
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open("dock-documents-" + owner, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("library", { keyPath: "id" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("library", mode === "list" ? "readonly" : "readwrite"),
        store = tx.objectStore("library");
      const action =
        mode === "list" ? store.getAll() : mode === "delete" ? store.delete(item.id) : store.put(item);
      tx.oncomplete = () => resolve(action.result);
      tx.onabort = () => reject(new Error("브라우저 저장 공간을 확인하세요."));
    });
  } finally {
    db.close();
  }
}
export function useTransfers(owner) {
  const [queue, update] = useState([]),
    running = useRef(false),
    active = useRef(true),
    client = useQueryClient();
  const [track, play] = useState(null),audio=useRef(null),[sounding,sound]=useState(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (running.current) return;
    const next = queue.find((r) => r.status === "대기");
    if (!next) return;
    running.current = true;
    const patch = (fields) => update((old) => old.map((r) => (r.id === next.id ? { ...r, ...fields } : r)));
    patch({ status: "전송 중" });
    async function transfer() {
      try {
        if (next.upload) {
          await upload(next,patch)
          await client.invalidateQueries({ queryKey: ["account-files", owner] });
          patch({ status: "완료", file: null });
          return;
        }
        let copy;
        if (next.remote) {
          const r = await accountFetch(appUrl("api/hub/forge/files/" + encodeURIComponent(next.remote)), {
            cache: "no-store",
          });
          if (!r.ok) throw Error("계정의 파일을 확인하세요.");
          copy = await r.blob();
        }
        const data =
          copy ||
          next.file ||
          (await blob(next.server, "preview", { bucket: next.bucket || "", item: next.key }));
        if (!active.current) return;
        if (data.size > 24 * 1024 ** 2) throw Error("24 MiB 이하 파일만 지원합니다.");
        await files(owner, "put", {
          id: next.id,
          name: next.name,
          album: next.album || "기본",
          source: next.source || "내 기기",
          at: Date.now(),
          file: data,
        });
        await client.invalidateQueries({ queryKey: ["documents", owner] });
        patch({ status: "완료", file: null });
      } catch (e) {
        patch({ status: "오류", error: e.message });
      } finally {
        if(next.upload)client.invalidateQueries({queryKey:["pending",owner]})
        running.current = false;
      }
    }
    transfer();
  }, [owner, queue, client]);
  return { queue, update, track, play,audio,sounding,sound };
}
