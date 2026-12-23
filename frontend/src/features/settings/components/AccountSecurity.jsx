import {tr} from "../../../shared/lib/locale.js";
import { useEffect, Fragment } from "react";
import { useFormState } from "../../../shared/core/forms";
import { api } from "../../../shared/lib/api.js";
import Passkeys from "./Passkeys"
import LoginDevices from "./LoginDevices";
export default function AccountSecurity() {
  const ui = useFormState(() => ({
    account: null,
    error: "",
    notice: "",
    password: "",
    newPassword: "",
    passwordConfirmation: "",
    code: "",
    enrollment: null,
    recovery: [],
    working: false,
    deviceBusy: false,
    sessionRevision: 0,
  }));
  const derived = {
    get busy() {
      return ui.working || ui.deviceBusy;
    },
  };
  async function load() {
    ui.account = await api("account");
  }
  async function action(operation) {
    if (derived.busy) return;
    ui.working = true;
    ui.error = "";
    ui.notice = "";
    try {
      await operation();
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.working = false;
    }
  }
  function changePassword() {
    return action(async () => {
      if (ui.newPassword !== ui.passwordConfirmation) throw new Error("새 비밀번호가 일치하지 않아요.");
      await api("account/password", {
        method: "POST",
        body: JSON.stringify({
          current_password: ui.password,
          new_password: ui.newPassword,
        }),
      });
      ui.sessionRevision++;
      ui.password = "";
      ui.newPassword = "";
      ui.passwordConfirmation = "";
      ui.notice = "비밀번호를 변경하고 다른 로그인 세션을 종료했어요.";
    });
  }
  function enroll() {
    return action(async () => {
      ui.enrollment = await api("account/2fa/enroll", {
        method: "POST",
        body: JSON.stringify({
          password: ui.password,
        }),
      });
      ui.code = "";
    });
  }
  function confirm() {
    return action(async () => {
      const result = await api("account/2fa/confirm", {
        method: "POST",
        body: JSON.stringify({
          code: ui.code,
        }),
      });
      ui.sessionRevision++;
      ui.recovery = result.recovery_codes;
      ui.enrollment = null;
      ui.code = "";
      ui.password = "";
      await load();
    });
  }
  function manageMfa(kind) {
    return action(async () => {
      const result = await api(`account/2fa/${kind}`, {
        method: "POST",
        body: JSON.stringify({
          password: ui.password,
          code: ui.code,
        }),
      });
      if (kind === "disable") ui.sessionRevision++;
      if (result.recovery_codes) ui.recovery = result.recovery_codes;
      ui.notice =
        kind === "disable" ? "2단계 인증을 해제했어요." : "새 복구 코드를 발급했어요. 이전 코드는 사용할 수 없어요.";
      ui.code = "";
      ui.password = "";
      await load();
    });
  }
  function downloadCodes() {
    const blob = new Blob(
      [`CatppuccinDock · ${ui.account.username}\n각 코드는 한 번만 사용할 수 있습니다.\n\n${ui.recovery.join("\n")}\n`],
      {
        type: "text/plain;charset=utf-8",
      },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "catppuccindock-recovery-codes.txt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  useEffect(() => {
    void (async () => {
      try {
        await load();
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
      {ui.account ? (
        <Fragment>
          <div className="settings-card">
            <div className="card-heading">
              <div>
                <h2>{ui.account.username}</h2>
                <p>
                  {ui.account.role === "admin" ? tr("관리자") : tr("일반 사용자")}
                  {" 계정"}
                </p>
              </div>
              <span className="role-badge">{ui.account.totp_enabled ? tr("2FA 사용 중") : tr("2FA 사용 안 함")}</span>
            </div>
            {ui.account.identities.map((identity) => (
              <p key={identity.id} className="identity-label">
                {"SSO 연결 · "}
                {identity.issuer}
              </p>
            ))}
          </div>
          <Passkeys/>
          <LoginDevices
            revision={ui.sessionRevision}
            disabled={ui.working}
            onBusy={(event) => {
              ui.deviceBusy = event;
            }}
          />
          {ui.recovery.length ? (
            <div className="settings-card recovery-card">
              <h2>{tr("복구 코드를 보관하세요")}</h2>
              <p>
                {tr("인증 앱을 사용할 수 없을 때 로그인하는 코드입니다. 각 코드는 한 번만 사용할 수 있고, 이 화면을 닫으면 다시 볼 수 없어요.")}
              </p>
              <div className="recovery-codes">
                {ui.recovery.map((item) => (
                  <code key={item}>{item}</code>
                ))}
              </div>
              <div className="inline-actions">
                <button className="primary-button" onClick={downloadCodes}>
                  {tr("파일로 저장")}
                </button>
                <button
                  className="secondary-button"
                  onClick={() => {
                    ui.recovery = [];
                  }}
                >
                  {tr("복구 코드를 보관했어요")}
                </button>
              </div>
            </div>
          ) : null}
          <div className="settings-card" data-settings-anchor="two-factor">
            <div className="card-heading">
              <div>
                <h2>{tr("2단계 인증")}</h2>
                <p>{tr("인증 앱의 일회용 코드로 계정을 보호하세요.")}</p>
              </div>
            </div>
            {!ui.account.totp_enabled && !ui.enrollment ? (
              <form
                className="settings-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  enroll(event);
                }}
              >
                {ui.account.has_password ? (
                  <label>
                    {tr("현재 비밀번호")}
                    <input
                      value={ui.password ?? ""}
                      type="password"
                      autoComplete="current-password"
                      required
                      maxLength={256}
                      onChange={(event) => {
                        ui.password = event.currentTarget.value;
                      }}
                    />
                  </label>
                ) : (
                  <p className="settings-description">{tr("최근 SSO 로그인 후 10분 안에 설정할 수 있어요.")}</p>
                )}
                <button disabled={derived.busy} className="primary-button">
                  {tr("인증 앱 연결")}
                </button>
              </form>
            ) : ui.enrollment ? (
              <form
                className="settings-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  confirm(event);
                }}
              >
                <p>{tr("인증 앱에서 QR 코드를 스캔한 뒤 표시되는 6자리 코드를 입력하세요.")}</p>
                <div
                  role="img"
                  aria-label={tr("인증 앱 등록 QR 코드")}
                  dangerouslySetInnerHTML={{
                    __html: ui.enrollment.qr_svg,
                  }}
                  className="totp-qr"
                />
                <label>
                  {tr("직접 입력할 설정 키")}<code className="totp-secret">{ui.enrollment.secret}</code>
                </label>
                <label>
                  {tr("인증 코드")}
                  <input
                    value={ui.code ?? ""}
                    name="totp_code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern={"[0-9]{6}"}
                    maxLength={6}
                    required
                    onChange={(event) => {
                      ui.code = event.currentTarget.value;
                    }}
                  />
                </label>
                <div className="inline-actions">
                  <button disabled={derived.busy} className="primary-button">
                    {tr("연결 확인")}
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => {
                      ui.enrollment = null;
                      ui.code = "";
                    }}
                  >
                    {tr("취소")}
                  </button>
                </div>
              </form>
            ) : (
              <form
                className="settings-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  manageMfa("recovery-codes");
                }}
              >
                <p className="settings-description">
                  {"남은 복구 코드: "}
                  {ui.account.recovery_remaining}{tr("개")}
                </p>
                {ui.account.has_password ? (
                  <label>
                    {tr("현재 비밀번호")}
                    <input
                      value={ui.password ?? ""}
                      type="password"
                      autoComplete="current-password"
                      required
                      maxLength={256}
                      onChange={(event) => {
                        ui.password = event.currentTarget.value;
                      }}
                    />
                  </label>
                ) : null}
                <label>
                  {tr("인증 코드 또는 복구 코드")}
                  <input
                    value={ui.code ?? ""}
                    name="security_code"
                    autoComplete="one-time-code"
                    required
                    maxLength={128}
                    onChange={(event) => {
                      ui.code = event.currentTarget.value;
                    }}
                  />
                </label>
                <div className="inline-actions">
                  <button disabled={derived.busy} className="secondary-button">
                    {tr("복구 코드 다시 발급")}
                  </button>
                  <button
                    type="button"
                    disabled={derived.busy || !ui.code || (ui.account.has_password && !ui.password)}
                    className="secondary-button danger"
                    onClick={() => {
                      manageMfa("disable");
                    }}
                  >
                    {tr("2단계 인증 해제")}
                  </button>
                </div>
              </form>
            )}
          </div>
          {ui.account.has_password ? (
            <div className="settings-card" data-settings-anchor="password">
              <h2>{tr("비밀번호 변경")}</h2>
              <form
                className="settings-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  changePassword(event);
                }}
              >
                <label>
                  {tr("현재 비밀번호")}
                  <input
                    value={ui.password ?? ""}
                    name="current_password"
                    type="password"
                    autoComplete="current-password"
                    required
                    maxLength={256}
                    onChange={(event) => {
                      ui.password = event.currentTarget.value;
                    }}
                  />
                </label>
                <label>
                  {tr("새 비밀번호")}
                  <input
                    value={ui.newPassword ?? ""}
                    name="new_password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={12}
                    maxLength={256}
                    onChange={(event) => {
                      ui.newPassword = event.currentTarget.value;
                    }}
                  />
                </label>
                <label>
                  {tr("새 비밀번호 확인")}
                  <input
                    value={ui.passwordConfirmation ?? ""}
                    name="new_password_confirmation"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={12}
                    maxLength={256}
                    onChange={(event) => {
                      ui.passwordConfirmation = event.currentTarget.value;
                    }}
                  />
                </label>
                <button disabled={derived.busy} className="primary-button">
                  {tr("비밀번호 변경")}
                </button>
              </form>
            </div>
          ) : new URLSearchParams(location.search).get("anchor")==="password" ? (
            <div className="settings-card" data-settings-anchor="password" role="status">
              {tr("이 계정에는 변경할 비밀번호가 없습니다.")}
            </div>
          ) : null}
        </Fragment>
      ) : !ui.error ? (
        <p role="status">{tr("계정 정보를 불러오는 중이에요…")}</p>
      ) : null}
    </section>
  );
}
