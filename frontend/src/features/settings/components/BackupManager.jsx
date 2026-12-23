import { FileChoice } from "../../../shared/ui/FileChoice";
import { textMatcher } from "../../../shared/lib/textMatcher.js";
import { PageSelector } from "../../../shared/core/PageSelector";
import "./restore.css";
import {ask} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import {ImportReview} from "../../workspace/transfer/ImportReview"
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { ImportSelection, PasteEditor, linkPreview } from "../../bookmarks/LinkImport";
import { useFormState } from "../../../shared/core/forms";
import { linksFromText, bookmarkFile } from "../../bookmarks/collections.js";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import { api } from "../../../shared/lib/api.js";
import { appUrl } from "../../../shared/lib/navigation.js";
export default function BackupManager(props) {
  const ui = useFormState(() => ({
    encrypted: true,
    exportPassword: "",
    confirmation: "",
    includeImages: true,
    includeToday: true,
    includeApps: false,applyApps:false,includeFiles:false,sections:[],only:false,
    pasted: "",
    includeSettings: false,
    importPassword: "",
    document: null,
    preview: null,
    kind: "backup",
    mode: "merge",
    applySettings: false,
    imported: false,
    fileName: "",
    busy: false,
    error: "",
    notice: "",
    undoId: "",
  }));
  const plan = useRef(null), status = useRef(null);
  useLayoutEffect(()=>{
    if (ui.preview && ui.kind !== "backup") plan.current?.scrollIntoView({block:"nearest"});
  },[ui.preview,ui.kind]);
  useLayoutEffect(()=>{
    if (ui.error || ui.notice) status.current?.scrollIntoView({block:"nearest"});
  },[ui.error,ui.notice]);
  function download(data, name) {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      }),
    );
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function exportBackup() {
    ui.busy = true;
    ui.error = "";
    try {
      if (ui.encrypted && ui.exportPassword !== ui.confirmation) throw new Error("비밀번호 확인이 일치하지 않습니다.");
      const data = await api("backups/export", {
        method: "POST",
        body: JSON.stringify({
          encrypted: ui.encrypted,
          password: ui.encrypted ? ui.exportPassword : "",
          include_images: ui.includeImages,
          include_today: ui.includeToday,
          include_apps: ui.includeApps, include_files:ui.includeApps&&ui.encrypted&&ui.includeFiles,
          include_settings: ui.includeSettings,
        }),
      });
      download(data, `catppuccindock-${ui.encrypted ? "encrypted-" : ""}${new Date().toISOString().slice(0, 10)}.json`);
      ui.exportPassword = "";
      ui.confirmation = "";
      ui.undoId = "";
      ui.notice = "백업 파일을 다운로드했어요.";
    } catch (e) {
      ui.error = e.message;
    } finally {
      ui.busy = false;
    }
  }
  async function fileChanged(files) {
    if (!files.length || ui.busy) return;
    changedKind();
    if (files.length !== 1) {
      ui.error = tr("파일을 하나씩 열어 주세요.");
      return;
    }
    const file = files[0];
    if (file.size > (ui.kind !== "backup" ? 5 : 384) * 1024 * 1024) {
      ui.error = "파일 크기가 허용 범위를 초과합니다.";
      return;
    }
    try {
      ui.busy = true;
      const text = (await file.text()).replace(/^\uFEFF/, "");
      const candidate = ui.kind === "backup" ? JSON.parse(text) : text;
      if (ui.kind === "backup" ? !candidate || typeof candidate !== "object" || Array.isArray(candidate) : !text.trim()) throw Error();
      ui.fileName = file.name;
      ui.document = candidate;
    } catch {
      ui.error = "올바른 JSON 또는 브라우저 북마크 HTML 파일을 선택해 주세요.";
    } finally {
      ui.busy = false;
    }
  }
  async function refreshLinks() {
    const html = ui.kind==="text" ? bookmarkFile(linksFromText(ui.pasted)) : ui.document;
    ui.preview=await linkPreview(html);
    return ui.preview;
  }
  async function inspect() {
    if (ui.busy || (!ui.document && ui.kind!=="text")) return;
    ui.preview = null;
    ui.busy = true;
    ui.error = "";
    ui.notice = "";
    try {
      if (ui.kind==="backup") {
        ui.preview=await api("backups/import-preview", {
          method:"POST", body:JSON.stringify({document:ui.document,password:ui.importPassword}),
        });
      } else await refreshLinks();
      ui.importPassword = "";
      ui.mode = "merge";
      ui.applyApps=false;ui.sections=[];ui.only=false;
      ui.applySettings = false;
    } catch (e) {
      ui.error = e.message;
    } finally {
      ui.busy = false;
    }
  }
  function imported(data) {
    ui.undoId = data.undo_id || "";
    ui.imported=true;
    ui.fileName = "";
    if (ui.kind==="text") ui.pasted="";
    ui.notice = data.added+tr("개 북마크를 가져왔어요.");
    ui.preview=null;
    ui.document=null;
  }
  async function restore() {
    if (ui.busy || !ui.preview) return;
    if(ui.only&&!ui.sections.length){ui.error="복원할 항목을 선택하세요.";return;}
    if(ui.sections.length&&!await ask("선택한 자료를 복원할까요? 가져온 자동화는 수동 상태가 됩니다. 덮어쓰기에서는 같은 ID의 자료를 교체하고 내 앱의 공유 권한을 초기화합니다."))return;
    if (!ui.only&&ui.applyApps && !await ask("백업에 있는 앱 기록과 위젯 배치를 복원할까요? 덮어쓰기에서 앱과 배치는 휴지통 복구 대상이 아닙니다.")) return;
    if (
      !ui.only && ui.mode === "replace" &&
      !await ask("현재 탭·북마크·위젯과 백업에 포함된 할 일 목록을 바꿀까요? 현재 구성은 휴지통에 보관됩니다.")
    )
      return;
    ui.busy = true;
    ui.error = "";
    try {
      const data = await api("backups/import", {
        method: "POST",
        body: JSON.stringify({
          preview_id: ui.preview.preview_id,
          mode: ui.mode,
          apply_settings: ui.applySettings,
          apply_apps: ui.applyApps, sections:ui.sections, sections_only:ui.only,
        }),
      });
      ui.undoId = data.undo_id || "";
      ui.imported=false;
      ui.fileName = "";
      ui.notice = ui.only?"선택한 자료를 복원했습니다.":`${data.added}개 북마크를 가져왔어요. 중복 ${data.duplicates}개·권한 없는 공유 링크 ${data.restricted}개는 제외했습니다.`;
      ui.preview = null;
      ui.document = null;
    } catch (e) {
      ui.error = e.message;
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
      ui.notice = ui.imported ? tr("북마크 가져오기를 취소했습니다.") : "복원 전 구성으로 되돌렸어요.";
    } catch (e) {
      ui.error = e.message;
    } finally {
      ui.busy = false;
    }
  }
  function changedKind() {
    ui.document = null;
    ui.preview = null;
    ui.importPassword = "";
    ui.fileName = "";
    ui.error = "";
  }
  return (
    <section className="settings-section">
      {ui.error ? (
        <p ref={status} role="alert" className="form-error">
          {ui.error}
        </p>
      ) : null}
      {ui.notice ? (
        <p ref={ui.error?null:status} role="status" className="form-notice">
          {ui.notice}{" "}
          {ui.undoId ? (
            <button disabled={ui.busy} className="secondary-button" onClick={undo}>
              {ui.imported ? tr("가져오기 취소") : tr("복원 되돌리기")}
            </button>
          ) : null}
        </p>
      ) : null}
      <div className="settings-card" data-settings-anchor="export">
        <h2>{tr("JSON 백업 내보내기")}</h2>
        <p className="settings-description">
          {tr("내 북마크, 위젯과 메모, 개인 설정을 저장합니다. 할 일과 나중에 보기, GIF, 관리자 공통 설정은 선택할 수 있습니다. 일정, 앱 기록, 대시보드와 자동화 흐름을 함께 저장하려면 통합 백업을 선택하세요. 계정·비밀번호·2FA·SSO 및 API 인증정보는 포함하지 않습니다.")}
        </p>
        <form
          className="settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            exportBackup(event);
          }}
        >
          <label className="checkbox-label">
            <input
              checked={!!ui.encrypted}
              type="checkbox"
              onChange={(event) => {
                ui.encrypted = event.currentTarget.checked;
              }}
            />
            {tr("비밀번호로 백업 암호화")}
          </label>
          {!ui.encrypted && <p className="settings-description">{tr("암호화를 끄면 파일을 가진 사람이 메모 등 개인 정보를 읽을 수 있습니다.")}</p>}
          {ui.encrypted ? (
            <Fragment>
              <label>
                {tr("백업 비밀번호")}
                <input
                  value={ui.exportPassword ?? ""}
                  type="password"
                  required
                  minLength={12}
                  maxLength={256}
                  autoComplete="new-password"
                  onChange={(event) => {
                    ui.exportPassword = event.currentTarget.value;
                  }}
                />
                <small>{tr("12자 이상 입력하세요. 이 비밀번호가 있어야 가져올 수 있습니다.")}</small>
              </label>
              <label>
                {tr("백업 비밀번호 확인")}
                <input
                  value={ui.confirmation ?? ""}
                  type="password"
                  required
                  minLength={12}
                  maxLength={256}
                  autoComplete="new-password"
                  onChange={(event) => {
                    ui.confirmation = event.currentTarget.value;
                  }}
                />
              </label>
            </Fragment>
          ) : null}
          <label className="checkbox-label">
            <input
              checked={!!ui.includeImages}
              type="checkbox"
              onChange={(event) => {
                ui.includeImages = event.currentTarget.checked;
              }}
            />
            {tr("업로드한 GIF·아이콘 포함")}
          </label>
          <label className="checkbox-label">
            <input checked={ui.includeToday} type="checkbox" onChange={event=>{ui.includeToday=event.target.checked;}}/>
            {tr("오늘의 할 일·나중에 보기 포함")}
          </label>
          <label className="checkbox-label"><input type="checkbox" checked={ui.includeApps} onChange={e=>{ui.includeApps=e.target.checked;}}/>{tr("통합 백업 · 앱 기록, 일정, 기기별 위젯 배치 포함")}</label>
          {ui.includeApps&&<><small>{tr("내 앱과 대시보드, 자동화 흐름도 포함합니다. 앱 공유 권한은 제외합니다.")}</small>
          <label className="checkbox-label"><input type="checkbox" disabled={!ui.encrypted} checked={ui.encrypted&&ui.includeFiles} onChange={e=>{ui.includeFiles=e.target.checked;}}/>{tr("계정 파일 포함 · 암호화 필수")}</label></>}
          {ui.includeApps && <small>{tr("연결 비밀값과 브라우저 전용 데이터는 제외됩니다. 개인 기록 보호를 위해 암호화를 권장합니다.")}</small>}
          {ui.includeToday && !ui.encrypted && <p className="settings-description">{tr("할 일과 메모 내용이 파일에 평문으로 저장됩니다.")}</p>}
          {props.isAdmin ? (
            <label className="checkbox-label">
              <input
                checked={!!ui.includeSettings}
                type="checkbox"
                onChange={(event) => {
                  ui.includeSettings = event.currentTarget.checked;
                }}
              />
              {tr("공통 포털 설정 포함")}
            </label>
          ) : null}
          <button disabled={ui.busy} className="primary-button">
            {ui.busy ? tr("처리 중…") : tr("JSON 내보내기")}
          </button>
          <a href={appUrl("api/browser-bookmarks/export")} download="bookmarks.html" className="secondary-button">
            {tr("브라우저용 HTML 내보내기")}
          </a>
        </form>
      </div>
      <div className="settings-card" data-settings-anchor="import">
        <h2>{tr("백업 복원 · 브라우저 북마크 가져오기")}</h2>
        <form
          className="settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            inspect(event);
          }}
        >
          <label>
            {tr("파일 종류")}
            <ThemeSelect
              value={ui.kind}
              onValueChange={(next) => {
                ui.kind = next;
              }}
              label={tr("가져올 파일 종류")}
              disabled={ui.busy}
              onChange={changedKind}
              options={[
                {
                  value: "backup",
                  label: "CatppuccinDock JSON 백업",
                },
                {
                  value: "browser",
                  label: "Chrome·Firefox 북마크 HTML",
                },
                {value:"text",label:"링크 목록 붙여넣기"},
              ]}
            />
          </label>
          {ui.kind==="text" ? <PasteEditor value={ui.pasted} busy={ui.busy} change={value=>{
            ui.pasted=value;ui.preview=null;ui.error="";
          }}/> : <div className="backup-file">
            <FileChoice key={ui.kind} label={ui.kind === "backup" ? "백업 JSON 파일" : "브라우저 북마크 HTML 파일"}
              name={ui.fileName} busy={ui.busy} choose={fileChanged} clear={changedKind}
              accept={ui.kind === "backup" ? ".json,application/json" : ".html,.htm,text/html"}/>
            <small>{ui.kind === "backup" ? "JSON · 384 MiB" : "HTML · 5 MiB"}</small>
          </div>}
          {ui.kind === "backup" && ui.document?.format === "CatppuccinDock.encrypted" ? (
            <label>
              {tr("가져오기 비밀번호")}
              <input
                value={ui.importPassword ?? ""}
                type="password"
                required
                maxLength={256}
                autoComplete="off"
                onChange={(event) => {
                  ui.importPassword = event.currentTarget.value;
                }}
              />
            </label>
          ) : null}
          <button disabled={ui.busy || (ui.kind==="text" ? !ui.pasted.trim() : !ui.document)} className="secondary-button">
            {tr("내용 미리 보기")}
          </button>
        </form>
      </div>
      {ui.preview ? (
        <div className="settings-card" ref={plan}>
          <h2>{tr("가져올 내용 확인")}</h2>
          {ui.kind==="browser"&&<ImportReview key={ui.preview.preview_id} preview={ui.preview} done={result=>{ui.notice="비교한 변경 "+result.applied+"개를 반영했습니다. 브라우저용 HTML을 다시 내려받을 수 있습니다.";ui.preview=null;ui.document=null;ui.fileName="";ui.undoId=""}}/>}
          {ui.kind!=="backup" ? <ImportSelection preview={ui.preview} refresh={refreshLinks}
            busy={ui.busy} wait={v=>{ui.busy=v;}} apply={imported}/> : <>
          {ui.preview.changes && <div className="report-summary">
            <span>{tr("새 주소")} <b>{ui.preview.changes.new}</b></span>
            <span>{tr("공통 주소")} <b>{ui.preview.changes.kept}</b></span>
            <span>{ui.mode==="replace" ? tr("제외될 기존 주소") : tr("현재 목록에만 있는 주소")} <b>{ui.preview.changes.missing}</b></span>
          </div>}
          {ui.preview.sections&&<fieldset><legend>{tr("통합 백업")}</legend>
            {ui.preview.sections.personal!=null&&<small>{tr("반복 규칙과 연결된 자료를 옮기려면 할 일과 북마크를 함께 복원하세요. 패스키는 포함되지 않습니다.")}</small>}
            {Object.entries({apps:"내 앱과 설정 · 대시보드 "+ui.preview.sections.boards+"개",flows:"시각적 자동화 · 수동 상태로 복원",files:"계정 파일",...(ui.preview.sections.personal!=null?{personal:"개인 독 · 스마트 목록, 반복 규칙, 회의 자료, 재생목록"}:{})}).map(([id,label])=><label key={id} className="checkbox-label"><input type="checkbox" checked={ui.sections.includes(id)} onChange={e=>{ui.sections=e.target.checked?[...ui.sections,id]:ui.sections.filter(v=>v!==id)}}/>{label} · {ui.preview.sections[id]}{tr("개")}</label>)}
            <label className="checkbox-label"><input type="checkbox" checked={ui.only} onChange={e=>{ui.only=e.target.checked}}/>{tr("위에서 선택한 자료만 복원 · 북마크와 위젯 유지")}</label></fieldset>}
          {!ui.only&&ui.preview.apps && <label className="checkbox-label"><input type="checkbox" checked={ui.applyApps} onChange={e=>{ui.applyApps=e.target.checked;}}/>{tr("앱")} {Object.keys(ui.preview.apps).length}{tr("개와 위젯 배치 복원 · 병합 시 같은 ID와 기존 배치 우선")}</label>}
          {ui.kind==="backup" && <p className="settings-description">{tr("위젯")} {ui.preview.widgets || 0}{tr("개 ·")} {ui.preview.tasks==null ?
            tr("할 일 목록 유지") : "할 일 "+ui.preview.tasks+"개 · 나중에 보기 "+ui.preview.saved+"개"}
            {ui.mode==="replace" && " · 덮어쓰면 기존 북마크와 나중에 보기 목록이 교체됩니다."}</p>}
          <p className="settings-description">
            {"탭 "}
            {ui.preview.tabs}
            {"개 · 카테고리 "}
            {ui.preview.categories}
            {"개 · 북마크 "}
            {ui.preview.bookmarks}
            {"개 · GIF "}
            {ui.preview.images}
            {"개 · 업로드 아이콘 "}
            {ui.preview.icons || 0}
            {"개 · 중복 "}
            {ui.preview.duplicates}
            {"개 · 제외 대상 "}
            {ui.preview.restricted + ui.preview.skipped}
            {tr("개. 미리 보기는 10분 동안 유효합니다.")}
          </p>
          <div className="settings-form">
            {ui.kind === "backup" ? (
              <label>
                {tr("복원 방식")}
                <ThemeSelect
                  value={ui.mode}
                  onValueChange={(next) => {
                    ui.mode = next;
                  }}
                  label={tr("복원 방식")}
                  disabled={ui.busy}
                  options={[
                    {
                      value: "merge",
                      label: "현재 구성에 병합 · 중복 URL 제외",
                    },
                    {
                      value: "replace",
                      label: "백업 구성으로 덮어쓰기 · 현재 구성은 휴지통 보관",
                    },
                  ]}
                />
              </label>
            ) : null}
            {props.isAdmin && ui.preview.has_settings ? (
              <label className="checkbox-label">
                <input
                  checked={!!ui.applySettings}
                  type="checkbox"
                  onChange={(event) => {
                    ui.applySettings = event.currentTarget.checked;
                  }}
                />
                {tr("백업의 공통 포털 설정 적용")}
              </label>
            ) : null}
          </div>
          <BackupEntries key={ui.preview.preview_id} entries={ui.preview.entries || []} mode={ui.mode} />
          <button
            disabled={ui.busy}
            className="primary-button"
            onClick={()=>restore()}
          >
            {tr("이 백업으로 복원")}
          </button>
          </>}
        </div>
      ) : null}
    </section>
  );
}

