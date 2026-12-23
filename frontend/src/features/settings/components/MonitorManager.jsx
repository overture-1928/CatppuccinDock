import {ask} from "../../../shared/core/confirm";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useRef } from "react";
import { useFormState, Dialog } from "../../../shared/core/forms";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import ServiceStatus from "../../../shared/ui/ServiceStatus";
import { api } from "../../../shared/lib/api.js";
import { monitorRows } from "../monitorReport.js";
import { PagedRows } from "./Directory";
import { X, Pencil, Trash2 } from "lucide-react";
import { MonitorReport, MonitorLabel, ClearReport, CheckHistory } from "./MonitorReport";
import MonitorBulkDialog from "./MonitorBulkDialog";
export default function MonitorManager() {
  const list = useRef(null);
  const bulkDialog = useRef(null);
  const dialog = useRef(null);
  const ui = useFormState(() => ({
    filter:"all", signal:"", page:0, query:"", sort:"state", auto:false, updated:"",
    items: [],
    bookmarks: [],
    selected: "",
    error: "",
    notice: "",
    busy: false,
    target: null,
    batch: null,
    draft: {
      name: "",
      link_url: "https://",
      check_url: "https://",
      allow_private: false,
      enabled: true,
      interval: 300,
    },
  }));
  const runtime = useRef({
    batchTimer: undefined,
    disposed: false, sequence:0,
  }).current;
  const derived = {
    get batchDone() {
      return ui.batch
        ? ui.batch.ids.filter((id) => {
            const item = ui.items.find((row) => row.id === id);
            return !item || !item.enabled || item.checked_at >= ui.batch.started;
          }).length
        : 0;
    },
    get canCheckAll() {
      return ui.items.some((item) => item.enabled);
    },
  };
  async function bulkSaved(result) {
    try {
      await load();
      ui.notice = `${result.added}개 상태 확인 대상을 등록했어요.${result.duplicates ? ` 이미 등록된 ${result.duplicates}개는 건너뛰었어요.` : ""} 메인 화면에 보일 때 확인합니다.`;
    } catch (cause) {
      ui.error = cause.message;
    }
  }
  async function pollBatch() {
    if (runtime.disposed || !ui.batch) return;
    try {
      await load();
      if (derived.batchDone === ui.batch.ids.length) {
        ui.notice = `전체 상태 확인을 마쳤어요. ${derived.batchDone}개 확인 완료.`;
        ui.batch = null;
        return;
      }
    } catch (cause) {
      ui.error = cause.message;
    }
    if (!runtime.disposed) runtime.batchTimer = setTimeout(pollBatch, 1500);
  }
  async function checkAll() {
    if (ui.busy || ui.batch) return;
    ui.busy = true;
    ui.error = "";
    ui.notice = "";
    try {
      const result = await api("admin/monitors/check-all", {
        method: "POST",
      });
      if (!result.queued_ids.length) ui.notice = "확인할 활성 대상이 없거나 최근 15초 안에 이미 확인했어요.";
      else {
        ui.batch = {
          ids: result.queued_ids,
          started: result.requested_at,
        };
        await pollBatch();
      }
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  async function load() {
    const request = ++runtime.sequence;
    const data = await api("admin/monitors");
    if (runtime.disposed || request !== runtime.sequence) return;
    ui.items = data;
    ui.updated = new Date().toLocaleTimeString(displayLocale());
  }
  function edit(item = null) {
    ui.target = item;
    ui.selected = "";
    ui.error = "";
    Object.assign(ui.draft, {
      name: item?.name || "",
      link_url: item?.link_url || "https://",
      check_url: item?.check_url || "https://",
      allow_private: item?.allow_private || false,
      enabled: item?.enabled ?? true,
      interval: item?.interval || 300,
    });
    dialog.current.showModal();
    dialog.current.querySelector(".roster-body").scrollTop = 0;
  }
  function useBookmark() {
    const item = ui.bookmarks.find((row) => row.id === ui.selected);
    if (item)
      Object.assign(ui.draft, {
        name: item.name,
        link_url: item.url,
        check_url: item.url,
      });
  }
  async function save() {
    if (ui.busy) return;
    ui.busy = true;
    ui.error = "";
    try {
      await api("admin/monitors" + (ui.target ? "/" + ui.target.id : ""), {
        method: ui.target ? "PUT" : "POST",
        body: JSON.stringify({
          ...ui.draft,
          interval: Number(ui.draft.interval),
        }),
      });
      dialog.current.close();
      await load();
      ui.notice = "상태 확인 대상을 저장했어요.";
    } catch (e) {
      ui.error = e.message;
    } finally {
      ui.busy = false;
    }
  }
  async function check(item) {
    ui.busy = true;
    ui.error = "";
    try {
      await api(`admin/monitors/${item.id}/check`, {
        method: "POST",
      });
      await load();
    } catch (e) {
      ui.error = e.message;
    } finally {
      ui.busy = false;
    }
  }
  async function remove(item) {
    if (!await ask(`‘${item.name}’ 상태 확인을 삭제할까요? 북마크는 유지됩니다.`)) return;
    ui.busy = true;
    ui.error = "";
    try {
      await api("admin/monitors/" + item.id, {
        method: "DELETE",
      });
      await load();
    } catch (e) {
      ui.error = e.message;
    } finally {
      ui.busy = false;
    }
  }
  useEffect(() => {
    void (async () => {
      try {
        await load();
        const portal = await api("portal");
        ui.bookmarks = portal.tabs.flatMap((tab) => tab.categories.flatMap((cat) => cat.links));
      } catch (e) {
        ui.error = e.message;
      }
    })();
    return () => {
      runtime.disposed = true;
      clearTimeout(runtime.batchTimer);
    };
  }, []);
  useEffect(() => {
    if (!ui.auto) return;
    const timer=setInterval(() => {
      if (!document.hidden && !ui.batch && !ui.busy && !dialog.current?.open) {
        load().catch(error=>{ui.error=error.message;});
      }
    },30000);
    return () => clearInterval(timer);
  },[ui.auto]);
  const rows = monitorRows(ui.items,ui);
  return (
    <section className="settings-section monitor-settings">
      <div className="management-toolbar">
        <details className="monitor-help">
          <summary>{tr("서비스 상태 확인 기준")}</summary>
          <p>{tr("메인 화면에 보이는 등록된 북마크만 확인합니다. 스크롤·탭 전환 시 갱신하며 확인 간격 이내의 결과는 재사용합니다. 초록은 온라인(인증 필요 응답 포함), 빨강은 응답 없음·오류, 회색은 미확인입니다. 등록한 북마크를 볼 수 있는 사용자에게 상태가 표시됩니다.")}</p>
          <p>{tr("확인 주소를 내부 서비스의 상태 확인 주소로 지정할 수 있습니다. 로그인 쿠키는 전달하지 않으며 401·403 응답도 온라인으로 표시하고 반복 요청을 줄이기 위해 자동 재확인은 하루 동안 유예합니다. 로그인 화면이 응답하면 온라인으로 표시됩니다.")}</p>
          <p>{tr("최근 검사에서 두 번 이상 연달아 실패하면 연속 실패, 실패 직후 성공하면 최근 복구로 표시합니다. 응답 지연은 직전 10회 중 성공한 검사 3회 이상을 기준으로 중앙값의 2배 이상이면서 300ms 이상 느릴 때 표시합니다.")}</p>
        </details>
        <div className="inline-actions">
          <button
            disabled={ui.busy || !!ui.batch || !derived.canCheckAll}
            className="secondary-button"
            onClick={checkAll}
          >
            {ui.batch ? `전체 확인 중 · ${derived.batchDone}/${ui.batch.ids.length}` : tr("전체 상태 확인")}
          </button>
          <button
            className="secondary-button" disabled={ui.busy || !!ui.batch}
            onClick={() => {
              bulkDialog.current.open();
            }}
          >
            {tr("북마크 일괄 등록")}
          </button>
          <button
            className="primary-button" disabled={ui.busy}
            onClick={() => {
              edit();
            }}
          >
            {tr("상태 확인 대상 추가")}
          </button>
        </div>
      </div>
      {ui.error && !dialog.current?.open ? (
        <p role="alert" className="form-error">
          {ui.error}
        </p>
      ) : null}
      {ui.batch ? (
        <p role="status" aria-live="polite" className="form-notice">
          {"전체 상태 확인 중 · "}
          {derived.batchDone}/{ui.batch.ids.length}{tr("개 완료. 서버에서 확인하고 있어요.")}
        </p>
      ) : null}
      {ui.notice ? (
        <p role="status" className="form-notice">
          {ui.notice}
        </p>
      ) : null}
      <MonitorReport ui={ui} rows={rows}/>
      <div className="settings-card roster-card monitor-list roster" ref={list}>
        {!!ui.items.length && <PagedRows results={rows} label="서비스 상태" page={ui.page} jump={page=>{ui.page=page;}}
          top={list} empty={<div className="roster-empty">{tr("일치하는 대상이 없습니다.")}<ClearReport ui={ui}/></div>}>
          {item=>(
          <article key={item.id} className="editable-link">
            {item.enabled ? <ServiceStatus status={item} /> : null}
            <div className="operation-row-content">
              <MonitorLabel item={item}/>
              <small>{item.link_url}</small>
              <small className="monitor-last">
                {item.enabled ? item.detail || tr("확인 대기 중") : tr("확인 중지")}
                {item.enabled && item.http_status ? " · HTTP " + item.http_status : ""}
                {item.checked_at && <time>{new Date(item.checked_at*1000).toLocaleString(displayLocale())}</time>}
              </small>
              <CheckHistory item={item}/>
            </div>
            <div className="inline-actions">
              <button
                aria-label={item.name + " "+tr("지금 확인")}
                disabled={ui.busy || !!ui.batch}
                className="secondary-button"
                onClick={() => {
                  check(item);
                }}
              >
                {tr("지금 확인")}
              </button>
              <button
                aria-label={item.name + " "+tr("상태 수정")} disabled={ui.busy || !!ui.batch}
                className="icon-button" title={tr("수정")}
                onClick={() => {
                  edit(item);
                }}
              >
                <Pencil size={15}/>
              </button>
              <button
                aria-label={item.name + " "+tr("상태 삭제")} disabled={ui.busy || !!ui.batch}
                className="icon-button danger" title={tr("삭제")}
                onClick={() => {
                  remove(item);
                }}
              >
                <Trash2 size={15}/>
              </button>
            </div>
          </article>
          )}
        </PagedRows>}
        {!ui.items.length ? (
          <p className="settings-empty">
            {tr("상태 확인 대상이 없습니다. 상태 확인을 활성화한 북마크에만 오른쪽 상태 도트가 표시됩니다.")}
          </p>
        ) : null}
      </div>
      <Dialog ref={dialog} blocked={!!ui.busy} className="editor-dialog roster-dialog" aria-label={tr("서비스 상태 확인 설정")}>
        <form
          className="settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            save(event);
          }}
        >
          <div className="card-heading">
            <h2>{tr("서비스 상태 확인 설정")}</h2>
            <button
              type="button"
              aria-label={tr("닫기")}
              disabled={ui.busy}
              className="icon-button"
              onClick={() => {
                dialog.current.close();
              }}
            >
              <X size={16}/>
            </button>
          </div>
          <div className="roster-body">
            <label>
              {tr("내 북마크에서 선택 (선택)")}
              <ThemeSelect
                value={ui.selected}
                onValueChange={(next) => {
                  ui.selected = next;
                }}
                label={tr("상태 확인 북마크")}
                placeholder={tr("직접 입력하거나 북마크를 선택하세요")}
                onChange={useBookmark}
                options={ui.bookmarks.map((item) => ({
                  value: item.id,
                  label: item.name + " · " + item.url,
                }))}
              />
            </label>
            <label>
              {tr("대상 이름")}
              <input
                value={ui.draft.name ?? ""}
                required
                maxLength={120}
                onChange={(event) => {
                  ui.draft.name = event.currentTarget.value;
                }}
              />
            </label>
            <label>
              {tr("북마크 주소")}
              <input
                value={ui.draft.link_url ?? ""}
                type="url"
                required
                maxLength={2048}
                onChange={(event) => {
                  ui.draft.link_url = event.currentTarget.value;
                }}
              />
            </label>
            <label>
              {tr("상태 확인 주소")}
              <input
                value={ui.draft.check_url ?? ""}
                type="url"
                required
                maxLength={2048}
                onChange={(event) => {
                  ui.draft.check_url = event.currentTarget.value;
                }}
              />
              <small>{tr("내부 상태 확인 주소를 지정하면 리버스 프록시 로그인 화면을 거치지 않고 확인할 수 있습니다.")}</small>
            </label>
            <label>
              {tr("확인 간격 (초)")}
              <input
                value={ui.draft.interval ?? ""}
                type="number"
                min="60"
                max="86400"
                required
                onChange={(event) => {
                  ui.draft.interval = event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                }}
              />
            </label>
            <label className="checkbox-label">
              <input
                checked={!!ui.draft.allow_private}
                type="checkbox"
                onChange={(event) => {
                  ui.draft.allow_private = event.currentTarget.checked;
                }}
              />
              {tr("내부 네트워크 주소 확인 허용")}
            </label>
            <label className="checkbox-label">
              <input
                checked={!!ui.draft.enabled}
                type="checkbox"
                onChange={(event) => {
                  ui.draft.enabled = event.currentTarget.checked;
                }}
              />
              {tr("주기적 확인 사용")}
            </label>
          </div>
          <div className="roster-foot">
          {ui.error ? (
            <p role="alert" className="form-error">
              {ui.error}
            </p>
          ) : null}
          <button type="button" className="secondary-button" disabled={ui.busy} onClick={()=>dialog.current.close()}>{tr("취소")}</button>
          <button disabled={ui.busy} className="primary-button">{tr("상태 확인 설정 저장")}</button>
          </div>
        </form>
      </Dialog>
      <MonitorBulkDialog ref={bulkDialog} onSaved={bulkSaved} />
    </section>
  );
}
