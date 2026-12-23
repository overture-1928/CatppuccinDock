import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useEffectEvent, useEffect, useRef, Fragment } from "react";
import { useFormState, useChange, classes } from "../../../shared/core/forms";
import { LogOut, Monitor, RefreshCw, Smartphone, Tablet } from "lucide-react";
import { announceLogout } from "../../../shared/lib/accountRequests.js";
import { api } from "../../../shared/lib/api.js";
import { appUrl } from "../../../shared/lib/navigation.js";
export default function LoginDevices(input) {
  const props = {
    revision: 0,
    ...input,
  };
  const ui = useFormState(() => ({
    data: null,
    loading: false,
    busy: false,
    error: "",
    notice: "",
    offset: 0,
    confirmAll: false,
  }));
  const runtime = useRef({
    controller: undefined,
    timer: undefined,
    version: 0,
  }).current;
  const derived = {
    get rows() {
      return [
        ...(ui.data?.current_session
          ? [
              {
                ...ui.data.current_session,
                current: true,
              },
            ]
          : []),
        ...(ui.data?.items || []),
      ];
    },
    get totalOthers() {
      return ui.data?.total_others || 0;
    },
    get canAct() {
      return !ui.busy && !ui.loading && !props.disabled;
    },
  };
  const pageSize = 5;
  const icons = {
    desktop: Monitor,
    mobile: Smartphone,
    tablet: Tablet,
    unknown: Monitor,
  };
  function formatTime(value) {
    return value
      ? new Date(value * 1000).toLocaleString(displayLocale(), {
          dateStyle: "medium",
          timeStyle: "short",
        })
      : "기록 없음";
  }
  function isoTime(value) {
    return value ? new Date(value * 1000).toISOString() : undefined;
  }
  async function load(nextOffset = ui.offset) {
    runtime.controller?.abort();
    runtime.controller = new AbortController();
    const current = ++runtime.version;
    ui.loading = true;
    ui.error = "";
    try {
      const result = await api(`account/sessions?offset=${nextOffset}&limit=${pageSize}`, {
        signal: runtime.controller.signal,
      });
      if (current !== runtime.version) return;
      if (nextOffset > 0 && !(result.items || []).length) return await load(0);
      ui.data = result;
      ui.offset = nextOffset;
    } catch (cause) {
      if (current === runtime.version && cause.name !== "AbortError") ui.error = cause.message;
    } finally {
      if (current === runtime.version) ui.loading = false;
    }
  }
  async function revoke(id) {
    if (!derived.canAct) return;
    ui.busy = true;
    ui.notice = "";
    ui.error = "";
    ui.confirmAll = false;
    try {
      const result = await api(`account/sessions/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (result.current_revoked) {
        announceLogout();
        window.location.replace(appUrl("login/"));
        return;
      }
      ui.notice = "선택한 기기를 로그아웃했어요.";
      await load();
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  async function revokeOthers() {
    if (!derived.canAct) return;
    ui.busy = true;
    ui.notice = "";
    ui.error = "";
    try {
      await api("account/sessions/revoke-others", {
        method: "POST",
      });
      ui.confirmAll = false;
      ui.notice = "현재 기기를 제외한 모든 기기를 로그아웃했어요.";
      await load(0);
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  const refreshVisible = useEffectEvent(() => {
    if (document.visibilityState === "visible" && derived.canAct) load();
  });
  useChange([ui.busy || ui.loading], (value) => props.onBusy?.(value));
  useChange([props.revision], () => {
    ui.notice = "";
    ui.confirmAll = false;
    load(0);
  });
  useEffect(() => {
    load();
    runtime.timer = setInterval(refreshVisible, 60_000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      runtime.version++;
      runtime.controller?.abort();
      clearInterval(runtime.timer);
      document.removeEventListener("visibilitychange", refreshVisible);
      props.onBusy?.(false);
    };
  }, []);
  return (
    <section
      data-settings-anchor="sessions"
      aria-labelledby="login-devices-heading"
      className="settings-card login-devices"
    >
      <div className="card-heading">
        <div>
          <h2 id="login-devices-heading">{tr("로그인 기기 관리")}</h2>
          <p>{tr("브라우저별 로그인과 최근 활동을 확인하고 원격으로 로그아웃하세요.")}</p>
        </div>
        <button
          type="button"
          aria-label={tr("로그인 기기 목록 새로고침")}
          disabled={!derived.canAct}
          className="icon-button"
          onClick={() => {
            load();
          }}
        >
          <RefreshCw
            size={16}
            aria-hidden="true"
            className={classes({
              spinning: ui.loading,
            })}
          />
        </button>
      </div>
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
      {!ui.data && ui.loading ? (
        <p role="status" className="settings-description">
          {tr("로그인 기기를 불러오는 중이에요…")}
        </p>
      ) : null}
      {ui.data ? (
        <Fragment>
          <ul aria-busy={ui.loading} className="device-list">
            {derived.rows.map((session) => (
              <li
                key={session.id}
                data-session-id={session.id}
                className={classes("login-device", {
                  "current-device": session.current,
                })}
              >
                <span className="device-icon">
                  {(() => {
                    const Dynamic = icons[session.kind] || Monitor;
                    return <Dynamic size={20} aria-hidden="true" />;
                  })()}
                </span>
                <div className="device-info">
                  <div className="device-name">
                    <strong>{session.label}</strong>
                    {session.current ? <span className="role-badge">{tr("현재 기기")}</span> : null}
                  </div>
                  <p>
                    {"접속 IP "}
                    <span>{session.ip_address || "기록 없음"}</span>
                  </p>
                  <p>
                    {"최근 활동 "}
                    <time dateTime={isoTime(session.last_seen_at)}>{formatTime(session.last_seen_at)}</time>
                  </p>
                  <p>
                    {"로그인 "}
                    <time dateTime={isoTime(session.created_at)}>{formatTime(session.created_at)}</time>
                    <span className="device-expiry">
                      {" · 만료 "}
                      {formatTime(session.expires_at)}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={session.current ? "현재 기기 로그아웃" : `${session.label} 기기 로그아웃`}
                  disabled={!derived.canAct}
                  className="secondary-button device-logout"
                  onClick={() => {
                    revoke(session.id);
                  }}
                >
                  <LogOut size={14} aria-hidden="true" />
                  {tr("로그아웃")}
                </button>
              </li>
            ))}
          </ul>
          {derived.totalOthers > pageSize ? (
            <div className="device-pagination">
              <span>
                {"다른 기기 "}
                {ui.offset + 1}–{Math.min(ui.offset + pageSize, derived.totalOthers)}
                {" / "}
                {derived.totalOthers}{tr("개")}
              </span>
              <div className="inline-actions">
                <button
                  type="button"
                  aria-label={tr("로그인 기기 이전 페이지")}
                  disabled={!derived.canAct || !ui.offset}
                  className="secondary-button"
                  onClick={() => {
                    load(Math.max(0, ui.offset - pageSize));
                  }}
                >
                  {tr("이전")}
                </button>
                <button
                  type="button"
                  aria-label={tr("로그인 기기 다음 페이지")}
                  disabled={!derived.canAct || ui.offset + pageSize >= derived.totalOthers}
                  className="secondary-button"
                  onClick={() => {
                    load(ui.offset + pageSize);
                  }}
                >
                  {tr("다음")}
                </button>
              </div>
            </div>
          ) : null}
          {!derived.totalOthers ? (
            <p className="settings-description device-empty">{tr("다른 기기에 로그인되어 있지 않아요.")}</p>
          ) : (
            <div className="device-bulk">
              {ui.confirmAll ? (
                <Fragment>
                  <p>{tr("현재 기기를 제외한 다른 기기를 모두 로그아웃할까요?")}</p>
                  <div className="inline-actions">
                    <button
                      type="button"
                      disabled={!derived.canAct}
                      className="secondary-button"
                      onClick={() => {
                        ui.confirmAll = false;
                      }}
                    >
                      {tr("취소")}
                    </button>
                    <button type="button" disabled={!derived.canAct} className="primary-button" onClick={revokeOthers}>
                      {tr("다른 기기 로그아웃 확인")}
                    </button>
                  </div>
                </Fragment>
              ) : (
                <button
                  type="button"
                  disabled={!derived.canAct}
                  className="secondary-button"
                  onClick={() => {
                    ui.confirmAll = true;
                  }}
                >
                  <LogOut size={14} aria-hidden="true" />
                  {tr("다른 기기 모두 로그아웃")}
                  <span>({derived.totalOthers})</span>
                </button>
              )}
            </div>
          )}
          <p className="settings-description device-note">
            {tr("최근 활동은 최대 1분 간격으로 기록합니다. SSO 서비스의 로그인은 해당 서비스에서 별도로 관리합니다.")}
          </p>
        </Fragment>
      ) : null}
    </section>
  );
}
