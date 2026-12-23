import {tr} from "../../shared/lib/locale.js";
import {ResponseReview} from "../workspace/personal/Allowance"
import { ChangeImpact } from './ChangeImpact'
import {Mapping} from "../widgets/designer/Mapping"
import {api} from "../../shared/lib/api"
import { extended } from "../../modules/sources/list";
import { X } from "lucide-react";
import { Dialog } from "../../shared/core/forms";
import { ask } from "../../shared/core/confirm";
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { request } from "../../shared/core/api";
import { services, connection, type Server } from "./providers";
import "./services.css";

export function ConnectionForm({ provider, row, preset, done, cancel, inline = false, modal = false }: {
  modal?:boolean;
  provider: string; row?: Server; preset?: Partial<Server["config"]>; done: (server: Server) => void; cancel: () => void; inline?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const dirty=useRef(false);
  useLayoutEffect(()=>{
    const el=dialog.current;
    if(!el)return;
    el.showModal();
    el.querySelector<HTMLInputElement>("input[name=name]")?.focus();
    return ()=>el.close();
  },[]);
  const service = services[provider];
  const extra=extended[provider];
  const config = row?.config ?? preset;
  const client = useQueryClient();
  const [path,setPath]=useState(config?.scope||"")
  const discover=useMutation({mutationFn:async(form:HTMLFormElement)=>{
    const fields=new FormData(form)
    const token=bearer?fields.get("token"):null
    if(row && address===config?.base_url && !token && row.config.bearer===bearer && row.config.enabled)
      return api("hub/remote/"+row.id,{method:"POST",body:JSON.stringify({action:"fields"})})
    if(bearer&&!token)throw Error("조회할 API의 인증 정보를 입력하세요.")
    return api("hub/studio/fields",{method:"POST",body:JSON.stringify({name:"JSON API",base_url:address.trim(),allow_private:fields.has("private"),token})})
  }})
  const [bearer, setBearer] = useState(!!config?.bearer);
  const [address, setAddress] = useState(config?.base_url || extra?.preset || "");
  const [username, setUsername] = useState(config?.username || "");
  const secret = service.auth === "none" || (service.auth === "optional-bearer" && !bearer) ? "" : service.secret;
  const required = !row?.has_token || address !== config?.base_url || username !== (config?.username || "") || (!!extra?.scopeLabel && path !== (config?.scope||"") && provider!=="jsonapi");
  const save = useMutation({
    mutationFn: (payload: object) => request("integrations/" + provider + (row ? "/" + row.id : ""), connection,
      { method: row ? "PUT" : "POST", body: JSON.stringify(payload) }),
    onSuccess: async server => {
      client.removeQueries({queryKey:["reading"], predicate: q => q.queryKey[2] === provider && !q.isActive()});
      await Promise.all(["settings-connections", "catalog", "services", "dashboard", "hub-feed", "dock-operations", ...(provider==="proxmox" ? ["connections"] : [])].map(key => client.invalidateQueries({queryKey:[key]})));
      done(server);
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(save.isPending)return;
    const fields = new FormData(event.currentTarget);
    const token = fields.get("token");
    save.mutate({
      name: String(fields.get("name")).trim(), base_url: address.trim(),
      allow_private: fields.has("private"), enabled: inline || fields.has("enabled"),
      ...(service.auth === "proxmox" && { token_id: fields.get("token_id"), ca_certificate:fields.get("ca_certificate"), controls:false }),
      ...(service.auth === "basic" && { username }),
      ...(service.auth === "optional-bearer" && { bearer }),
      ...(service.statusPage && { slug: fields.get("slug") }),
      ...(extra?.scopeLabel && {scope:String(fields.get("scope")).trim()}),
      ...(fields.has("manage") && {manage:true}),
      ...(token && { token }),
    });
  }
  async function dismiss(){
    if (save.isPending) return;
    if (!modal || !dirty.current || await ask(tr("저장하지 않은 연결 설정을 버릴까요?"))) cancel();
  }
  const form=<form className="settings-form service-form" onSubmit={submit} autoComplete="off"
    onChange={()=>{dirty.current=true;}}>
    <p className="settings-description">{service.description}</p>
    {row&&<ChangeImpact id={row.id}/>}
    {row&&provider!=="proxmox"&&<ResponseReview id={row.id} path={path} change={setPath}/>}
    <label>{tr("연결 이름")}<input name="name" required maxLength={80} defaultValue={config?.name ?? service.name}/></label>
    <label>서버 주소<input name="address" type="url" required placeholder={service.placeholder} value={address}
      onChange={event => setAddress(event.target.value)}/></label>
    {provider==="mapped"?<Mapping value={path} change={next=>{dirty.current=true;setPath(next);}} auth={bearer}/>:extra?.scopeLabel && <label>{extra.scopeLabel}
      {provider==="truenas"?<select name="scope" defaultValue={config?.scope || "rpc"}><option value="rpc">JSON-RPC</option><option value="rest">REST v2</option></select>:
      <input name="scope" maxLength={240} required={!extra.optional} placeholder={extra.example} value={path} onChange={e=>setPath(e.target.value)}/>}</label>}
    {provider==="jsonapi"&&<><button type="button" className="secondary-button" disabled={discover.isPending||!address} onClick={e=>discover.mutate(e.currentTarget.form!)}>API에서 필드 찾기</button>{discover.error&&<small role="alert">{discover.error.message}</small>}{discover.data&&<select aria-label="응답 필드" value={path} onChange={e=>setPath(e.target.value)}><option value="">필드 선택</option>{discover.data.rows.map((r:{name:string,state:string})=><option value={r.name} key={r.name}>{r.name} · {r.state}</option>)}</select>}</>}
    {service.statusPage && <label>상태 페이지 슬러그<input name="slug" required maxLength={100} defaultValue={config?.slug || "default"}/>
      <small>/status/home 주소라면 home을 입력하세요.</small></label>}
    {service.auth === "optional-bearer" && <label className="checkbox-label"><input type="checkbox" checked={bearer}
      onChange={event => setBearer(event.target.checked)}/>{provider==="mapped"?"API 인증 사용":"Bearer 토큰으로 인증"}</label>}
    {["kubernetes","argocd","docker","portainer","jenkins","transmission","zigbee","immich","webdav","minio","imap","karakeep","homeassistant","stirlingpdf","openwebui","mcp"].includes(provider) && <label className="checkbox-label"><input type="checkbox" name="manage" defaultChecked={config?.manage}/>{["docker","portainer"].includes(provider)?"관리자 컨테이너 제어 허용":"관리자 동작 실행 허용"} · API 인증 필수</label>}
    {service.auth === "basic" && <label>사용자 이름<input required value={username} maxLength={128} onChange={event => setUsername(event.target.value)}/></label>}
    {service.auth === "proxmox" && <>
      <label>API 토큰 ID<input name="token_id" required minLength={5} maxLength={256} placeholder="dock@pve!dashboard"/></label>
      <label>CA 인증서 (선택)<textarea name="ca_certificate" rows={2} maxLength={32768} placeholder="자체 서명 인증서를 쓰는 경우 CA 인증서를 PEM 형식으로 입력하세요."/></label>
    </>}
    {secret && <label>{provider==="mapped"?"인증 키":secret}<input type="password" name="token" autoComplete="new-password" maxLength={1024}
      placeholder={required ? "인증 정보를 입력하세요" : "비워 두면 기존 인증 정보 유지"} required={required}/>
      {row?.has_token && <small className={required?"secret-required":""}>
        {tr(required?"연결 대상이 바뀌어 인증 정보를 다시 입력해야 합니다.":"비워 두면 기존 인증 정보를 유지합니다.")}
      </small>}</label>}
    <label className="checkbox-label"><input type="checkbox" name="private" defaultChecked={config?.allow_private}/>내부 네트워크 주소 허용</label>
    {service.auth === "proxmox" && address.startsWith("http:") && <small>Proxmox는 HTTPS 주소를 입력하세요.</small>}
    {service.auth !== "proxmox" && address.startsWith("http:") && <small>HTTP는 사설망에서만 허용되며 전송 내용이 암호화되지 않습니다. HTTPS 사용을 권장합니다.</small>}
    {!inline && <label className="checkbox-label"><input type="checkbox" name="enabled" defaultChecked={config?.enabled ?? true}/>연결 활성화</label>}
    {save.error && <p role="alert" className="form-error">{save.error.message}</p>}
    <div className="inline-actions service-submit">
      <button type="button" disabled={save.isPending} className="secondary-button" onClick={dismiss}>{tr("취소")}</button>
      <button className="primary-button" disabled={save.isPending}>{save.isPending ? "저장 중…" : "연결 저장"}</button>
    </div>
  </form>;
  if(!modal)return form;
  const title=service.name+" "+tr(row?"연결 수정":"연결 추가");
  return <Dialog ref={dialog} className="editor-dialog service-editor" blocked={save.isPending}
    aria-label={title} onCancel={event=>{event.preventDefault();void dismiss();}}>
    <div className="card-heading">
      <h2>{title}</h2>
      <button className="icon-button" disabled={save.isPending} type="button" onClick={dismiss} aria-label={tr("닫기")}><X size={16}/></button>
    </div>
    {form}
  </Dialog>;
}
