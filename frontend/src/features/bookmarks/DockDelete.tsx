import {tr} from "../../shared/lib/locale.js";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Trash2, X } from "lucide-react";
import { z } from "zod";
import { request } from "../../shared/core/api";
import { Dialog } from "../../shared/core/forms";
import type { DockItem } from "../../shared/core/portal";

const labels = { tab: "탭", category: "카테고리", bookmark: "북마크" };
const paths = { tab: "tabs", category: "categories", bookmark: "bookmarks" };
const deleted = z.object({ trash_id: z.string().min(1) });

export function DockDeleteButton({
  target,
  busy,
  lastTab,
  onSelect,
}: {
  target: DockItem;
  busy: boolean;
  lastTab?: boolean;
  onSelect: (target: DockItem) => void;
}) {
  const label = target.item.name + " " + labels[target.kind] + " 삭제";
  const reason = lastTab ? "탭은 최소 한 개가 필요합니다." : undefined;
  return (
    <button
      type="button"
      className="dock-delete"
      disabled={busy || lastTab}
      aria-label={label}
      aria-description={reason}
      aria-haspopup="dialog"
      title={reason ?? label}
      onClick={() => onSelect(target)}
    >
      <Trash2 size={13} />
    </button>
  );
}

function description(target: DockItem) {
  if (target.kind === "tab") {
    const groups = target.item.categories;
    const links = groups.reduce((count, group) => count + group.links.length, 0);
    if (groups.length)
      return "카테고리 " + groups.length + "개와 북마크 " + links + "개도 함께 휴지통으로 이동합니다.";
  }
  if (target.kind === "category" && target.item.links.length) {
    return "이 카테고리의 북마크 " + target.item.links.length + "개도 함께 휴지통으로 이동합니다.";
  }
  if (target.kind === "bookmark" && target.item.managed) {
    return "내 북마크에서만 삭제됩니다. 공유 라이브러리의 원본은 유지됩니다.";
  }
  return "이 " + labels[target.kind] + (target.kind === "tab" ? "을" : "를") + " 휴지통으로 이동합니다.";
}

export function DockDeleteDialog({
  target,
  onClose,
  onDeleted,
}: {
  target: DockItem;
  onClose: () => void;
  onDeleted: (trashId: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const details = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = labels[target.kind] + " 삭제";

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function remove() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await request(paths[target.kind] + "/" + encodeURIComponent(target.item.id), deleted, {
        method: "DELETE",
      });
      onDeleted(result.trash_id);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog
      ref={dialog}
      className="editor-dialog dock-delete-dialog"
      blocked={busy}
      aria-label={title}
      aria-describedby={details}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="card-heading">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="삭제 창 닫기"
          disabled={busy}
          onClick={onClose}
        >
          <X size={17} />
        </button>
      </div>
      <div id={details}>
        <strong>‘{target.item.name}’</strong>
        <p>{description(target)}</p>
        <p>설정의 휴지통에서 복원할 수 있습니다.</p>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="inline-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>
          {tr("취소")}
        </button>
        <button type="button" className="primary-button" disabled={busy} onClick={remove}>
          <Trash2 size={15} />
          {busy ? "이동 중…" : "휴지통으로 이동"}
        </button>
      </div>
    </Dialog>
  );
}
