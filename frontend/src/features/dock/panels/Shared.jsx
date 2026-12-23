import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Dialog } from "../../../shared/core/forms";
import { useCenter } from "../center/useHub";

export function Sheet({ title, close, children, blocked=false, showIssue=true }) {
  const ref = useRef(null),
    h = useCenter();
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return createPortal(
    <Dialog
      blocked={!!h.desk.saving||blocked}
      ref={ref}
      className="editor-dialog dk-sheet"
      aria-label={title}
      onCancel={close}
    >
      <header className="card-heading">
        <strong>{title}</strong>
        <button type="button" aria-label={tr("닫기")} onClick={close} disabled={blocked}>
          <X size={16} />
        </button>
      </header>
      <div className="dk-body">
        {children}
        {showIssue && h.desk.issue && <small role="alert">{h.desk.issue}</small>}
      </div>
    </Dialog>,
    document.body,
  );
}
export function Pick({ label, value, set, items, empty }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        {empty != null && <option value="">{empty}</option>}
        {items.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name || v.title}
          </option>
        ))}
      </select>
    </label>
  );
}
