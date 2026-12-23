import TimeZoneField from "./TimeZoneField";
import {ask} from "../../../shared/core/confirm";
import {Differences, DraftChanges, pendingPreferences, preferenceDraft} from "../../dock/navigation/Locale"
import {tr, language} from "../../../shared/lib/locale"
import { useEffect } from "react";
import { useFormState } from "../../../shared/core/forms";
import ThemeMode from "../../../shared/ui/ThemeMode";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import AppInstall from "../../../shared/ui/AppInstall";
import { api } from "../../../shared/lib/api.js";
export default function PersonalSettings() {
  const ui = useFormState(() => ({
    data: null,
    draft: {},
    busy: false,
    error: "",
    notice: "",
  }));
  function assign(result) {
    ui.data = result;
    for (const key of Object.keys(result.defaults)) ui.draft[key] = result.overrides[key] ?? null;
  }
  const draft = preferenceDraft(ui.draft);
  const fields = ui.data ? pendingPreferences(ui.data, draft) : [];
  async function save(reset = false, next = null) {
    if (ui.busy) return;
    ui.busy = true;
    ui.error = "";
    ui.notice = "";
    try {
      assign(
        await api("account/preferences", {
          method: "PUT",
          body: JSON.stringify(next ?? (reset ? {} : draft)),
        }),
      );
      if(ui.data.effective.language!==language())location.reload()
      ui.notice = reset
        ? "관리자 기본값을 따르도록 초기화했어요."
        : "개인 설정을 저장했어요. 메인 페이지에 적용됩니다.";
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  function options(key, items) {
    return [
      {
        value: null,
        label: `${tr("관리자 기본값")} · ${tr(items.find((item) => item.value === ui.data?.defaults[key])?.label || ui.data?.defaults[key])}`,
      },
      ...items.map(v=>({...v,label:tr(v.label)})),
    ];
  }
  const engines = [
    {
      value: "g",
      label: "Google",
    },
    {
      value: "d",
      label: "DuckDuckGo",
    },
    {
      value: "y",
      label: "Yandex",
    },
    {
      value: "p",
      label: "Perplexity",
    },
  ];
  const formats = [
    {
      value: "24h",
      label: "24시간",
    },
    {
      value: "12h",
      label: "12시간 · AM/PM",
    },
  ];
  const animations = [
    {
      value: "system",
      label: "기기 설정 따르기",
    },
    {
      value: "on",
      label: "항상 켜기",
    },
    {
      value: "off",
      label: "끄기",
    },
  ];
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    void (async () => {
      try {
        assign(await api("account/preferences"));
      } catch (cause) {
        ui.error = cause.message;
      }
    })();
  }, []);
  return (
    <section className="settings-section">
      <p className="settings-description">
        {tr("내 계정에만 적용됩니다. 관리자 기본값을 선택하거나 입력란을 비우면 공통 설정을 따릅니다.")}
      </p>
      {ui.error ? (
        <p role="alert" className="form-error">
          {ui.error}
        </p>
      ) : null}
      {ui.notice && !fields.length ? (
        <p role="status" className="form-notice">
          {tr(ui.notice)}
        </p>
      ) : null}
      {ui.data ? (
        <div data-settings-anchor="personal" className="settings-card">
          <h2>{tr("내 화면 설정")}</h2>
          <Differences data={ui.data} apply={values=>save(false,values)} busy={ui.busy}/>
          <form
            className="settings-form"
            onKeyDown={event => {
              if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (fields.length) event.currentTarget.requestSubmit();
              }
            }}
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <label data-settings-anchor="personal-language">Language · 언어<select value={ui.draft.language||""} onChange={e=>{ui.draft.language=e.target.value||null}}><option value="">{tr("관리자 기본값")} {tr("· 한국어")}</option><option value="ko">한국어</option><option value="en">English</option></select></label>
            <label data-settings-anchor="personal-search">
              {tr("내 검색 엔진")}
              <ThemeSelect
                value={ui.draft.search_engine}
                onValueChange={(next) => {
                  ui.draft.search_engine = next;
                }}
                label={tr("내 검색 엔진")}
                options={options("search_engine", engines)}
              />
            </label>
            <label data-settings-anchor="personal-clock">
              {tr("내 시간 표시 형식")}
              <ThemeSelect
                value={ui.draft.clock_format}
                onValueChange={(next) => {
                  ui.draft.clock_format = next;
                }}
                label={tr("내 시간 표시 형식")}
                options={options("clock_format", formats)}
              />
            </label>
            <TimeZoneField personal value={ui.draft.timezone || ""} fallback={ui.data.defaults.timezone}
              format={ui.draft.clock_format || ui.data.defaults.clock_format}
              setValue={value=>{ui.draft.timezone=value;}}/>
            <label data-settings-anchor="personal-weather">
              {tr("내 날씨 위치")}
              <input
                value={ui.draft.weather_location || ""}
                maxLength={80}
                placeholder={ui.data.defaults.weather_location}
                onChange={(event) => {
                  ui.draft.weather_location = event.currentTarget.value;
                }}
              />
            </label>
            <label data-settings-anchor="personal-temperature">
              {tr("내 온도 단위")}
              <ThemeSelect
                value={ui.draft.temperature_scale}
                onValueChange={(next) => {
                  ui.draft.temperature_scale = next;
                }}
                label={tr("내 온도 단위")}
                options={options("temperature_scale", [
                  {
                    value: "C",
                    label: "섭씨 °C",
                  },
                  {
                    value: "F",
                    label: "화씨 °F",
                  },
                ])}
              />
            </label>
            <label data-settings-anchor="personal-animation">
              {tr("내 슬라이드 효과")}
              <ThemeSelect
                value={ui.draft.animation_mode}
                onValueChange={(next) => {
                  ui.draft.animation_mode = next;
                }}
                label={tr("내 슬라이드 효과")}
                options={options("animation_mode", animations)}
              />
              <small>
                {tr(reduced
                  ? "현재 기기는 동작 줄이기를 사용 중입니다. 항상 켜기를 선택하면 이 포털의 슬라이드는 표시됩니다."
                  : "기기 설정 따르기는 운영체제의 동작 줄이기를 반영합니다.")}
              </small>
            </label>
            <DraftChanges data={ui.data} draft={draft} fields={fields} busy={ui.busy}
              undo={key => {ui.draft[key] = ui.data.overrides[key] ?? null; ui.error = "";}} />
            <div className="inline-actions personal-actions">
              {ui.busy&&<small role="status">{tr("저장 중…")}</small>}
              <button type="button" className="secondary-button" disabled={ui.busy} onClick={()=>{assign(ui.data);ui.notice="";ui.error=""}}>{tr("취소")}</button>
              <button disabled={ui.busy} className="primary-button">
                {tr("개인 설정 저장")}
              </button>
              <button
                type="button"
                disabled={ui.busy}
                className="secondary-button"
                onClick={async() => {
                  if(await ask("개인 설정을 관리자 기본값으로 초기화할까요?"))save(true);
                }}
              >
                {tr("관리자 기본값으로 초기화")}
              </button>
            </div>
          </form>
        </div>
      ) : null}
      <div className="settings-card" data-settings-anchor="personal-theme">
        <h2>{tr("이 기기의 화면 모드")}</h2>
        <p className="settings-description">{tr("시스템 설정은 기기의 테마를 따라갑니다. 변경하면 이 브라우저의 모든 탭에 바로 적용됩니다.")}</p>
        <ThemeMode/>
      </div>
      <div className="settings-card">
        <h2>{tr("앱으로 설치")}</h2>
        <AppInstall details />
      </div>
    </section>
  );
}
