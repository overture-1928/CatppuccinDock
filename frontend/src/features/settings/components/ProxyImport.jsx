import {ask} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useRef, Fragment } from "react";
import { useFormState, Dialog } from "../../../shared/core/forms";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import { Plus, Pencil, Trash2, RefreshCw, X, Braces, Network } from "lucide-react";
import ProxyReview, { Countdown } from "./ProxyReview";
import { countLabel } from "./Directory";
import { restorePicks } from "./proxySelection";
import { api } from "../../../shared/lib/api.js";
const customDefaults = () => ({
  endpoint: "api/links",
  items_path: "",
  url_field: "url",
  name_field: "name",
  url_format: "url",
  auth_type: "bearer",
  auth_header: "X-API-Key",
});
export default function ProxyImport() {
  const dialog = useRef(null);
  const ui = useFormState(() => ({
    sources: [],
    providers: [],
    destination: "private",
    categories: [],
    selectedSource: "",
    categoryId: "",
    scheme: "auto",
    publicPort: "",
    preview: null,
    picks: { private: [], library: [] },
    expired: false,
    until: 0,
    reviewError: "",
    editorError: "",
    error: "",
    notice: "",
    busy: false,
    target: null,
    customAPI: customDefaults(),
    draft: {
      name: "",
      provider: "npm",
      base_url: "",
      token: "",
      verify_tls: true,
    },
  }));
  const derived = {
    get needsToken() {
      return ui.draft.provider !== "custom" || ui.customAPI.auth_type !== "none";
    },
    get tokenRequired() {
      return (
        derived.needsToken &&
        (!ui.target?.has_token ||
          ui.target.provider !== ui.draft.provider ||
          ui.target.base_url !== ui.draft.base_url ||
          (ui.target.custom_api?.auth_type || "bearer") !== ui.customAPI.auth_type ||
          (ui.target.custom_api?.auth_header || "X-API-Key") !== ui.customAPI.auth_header)
      );
    },
    get source() {
      return ui.sources.find((item) => item.id === ui.selectedSource);
    },
  };
  const providerNames = {
    npm: "Nginx Proxy Manager",
    npg: "Nginx Proxy Guard",
    zoraxy: "Zoraxy",
    custom: tr("직접 등록한 API"),
  };
  function clearPreview() {
    ui.preview = null;
    ui.reviewError = "";
    ui.expired = false;
    ui.picks = { private: [], library: [] };
  }
  async function loadSources() {
    ui.sources = await api("admin/proxy-sources");
  }
  function changedSource() {
    clearPreview();
    ui.notice = "";
    ui.error = "";
    ui.publicPort = "";
    ui.destination = "private";
    ui.scheme = derived.source?.provider === "zoraxy" ? "https" : "auto";
  }
  function edit(item = null, provider = "npm") {
    ui.target = item;
    ui.editorError = "";
    ui.notice = "";
    ui.error = "";
    Object.assign(ui.draft, {
      name: item?.name || "",
      provider: item?.provider || provider,
      base_url: item?.base_url || "",
      token: "",
      verify_tls: item?.verify_tls ?? true,
    });
    Object.assign(ui.customAPI, customDefaults(), item?.custom_api || {});
    dialog.current.showModal();
    const body = dialog.current.querySelector(".roster-body");
    body.scrollTop = 0;
    body.querySelector("input")?.focus({preventScroll:true});
  }
  async function saveSource() {
    if (ui.busy) return;
    ui.editorError = "";
    ui.busy = true;
    ui.error = "";
    try {
      const saved = await api(`admin/proxy-sources${ui.target ? `/${ui.target.id}` : ""}`, {
        method: ui.target ? "PUT" : "POST",
        body: JSON.stringify({
          ...ui.draft,
          token: derived.needsToken ? ui.draft.token || null : null,
          custom_api:
            ui.draft.provider === "custom"
              ? {
                  ...ui.customAPI,
                }
              : null,
        }),
      });
      ui.draft.token = "";
      dialog.current.close();
      await loadSources();
      ui.selectedSource = saved.id;
      changedSource();
      ui.notice = tr("서비스 연결 정보를 저장했어요. 링크 미리 보기로 연결을 확인하세요.");
    } catch (cause) {
      if (dialog.current.open) ui.editorError = cause.message;
      else ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  async function remove(item) {
    if (!await ask(`${item.name} 연결을 삭제할까요? 가져온 북마크는 유지됩니다.`)) return;
    ui.busy = true;
    ui.error = "";
    try {
      await api(`admin/proxy-sources/${item.id}`, {
        method: "DELETE",
      });
      await loadSources();
      ui.selectedSource = ui.sources[0]?.id || "";
      changedSource();
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  async function fetchPreview() {
    if (ui.busy) return;
    ui.busy = true;
    ui.error = "";
    ui.notice = "";
    ui.reviewError = "";
    try {
      const preview = await api(`admin/proxy-sources/${ui.selectedSource}/preview`, {
        method: "POST",
        body: JSON.stringify({
          scheme: ui.scheme,
          public_port: ui.publicPort ? Number(ui.publicPort) : null,
        }),
      });
      const before = ui.preview?.entries || [];
      const selected = ui.picks[ui.destination].length;
      for (const destination of ["private", "library"]) {
        ui.picks[destination] = restorePicks(before, preview.entries, ui.picks[destination], destination);
      }
      const lost = selected - ui.picks[ui.destination].length;
      if (lost>0) ui.notice=countLabel(`변경되었거나 추가할 수 없는 링크 ${lost}개를 선택에서 제외했어요.`,
        `Deselected ${lost} changed or unavailable links.`);
      ui.until = Date.now() + 600000;
      ui.expired = false;
      ui.preview = preview;
      if (!before.length) requestAnimationFrame(() => {
        document.querySelector(".proxy-review")?.scrollIntoView({block:"nearest"});
      });
    } catch (cause) {
      if (ui.preview) ui.reviewError = cause.message;
      else ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  async function importLinks() {
    if (ui.busy || ui.expired || !ui.preview) return false;
    ui.busy = true;
    ui.reviewError = "";
    try {
      const result = await api(`admin/proxy-sources/${ui.selectedSource}/import`, {
        method: "POST",
        body: JSON.stringify({
          preview_id: ui.preview.preview_id,
          destination: ui.destination,
          category_id: ui.destination === "private" ? ui.categoryId : null,
          entry_ids: ui.picks[ui.destination],
        }),
      });
      const { added, duplicates } = result;
      ui.notice = (ui.destination === "library"
        ? countLabel(`${added}개 링크를 공개했어요.`, `Published ${added} links.`)
        : countLabel(`${added}개 링크를 내 북마크에 추가했어요.`, `Added ${added} bookmarks.`)) +
        (duplicates ? countLabel(` 중복 ${duplicates}개는 건너뛰었어요.`, ` Skipped ${duplicates} duplicates.`) : "");
      clearPreview();
      requestAnimationFrame(()=>document.querySelector(".proxy-settings .form-notice")?.scrollIntoView({block:"nearest"}));
      return true;
    } catch (cause) {
      if (cause.status === 409) ui.expired = true;
      ui.reviewError = cause.message;
      return false;
    } finally {
      ui.busy = false;
    }
  }
  useEffect(() => {
    void (async () => {
      try {
        await loadSources();
        ui.providers = await api("admin/proxy-sources/providers");
        const portal = await api("portal");
        ui.categories = portal.tabs.flatMap((tab) =>
          tab.categories.map((group) => ({
            id: group.id,
            name: `${tab.name} / ${group.name}`,
          })),
        );
        ui.categoryId = ui.categories[0]?.id || "";
        ui.selectedSource = ui.sources[0]?.id || "";
        changedSource();
      } catch (cause) {
        ui.error = cause.message;
      }
    })();
  }, []);
  return (
    <section className="settings-section proxy-settings">
      <div className="proxy-sources">
        {ui.providers.map(item=>
          <button type="button" key={item.id} disabled={ui.busy} onClick={()=>edit(null, item.id)}>
            <Network size={16}/><strong>{item.name}</strong><Plus size={14}/>
          </button>
        )}
        <button type="button" disabled={ui.busy} onClick={()=>edit(null, "custom")}>
          <Braces size={16}/><strong>{tr("서비스 등록")}</strong><Plus size={14}/>
        </button>
      </div>
      {ui.error && !dialog.current?.open ? (
        <p role="alert" className="form-error">
          {ui.error}
        </p>
      ) : null}
      {ui.notice ? (
        <p role="status" className="form-notice">
          {ui.notice}
        </p>
      ) : null}
      {!ui.sources.length ? (
        <div className="settings-card settings-empty">
          {tr("기본 지원 앱을 선택하거나 서비스 등록으로 다른 앱의 링크 목록 API를 연결하세요.")}
        </div>
      ) : (
        <div className="settings-card roster-card">
          <form className="settings-form proxy-fields"
            onSubmit={(event) => {
              event.preventDefault();
              fetchPreview(event);
            }}
          >
            <label>
              {tr("서비스")}
              <ThemeSelect
                value={ui.selectedSource}
                onValueChange={(next) => {
                  ui.selectedSource = next;
                }}
                label={tr("연결 서비스")}
                disabled={ui.busy}
                onChange={changedSource}
                options={ui.sources.map((item) => ({
                  value: item.id,
                  label: `${item.name} · ${providerNames[item.provider]}`,
                }))}
              />
            </label>
            {derived.source?.provider !== "custom" || derived.source?.custom_api?.url_format === "domain" ? (
              <label>
                {tr("가져올 링크 프로토콜")}
                <ThemeSelect
                  value={ui.scheme}
                  onValueChange={(next) => {
                    ui.scheme = next;
                  }}
                  label={tr("가져올 링크 프로토콜")}
                  disabled={ui.busy}
                  options={[
                    ...(derived.source?.provider !== "zoraxy"
                      ? [
                          {
                            value: "auto",
                            label:
                              derived.source?.provider === "custom" ? tr("기본 HTTPS") : tr("자동 · 호스트의 인증서 설정 사용"),
                          },
                        ]
                      : []),
                    {
                      value: "https",
                      label: "HTTPS",
                    },
                    {
                      value: "http",
                      label: "HTTP",
                    },
                  ]}
                  onChange={clearPreview}
                />
                {derived.source?.provider === "zoraxy" ? (
                  <small>{tr("Zoraxy의 전역 TLS 설정에 맞게 선택하세요. TLS 우회 호스트는 HTTP로 가져옵니다.")}</small>
                ) : null}
              </label>
            ) : null}
            {derived.source?.provider !== "custom" || derived.source?.custom_api?.url_format === "domain" ? (
              <label>
                {tr("외부 접속 포트 (선택)")}
                <input
                  value={ui.publicPort ?? ""}
                  type="number"
                  min="1"
                  max="65535"
                  placeholder={tr("기본 포트 사용")}
                  disabled={ui.busy}
                  onChange={(event) => {
                    ui.publicPort = event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                  }}
                  onInput={clearPreview}
                />
              </label>
            ) : null}
            <div className="proxy-operations">
              {derived.source && <div className="proxy-address">
                <span>{derived.source.base_url}</span>
                <button type="button" aria-label={tr("서비스 수정")} disabled={ui.busy} className="icon-button"
                  onClick={()=>edit(derived.source)}><Pencil size={15}/></button>
                <button type="button" aria-label={tr("서비스 삭제")} disabled={ui.busy} className="icon-button danger"
                  onClick={()=>remove(derived.source)}><Trash2 size={15}/></button>
              </div>}
              <button disabled={ui.busy} className="primary-button">
                <RefreshCw size={15}/>{tr("링크 미리 보기")}
              </button>
            </div>
          </form>
        </div>
      )}
      {ui.preview && <ProxyReview rows={ui.preview.entries} destination={ui.destination}
        selected={ui.picks[ui.destination]} change={next=>{ui.picks[ui.destination]=next;ui.reviewError="";}}
        busy={ui.busy} error={ui.reviewError} refresh={fetchPreview} submit={importLinks}
        blocked={ui.expired ? tr("미리 보기가 만료되었거나 설정이 바뀌었습니다. 새로고침해 주세요.") : ""}
        target={ui.destination==="library" ? tr("공개 링크") : ui.categories.find(c=>c.id===ui.categoryId)?.name}
        meta={<div className="proxy-meta">
          {ui.preview.skipped>0 && <span>{countLabel(`${ui.preview.skipped}개 제외`,`${ui.preview.skipped} skipped`)}</span>}
          {!ui.expired && <><span>{tr("남은 시간")}</span><Countdown until={ui.until} onExpire={()=>{ui.expired=true;}}/></>}
        </div>}>
        <div className="settings-form proxy-fields proxy-destination">
          <label>
            {tr("가져온 링크 사용 방식")}
            <ThemeSelect value={ui.destination} label={tr("가져온 링크 사용 방식")} disabled={ui.busy}
              onValueChange={next=>{ui.destination=next;ui.reviewError="";}}
              options={[{value:"private",label:tr("내 북마크에 저장")},{value:"library",label:tr("공개 링크에 등록")}]}/>
          </label>
          {ui.destination==="private" ? <label>
            {tr("저장할 카테고리")}
            <ThemeSelect value={ui.categoryId} onValueChange={next=>{ui.categoryId=next;}}
              label={tr("저장할 카테고리")} required disabled={ui.busy || !ui.categories.length}
              placeholder={tr("카테고리를 먼저 추가하세요.")} options={ui.categories.map(item=>({value:item.id,label:item.name}))}/>
          </label> : <p className="settings-description">{tr("선택한 링크만 공개 목록에 등록됩니다. 사용자는 공개 링크 설정에서 원하는 항목을 메인에 추가합니다.")}</p>}
        </div>
      </ProxyReview>}
      <Dialog
        ref={dialog}
        blocked={!!ui.busy}
        className="editor-dialog roster-dialog proxy-editor"
        aria-labelledby="source-title"
        onClose={() => {
          ui.draft.token = "";
          ui.editorError = "";
        }}
      >
        <form
          className="settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            saveSource(event);
          }}
        >
          <div className="card-heading">
            <h2 id="source-title">
              {ui.target
                ? tr("서비스 수정")
                : ui.draft.provider === "custom"
                  ? tr("다른 앱 서비스 등록")
                  : `${providerNames[ui.draft.provider]} 연결 등록`}
            </h2>
            <button
              type="button"
              aria-label={tr("닫기")}
              disabled={ui.busy}
              className="icon-button"
              onClick={() => {
                dialog.current.close();
                ui.draft.token = "";
              }}
            >
              <X size={16}/>
            </button>
          </div>
          <div className="roster-body">
            <label>
              {ui.draft.provider === "custom" ? tr("앱 / 서비스 이름") : tr("연결 이름")}
              <input
                value={ui.draft.name ?? ""}
                required
                maxLength={80}
                placeholder={tr("우리 집 프록시")}
                onChange={(event) => {
                  ui.draft.name = event.currentTarget.value;
                }}
              />
            </label>
            <p className="settings-description">
              {ui.draft.provider === "custom"
                ? tr("GET으로 JSON 목록을 제공하는 API를 연결합니다. API 문서의 경로와 필드명을 지정해 주세요. 별도 로그인 흐름이나 GraphQL·다중 페이지 조회가 필요한 API는 전용 연동 개발이 필요합니다.")
                : providerNames[ui.draft.provider] + "의 호스트 목록 API를 사용합니다."}
            </p>
            <label>
              {tr("관리 서비스 기본 주소")}
              <input
                value={ui.draft.base_url ?? ""}
                type="url"
                required
                maxLength={2048}
                placeholder="http://192.168.1.10:81"
                onChange={(event) => {
                  ui.draft.base_url = event.currentTarget.value;
                }}
              />
              <small>
                {ui.draft.provider === "custom"
                  ? tr("API를 제공하는 서버 주소입니다. 인증 키를 주소에 넣지 마세요.")
                  : tr("관리 UI/API의 기본 주소입니다. 앱에 맞는 API 경로가 자동으로 붙습니다.")}
              </small>
            </label>
            {ui.draft.provider === "custom" ? (
              <Fragment>
                <label>
                  {tr("목록 API 경로")}
                  <input
                    value={ui.customAPI.endpoint ?? ""}
                    required
                    maxLength={1024}
                    placeholder="api/v1/links"
                    onChange={(event) => {
                      ui.customAPI.endpoint = event.currentTarget.value;
                    }}
                  />
                  <small>
                    {tr("기본 주소에 붙는 GET 경로입니다. 예: api/v1/links?limit=1000 · 키는 인증 헤더로 입력하세요.")}
                  </small>
                </label>
                <label>
                  {tr("목록 배열 경로")}
                  <input
                    value={ui.customAPI.items_path ?? ""}
                    maxLength={200}
                    placeholder={tr("data.items · 최상위 배열이면 비움")}
                    onChange={(event) => {
                      ui.customAPI.items_path = event.currentTarget.value;
                    }}
                  />
                  <small>{'응답이 {"data":{"items":[…]}}이면 data.items를 입력합니다.'}</small>
                </label>
                <div className="proxy-pair">
                <label>
                  {tr("URL 필드 경로")}
                  <input
                    value={ui.customAPI.url_field ?? ""}
                    maxLength={200}
                    placeholder={tr("url 또는 domain_names")}
                    onChange={(event) => {
                      ui.customAPI.url_field = event.currentTarget.value;
                    }}
                  />
                  <small>
                    {tr("각 항목의 URL/도메인 필드입니다. 문자열 배열도 지원합니다. 목록 자체가 문자열 배열이면 비워 두세요.")}
                  </small>
                </label>
                <label>
                  {tr("이름 필드 경로 (선택)")}
                  <input
                    value={ui.customAPI.name_field ?? ""}
                    maxLength={200}
                    placeholder={tr("name · 없으면 도메인 사용")}
                    onChange={(event) => {
                      ui.customAPI.name_field = event.currentTarget.value;
                    }}
                  />
                </label>
                <label>
                  {tr("링크 데이터 형식")}
                  <ThemeSelect
                    value={ui.customAPI.url_format}
                    onValueChange={(next) => {
                      ui.customAPI.url_format = next;
                    }}
                    label={tr("링크 데이터 형식")}
                    options={[
                      {
                        value: "url",
                        label: "전체 URL · https://app.example.com/path",
                      },
                      {
                        value: "domain",
                        label: "도메인 · app.example.com",
                      },
                    ]}
                  />
                </label>
                <label>
                  {tr("API 인증 방식")}
                  <ThemeSelect
                    value={ui.customAPI.auth_type}
                    onValueChange={(next) => {
                      ui.customAPI.auth_type = next;
                    }}
                    label={tr("API 인증 방식")}
                    options={[
                      {
                        value: "bearer",
                        label: "Bearer 토큰",
                      },
                      {
                        value: "header",
                        label: "API 키 헤더",
                      },
                      {
                        value: "none",
                        label: "인증 없음",
                      },
                    ]}
                  />
                </label>
                </div>
                {ui.customAPI.auth_type === "header" ? (
                  <label>
                    {tr("인증 헤더 이름")}
                    <input
                      value={ui.customAPI.auth_header ?? ""}
                      required
                      maxLength={80}
                      placeholder="X-API-Key"
                      onChange={(event) => {
                        ui.customAPI.auth_header = event.currentTarget.value;
                      }}
                    />
                    <small>{tr("X-로 시작하는 헤더 또는 Authorization을 지정하세요. 키 값은 아래 API 토큰에 입력합니다.")}</small>
                  </label>
                ) : null}
              </Fragment>
            ) : null}
            {derived.needsToken ? (
              <label>
                {ui.draft.provider === "zoraxy" ? tr("Plugin API 키") : tr("API 토큰")}
                <input
                  value={ui.draft.token ?? ""}
                  type="password"
                  autoComplete="new-password"
                  required={derived.tokenRequired}
                  maxLength={8192}
                  placeholder={
                    ui.target?.has_token
                      ? "비워두면 기존 토큰 유지"
                      : ui.customAPI.auth_type === "header" && ui.draft.provider === "custom"
                        ? "헤더에 넣을 키 값"
                        : "Bearer 접두사 없이 입력"
                  }
                  onChange={(event) => {
                    ui.draft.token = event.currentTarget.value;
                  }}
                />
                <small>
                  {ui.draft.provider === "zoraxy"
                    ? tr("Plugin API 키에 /api/proxy/list 읽기 권한을 허용하세요.")
                    : ui.draft.provider === "npm"
                      ? "NPM에서 발급한 Bearer 액세스 토큰을 사용하세요. 토큰 만료 시 갱신해야 합니다."
                      : ui.draft.provider === "npg"
                        ? "호스트 조회 권한이 있는 ng_ API 토큰을 사용하세요."
                        : "이 API의 읽기 권한이 있는 토큰을 사용하세요."}
                  {" 토큰은 암호화하여 저장합니다."}
                </small>
              </label>
            ) : null}
            <label className="checkbox-label">
              <input
                checked={!!ui.draft.verify_tls}
                type="checkbox"
                onChange={(event) => {
                  ui.draft.verify_tls = event.currentTarget.checked;
                }}
              />
              {tr("TLS 인증서 검증")}
            </label>
          </div>
          <div className="roster-foot">
            {ui.editorError && <p role="alert" className="form-error">{ui.editorError}</p>}
            <button type="button" disabled={ui.busy} className="secondary-button" onClick={()=>dialog.current.close()}>{tr("취소")}</button>
            <button disabled={ui.busy} className="primary-button">{tr("연결 정보 저장")}</button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
