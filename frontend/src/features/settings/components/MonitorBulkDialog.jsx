import {tr} from "../../../shared/lib/locale.js";
import { X } from "lucide-react";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import { countLabel, FindField, PagedRows } from "./Directory";
import { useRef, useImperativeHandle, Fragment } from "react";
import { useFormState, useChange, Dialog } from "../../../shared/core/forms";
import { api } from "../../../shared/lib/api.js";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
export default function MonitorBulkDialog(props) {
  const dialog = useRef(null);
  const ui = useFormState(() => ({
    tabs: [],
    monitors: [],
    selected: [],
    selectedBookmarks: {},
    tabId: "",
    categoryId: "",
    query: "",
    only: false,
    page: 0,
    busy: false,
    loading: false,
    error: "",
    options: {
      interval: 300,
      allow_private: false,
    },
  }));
  const derived = {
    get capacity() {
      return Math.min(200, Math.max(0, 1000 - ui.monitors.length));
    },
    get categories() {
      return ui.tabs.find((tab) => tab.id === ui.tabId)?.categories || [];
    },
    get entries() {
      const byUrl = new Map();
      for (const tab of ui.tabs)
        for (const category of tab.categories)
          for (const link of category.links) {
            const url = urlKey(link.url),
              path = `${tab.name} / ${category.name}`;
            if (!byUrl.has(url))
              byUrl.set(url, {
                id: url,
                bookmarkId: link.id,
                name: link.name,
                url,
                locations: [],
                names: [],
              });
            const item = byUrl.get(url);
            item.locations.push({
              tabId: tab.id,
              categoryId: category.id,
              path,
              name: link.name,
              bookmarkId: link.id,
            });
            item.names.push(link.name);
          }
      return [...byUrl.values()];
    },
    get visible() {
      const matchesText = textMatcher(ui.query);
      const matches = (location) =>
        (!ui.tabId || location.tabId === ui.tabId) && (!ui.categoryId || location.categoryId === ui.categoryId);
      return derived.entries.flatMap(item=>{
        const location = ui.only
          ? item.locations.find(row=>row.bookmarkId===ui.selectedBookmarks[item.id])
          : item.locations.find(matches);
        if (!location || (ui.only && !picked.has(item.id))) return [];
        const paths=[...new Set(item.locations.map(row=>row.path))].join(" · ");
        if (!ui.only && !matchesText(item.names.join(" ")+" "+item.url+" "+paths)) return [];
        return [{...item,paths,name:location.name,bookmarkId:location.bookmarkId}];
      });
    },
  };
  const urlKey = (value) => {
    try {
      return new URL(value).href;
    } catch {
      return value;
    }
  };
  const list=useRef(null);
  const registered=new Map(ui.monitors.map(row=>[urlKey(row.link_url),row]));
  const picked=new Set(ui.selected);
  const visible=derived.visible;
  const available=visible.filter(row=>!registered.has(row.url));
  const missing=available.filter(row=>!picked.has(row.id));
  const allSelected=available.length>0 && missing.length===0;
  const hidden=picked.size-visible.filter(row=>picked.has(row.id)).length;
  const room=derived.capacity-picked.size;
  function choose(item, checked) {
    ui.error = "";
    if (checked && room<=0) return;
    if (checked) ui.selectedBookmarks[item.id] = item.bookmarkId;
    ui.selected = checked ? [...ui.selected,item.id] : ui.selected.filter(id=>id!==item.id);
    if (!ui.selected.length) ui.only=false;
  }
  function selectVisible() {
    ui.error="";
    if (allSelected) {
      const ids=new Set(available.map(item=>item.id));
      ui.selected=ui.selected.filter(id=>!ids.has(id));
    } else {
      const next=missing.slice(0,room);
      for (const item of next) ui.selectedBookmarks[item.id]=item.bookmarkId;
      ui.selected=[...ui.selected,...next.map(item=>item.id)];
    }
  }
  async function open() {
    ui.selected = [];
    ui.selectedBookmarks = {};
    ui.tabs = [];
    ui.monitors = [];
    ui.only = false;
    ui.page = 0;
    ui.query = "";
    ui.tabId = "";
    ui.categoryId = "";
    ui.error = "";
    ui.options.interval = 300;
    ui.options.allow_private = false;
    ui.loading = true;
    dialog.current.showModal();
    dialog.current.querySelector(".roster-body").scrollTop=0;
    try {
      const [portal, configured] = await Promise.all([api("portal"), api("admin/monitors")]);
      ui.tabs = portal.tabs;
      ui.monitors = configured;
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.loading = false;
    }
  }
  async function save() {
    if (ui.busy || !ui.selected.length) return;
    ui.busy = true;
    ui.error = "";
    try {
      const result = await api("admin/monitors/bulk", {
        method: "POST",
        body: JSON.stringify({
          bookmark_ids: ui.selected.map((id) => ui.selectedBookmarks[id]),
          interval: Number(ui.options.interval),
          allow_private: ui.options.allow_private,
        }),
      });
      dialog.current.close();
      props.onSaved?.(result);
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  useChange([ui.tabId], () => {
    ui.categoryId = "";
  });
  useChange([ui.tabId,ui.categoryId,ui.only,ui.query],()=>{ui.page=0;});
  useImperativeHandle(props.ref, () => ({
    open,
  }));
  return (
    <Dialog
      ref={dialog}
      blocked={!!ui.busy}
      aria-label={tr("북마크 상태 확인 일괄 등록")}
      className="editor-dialog roster-dialog monitor-bulk-dialog"
      onCancel={(event) => {
        ui.busy && event.preventDefault();
      }}
    >
      <form
        className="settings-form"
        onSubmit={(event) => {
          event.preventDefault();
          save(event);
        }}
      >
        <div className="card-heading">
          <h2>{tr("북마크 상태 확인 일괄 등록")}</h2>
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
          <p className="settings-description">
            {tr("선택한 북마크의 URL을 상태 확인 주소로 사용합니다. 같은 주소는 하나만 등록하며, 기존 대상의 확인 주소·설정은 유지합니다. 개별 상태 확인 주소는 등록 후 수정할 수 있습니다.")}
          </p>
          {ui.loading ? (
            <p role="status" className="settings-description">
              {tr("북마크를 불러오는 중…")}
            </p>
          ) : (
            <Fragment>
              <details className="monitor-options">
                <summary>{countLabel(`확인 간격 ${ui.options.interval || "–"}초`,`Check every ${ui.options.interval || "–"} seconds`)}
                  {" · "}{tr(ui.options.allow_private ? "내부 주소 허용" : "내부 주소 차단")}</summary>
                <div className="monitor-bulk-filters">
                  <label>
                    {tr("공통 확인 간격 (초)")}
                    <input
                      value={ui.options.interval ?? ""}
                      type="number"
                      min="60"
                      max="86400"
                      required
                      disabled={ui.busy}
                      onChange={(event) => {
                        ui.options.interval = event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                      }}
                    />
                  </label>
                  <label className="checkbox-label">
                    <input
                      checked={!!ui.options.allow_private}
                      type="checkbox"
                      disabled={ui.busy}
                      onChange={(event) => {
                        ui.options.allow_private = event.currentTarget.checked;
                      }}
                    />
                    {tr("내부 네트워크 주소 확인 허용")}
                  </label>
                </div>
                <p className="settings-description">
                  {tr("등록하면 상태 확인을 활성화하고 메인 화면에 보일 때 확인합니다. 확인 간격 이내의 결과는 재사용합니다. 필터를 바꿔도 선택은 유지됩니다. 기존에 중지한 대상은 목록에서 개별 수정해 활성화하세요.")}
                </p>
              </details>
              {!ui.only && <>
              <div className="monitor-bulk-filters">
                <label>
                  {tr("탭")}
                  <ThemeSelect
                    value={ui.tabId}
                    onValueChange={(next) => {
                      ui.tabId = next;
                    }}
                    label={tr("일괄 등록 탭")}
                    disabled={ui.busy}
                    options={[
                      {
                        value: "",
                        label: tr("모든 탭"),
                      },
                      ...ui.tabs.map((tab) => ({
                        value: tab.id,
                        label: tab.name,
                      })),
                    ]}
                  />
                </label>
                <label>
                  {tr("카테고리")}
                  <ThemeSelect
                    value={ui.categoryId}
                    onValueChange={(next) => {
                      ui.categoryId = next;
                    }}
                    label={tr("일괄 등록 카테고리")}
                    disabled={ui.busy || !ui.tabId}
                    options={[
                      {
                        value: "",
                        label: tr("모든 카테고리"),
                      },
                      ...derived.categories.map((category) => ({
                        value: category.id,
                        label: category.name,
                      })),
                    ]}
                  />
                </label>
              </div>
              <FindField label="북마크 검색" value={ui.query} placeholder="이름·주소·카테고리 검색"
                disabled={ui.busy} change={query=>{ui.query=query;}}/>
              </>}
              <div className="monitor-bulk-selection">
                <span role="status">
                  {countLabel(`선택 ${picked.size} / ${derived.capacity} · 등록 ${registered.size} / 1000`,
                    `Selected ${picked.size} / ${derived.capacity} · Registered ${registered.size} / 1000`)}
                  {hidden>0 && countLabel(" · 필터 밖 선택 "+hidden," · "+hidden+" outside filter")}
                </span>
                <div className="inline-actions">
                  <button type="button" disabled={ui.busy || !picked.size} className="secondary-button"
                    aria-pressed={ui.only} onClick={()=>{ui.only=!ui.only;}}>{tr(ui.only ? "목록으로" : "선택만 보기")}</button>
                  <button type="button" disabled={ui.busy || !available.length || (!allSelected && room<=0)}
                    className="secondary-button" onClick={selectVisible}>
                    {allSelected ? tr("검색 결과 선택 해제") : missing.length>room
                      ? countLabel(`앞에서 ${room}개 선택`,`Select first ${room}`) : tr("검색 결과 전체 선택")}
                  </button>
                </div>
              </div>
              <div className="roster monitor-bulk-list" ref={list}>
                <PagedRows results={visible} label="북마크 검색" top={list} page={ui.page} jump={page=>{ui.page=page;}}
                  empty={<p className="settings-empty">{tr("조건에 맞는 북마크가 없습니다.")}</p>}>
                  {item=>(
                  <label key={item.id} className="import-entry" data-chosen={picked.has(item.id)}>
                    <input type="checkbox" aria-label={item.name+" "+tr("상태 확인 선택")} checked={picked.has(item.id)}
                      disabled={ui.busy || registered.has(item.url) || (!picked.has(item.id) && room<=0)}
                      onChange={event=>choose(item,event.target.checked)}/>
                    <span><strong>{item.name}</strong><small>{item.url}</small><small>{item.paths}</small></span>
                    {registered.has(item.url) && <small className="monitor-registered">
                      {tr(registered.get(item.url).enabled ? "등록됨" : "등록됨 · 확인 중지")}
                    </small>}
                  </label>
                  )}
                </PagedRows>
              </div>
            </Fragment>
          )}
        </div>
        <div className="roster-foot">
          {ui.error && <p role="alert" className="form-error">{ui.error}</p>}
          <button disabled={ui.busy || ui.loading || !picked.size} className="primary-button">
            {ui.busy ? tr("등록 중…") : countLabel(`선택한 ${picked.size}개 상태 확인 등록`,`Monitor ${picked.size} bookmarks`)}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
