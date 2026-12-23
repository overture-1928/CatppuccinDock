import TimeZoneField from "./TimeZoneField";
import {tr} from "../../../shared/lib/locale.js";
import { useEffect } from "react";
import { useFormState } from "../../../shared/core/forms";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import { api } from "../../../shared/lib/api.js";
import { appUrl } from "../../../shared/lib/navigation.js";
export default function SiteSettings(input) {
  const props = {
    settingsSection: "all",
    ...input,
  };
  const ui = useFormState(() => ({
    settings: null,
    sso: null,
    secret: "",
    error: "",
    notice: "",
    busy: false,
  }));
  const derived = {
    get loginPolicy() {
      return !ui.sso?.enabled ? "local" : ui.sso.login_mode === "sso_only" ? "sso_only" : "both";
    },
    set loginPolicy(value) {
      ui.sso.enabled = value !== "local";
      ui.sso.login_mode = value === "sso_only" ? "sso_only" : "both";
    },
  };
  async function save(kind) {
    ui.busy = true;
    ui.error = "";
    ui.notice = "";
    try {
      if (kind === "sso") {
        const { enabled, login_mode, label, issuer, client_id, redirect_uri } = ui.sso;
        ui.sso = await api("admin/sso", {
          method: "PUT",
          body: JSON.stringify({
            enabled,
            login_mode,
            label,
            issuer,
            client_id,
            redirect_uri,
            client_secret: ui.secret || null,
          }),
        });
        ui.secret = "";
        ui.notice = "SSO 설정을 저장했어요. 로그인 화면에 바로 적용됩니다.";
      } else {
        await api("admin/settings", {
          method: "PUT",
          body: JSON.stringify(ui.settings),
        });
        ui.notice = "포털 설정을 저장했어요.";
      }
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  useEffect(() => {
    void (async () => {
      try {
        [ui.settings, ui.sso] = await Promise.all([
          props.settingsSection !== "sso" ? api("admin/settings") : null,
          props.settingsSection !== "portal" ? api("admin/sso") : null,
        ]);
        if (ui.sso && !ui.sso.redirect_uri) ui.sso.redirect_uri = appUrl("api/auth/oidc/callback");
      } catch (cause) {
        ui.error = cause.message;
      }
    })();
  }, []);
  return (
    <section className="settings-section">
      {ui.error ? (
        <p role="alert" className="form-error">
          {ui.error}
        </p>
      ) : null}
      {ui.notice ? (
        <p role="status" className="form-notice">
          {ui.notice}
        </p>
      ) : null}
      {ui.settings ? (
        <div className="settings-card">
          <h2>{tr("공통 포털 설정")}</h2>
          <p className="settings-description">{tr("모든 사용자에게 적용됩니다.")}</p>
          <form
            className="settings-form"
            onSubmit={(event) => {
              event.preventDefault();
              save("portal");
            }}
          >
            <label data-settings-anchor="search">
              {tr("기본 검색 엔진")}
              <ThemeSelect
                value={ui.settings.search_engine}
                onValueChange={(next) => {
                  ui.settings.search_engine = next;
                }}
                label={tr("기본 검색 엔진")}
                options={[
                  {
                    value: "d",
                    label: "DuckDuckGo",
                  },
                  {
                    value: "g",
                    label: "Google",
                  },
                  {
                    value: "p",
                    label: "Perplexity",
                  },
                  {
                    value: "y",
                    label: "Yandex",
                  },
                ]}
              />
            </label>
            <label data-settings-anchor="search-window">
              {tr("웹 검색 결과 열기")}
              <ThemeSelect
                value={ui.settings.search_open_mode}
                onValueChange={(next) => {
                  ui.settings.search_open_mode = next;
                }}
                label={tr("웹 검색 결과 열기")}
                options={[
                  {
                    value: "same_tab",
                    label: "현재 탭에서 열기",
                  },
                  {
                    value: "new_tab",
                    label: "새 탭에서 열기",
                  },
                ]}
              />
              <small>{tr("웹 검색·자동완성·검색 엔진 버튼에 적용합니다.")}</small>
            </label>
            <label data-settings-anchor="clock">
              {tr("시간 표시 형식")}
              <ThemeSelect
                value={ui.settings.clock_format}
                onValueChange={(next) => {
                  ui.settings.clock_format = next;
                }}
                label={tr("시간 표시 형식")}
                options={[
                  {
                    value: "24h",
                    label: "24시간 · 18:30",
                  },
                  {
                    value: "12h",
                    label: "12시간 · 06:30 PM",
                  },
                ]}
              />
            </label>
            <TimeZoneField value={ui.settings.timezone || ""} format={ui.settings.clock_format}
              setValue={value=>{ui.settings.timezone=value;}}/>
            <label data-settings-anchor="weather">
              {tr("날씨 위치")}
              <input
                value={ui.settings.weather_location ?? ""}
                required
                maxLength={80}
                placeholder={tr("Seoul 또는 서울")}
                onChange={(event) => {
                  ui.settings.weather_location = event.currentTarget.value;
                }}
              />
              <small>{tr("도시명을 입력하세요. 동명이면 국가를 함께 입력하세요. 예: Seoul, KR")}</small>
            </label>
            <label>
              {tr("온도 단위")}
              <ThemeSelect
                value={ui.settings.temperature_scale}
                onValueChange={(next) => {
                  ui.settings.temperature_scale = next;
                }}
                label={tr("온도 단위")}
                options={[
                  {
                    value: "C",
                    label: "섭씨 °C",
                  },
                  {
                    value: "F",
                    label: "화씨 °F",
                  },
                ]}
              />
            </label>
            <label data-settings-anchor="bookmark-shelf">
              {tr("즐겨찾기·최근 사용 표시")}
              <ThemeSelect
                value={ui.settings.bookmark_shelf_display}
                onValueChange={(next) => {
                  ui.settings.bookmark_shelf_display = next;
                }}
                label={tr("즐겨찾기·최근 사용 표시")}
                options={[
                  {
                    value: "labels",
                    label: "아이콘 + 이름",
                  },
                  {
                    value: "icons",
                    label: "아이콘만",
                  },
                ]}
              />
              <small>{tr("아이콘만 표시하면 버튼과 링크 이름을 숨기고, 마우스를 올렸을 때 이름을 보여줍니다.")}</small>
            </label>
            <p className="settings-description">
              {"날씨: "}
              <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
                Open-Meteo
              </a>
              {" · 위치 정보: "}
              <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">
                GeoNames
              </a>
              {tr(". 온도는 10분마다 갱신됩니다.")}
            </p>
            <button disabled={ui.busy} className="primary-button">
              {tr("포털 설정 저장")}
            </button>
          </form>
        </div>
      ) : null}
      {ui.sso ? (
        <div data-settings-anchor="sso" className="settings-card">
          <div className="card-heading">
            <h2>SSO · OpenID Connect</h2>
            <span className="role-badge">{ui.sso.enabled ? tr("활성") : tr("비활성")}</span>
          </div>
          <p className="settings-description">
            {tr("Authentik·Keycloak 등 OIDC 서비스를 등록하세요. 저장하면 서버 재시작 없이 적용됩니다. 사용자 관리에서 추가하거나 연결한 계정만 로그인할 수 있습니다.")}
          </p>
          <form
            className="settings-form"
            onSubmit={(event) => {
              event.preventDefault();
              save("sso");
            }}
          >
            <label>
              {tr("로그인 허용 방식")}
              <ThemeSelect
                value={derived.loginPolicy}
                onValueChange={(next) => {
                  derived.loginPolicy = next;
                }}
                label={tr("로그인 허용 방식")}
                disabled={ui.busy}
                options={[
                  {
                    value: "local",
                    label: "아이디·비밀번호만",
                  },
                  {
                    value: "both",
                    label: "아이디·비밀번호 + SSO",
                  },
                  {
                    value: "sso_only",
                    label: "SSO만",
                  },
                ]}
              />
              <small>
                {derived.loginPolicy === "sso_only"
                  ? tr("로그인 화면에는 SSO 버튼만 표시하며 비밀번호 로그인도 서버에서 차단합니다.")
                  : derived.loginPolicy === "both"
                    ? "로그인 화면에서 비밀번호와 SSO 중 선택할 수 있습니다."
                    : "로그인 화면에 아이디와 비밀번호 입력창을 표시합니다."}
              </small>
            </label>
            {derived.loginPolicy === "sso_only" ? (
              <p className="settings-description">
                {tr("먼저 사용자 관리에서 활성 관리자에게 현재 Issuer의 SSO 계정을 연결하세요. 로그인 가능한 관리자가 없는 설정은 저장할 수 없습니다. 이미 로그인한 세션은 유지됩니다.")}
              </p>
            ) : null}
            <label>
              {tr("로그인 버튼 이름")}
              <input
                value={ui.sso.label ?? ""}
                required
                maxLength={60}
                placeholder={tr("회사 계정으로 로그인")}
                onChange={(event) => {
                  ui.sso.label = event.currentTarget.value;
                }}
              />
            </label>
            <label>
              Issuer URL
              <input
                value={ui.sso.issuer ?? ""}
                type="url"
                required={ui.sso.enabled}
                maxLength={1024}
                placeholder="https://auth.example.com/realms/portal"
                onChange={(event) => {
                  ui.sso.issuer = event.currentTarget.value;
                }}
              />
              <small>{tr("인증 서비스가 제공하는 Issuer 주소를 그대로 입력하세요.")}</small>
            </label>
            <label>
              Client ID
              <input
                value={ui.sso.client_id ?? ""}
                required={ui.sso.enabled}
                maxLength={256}
                autoComplete="off"
                onChange={(event) => {
                  ui.sso.client_id = event.currentTarget.value;
                }}
              />
            </label>
            <label>
              Client Secret
              <input
                value={ui.secret ?? ""}
                type="password"
                autoComplete="new-password"
                required={ui.sso.enabled && !ui.sso.has_secret}
                maxLength={4096}
                placeholder={ui.sso.has_secret ? "등록됨 · 비워두면 기존 값 유지" : "인증 서비스의 Client Secret"}
                onChange={(event) => {
                  ui.secret = event.currentTarget.value;
                }}
              />
              <small>{tr("암호화하여 저장하며, 저장한 값은 다시 표시하지 않습니다.")}</small>
            </label>
            <label>
              Callback URL
              <input
                value={ui.sso.redirect_uri ?? ""}
                type="url"
                required={ui.sso.enabled}
                maxLength={2048}
                onChange={(event) => {
                  ui.sso.redirect_uri = event.currentTarget.value;
                }}
              />
              <small>{tr("인증 서비스에도 같은 주소를 허용된 Redirect URI로 등록하세요.")}</small>
            </label>
            <button disabled={ui.busy} className="primary-button">
              {tr("SSO 설정 저장")}
            </button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
