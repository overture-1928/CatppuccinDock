import DuplicateReview from "./DuplicateReview";
import {WindowRows} from "../dock/companion/WindowRows";
import {ask} from "../../shared/core/confirm";
import {tr} from "../../shared/lib/locale.js";
import { Fragment, useMemo } from "react";
import { useFormState, useChange } from "../../shared/core/forms";
import { api } from "../../shared/lib/api.js";
import { bookmarkFile, downloadText, hostOf, markdownLinks, selectionLimit, updateSelection } from "./collections.js";
import { textMatcher } from "../../shared/lib/textMatcher.js";
import ThemeSelect from "../../shared/ui/ThemeSelect";
import IconPicker from "./IconPicker";
import { bookmarkColor } from "./bookmarkColors";
import IconColorPicker from "./IconColorPicker";
export default function BookmarkBulkEditor(props) {
  const ui = useFormState(() => ({
    query: "",
    domain: "", kind: "", status: "", statuses: null,
    tab: "",
    category: "",
    selected: [],
    action: "move",
    destinationTab: "",
    destination: "",
    icon: "world",
    color: "auto",
    busy: false,
    error: "",
    notice: "",
    undoId: "",
    groups: null, review: false, selectedOnly: false, anchor: "", skipped: 0,
    duplicateOnly: false,
    iconBusy: false,
  }));
  const {all, domains} = useMemo(() => {
    const counts = new Map();
    const all = props.portal.tabs.flatMap(tab => tab.categories.flatMap(category =>
      category.links.map(link => {
        const host = hostOf(link.url);
        if (host) counts.set(host, (counts.get(host) || 0)+1);
        return {...link, host, tabId:tab.id, location:tab.name+" / "+category.name};
      })
    ));
    return {all, domains:[...counts].sort((a,b)=>b[1]-a[1])};
  },[props.portal.tabs]);
  const selected = new Set(ui.selected);
  const matches = textMatcher(ui.query);
  const duplicateIds = ui.duplicateOnly && new Set((ui.groups || []).flatMap(group => group.bookmarks.map(link => link.id)));
  const visible = all.filter(link =>
    (!ui.tab || link.tabId === ui.tab) &&
    (!ui.category || link.category_id === ui.category) &&
    (!duplicateIds || duplicateIds.has(link.id)) &&
    (!ui.domain || link.host === ui.domain) &&
    (!ui.kind || (ui.kind === "own" ? !link.managed : link[ui.kind])) &&
    (!ui.status || (ui.statuses?.[link.id]?.state || "none") === ui.status) &&
    (!ui.query || matches([link.name,link.url,link.location].join(" ")))
  );
  const selectedRows = all.filter(link=>selected.has(link.id));
  const displayRows = ui.selectedOnly && selectedRows.length ? selectedRows : visible;
  const changes = ui.action === "move" ? selectedRows.filter(link => link.category_id !== ui.destination) : selectedRows;
  const visibleIds = new Set(visible.map(link=>link.id));
  const hidden = selectedRows.filter(link=>!visibleIds.has(link.id));
  const destinationTab = props.portal.tabs.find(tab=>tab.id===ui.destinationTab);
  const destination = destinationTab?.categories.find(row=>row.id===ui.destination);
  const visibleSelections = visible.reduce((n,link) => n + Number(selected.has(link.id)), 0);
  const derived = {
    categories: props.portal.tabs.find(item => item.id === ui.tab)?.categories || [],
    destinations: props.portal.tabs.find(item => item.id === ui.destinationTab)?.categories || [],
    all, visible, allSelected:visible.length > 0 && visibleSelections === visible.length,
  };
  async function byStatus(value) {
    if (!value) { ui.status=""; return; }
    ui.busy=true;
    ui.error="";
    try {
      ui.statuses=await api("bookmark-status");
      ui.status=value;
    } catch { ui.error="모니터링 모듈과 서비스 상태를 확인하세요."; }
    finally { ui.busy=false; }
  }
  async function exportLinks(markdown) {
    const links = derived.all.filter(link => selected.has(link.id));
    ui.error="";
    try {
      if (markdown) await navigator.clipboard.writeText(markdownLinks(links));
      else downloadText(bookmarkFile(links),"text/html;charset=utf-8","bookmarks.html");
      ui.notice = links.length+(markdown ? "개 링크를 Markdown으로 복사했어요." : "개 링크를 HTML로 내보냈어요.");
    } catch { ui.error="주소와 브라우저의 클립보드 권한을 확인하세요."; }
  }
  function selectVisible() {
    changeSelection([...visibleIds], !derived.allSelected);
    ui.anchor = "";
  }
  function changeSelection(ids, checked) {
    const result = updateSelection(ui.selected, ids, checked);
    ui.selected = result.ids;
    ui.skipped = result.skipped;
  }
  function toggleRow(link, event) {
    const from = event.nativeEvent.shiftKey ? displayRows.findIndex(row=>row.id===ui.anchor) : -1;
    const to = displayRows.indexOf(link);
    const range = from < 0 ? [link] : displayRows.slice(Math.min(from,to),Math.max(from,to)+1);
    changeSelection(range.map(row=>row.id),event.target.checked);
    ui.anchor=link.id;
  }
  async function acceptCopies(groups, ids) {
    if (ui.selected.length && !await ask("이전에 선택한 항목을 중복 정리 대상으로 교체할까요?")) return;
    const available = new Set(all.map(link=>link.id));
    ui.review=false;
    ui.groups=groups;
    ui.duplicateOnly=true;
    ui.query=ui.tab=ui.category=ui.domain=ui.status=ui.kind="";
    ui.selected=ids.filter(id=>available.has(id));
    ui.skipped=0;
    ui.selectedOnly=true;
    ui.error=ui.selected.length!==ids.length ? "목록이 달라져 현재 화면에 없는 항목을 제외했습니다." : "";
    ui.notice="중복 정리 대상 "+ui.selected.length+"개를 선택했습니다.";
  }
  async function refreshed() {
    try { await props.onChanged?.(); }
    catch { ui.error="변경 사항을 저장했지만 새 목록을 불러오지 못했습니다. 화면을 새로고침하세요."; }
  }
  async function cleaned(result) {
    ui.busy=true;
    ui.error="";
    ui.undoId=result.undo_id;
    ui.notice="중복 북마크 "+result.changed+"개를 휴지통으로 옮겼습니다.";
    await refreshed();
    ui.busy=false;
  }
  async function apply() {
    if (ui.busy || ui.iconBusy || !changes.length || (ui.action==="move" && !destination)) return;
    const ids=changes.map(link=>link.id);
    const hiddenCount=changes.filter(link=>!visibleIds.has(link.id)).length;
    const warning=hiddenCount ? "현재 필터 밖의 "+hiddenCount+"개도 포함합니다. " : "";
    if (ui.action==="delete" || hiddenCount) {
      const action=ui.action==="delete" ? "휴지통으로 옮길까요? 방문 기록은 복원되지 않습니다." :
        ui.action==="move" ? destinationTab.name+" / "+destination.name+"로 옮길까요?" : "아이콘을 변경할까요?";
      if (!await ask(warning+"북마크 "+ids.length+"개를 "+action)) return;
    }
    const reviewed = new Map((ui.groups || []).flatMap(group=>group.bookmarks.map(b=>[b.id,group.revision])));
    const guarded = ui.action==="delete" && ids.some(id=>reviewed.has(id));
    ui.busy = true;
    ui.error = "";
    ui.notice = "";
    try {
      const result = await api("bookmark-tools/bulk", {
        method: "POST",
        body: JSON.stringify({
          ids,
          ...(guarded && {expected_duplicates:Object.fromEntries(ids.filter(id=>reviewed.has(id)).map(id=>[id,reviewed.get(id)]))}),
          action: ui.action,
          ...(ui.action === "move"
            ? {
                category_id: ui.destination,
                expected_categories: Object.fromEntries(changes.map(link=>[link.id,link.category_id])),
              }
            : ui.action === "icon"
              ? {
                  icon: ui.icon,
                  icon_color: ui.color,
                }
              : {}),
        }),
      });
      ui.undoId = result.undo_id;
      ui.selected = [];
      ui.notice = `${result.changed}개 북마크를 ${ui.action === "move" ? "이동했어요." : ui.action === "icon" ? "변경했어요." : "휴지통으로 이동했어요."}`;
      await refreshed();
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  async function undo() {
    ui.busy = true;
    ui.error = "";
    try {
      await api(`trash/${ui.undoId}/restore`, {
        method: "POST",
      });
      ui.undoId = "";
      ui.notice = "일괄 작업을 되돌렸어요.";
      await refreshed();
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  useChange([ui.query,ui.tab,ui.category,ui.domain,ui.kind,ui.status,ui.duplicateOnly],()=>{
    ui.anchor="";
    ui.skipped=0;
    if (!ui.duplicateOnly || ui.query || ui.tab || ui.domain || ui.kind || ui.status) ui.selectedOnly=false;
  });
  useChange([ui.selected.length],()=>{
    if (!ui.selected.length) { ui.selectedOnly=false; ui.anchor=""; ui.skipped=0; }
  });
  useChange([ui.tab], () => {
    ui.category = "";
  });
  useChange([ui.destinationTab], () => {
    ui.destination = "";
  });
  useChange([props.portal], () => {
    const ids = new Set(all.map(link=>link.id));
    ui.selected = ui.selected.filter(id => ids.has(id));
    ui.domain = ui.status = "";
    ui.groups = null;
    ui.duplicateOnly = false;
  });
  return (
    <details data-settings-anchor="bulk" className="settings-card bulk-bookmark-editor">
      <summary>여러 북마크 편집 · 중복 URL 정리</summary>
      {ui.review && <DuplicateReview close={()=>{ui.review=false;}} onApplied={cleaned} transfer={acceptCopies}/>}

      <p className="settings-description">
        탭·카테고리·검색으로 선택한 북마크를 한 번에 최대 500개까지 편집합니다. 공개 링크도 내 배치의 이름·아이콘·위치만
        변경됩니다.
      </p>
      {ui.error ? (
        <p role="alert" className="form-error">
          {ui.error}
        </p>
      ) : null}
      {ui.notice || ui.undoId ? (
        <p role="status" className="form-notice">
          {ui.notice}{" "}
          {ui.undoId ? (
            <button disabled={ui.busy} className="secondary-button" onClick={undo}>
              일괄 작업 실행 취소
            </button>
          ) : null}
        </p>
      ) : null}
      <div className="bulk-filter-grid settings-form">
        <label>
          편집할 탭
          <ThemeSelect
            value={ui.tab}
            onValueChange={(next) => {
              ui.tab = next;
            }}
            label="일괄 편집 탭"
            options={[
              {
                value: "",
                label: "모든 탭",
              },
              ...props.portal.tabs.map((item) => ({
                value: item.id,
                label: item.name,
              })),
            ]}
          />
        </label>
        <label>
          편집할 카테고리
          <ThemeSelect
            value={ui.category}
            onValueChange={(next) => {
              ui.category = next;
            }}
            label="일괄 편집 카테고리"
            disabled={!ui.tab}
            options={[
              {
                value: "",
                label: ui.tab ? "모든 카테고리" : "탭을 먼저 선택하세요",
              },
              ...derived.categories.map((item) => ({
                value: item.id,
                label: item.name,
              })),
            ]}
          />
        </label>
        <label>
          {tr("북마크 검색")}
          <input
            value={ui.query ?? ""}
            type="search"
            maxLength={120}
            onChange={(event) => {
              ui.query = event.currentTarget.value;
            }}
          />
        </label>
        <button disabled={ui.busy} className="secondary-button" onClick={()=>{ui.review=true;}}>
          중복 URL 찾기
        </button>
      </div>
      <div className="tool-filters">
        <label>도메인<select value={ui.domain} onChange={e=>{ui.domain=e.target.value;}}>
          <option value="">모든 도메인 ({domains.length})</option>
          {domains.map(([host,n])=><option key={host} value={host}>{host} ({n})</option>)}
        </select></label>
        <label>북마크 구분<select value={ui.kind} onChange={e=>{ui.kind=e.target.value;}}>
          <option value="">모든 북마크</option><option value="favorite">{tr("즐겨찾기")}</option>
          <option value="managed">{tr("공개 링크")}</option><option value="own">개인 링크</option>
        </select></label>
        <label>연결 상태<select disabled={ui.busy} value={ui.status} onChange={e=>byStatus(e.target.value)}>
          <option value="">모든 상태</option><option value="down">{tr("응답 없음")}</option>
          <option value="up">{tr("정상")}</option><option value="auth">{tr("인증 필요")}</option><option value="pending">확인 대기</option><option value="none">모니터링 미연결</option>
        </select></label>
        <button className="secondary-button" disabled={ui.busy} onClick={()=>{
          ui.tab=ui.category=ui.status=ui.kind=ui.domain=ui.query="";ui.duplicateOnly=false;ui.selectedOnly=false;
        }}>{tr("필터 초기화")}</button>
      </div>
      {ui.groups ? (
        <label className="checkbox-label bulk-duplicate-toggle">
          <input
            checked={!!ui.duplicateOnly}
            type="checkbox"
            onChange={(event) => {
              ui.duplicateOnly = event.currentTarget.checked;
            }}
          />
          중복 주소만 표시
        </label>
      ) : null}
      <div className="card-heading bulk-selection-heading">
        <span>
          {ui.selected.length}
          {"개 선택 · 검색 결과 "}
          {derived.visible.length}{tr("개")}
          <small>{tr("Shift를 누르고 클릭하면 구간을 선택합니다.")}</small>
        </span>
        <div className="inline-actions">
          <button disabled={ui.busy || ui.selectedOnly || !derived.visible.length} className="secondary-button" onClick={selectVisible}>
            {derived.allSelected ? "검색 결과 선택 해제" : "검색 결과 전체 선택"}
          </button>
          <button
            disabled={ui.busy || ui.iconBusy || !ui.selected.length}
            className="secondary-button"
            onClick={() => {
              ui.selected = [];
            }}
          >
            모두 선택 해제
          </button>
        </div>
      </div>
      {ui.skipped>0 && <p role="status" className="form-notice">500개 제한으로 {ui.skipped}개는 선택하지 않았습니다.</p>}
      {ui.selected.length>0 && <div className="inline-actions selection-tools">
        <button className="secondary-button" aria-pressed={ui.selectedOnly} onClick={()=>{
          ui.selectedOnly=!ui.selectedOnly;ui.anchor="";
        }}>{ui.selectedOnly ? tr("검색 결과로 돌아가기") : tr("선택한 항목만 보기")}</button>
        <button className="secondary-button" onClick={()=>exportLinks(true)}>Markdown 복사</button>
        <button className="secondary-button" onClick={()=>exportLinks(false)}>선택 항목 HTML 저장</button>
        {ui.selected.length > visibleSelections &&
          <button className="secondary-button" onClick={()=>{
            const ids=new Set(derived.visible.map(row=>row.id));
            ui.selected=ui.selected.filter(id=>ids.has(id));
            ui.skipped=0;
          }}>필터 밖 선택 해제 · {hidden.length}개</button>}
      </div>}
      <WindowRows key={JSON.stringify([ui.query,ui.tab,ui.category,ui.duplicateOnly,ui.status,ui.domain,ui.kind,ui.selectedOnly])} rows={displayRows} className="bulk-bookmark-list">
        {(link) => (
          <label key={link.id} className="import-entry">
            <input
              checked={selected.has(link.id)}
              type="checkbox"
              disabled={ui.busy || (!selected.has(link.id) && ui.selected.length >= selectionLimit)}
              aria-label={`${link.name} 일괄 편집 선택`}
              onChange={event=>toggleRow(link,event)}
            />
            <span>
              <strong>{link.name}</strong>
              <small>
                {link.location}
                {" · "}
                {link.url}
              </small>
            </span>
            {link.favorite ? <small>{tr("즐겨찾기")}</small> : null}
          </label>
        )}
      </WindowRows>
      {!displayRows.length&&<p className="settings-empty">선택할 북마크가 없습니다.</p>}
      <div className="settings-form">
        <label>
          일괄 작업
          <ThemeSelect
            value={ui.action}
            onValueChange={(next) => {
              ui.action = next;
            }}
            label="일괄 작업"
            disabled={ui.busy}
            options={[
              {
                value: "move",
                label: "카테고리 이동",
              },
              {
                value: "icon",
                label: "아이콘·색상 변경",
              },
              {
                value: "delete",
                label: "휴지통으로 이동",
              },
            ]}
          />
        </label>
        {ui.action === "move" ? (
          <Fragment>
            <label>
              이동할 탭
              <ThemeSelect
                value={ui.destinationTab}
                onValueChange={(next) => {
                  ui.destinationTab = next;
                }}
                label="일괄 이동할 탭"
                options={props.portal.tabs.map((item) => ({
                  value: item.id,
                  label: item.name,
                }))}
              />
            </label>
            <label>
              이동할 카테고리
              <ThemeSelect
                value={ui.destination}
                onValueChange={(next) => {
                  ui.destination = next;
                }}
                label="일괄 이동할 카테고리"
                disabled={!ui.destinationTab}
                options={derived.destinations.map((item) => ({
                  value: item.id,
                  label: item.name,
                }))}
              />
            </label>
          </Fragment>
        ) : null}
        {ui.action === "icon" ? (
          <Fragment>
            <IconPicker
              value={ui.icon}
              color={bookmarkColor({icon_color:ui.color})}
              onValueChange={(next) => {
                ui.icon = next;
              }}
              disabled={ui.busy}
              onBusy={(event) => {
                ui.iconBusy = event;
              }}
            />
            {!ui.icon.startsWith("upload:") ? (
              <IconColorPicker
                value={ui.color}
                onValueChange={(next) => {
                  ui.color = next;
                }}
              />
            ) : null}
          </Fragment>
        ) : null}
        {!!selectedRows.length && <div className="bulk-summary" role="status">
          <strong>{ui.action==="move" ? destination ? destinationTab.name+" / "+destination.name+"로 "+changes.length+"개 이동" :
            "이동할 탭과 카테고리를 선택하세요." : ui.action==="icon" ? "아이콘과 색상 변경" : "휴지통으로 이동"}</strong>
          <small>선택 {selectedRows.length}개 · 카테고리 {new Set(selectedRows.map(row=>row.category_id)).size}개
            {selectedRows.length>changes.length && " · 이미 목적지에 있는 "+(selectedRows.length-changes.length)+"개 제외"}</small>
          {hidden.length>0 && <small className="bulk-hidden">현재 필터 밖에서 선택한 북마크가 {hidden.length}개 있습니다.</small>}
          {ui.action==="icon" && <small>동기화 링크의 아이콘도 함께 바뀔 수 있습니다.</small>}
        </div>}
        <button
          disabled={ui.busy || ui.iconBusy || !changes.length || (ui.action === "move" && !destination)}
          className="primary-button"
          onClick={event=>{
            const invalid = event.currentTarget.closest(".settings-form").querySelector(":invalid");
            if(invalid)invalid.reportValidity();
            else void apply();
          }}
        >
          {"선택한 "}
          {changes.length}
          개에 적용
        </button>
      </div>
    </details>
  );
}
