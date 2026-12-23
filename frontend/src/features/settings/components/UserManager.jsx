import {ask} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import {Departure} from "../../workspace/teams/Permissions"
import { useEffect, useRef, Fragment } from "react";
import { Directory, Reload, userTitle } from "./Directory";
import { useFormState, Dialog } from "../../../shared/core/forms";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import { Plus, Pencil, Link2, Trash2, UserRound, ShieldCheck, X } from "lucide-react";
import { api } from "../../../shared/lib/api.js";
export default function UserManager() {
  const dialog = useRef(null);
  const ui = useFormState(() => ({
    users: [],
    loading: true,
    error: "",
    notice: "",
    busy: false,
    mode: "user",
    target: null,
    issuer: "",
    sso: null,
    subject: "",
    draft: {
      username: "",
      password: "",
      role: "member",
      active: true,
      login_type: "local",
      oidc_subject: "",
    },
  }));
  async function load() {
    ui.users = await api("admin/users");
  }
  async function refresh() {
    ui.loading = true;
    ui.error = "";
    try {
      await load();
      ui.sso = await api("admin/sso");
      ui.issuer = ui.sso.issuer;
    } catch(cause) {
      ui.error = cause.message;
    } finally {
      ui.loading = false;
    }
  }
  function edit(user = null) {
    ui.target = user;
    ui.mode = "user";
    ui.error = ui.notice = "";
    Object.assign(ui.draft, {
      username: user?.username || "",
      password: "",
      role: user?.role || "member",
      active: user?.active ?? true,
      login_type: "local",
      oidc_subject: "",
    });
    dialog.current.showModal();
  }
  function identity(user) {
    ui.target = user;
    ui.mode = "identity";
    ui.issuer = ui.sso?.issuer ?? "";
    ui.subject = "";
    ui.error = ui.notice = "";
    dialog.current.showModal();
  }
  async function save() {
    if(ui.busy)return;
    ui.busy = true;
    ui.error = "";
    try {
      if (ui.mode === "identity")
        await api(`admin/users/${ui.target.id}/identities`, {
          method: "POST",
          body: JSON.stringify({
            issuer: ui.issuer,
            subject: ui.subject,
          }),
        });
      else {
        const data = {
          username: ui.draft.username,
          role: ui.draft.role,
          active: ui.draft.active,
          password: ui.draft.password || null,
        };
        if (!ui.target) {
          data.login_type = ui.draft.login_type;
          if (ui.draft.login_type === "oidc") {
            data.password = null;
            data.oidc_subject = ui.draft.oidc_subject;
          }
        }
        await api(`admin/users${ui.target ? `/${ui.target.id}` : ""}`, {
          method: ui.target ? "PUT" : "POST",
          body: JSON.stringify(data),
        });
      }
      dialog.current.close();
      ui.draft.password = "";
      ui.notice = tr("저장했어요.");
      await load();
    } catch (cause) {
      ui.error = cause.message;
    } finally {
      ui.busy = false;
    }
  }
  async function unlink(user, identity) {
    if (!await ask(`${user.username} 계정의 SSO 연결을 해제할까요?`)) return;
    ui.busy=true;
    ui.error="";
    try {
      await api(`admin/users/${user.id}/identities/${identity.id}`, { method:"DELETE" });
      await load();
    } catch(cause) {
      ui.error=cause.message;
    } finally { ui.busy=false; }
  }
  useEffect(()=>{void refresh();},[]);
  const busy=ui.busy||ui.loading;
  return (
    <section className="settings-section">
      <div className="management-toolbar">
        <p className="settings-description">
          {tr("사용자별 권한과 로그인 상태를 관리하세요. 계정 변경 시 해당 사용자의 세션이 종료됩니다.")}
        </p>
        <div className="inline-actions">
          <Reload busy={busy} onClick={refresh}/>
          <button className="primary-button" disabled={busy} onClick={()=>edit()}>
            <Plus size={15}/>{tr("사용자 추가")}
          </button>
        </div>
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
      {ui.sso?.enabled && ui.sso.login_mode === "sso_only" ? (
        <p className="settings-description">
          {tr("현재 포털은 SSO 로그인만 허용합니다. 일반 계정도 현재 인증 서비스의 SSO 연결이 있어야 로그인할 수 있습니다.")}
        </p>
      ) : null}
      <div className="settings-card roster-card" aria-busy={ui.loading}>
        <Directory rows={ui.users} name={userTitle} label="사용자 검색" filterLabel="계정 필터"
          placeholder="아이디 또는 SSO 발급자 검색" disabled={busy}
          context={user=>[user.username,...user.identities.map(item=>item.issuer)].join(" ")}
          filters={[
            ["","전체 사용자"],["admin","관리자",u=>u.role==="admin"],["member","일반 사용자",u=>u.role==="member"],
            ["inactive","비활성",u=>!u.active],["local","비밀번호 사용",u=>u.has_password],
            ["sso","SSO 연결",u=>u.identities.length],["totp","2FA 사용",u=>u.totp_enabled],
            ["no-totp","2FA 미설정",u=>!u.totp_enabled],
          ]} empty={tr(ui.loading?"목록을 불러오는 중…":"표시할 사용자가 없습니다.")}>
          {user=><article key={user.id} className="roster-row">
            <div className="roster-icon" data-tone={user.role==="admin"?"accent":"blue"}>
              {user.role==="admin"?<ShieldCheck size={18}/>:<UserRound size={18}/>}
            </div>
            <div className="roster-copy">
              <strong>{user.username}</strong>
              <div className="roster-facts">
                <span>{tr(user.role==="admin"?"관리자":"일반 사용자")}</span>
                <span className={!user.active?"danger":""}>{tr(user.active?"활성":"비활성")}</span>
                <span>{[user.has_password&&tr("일반"), user.identities.length>0&&"OIDC"].filter(Boolean).join(" + ")}</span>
                <span>{tr(user.totp_enabled?"2FA 사용":"2FA 미설정")}</span>
              </div>
            </div>
            <div className="roster-buttons">
              <button type="button" aria-label={user.username+" "+tr("수정")} title={tr("사용자 수정")}
                className="icon-button" disabled={busy} onClick={()=>edit(user)}><Pencil size={15}/></button>
              <button type="button" aria-label={user.username+" "+tr("SSO 연결")} title={tr("SSO 연결")}
                className="icon-button" disabled={busy} onClick={()=>identity(user)}><Link2 size={16}/></button>
            </div>
            {user.identities.length>0 && <details className="roster-details">
              <summary>{tr("SSO 연결 정보")} · {user.identities.length}</summary>
              {user.identities.map(item=><div className="identity-row" key={item.id}>
                <span>{item.issuer}<br/>{item.subject}</span>
                <button type="button" title={tr("SSO 연결 해제")} aria-label={user.username+" "+tr("SSO 연결 해제")}
                  className="icon-button danger" disabled={busy} onClick={()=>unlink(user,item)}><Trash2 size={15}/></button>
              </div>)}
            </details>}
          </article>}
        </Directory>
      </div>
      <Dialog
        ref={dialog}
        blocked={!!ui.busy}
        className="editor-dialog roster-dialog" aria-labelledby="user-editor-title"
        onClose={() => {
          if(!ui.notice)ui.error="";
          ui.draft.password = "";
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
            <h2 id="user-editor-title">{ui.mode==="identity" ? tr("SSO 연결") : tr(ui.target?"사용자 수정":"사용자 추가")}</h2>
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
          {ui.mode === "identity" ? (

            <Fragment>
              <p className="settings-description">
                <strong>{ui.target?.username}</strong><br/>
                {tr("인증 서비스의 Issuer와 해당 사용자의 고유 Subject를 연결하세요. 이메일이나 아이디만으로 계정을 자동 연결하지 않습니다.")}
              </p>
              <label>
                Issuer URL
                <input
                  value={ui.issuer ?? ""}
                  name="issuer"
                  type="url"
                  required
                  maxLength={1024}
                  onChange={(event) => {
                    ui.issuer = event.currentTarget.value;
                  }}
                />
              </label>
              <label>
                Subject
                <input
                  value={ui.subject ?? ""}
                  name="subject"
                  required
                  maxLength={256}
                  onChange={(event) => {
                    ui.subject = event.currentTarget.value;
                  }}
                />
              </label>
            </Fragment>
          ) : (
            <Fragment>
              {!ui.target ? (
                <label>
                  {tr("로그인 방식")}
                  <ThemeSelect
                    value={ui.draft.login_type}
                    onValueChange={(next) => {
                      ui.draft.login_type = next;
                    }}
                    name="login_type"
                    label={tr("로그인 방식")}
                    options={[
                      {
                        value: "local",
                        label: tr("일반 계정 · 아이디와 비밀번호"),
                      },
                      {
                        value: "oidc",
                        label: `OIDC 계정 · ${ui.sso?.label || "SSO"}`,
                        disabled: !ui.sso?.configured,
                      },
                    ]}
                  />
                  {!ui.sso?.configured ? (
                    <small>{tr("OIDC 계정은 계정 · 보안 → SSO · 로그인에서 인증 서비스를 먼저 등록해 주세요.")}</small>
                  ) : null}
                </label>
              ) : null}
              <label>
                {tr("아이디")}
                <input
                  value={ui.draft.username ?? ""}
                  name="username"
                  required
                  maxLength={64}
                  autoComplete="off"
                  onChange={(event) => {
                    ui.draft.username = event.currentTarget.value;
                  }}
                />
                {!ui.target && ui.draft.login_type === "oidc" ? <small>{tr("포털에서 표시할 아이디입니다.")}</small> : null}
              </label>
              {ui.target || ui.draft.login_type === "local" ? (
                <label>
                  {ui.target ? tr("새 비밀번호 (변경할 때만 입력)") : tr("비밀번호")}
                  <input
                    value={ui.draft.password ?? ""}
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    required={!ui.target}
                    minLength={12}
                    maxLength={256}
                    onChange={(event) => {
                      ui.draft.password = event.currentTarget.value;
                    }}
                  />
                </label>
              ) : (
                <Fragment>
                  <p className="settings-description">
                    {tr("인증 서비스")+" · "}
                    {ui.sso?.issuer}
                  </p>
                  <label>
                    OIDC Subject
                    <input
                      value={ui.draft.oidc_subject ?? ""}
                      name="oidc_subject"
                      required
                      maxLength={256}
                      autoComplete="off"
                      onChange={(event) => {
                        ui.draft.oidc_subject = event.currentTarget.value;
                      }}
                    />
                    <small>{tr("인증 서비스가 발급하는 사용자의 고유 sub 값입니다. 이메일과 다를 수 있습니다.")}</small>
                  </label>
                </Fragment>
              )}
              <label>
                {tr("권한")}
                <ThemeSelect
                  value={ui.draft.role}
                  onValueChange={(next) => {
                    ui.draft.role = next;
                  }}
                  name="role"
                  label={tr("권한")}
                  options={[
                    {
                      value: "member",
                      label: tr("일반 사용자"),
                    },
                    {
                      value: "admin",
                      label: tr("관리자"),
                    },
                  ]}
                />
                <small>{tr(ui.draft.role==="admin"?"링크·계정·서비스 설정 관리":"본인 북마크 관리")}</small>
              </label>
              <label className="checkbox-label">
                <input
                  checked={!!ui.draft.active}
                  type="checkbox"
                  onChange={(event) => {
                    ui.draft.active = event.currentTarget.checked;
                  }}
                />
                {tr("계정 활성화")}
              </label>
              {ui.target&&<Departure key={ui.target.id} uid={ui.target.id}/>} 
            </Fragment>
          )}
          </div>
          <div className="roster-foot">
            {ui.error && <p role="alert" className="form-error">{ui.error}</p>}
            <button type="button" className="secondary-button" disabled={ui.busy} onClick={()=>dialog.current.close()}>{tr("취소")}</button>
            <button disabled={ui.busy} className="primary-button">{tr(ui.busy?"저장 중…":"저장")}</button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