function BackupEntries({entries, mode}) {
  const [query, search] = useState("");
  const [kind, filter] = useState("");
  const [index, page] = useState(0);
  const list = useRef(null);
  const matches = textMatcher(query);
  const groups = [
    ["", "전체"], ["new", "신규"], ["duplicate", "중복"], ["restricted", "공유 권한 없음"],
  ];
  const status = r => r.restricted ? "restricted" : r.existing || r.duplicate_in_file ? "duplicate" : "new";
  const results = entries.filter(r => matches([r.name, r.path, r.url].join(" ")));
  const items = kind ? results.filter(r => status(r) === kind) : results;
  const size = 20;
  const slice = i => items.slice(i * size, (i + 1) * size);
  function jump(i) {
    page(i);
    list.current.scrollTop = 0;
  }
  if (!entries.length) return null;
  return <div className="backup-entries">
    <label>{tr("가져올 북마크 검색")}
      <input type="search" value={query} maxLength={200} placeholder={tr("제목, 주소, 경로 또는 초성")}
        onChange={e => { search(e.target.value); jump(0); }}/>
    </label>
    <div className="restore-tabs" role="group" aria-label={tr("미리 보기 필터")}>
      {groups.map(([key, label]) =>
        <button type="button" key={key} aria-pressed={kind === key} onClick={() => { filter(key); jump(0); }}>
          {tr(label)} <b>{key ? results.filter(r => status(r) === key).length : results.length}</b>
        </button>)}
    </div>
    <div className="import-entry-list" ref={list}>
      {slice(index).map(item =>
        <div key={item.id} className="import-entry">
          <span><strong>{item.name}</strong><small>{item.path}</small><small>{item.url}</small></span>
          <small data-kind={status(item)}>{tr(item.restricted ? "공유 권한 없음" :
            status(item) === "new" ? "신규" : mode === "replace" ? "백업에 포함" : "중복")}</small>
        </div>)}
      {!items.length && <p className="settings-empty">{tr("검색 결과가 없습니다.")}{" "}
        <button type="button" className="secondary-button" onClick={() => { search(""); filter(""); jump(0); }}>
          {tr("필터 초기화")}
        </button>
      </p>}
    </div>
    <PageSelector name={tr("백업 미리 보기")} page={index} total={Math.ceil(items.length / size)} jump={jump}
      preview={i => ({ start:i * size, count:items.length, labels:slice(i).map(r => r.name) })}/>
    <small role="status">{tr("표시")} {items.length} / {entries.length} · {tr("검색과 필터는 복원 범위에 영향을 주지 않습니다.")}</small>
  </div>;
}
