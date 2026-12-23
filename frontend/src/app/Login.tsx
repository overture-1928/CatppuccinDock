import {tr, translatedError} from "../shared/lib/locale.js";
import {supportsPasskeys,passkeyLogin,passkeyIssue} from "../features/settings/components/Passkeys"
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, KeyRound, LockKeyhole, Moon, Sun, UserRound, Languages, Info, ArrowBigUpDash } from "lucide-react";
import { z } from "zod";
import { request, type Session } from "../shared/core/api";
import { appUrl, basePath } from "../shared/lib/navigation.js";
import { useTheme, toggleTheme } from "../shared/core/theme";
import DockBrand from "../shared/ui/DockBrand";
import "../shared/styles/login.css";

const languageKey = "dock:sign-in-language:" + basePath;

export function Login({session,refresh,reason}: {session:Session; refresh:()=>void; reason:string}) {
  const [english,changeLanguage] = useState(false);
  const [caps,setCaps] = useState(false);
  const code = useRef<HTMLInputElement>(null);
  const confirmation = useRef<HTMLInputElement>(null);
  function chooseEnglish(value:boolean) {
    document.documentElement.lang = value ? "en" : "ko";
    changeLanguage(value);
  }
  useLayoutEffect(()=>{
    try {chooseEnglish(localStorage.getItem(languageKey)==="en");}
    catch {chooseEnglish(false);}
    return ()=>{document.documentElement.lang="ko";};
  },[]);
  const { setup_required: setup, password_login_enabled: passwordEnabled } = session;
  const [mfa, setMfa] = useState(session.mfa_required);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const dark = useTheme() === "mocha";
  const [error, setError] = useState(() => new URL(location.href).searchParams.has("sso_error")
    ? "SSO 로그인에 실패했어요. 연결된 계정과 인증 서비스 설정을 확인해 주세요." : "");
  useEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.has("sso_error")) {
      url.searchParams.delete("sso_error");
      history.replaceState(history.state, "", url);
    }
  }, []);
  useEffect(()=>{ if(mfa && !busy) code.current?.focus(); },[mfa,busy]);
  useEffect(() => setMfa(session.mfa_required), [session.mfa_required]);
  const showForm = setup || mfa || passwordEnabled;
  const sso = session.sso_enabled && !setup && !mfa;
  const label = session.sso_label || "SSO";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const value = (name: string) => String(fields.get(name) ?? "");
    if (setup && value("password") !== value("password_confirmation")) {
      setError("비밀번호가 일치하지 않아요.");
      confirmation.current?.focus();
      return;
    }
    const body = mfa ? { code: value("mfa_code").trim() } : {
      username: value("username"), password: value("password"),
      ...(setup ? { setup_code: value("setup_code").trim() } : {}),
    };
    setBusy(true);
    setError("");
    try {
      const result = await request(`auth/${mfa ? "mfa" : setup ? "setup" : "login"}`,
        z.object({ mfa_required: z.boolean().optional() }), { method: "POST", body: JSON.stringify(body) });
      form.reset();
      setVisible(false);
      if (result.mfa_required) setMfa(true);
      else refresh();
    } catch (cause) {
      setError((cause as Error).message);
    } finally { setBusy(false); }
  }

  async function restart() {
    try {
      await request("auth/logout", z.unknown(), { method: "POST" });
      setMfa(false);
      setError("");
      refresh();
    } catch (cause) { setError((cause as Error).message); }
  }

  return <main className="login-page">
    <section className="login-card" aria-labelledby="login-title">
      <div className="login-scene" aria-hidden="true" />
      <div className="login-content">
        <div className="login-header">
          <DockBrand/>
          <div className="login-options">
          <button type="button" className="login-language" lang={english?"ko":"en"}
            aria-label={english?"한국어로 전환":"EN · Switch to English"} onClick={()=>{
            chooseEnglish(!english);
            try { localStorage.setItem(languageKey,english?"ko":"en"); } catch { /* In-memory choice */ }
          }}><Languages size={15}/>{english?"한":"EN"}</button>
          <button className="login-theme" role="switch" aria-label={tr("다크 모드")} aria-checked={dark} onClick={toggleTheme}>{dark ? <Sun size={18} /> : <Moon size={18}/>}</button>
          </div>
        </div>
        <h1 id="login-title">{tr(mfa ? "2단계 인증" : setup ? "나만의 Dock을 시작해요" : "다시 오신 걸 환영해요")}</h1>
        <p className="login-description">{tr(mfa ? "인증 앱의 코드 또는 저장한 복구 코드를 입력하세요." : setup ? "관리자 계정을 만들고 나만의 공간을 준비하세요." : !passwordEnabled ? "연결된 SSO 계정으로 로그인하세요." : "로그인하면 내 북마크와 위젯을 볼 수 있어요.")}</p>
        {reason && !mfa && <p className="login-reason" role="status"><Info size={16}/>{tr(reason)}</p>}
        {showForm && <form className="login-form" onSubmit={submit}>
          {mfa ? <label className="login-field">{tr("인증 코드 또는 복구 코드")}<input ref={code} name="mfa_code" autoCapitalize="none" spellCheck={false} autoComplete="one-time-code" required maxLength={128} disabled={busy} placeholder={tr("6자리 코드 또는 복구 코드")} /></label> : <>
            {setup && <label className="login-field">{tr("최초 설정 코드")}<input name="setup_code" type="password" autoComplete="off" required maxLength={256} disabled={busy} placeholder={tr("서버 관리자가 받은 설정 코드")} /></label>}
            <label className="login-field">{tr("아이디")}<span className="login-input"><UserRound size={18}/><input name="username" autoComplete="username" required maxLength={64} placeholder={tr("아이디를 입력하세요")} disabled={busy} autoCapitalize="none" spellCheck="false"/></span></label>
            <label className="login-field" htmlFor="password">{tr("비밀번호")}<span className="login-input password-field"><LockKeyhole size={18}/><input id="password" onKeyDown={e=>setCaps(e.getModifierState("CapsLock"))}
              onKeyUp={e=>setCaps(e.getModifierState("CapsLock"))} onBlur={()=>setCaps(false)} name="password" type={visible ? "text" : "password"} autoComplete={setup ? "new-password" : "current-password"} required minLength={setup ? 12 : 1} maxLength={256} placeholder={tr(setup ? "12자 이상 입력하세요" : "비밀번호를 입력하세요")} disabled={busy}/><button type="button" aria-label={tr(visible ? "비밀번호 숨기기" : "비밀번호 보기")} aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button></span></label>
            {caps && <small className="login-caps" role="status"><ArrowBigUpDash size={14}/>{tr("Caps Lock이 켜져 있습니다.")}</small>}
            {setup && <label className="login-field">{tr("비밀번호 확인")}<input ref={confirmation} name="password_confirmation" type="password" autoComplete="new-password" required minLength={12} maxLength={256} disabled={busy} placeholder={tr("비밀번호를 다시 입력하세요")}/></label>}
          </>}
          {error && <p className="login-error" role="alert">{translatedError(error,0)}</p>}
          <button className="login-submit" disabled={busy}>{tr(busy ? "확인하는 중…" : mfa ? "인증하고 로그인" : setup ? "계정 만들고 시작하기" : "로그인")}<ArrowRight size={18}/></button>
          {!setup&&!mfa&&passwordEnabled&&supportsPasskeys()&&<button type="button" className="login-alternative" disabled={busy} onClick={async()=>{
            setBusy(true);setError("")
            try {const result=await passkeyLogin();if(result.mfa_required)setMfa(true);else refresh()}
            catch(e){setError(passkeyIssue(e))}
            finally{setBusy(false)}
          }}>{tr("패스키로 로그인")}</button>}
          {mfa && <button className="login-alternative" type="button" disabled={busy} onClick={restart}>{tr("처음부터 로그인")}</button>}
        </form>}
        {sso && passwordEnabled && <div className="login-divider">{tr("또는 SSO 계정으로")}</div>}
        {!showForm && (error || !sso) && <p className="login-error login-sso-error" role="alert">{translatedError(error || "SSO 연결을 사용할 수 없습니다. 서버 관리자에게 문의해 주세요.",0)}</p>}
        {sso && <a className={passwordEnabled ? "login-sso" : "login-sso login-sso-primary"} href={appUrl("api/auth/oidc/login")}><KeyRound size={17}/>{english ? "Continue with "+label : /로그인\s*$/.test(label) ? label : label + "로 로그인"}</a>}
      </div>
    </section>
  </main>;
}
