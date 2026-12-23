import "./file-choice.css";
import { useState } from "react";
import { FolderOpen, X } from "lucide-react";
import { tr } from "../lib/locale.js";

export function FileChoice({label, name, busy, compact, formats, choose, accept, clear}) {
  const [drag, highlight] = useState(false);
  const emptyImage = !!formats && !name && !compact;
  return <div className="mini-file" aria-busy={busy} data-drag={drag} data-empty-image={emptyImage}
    onDragOver={e => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = busy ? "none" : "copy";
      highlight(!busy);
    }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) highlight(false); }}
    onDrop={e => {
      e.preventDefault();
      e.stopPropagation();
      highlight(false);
      if (!busy) choose(e.dataTransfer.files);
    }}>
    <label title={name || tr("클릭하거나 파일을 여기에 놓으세요.")}>
      <FolderOpen size={emptyImage ? 26 : 16}/>
      <span>{busy ? tr("불러오는 중…") : name || tr(label)}</span>
      {emptyImage && <small>{formats}</small>}
      {!compact && !name && !busy && <small>{tr(emptyImage ? "클릭하거나 파일을 여기에 놓으세요." : "클릭 또는 드롭")}</small>}
      <input type="file" aria-label={tr(label)} aria-description={name || undefined}
        accept={accept} disabled={busy} onChange={e => {
          choose(e.currentTarget.files);
          e.currentTarget.value = "";
        }}/>
    </label>
    {name && <button type="button" aria-label={tr("파일 지우기")} title={tr("파일 지우기")}
      disabled={busy} onClick={clear}><X size={15}/></button>}
  </div>;
}
