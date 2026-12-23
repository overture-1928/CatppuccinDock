import {tr} from "../../shared/lib/locale.js";
import { useEffect, useRef } from "react";
import { useFormState, useChange } from "../../shared/core/forms";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import { Search, Trash2, Upload } from "lucide-react";
import { api } from "../../shared/lib/api.js";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";
export default function UploadedIconPicker(props) {
  const input = useRef(null);
  const ui = useFormState(() => ({
    items: [],
    query: "",
    over: false,
    loading: true,
    busy: false,
    error: "",
    pendingDelete: null,
  }));
  const runtime = useRef({
    controller: undefined,
  }).current;
  const derived = {
    get filtered() {
      const match = textMatcher(ui.query);
      return ui.items.filter(item=>match(item.name));
    },
    get unavailable() {
      return props.disabled || ui.busy || ui.loading;
    },
  };
  async function upload(files) {
    if (!files?.length || derived.unavailable || ui.pendingDelete) return;
    if (files.length !== 1 || ui.items.length >= 100) {
      ui.error = tr(files.length>1?"아이콘은 한 번에 하나씩 추가하세요.":"아이콘 저장 공간이 가득 찼습니다.");
      return;
    }
    const file = files[0];
    ui.error = "";
    if (file.size > 5 * 1024 * 1024) {
      ui.error = tr("아이콘 원본은 최대 5MB까지 업로드할 수 있어요.");
      return;
    }
    ui.busy = true;
    runtime.controller = new AbortController();
    try {
      const item = await api("uploaded-icons", {
        method: "POST",
        body: file,
        signal: runtime.controller.signal,
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          "X-File-Name": encodeURIComponent(Array.from(file.name).slice(0, 120).join("")),
        },
      });
      ui.items = [item, ...ui.items.filter((value) => value.id !== item.id)];
      props.onSelect?.(item);
    } catch (cause) {
      if (cause.name !== "AbortError") ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  async function remove() {
    if (!ui.pendingDelete || derived.unavailable) return;
    const item = ui.pendingDelete;
    ui.busy = true;
    ui.error = "";
    try {
      await api("uploaded-icons/" + encodeURIComponent(item.id), {
        method: "DELETE",
      });
      ui.items = ui.items.filter((value) => value.id !== item.id);
      ui.pendingDelete = null;
      if (props.selected === item.icon)
        props.onSelect?.({
          icon: "world",
        });
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  useChange([ui.busy], (value) => props.onBusy?.(value));
  useEffect(() => {
    void (async () => {
      runtime.controller = new AbortController();
      try {
        ui.items = (
          await api("uploaded-icons", {
            signal: runtime.controller.signal,
          })
        ).items;
      } catch (cause) {
        if (cause.name !== "AbortError") ui.error = cause.message;
      } finally {
        ui.loading = false;
      }
    })();
    return () => {
      runtime.controller?.abort();
      props.onBusy?.(false);
    };
  }, []);
  return (
    <div className="uploaded-icon-picker">
      <div className="icon-drop" data-over={ui.over}
        onDragOver={event=>{event.preventDefault();ui.over=!derived.unavailable;}}
        onDragLeave={event=>{if(!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))ui.over=false;}}
        onDrop={event=>{event.preventDefault();event.stopPropagation();ui.over=false;void upload(event.dataTransfer.files);}}>
        <button
          type="button"
          disabled={derived.unavailable || ui.items.length >= 100 || !!ui.pendingDelete}
          className="secondary-button"
          onClick={() => {
            input.current.click();
          }}
        >
          <Upload size={15} aria-hidden="true" />
          {tr(ui.busy ? "처리 중…" : "아이콘 파일 업로드")}
        </button>
        <span className="settings-description">
          {ui.items.length}
          {" / 100"}
        </span>
        <small>{tr("이미지 한 장을 여기로 끌어놓아도 됩니다.")}</small>
      </div>
      <input
        ref={input}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.svg,.ico,.gif,image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,image/vnd.microsoft.icon,image/gif"
        aria-label={tr("아이콘 파일 선택")}
        hidden
        onChange={event=>{
          const files=Array.from(event.target.files||[]);
          event.target.value="";
          void upload(files);
        }}
      />
      <label className="icon-query">
        <Search size={17}/>
        <input
          aria-label={tr("내 업로드 아이콘 검색")}
          disabled={!!ui.pendingDelete}
          value={ui.query ?? ""}
          type="search"
          maxLength={80}
          placeholder={tr("파일 이름이나 초성으로 검색")}
          onChange={(event) => {
            ui.query = event.currentTarget.value;
          }}
        />
      </label>
      {ui.error ? (
        <p role="alert" className="form-error">
          {ui.error}
        </p>
      ) : null}
      {ui.loading ? (
        <p role="status" className="settings-description">
          {tr("업로드 아이콘을 불러오는 중이에요…")}
        </p>
      ) : null}
      <div className="uploaded-icon-grid">
        {derived.filtered.map((item) => (
          <div key={item.id} className="uploaded-icon-tile">
            <button
              type="button"
              aria-label={item.name+" "+tr("업로드 아이콘 선택")}
              aria-pressed={props.selected === item.icon}
              disabled={derived.unavailable || !!ui.pendingDelete}
              title={item.name}
              className="uploaded-icon-choice"
              onClick={() => {
                props.onSelect?.(item);
              }}
            >
              <BookmarkIcon name={item.icon} />
              <span>{item.name}</span>
            </button>
            <button
              type="button"
              aria-label={item.name+" "+tr("업로드 아이콘 삭제")}
              title={tr(item.used_by || item.in_trash ? "북마크·공개 링크·휴지통에서 사용 중" : "아이콘 삭제")}
              disabled={derived.unavailable || !!ui.pendingDelete || !!item.used_by || item.in_trash}
              className="icon-button uploaded-icon-delete"
              onClick={() => {
                ui.pendingDelete = item;
              }}
            >
              <Trash2 size={12} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
      {ui.pendingDelete ? (
        <div className="uploaded-icon-confirm">
          <p>{tr("아이콘을 삭제할까요?")} ‘{ui.pendingDelete.name}’</p>
          <div className="inline-actions">
            <button
              type="button"
              disabled={ui.busy}
              className="secondary-button"
              onClick={() => {
                ui.pendingDelete = null;
              }}
            >
              {tr("취소")}
            </button>
            <button type="button" disabled={derived.unavailable} className="secondary-button danger" onClick={remove}>
              {tr("아이콘 삭제 확인")}
            </button>
          </div>
        </div>
      ) : null}
      {!ui.loading && !derived.filtered.length && !ui.error ? (
        <p className="settings-description">
          {tr(ui.query ? "이름에 맞는 업로드 아이콘이 없어요." : "이미지를 업로드하면 이곳에서 다시 선택할 수 있어요.")}
        </p>
      ) : null}
      <p className="settings-description">
        PNG · JPG · WebP · SVG · ICO · GIF · 5 MB
        <br />
        {tr("128px PNG로 최적화하고 원래 색상을 사용합니다. GIF는 첫 프레임을 사용합니다.")}
      </p>
    </div>
  );
}
