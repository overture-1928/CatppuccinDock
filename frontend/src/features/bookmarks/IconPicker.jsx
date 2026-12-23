import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Shapes, Upload, X } from "lucide-react";
import { Dialog } from "../../shared/core/forms";
import { tr } from "../../shared/lib/locale.js";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";
import UploadedIconPicker from "./UploadedIconPicker";
import IconLibrary from "./IconLibrary";
import "./icon-library.css";

function IconBrowser({ initial, close, onBusy, choose, ...props }) {
  const dialog = useRef(null);
  const [uploads, showUploads] = useState(initial === "uploads");
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    const el = dialog.current;
    el.scrollTop = 0;
    const pane = uploads ? ".uploaded-icon-picker" : ".icon-library";
    if (matchMedia("(pointer:fine)").matches) el.querySelector(pane+" input[type=search]")?.focus({preventScroll:true});
  }, [uploads]);
  return <Dialog ref={dialog} className="editor-dialog icon-browser" blocked={busy}
    aria-label={tr("아이콘 선택")} onCancel={close} data-uploads={uploads}>
    <div className="card-heading">
      <h2>{tr("아이콘 선택")}</h2>
      <button type="button" className="icon-button" disabled={busy} aria-label={tr("아이콘 선택 닫기")} onClick={close}><X size={17}/></button>
    </div>
    <div className="icon-browser-tabs" role="group" aria-label={tr("아이콘 출처")}>
      <button type="button" aria-pressed={!uploads} disabled={busy} onClick={()=>showUploads(false)}><Shapes size={15}/>{tr("라이브러리")}</button>
      <button type="button" aria-pressed={uploads} disabled={busy} onClick={()=>showUploads(true)}><Upload size={15}/>{tr("내 아이콘")}</button>
    </div>
    <IconLibrary {...props} hidden={uploads} choose={choose}/>
    {uploads && <UploadedIconPicker selected={props.value} disabled={props.disabled}
      onBusy={value=>{setBusy(value);onBusy?.(value);}}
      onSelect={item=>choose(item.icon,item.name)}/>}
  </Dialog>;
}

export default function IconPicker({value="world", color="var(--green)", searchTerm="", onValueChange, onBusy, disabled}) {
  const [panel, open] = useState(null);
  const [uploaded, setUploaded] = useState(null);
  const label = value?.startsWith("upload:")
    ? uploaded?.icon===value && uploaded.name || tr("업로드한 아이콘")
    : value?.split(":").pop();
  function choose(icon, name) {
    if (icon.startsWith("upload:")) setUploaded({icon,name});
    onValueChange(icon);
    open(null);
  }
  return <div className="icon-picker">
    <span className="field-label">{tr("아이콘")}</span>
    <div className="inline-actions icon-picker-actions">
      <button type="button" aria-haspopup="dialog" aria-expanded={panel==="library"} disabled={disabled}
        className="secondary-button icon-picker-current" onClick={()=>open("library")}>
        <BookmarkIcon name={value} style={{color}}/>
        <span title={value?.startsWith("upload:") ? label : value}>{label}</span>
        <span>{tr("아이콘 검색·선택")}</span>
      </button>
      <button type="button" aria-haspopup="dialog" aria-expanded={panel==="uploads"} disabled={disabled}
        className="secondary-button" onClick={()=>open("uploads")}>
        <Upload size={14}/>{tr("내 아이콘·업로드")}
      </button>
    </div>
    {/* Keep keyboard activation and file paste out of the parent bookmark form. */}
    {panel && createPortal(<IconBrowser initial={panel} close={()=>open(null)} onBusy={onBusy} disabled={disabled}
      value={value} color={color} searchTerm={searchTerm} choose={choose}/>, document.body)}
  </div>;
}
