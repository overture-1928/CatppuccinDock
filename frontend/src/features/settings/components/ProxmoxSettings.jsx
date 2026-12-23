import {WidgetLink} from "../../integrations/WidgetLink";
import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useRef } from "react";
import { useFormState, Dialog } from "../../../shared/core/forms";
import { Plus, Server, Pencil, Trash2, RefreshCw, X } from "lucide-react";
import { api } from "../../../shared/lib/api.js";
import { defaults } from "../../integrations/proxmox.js";
import ProxmoxLayoutEditor from "../../integrations/proxmox/ProxmoxLayoutEditor";
import ProxmoxPanel from "../../integrations/proxmox/ProxmoxPanel";
import "../../../shared/styles/proxmox.css";
export default function ProxmoxSettings() {
  const editor = useRef(null);
  const removeDialog = useRef(null);
  const ui = useFormState(() => ({
    integrations: [],
    bookmarks: [],
    busy: false,
    error: "",
    notice: "",
    deleting: null,
    selected: null,
    draft: defaults(),
    editingId: "",
    nodeNames: "",
  }));
  async function load() {
    try {
      const [list, portal] = await Promise.all([api("integrations/proxmox"), api("portal")]);
      ui.integrations = list.integrations;
      ui.bookmarks = portal.tabs.flatMap((tab) =>
        tab.categories.flatMap((category) =>
          category.links.map((link) => ({
            ...link,
            category: `${tab.name} / ${category.name}`,
          })),
        ),
      );
    } catch (cause) {
      ui.error = cause.message;
    }
  }
  function edit(row) {
    ui.editingId = row?.id || "";
    ui.draft = row
      ? {
          ...JSON.parse(JSON.stringify(row.config)),
          token: "",
        }
      : defaults();
    ui.nodeNames = ui.draft.nodes.join(", ");
    ui.error = "";
    editor.current.showModal();
  }
  async function save() {
    ui.busy = true;
    ui.error = "";
    try {
      const payload = {
        ...ui.draft,
        token: ui.draft.token || null,
        nodes: ui.nodeNames
          .split(",")
          .map((name) => name.trim())
          .filter(Boolean),
      };
      const row = await api("integrations/proxmox" + (ui.editingId ? "/" + ui.editingId : ""), {
        method: ui.editingId ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      ui.draft.token = "";
      editor.current.close();
      ui.notice = "내 Proxmox 연결을 저장했어요.";
      await load();
      await refresh(row);
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  async function refresh(row) {
    ui.busy = true;
    ui.error = "";
    try {
      const updated = await api(`integrations/proxmox/${row.id}/refresh`, {
        method: "POST",
      });
      replace(updated);
      if (updated.error) ui.error = updated.error;
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  function replace(row) {
    const index = ui.integrations.findIndex((item) => item.id === row.id);
    if (index >= 0) ui.integrations[index] = row;
    if (ui.selected?.id === row.id) ui.selected = row;
  }
  async function remove() {
    ui.busy = true;
    ui.error = "";
    try {
      await api("integrations/proxmox/" + ui.deleting.id, {
        method: "DELETE",
      });
      removeDialog.current.close();
      await load();
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <section data-settings-anchor="proxmox" className="settings-section pve-settings">
      <div className="settings-section-heading">
        <p className="settings-description">
          {tr("내 Proxmox 서버의 상태와 제어 기능을 북마크에 연결합니다. 등록한 계정에서만 조회·설정·제어할 수 있습니다.")}
        </p>
        <button
          className="primary-button"
          onClick={() => {
            edit();
          }}
        >
          <Plus size={15} />
          {tr("Proxmox 추가")}
        </button>
      </div>
      {ui.error && !editor.current?.open ? (
        <p role="alert" className="form-error">
          {ui.error}
        </p>
      ) : null}
      {ui.notice ? (
        <p role="status" className="form-notice">
          {ui.notice}
        </p>
      ) : null}
      {!ui.integrations.length ? (
        <p className="settings-empty">{tr("등록한 연동이 없습니다. API 토큰을 준비하고 Proxmox를 추가하세요.")}</p>
      ) : null}
      {ui.integrations.map((row) => (
        <article key={row.id} data-settings-anchor={"connection-"+row.id} className="settings-card pve-connection-row">
          <Server size={22} />
          <div className="pve-grow">
            <h3>{row.config.name}</h3>
            <p>{row.config.base_url}</p>
            <small>
              {row.error || (row.checked_at ? "연결 확인됨" : "연결 확인 전")}
              {" · "}
              {row.config.controls ? tr("제어 허용") : tr("조회 전용")}
              {" · "}
              {row.config.enabled ? tr("사용 중") : tr("꺼짐")}
            </small>
          </div>
          <div className="pve-actions">
            {row.config.enabled && <WidgetLink provider="proxmox" id={row.id}/>}
            <button
              disabled={ui.busy || !row.config.enabled}
              className="secondary-button"
              onClick={() => {
                refresh(row);
              }}
            >
              <RefreshCw size={14} />
              {tr("연결 확인")}
            </button>
            <button
              className="secondary-button"
              onClick={() => {
                ui.selected = row;
              }}
            >
              {tr("패널 열기")}
            </button>
            <button
              aria-label={`${row.config.name} 수정`}
              className="icon-button"
              onClick={() => {
                edit(row);
              }}
            >
              <Pencil size={16} />
            </button>
            <button
              aria-label={`${row.config.name} 삭제`}
              className="icon-button danger"
              onClick={() => {
                ui.deleting = row;
                removeDialog.current.showModal();
              }}
            >
              <Trash2 size={16} />
            </button>
          </div>
        </article>
      ))}
      <Dialog
        ref={editor}
        blocked={!!ui.busy}
        aria-labelledby="pve-editor-title"
        className="editor-dialog pve-editor"
        onClose={() => {
          ui.draft.token = "";
        }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save(event);
          }}
        >
          <header className="pve-header">
            <h2 id="pve-editor-title">{ui.editingId ? tr("Proxmox 수정") : tr("Proxmox 추가")}</h2>
            <button
              type="button"
              aria-label={tr("닫기")}
              disabled={ui.busy}
              className="icon-button"
              onClick={() => {
                editor.current.close();
              }}
            >
              <X size={18} />
            </button>
          </header>
          <p className="settings-description">
            {tr("Proxmox에서 사용자와 API 토큰을 만든 뒤 유효 권한을 부여하세요. 조회에는 VM.Audit / Sys.Audit / Datastore.Audit, 조작에는 해당 작업의 권한이 필요합니다.")}
          </p>
          <div className="pve-form-grid">
            <label>
              {tr("이름")}
              <input
                value={ui.draft.name ?? ""}
                required
                maxLength={80}
                placeholder={tr("내 홈랩")}
                onChange={(event) => {
                  ui.draft.name = event.currentTarget.value;
                }}
              />
            </label>
            <label>
              {tr("Proxmox 주소")}
              <input
                value={ui.draft.base_url ?? ""}
                required
                type="url"
                placeholder="https://pve.example:8006"
                onChange={(event) => {
                  ui.draft.base_url = event.currentTarget.value;
                }}
              />
            </label>
            <label>
              API Token ID
              <input
                value={ui.draft.token_id ?? ""}
                required
                maxLength={256}
                placeholder="dock@pve!portal"
                autoComplete="off"
                onChange={(event) => {
                  ui.draft.token_id = event.currentTarget.value;
                }}
              />
            </label>
            <label>
              Token Secret
              <input
                value={ui.draft.token ?? ""}
                type="password"
                required={!ui.editingId}
                maxLength={1024}
                autoComplete="new-password"
                placeholder={ui.editingId ? "비워 두면 유지 · 주소나 ID 변경 시 다시 입력" : "API 토큰 Secret"}
                onChange={(event) => {
                  ui.draft.token = event.currentTarget.value;
                }}
              />
            </label>
            <label>
              {tr("갱신 간격 (초)")}
              <input
                value={ui.draft.interval ?? ""}
                type="number"
                min="30"
                max="3600"
                required
                onChange={(event) => {
                  ui.draft.interval = event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                }}
              />
            </label>
            <label>
              {tr("노드 범위")}
              <input
                value={ui.nodeNames ?? ""}
                placeholder={tr("비우면 권한이 있는 모든 노드 · 쉼표로 구분")}
                onChange={(event) => {
                  ui.nodeNames = event.currentTarget.value;
                }}
              />
            </label>
          </div>
          <label className="pve-ca">
            {tr("사용자 CA 인증서 (선택)")}
            <textarea
              value={ui.draft.ca_certificate ?? ""}
              rows={3}
              maxLength={32768}
              placeholder={tr("자체 서명 인증서는 Proxmox CA의 PEM 내용을 입력하세요. TLS 검증은 항상 적용됩니다.")}
              onChange={(event) => {
                ui.draft.ca_certificate = event.currentTarget.value;
              }}
            />
          </label>
          <div className="pve-checks">
            <label>
              <input
                checked={!!ui.draft.enabled}
                type="checkbox"
                onChange={(event) => {
                  ui.draft.enabled = event.currentTarget.checked;
                }}
              />
              {tr("연동 활성화")}
            </label>
            <label>
              <input
                checked={!!ui.draft.allow_private}
                type="checkbox"
                onChange={(event) => {
                  ui.draft.allow_private = event.currentTarget.checked;
                }}
              />
              {tr("사설 네트워크 연결 허용")}
            </label>
            <label>
              <input
                checked={!!ui.draft.controls}
                type="checkbox"
                onChange={(event) => {
                  ui.draft.controls = event.currentTarget.checked;
                }}
              />
              {tr("서버 제어 허용")}
            </label>
          </div>
          <p className="settings-description">
            {tr("토큰 권한이 없는 작업은 숨깁니다. 제어는 실행 전 대상과 입력값을 확인합니다. 루프백·링크 로컬 주소는 연결할 수 없습니다.")}
          </p>
          <ProxmoxLayoutEditor value={ui.draft} bookmarks={ui.bookmarks} showBindings disabled={ui.busy} />
          {ui.error ? (
            <p role="alert" className="form-error">
              {ui.error}
            </p>
          ) : null}
          <footer className="pve-actions">
            <button
              type="button"
              disabled={ui.busy}
              className="secondary-button"
              onClick={() => {
                editor.current.close();
              }}
            >
              {tr("취소")}
            </button>
            <button disabled={ui.busy} className="primary-button">
              {ui.busy ? tr("저장 중…") : tr("저장 · 연결 확인")}
            </button>
          </footer>
        </form>
      </Dialog>
      <Dialog ref={removeDialog} blocked={!!ui.busy} aria-labelledby="pve-remove-title" className="editor-dialog">
        <h2 id="pve-remove-title">{tr("Proxmox 연결 삭제")}</h2>
        <p>
          {ui.deleting?.config.name}
          {" 연결과 앱의 작업 내역을 삭제합니다. Proxmox 서버와 실행 중인 작업은 유지됩니다."}
        </p>
        <div className="pve-actions">
          <button
            disabled={ui.busy}
            className="secondary-button"
            onClick={() => {
              removeDialog.current.close();
            }}
          >
            {tr("취소")}
          </button>
          <button disabled={ui.busy} className="danger-button" onClick={remove}>
            {tr("연결 삭제")}
          </button>
        </div>
        {ui.error ? <p role="alert">{ui.error}</p> : null}
      </Dialog>
      {ui.selected ? (
        <ProxmoxPanel
          integration={ui.selected}
          onUpdated={replace}
          onClose={() => {
            ui.selected = null;
          }}
        />
      ) : null}
    </section>
  );
}
