import {ask} from "../../../shared/core/confirm";
import {region as displayLocale} from "../../../shared/lib/locale.js";
import {tr} from "../../../shared/lib/locale.js";
import { useEffect, useState } from "react";
import { api } from "../../../shared/lib/api";
const send = (path, data = {}, method = "POST") =>
  api("auth/passkeys/" + path, { method, body: JSON.stringify(data) });
export const supportsPasskeys = () =>
  !!(
    window.isSecureContext &&
    window.PublicKeyCredential?.parseRequestOptionsFromJSON &&
    window.PublicKeyCredential?.parseCreationOptionsFromJSON
  );
async function perform(register, fields) {
  const { ticket, options } = await send(register ? "register" : "challenge", fields);
  const credential = register
    ? await navigator.credentials.create({
        publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
      })
    : await navigator.credentials.get({
        publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
      });
  if (!credential) throw Error("인증이 취소되었습니다.");
  return send(register ? "confirm" : "login", { ticket, response: credential.toJSON() });
}
export async function passkeyLogin() {
  return perform(false, {});
}
export function passkeyIssue(e) {
  if (e.name === "NotAllowedError" || e.name === "AbortError")
    return "패스키 인증이 취소되었거나 시간이 초과되었습니다.";
  if (e.name === "InvalidStateError") return "기기에 이미 등록한 패스키가 있습니다.";
  if (e.name === "SecurityError") return "등록된 포털 주소에서 다시 시도하세요.";
  return e.message;
}
export default function Passkeys() {
  const [list, set] = useState(null),
    [busy, wait] = useState(false),
    [message, say] = useState(""),
    [password, enter] = useState(""),
    [name, type] = useState("");
  const load = async () => set(await api("auth/passkeys"));
  useEffect(() => {
    load().catch((e) => say(e.message));
  }, []);
  async function change(id) {
    if (!password) {
      say("현재 비밀번호를 입력하세요.");
      return;
    }
    if (id && !await ask("이 패스키의 포털 로그인을 해제할까요?")) return;
    wait(true);
    say("");
    try {
      if (id) await send(id, { password }, "DELETE");
      else await perform(true, { name: name.trim(), password });
      await load();
      say(id ? "패스키를 해제했습니다." : "패스키를 등록했습니다.");
      type("");
    } catch (e) {
      say(passkeyIssue(e));
    } finally {
      enter("");
      wait(false);
    }
  }
  if (!list?.allowed && !list?.items?.length) {
    if ((!list && !message) || new URLSearchParams(location.search).get("anchor")!=="passkeys") return null;
    return <div className="settings-card" data-settings-anchor="passkeys" role="status">
      <h2>{tr("패스키")}</h2>
      <p className="settings-description">{message || tr("이 계정에서는 패스키를 등록할 수 없습니다.")}</p>
    </div>;
  }
  return (
    <section className="settings-card passkey-card" data-settings-anchor="passkeys">
      <h2>{tr("패스키")}</h2>
      <p className="settings-description">{tr("이 기기의 생체 인증 또는 PIN으로 로그인합니다. 설정한 2단계 인증은 유지됩니다.")}</p>
      <div className="settings-form credential-fields">
        <label>
          {tr("현재 비밀번호")}
          <input
            type="password"
            autoComplete="current-password"
            placeholder={tr("현재 비밀번호")}
            disabled={busy}
            value={password}
            maxLength={256}
            onChange={(e) => enter(e.target.value)}
          />
        </label>
        <label>
          {tr("패스키 이름")}
          <input
            value={name}
            disabled={busy}
            autoComplete="off"
            maxLength={60}
            onChange={(e) => type(e.target.value)}
            placeholder={tr("개인 노트북")}
          />
        </label>
        <button
          type="button"
          className="primary-button"
          disabled={busy || !password || !name.trim() || !list.allowed || !supportsPasskeys()}
          onClick={() => change()}
        >
          {tr("패스키 등록")}
        </button>
      </div>
      {!supportsPasskeys() && <p>{tr("HTTPS와 패스키를 지원하는 브라우저에서 등록하세요.")}</p>}
      {list.items.map((v) => (
        <div key={v.id} className="credential-item">
          <strong>{v.name}</strong>
          <small>
            {v.last ? tr("최근 사용") : tr("등록")}
            {" "}{new Date((v.last || v.created) * 1000).toLocaleDateString(displayLocale())}
          </small>
          <button type="button" disabled={busy} className="secondary-button" onClick={() => change(v.id)}>
            {tr("등록 해제")}
          </button>
        </div>
      ))}
      {message && <p role="status" className="form-notice">{message}</p>}
    </section>
  );
}
