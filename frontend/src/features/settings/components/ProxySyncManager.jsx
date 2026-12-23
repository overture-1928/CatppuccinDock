import { useEffect } from "react";
import { ArrowRight, RefreshCw, Undo2 } from "lucide-react";
import { useFormState } from "../../../shared/core/forms";
import { api } from "../../../shared/lib/api.js";
import { region, tr } from "../../../shared/lib/locale.js";
import { appUrl } from "../../../shared/lib/navigation";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import { countLabel, Reload } from "./Directory";
import ProxyReview, { Countdown } from "./ProxyReview";
import { restorePicks, syncOptions } from "./proxySelection";

export default function ProxySyncManager() {
  const ui = useFormState(() => ({
    sources: [], selectedSource: "", config: null, draft: null, selected: [], retryAt: 0,
    error: "", notice: "", reviewError: "", stale: false, busy: true,
  }));
  const source = ui.sources.find(item=>item.id===ui.selectedSource);
  const dirty = ui.config && JSON.stringify(syncOptions(ui.draft)) !== JSON.stringify(syncOptions(ui.config));
  const active = !!ui.config?.checked_at && !ui.config.error;
  const locked = ui.busy || dirty;

  function update(config, refreshing=false) {
    const before=ui.selected.length;
    ui.selected = restorePicks(ui.config?.changes || [], config.changes, ui.selected, "sync");
    const lost=before-ui.selected.length;
    if(refreshing && lost>0) ui.notice=countLabel(`변경된 항목 ${lost}개를 선택에서 제외했어요.`,`Deselected ${lost} changed items.`);
    ui.config = config;
    ui.draft = syncOptions(config);
    ui.stale = false;
    ui.reviewError = "";
    const until = config.checked_at * 1000 + 15000;
    ui.retryAt = until > Date.now() ? Math.min(Date.now()+15000, until) : 0;
  }
  function resetMessages() {
    ui.error = "";
    ui.notice = "";
    if (!ui.stale) ui.reviewError = "";
  }
  async function load(id) {
    resetMessages();
    ui.busy = true;
    try {
      if (!ui.sources.length) ui.sources = await api("admin/proxy-sources");
      const next = id || ui.sources[0]?.id;
      if (!next) return;
      if (ui.selectedSource !== next) {
        ui.config = null;
        ui.selected = [];
        ui.selectedSource = next;
      }
      update(await api(`admin/proxy-sources/${next}/sync`), true);
    } catch (e) {
      ui.error = e.message;
    } finally {
      ui.busy = false;
    }
  }
  async function act(kind, action) {
    if (ui.busy || (dirty && kind !== "save") || (kind==="review" && ui.stale)) return false;
    ui.busy = true;
    resetMessages();
    try {
      const prefix = `admin/proxy-sources/${ui.selectedSource}/sync`;
      if (kind === "save") {
        update(await api(prefix, {method:"PUT", body:JSON.stringify(syncOptions(ui.draft))}));
        ui.notice = tr("변경 감지 설정을 저장했어요.");
      } else if (kind === "check") {
        update(await api(prefix+"/check", {method:"POST"}), true);
      } else {
        const result = await api(prefix+"/review", {
          method:"POST", body:JSON.stringify({revision:ui.config.revision,change_ids:ui.selected,action}),
        });
        update(result);
        ui.selected = [];
        ui.notice = action === "apply"
          ? countLabel(`${result.reviewed}개 검토 · 공개 링크 ${result.applied}개 반영`, `${result.reviewed} reviewed · ${result.applied} applied`)
          : countLabel(`${result.reviewed}개를 반영 없이 확인 처리했어요.`,`Reviewed ${result.reviewed} without applying changes.`);
      }
      return true;
    } catch (e) {
      if (kind === "review") {
        ui.reviewError = e.message;
        ui.stale = e.status === 409;
      } else ui.error = e.message;
      return false;
    } finally {
      ui.busy = false;
    }
  }
  useEffect(()=>{void load();}, []);
  return (
    <section className="settings-section proxy-settings">
      <p className="settings-description">
        {tr("등록한 리버스 프록시 API의 신규·삭제·이름 변경을 주기적으로 감지합니다. 관리자 승인 전에는 공개 링크를 추가하거나 숨기지 않습니다. URL이 바뀌면 기존 URL 삭제와 새 URL 추가로 표시합니다.")}
      </p>
      {ui.error && <div className="proxy-operations">
        <p role="alert" className="form-error">{ui.error}</p>
        {!ui.config && <Reload busy={ui.busy} onClick={()=>load(ui.selectedSource)}/>}
      </div>}
      <div className="settings-card roster-card">
        {!ui.sources.length ? <div className="proxy-operations">
          <p className="settings-description">{tr(ui.busy ? "불러오는 중…" : "API 링크 가져오기에서 서비스를 먼저 연결해 주세요.")}</p>
          {!ui.busy && <a className="secondary-button" href={appUrl("admin/?section=import")}>{tr("API 링크 가져오기")}<ArrowRight size={15}/></a>}
        </div> :
        <form className="settings-form proxy-fields proxy-sync" onSubmit={event=>{
          event.preventDefault();
          if (!ui.config || (!dirty && ui.config.revision)) return;
          void act("save");
        }}>
          <label>
            {tr("서비스")}
            <ThemeSelect value={ui.selectedSource} onValueChange={id=>load(id)}
              label={tr("변경 감지 서비스")} disabled={locked}
              options={ui.sources.map(item=>({value:item.id,label:item.name}))}/>
          </label>
          {ui.config && <>
            <label>
              {tr("호스트 프로토콜")}
              <ThemeSelect value={ui.draft.scheme} disabled={ui.busy} onValueChange={next=>{ui.draft.scheme=next;}}
                label={tr("변경 감지 프로토콜")}
                options={[
                  ...(source?.provider==="zoraxy" ? [] : [{value:"auto",label:tr("자동 · 호스트 설정 사용")}]),
                  {value:"https",label:"HTTPS"}, {value:"http",label:"HTTP"},
                ]}/>
            </label>
            <label>
              {tr("외부 포트 (선택)")}
              <input value={ui.draft.public_port ?? ""} type="number" min="1" max="65535" disabled={ui.busy}
                placeholder={tr("기본 포트 사용")} onChange={e=>{
                  ui.draft.public_port = e.currentTarget.value === "" ? "" : e.currentTarget.valueAsNumber;
                }}/>
            </label>
            <label>
              {tr("확인 간격 (초)")}
              <input value={ui.draft.interval} type="number" min="300" max="86400" required disabled={ui.busy}
                onChange={e=>{ui.draft.interval=e.currentTarget.value;}}/>
            </label>
            <div className="proxy-operations">
              <label className="checkbox-label">
                <input checked={!!ui.draft.enabled} disabled={ui.busy} type="checkbox"
                  onChange={e=>{ui.draft.enabled=e.currentTarget.checked;}}/>
                {tr("주기적 변경 감지 사용")}
              </label>
              {dirty && <button type="button" disabled={ui.busy} className="secondary-button"
                onClick={()=>{ui.draft=syncOptions(ui.config);ui.error="";}}>
                <Undo2 size={14}/>{tr("되돌리기")}
              </button>}
              {(!ui.config.revision || dirty) ?
                <button disabled={ui.busy} className="primary-button">{tr("변경 감지 설정 저장")}</button>
                : <button type="button" className="primary-button" disabled={ui.busy || !!ui.retryAt} onClick={()=>act("check")}>
                  <RefreshCw size={15}/>{tr("지금 변경 확인")}
                  {!!ui.retryAt && <Countdown until={ui.retryAt} onExpire={()=>{ui.retryAt=0;}}/>}
                </button>}
            </div>
          </>}
        </form>}
        {ui.config?.error && <p role="alert" className="form-error">{ui.config.error}</p>}
        {ui.notice && !dirty && <p role="status" className="form-notice">{ui.notice}</p>}
      </div>
      {active && <ProxyReview rows={ui.config.changes} destination="sync" selected={ui.selected}
        change={next=>{ui.selected=next;if(!ui.stale)ui.reviewError="";}}
        busy={locked} error={ui.reviewError} refresh={()=>load(ui.selectedSource)}
        blocked={dirty ? tr("설정을 저장하거나 되돌린 후 검토해 주세요.") : ui.stale ? ui.reviewError : ""}
        submit={action=>act("review",action)} target={source.name+" · "+tr("공개 링크")}
        meta={<div className="proxy-meta">{tr("최근 확인")} · {new Date(ui.config.checked_at*1000).toLocaleString(region())}</div>}/>}
    </section>
  );
}
