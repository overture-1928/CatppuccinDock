import {tr} from "../../../shared/lib/locale.js";
import { useEffect } from "react";
import { useFormState } from "../../../shared/core/forms";
import { api } from "../../../shared/lib/api.js";
export default function MediaSettings() {
  const ui = useFormState(() => ({
    state: null,
    key: "",
    clearKey: false,
    busy: false,
    error: "",
    notice: "",
  }));
  async function save() {
    ui.busy = true;
    ui.error = "";
    ui.notice = "";
    try {
      const config = {
        ...ui.state,
      };
      delete config.has_pixabay_key;
      ui.state = await api("admin/backgrounds", {
        method: "PUT",
        body: JSON.stringify({
          ...config,
          pixabay_key: ui.key || null,
          clear_pixabay_key: ui.clearKey,
        }),
      });
      ui.key = "";
      ui.clearKey = false;
      ui.notice = "GIF 제공처와 사용 한도를 저장했어요.";
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  useEffect(() => {
    void (async () => {
      try {
        ui.state = await api("admin/backgrounds");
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
      {ui.state ? (
        <form
          className="settings-form media-settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            save(event);
          }}
        >
          <div data-settings-anchor="gif-providers" className="settings-card">
            <h2>{tr("GIF 검색 제공처")}</h2>
            <p className="settings-description">
              {tr("통합 검색에서 GIFDB·Alpha Coders·MotionBgs를 함께 검색합니다. Pixabay 키를 등록하면 도시·자연 풍경 영상도 검색하며, 선택한 영상의 처음 20초를 GIF로 변환해 서버에 저장합니다.")}
            </p>
            <label>
              {tr("Pixabay API 키")}
              <input
                value={ui.key ?? ""}
                aria-label={tr("Pixabay API 키")}
                type="password"
                maxLength={256}
                autoComplete="new-password"
                placeholder={ui.state.has_pixabay_key ? "등록됨 · 비우면 유지" : "API 키 입력"}
                onChange={(event) => {
                  ui.key = event.currentTarget.value;
                }}
              />
              <small>
                <a href="https://pixabay.com/api/docs/" target="_blank" rel="noopener noreferrer">
                  {tr("Pixabay에서 API 키 발급")}
                </a>
                {" · 키는 서버에 암호화하여 저장합니다."}
              </small>
            </label>
            {ui.state.has_pixabay_key ? (
              <label className="checkbox-label">
                <input
                  checked={!!ui.clearKey}
                  type="checkbox"
                  onChange={(event) => {
                    ui.clearKey = event.currentTarget.checked;
                  }}
                />
                {tr("등록한 Pixabay 키 제거")}
              </label>
            ) : null}
          </div>
          <div data-settings-anchor="gif-member-limits" className="settings-card">
            <h2>{tr("일반 사용자 GIF 추가")}</h2>
            <p className="settings-description">
              {tr("카테고리·탭 추가와 저장된 GIF 선택은 계속 사용할 수 있습니다. 아래 제한은 새 GIF를 가져오거나 직접 업로드할 때 적용됩니다. 실패한 요청도 횟수와 실제 받은 용량에 포함되며, 파일 삭제·재로그인·서버 재시작으로 초기화되지 않습니다.")}
            </p>
            <label className="checkbox-label">
              <input
                checked={!!ui.state.member_import}
                type="checkbox"
                onChange={(event) => {
                  ui.state.member_import = event.currentTarget.checked;
                }}
              />
              {tr("일반 사용자의 외부 GIF 가져오기 허용")}
            </label>
            <label className="checkbox-label">
              <input
                checked={!!ui.state.member_upload}
                type="checkbox"
                onChange={(event) => {
                  ui.state.member_upload = event.currentTarget.checked;
                }}
              />
              {tr("일반 사용자의 GIF 업로드 허용")}
            </label>
            <div className="media-policy-grid">
              <label>
                {tr("분당 추가 횟수")}
                <input
                  value={ui.state.member_per_minute ?? ""}
                  type="number"
                  min="1"
                  max="10"
                  required
                  onChange={(event) => {
                    ui.state.member_per_minute =
                      event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                  }}
                />
              </label>
              <label>
                {tr("하루 추가 횟수")}
                <input
                  value={ui.state.member_per_day ?? ""}
                  type="number"
                  min="1"
                  max="100"
                  required
                  onChange={(event) => {
                    ui.state.member_per_day = event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                  }}
                />
              </label>
              <label>
                {tr("하루 원본 용량 (MB)")}
                <input
                  value={ui.state.member_daily_mb ?? ""}
                  type="number"
                  min="1"
                  max="2000"
                  required
                  onChange={(event) => {
                    ui.state.member_daily_mb =
                      event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                  }}
                />
              </label>
              <label>
                {tr("사용자별 저장 용량 (MB)")}
                <input
                  value={ui.state.member_storage_mb ?? ""}
                  type="number"
                  min="10"
                  max="200"
                  required
                  onChange={(event) => {
                    ui.state.member_storage_mb =
                      event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                  }}
                />
              </label>
            </div>
          </div>
          <div data-settings-anchor="gif-server-limits" className="settings-card">
            <h2>{tr("서버 전체 GIF 한도")}</h2>
            <p className="settings-description">
              {tr("관리자를 포함한 전체 계정에 적용됩니다. 새 파일은 다운로드 전에 저장 공간과 남은 사용량을 검사하고, 한 번에 하나씩 처리합니다. 일일 한도는 공통 시계의 시간대에서 자정에 초기화됩니다.")}
            </p>
            <div className="media-policy-grid">
              <label>
                {tr("하루 전체 추가 횟수")}
                <input
                  value={ui.state.server_per_day ?? ""}
                  type="number"
                  min="1"
                  max="5000"
                  required
                  onChange={(event) => {
                    ui.state.server_per_day = event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                  }}
                />
              </label>
              <label>
                {tr("하루 전체 원본 용량 (MB)")}
                <input
                  value={ui.state.server_daily_mb ?? ""}
                  type="number"
                  min="1"
                  max="50000"
                  required
                  onChange={(event) => {
                    ui.state.server_daily_mb =
                      event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                  }}
                />
              </label>
              <label>
                {tr("전체 저장 용량 (MB)")}
                <input
                  value={ui.state.server_storage_mb ?? ""}
                  type="number"
                  min="10"
                  max="100000"
                  required
                  onChange={(event) => {
                    ui.state.server_storage_mb =
                      event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                  }}
                />
              </label>
            </div>
          </div>
          <button disabled={ui.busy} className="primary-button">
            {ui.busy ? tr("저장 중…") : tr("GIF 설정 저장")}
          </button>
        </form>
      ) : null}
    </section>
  );
}
