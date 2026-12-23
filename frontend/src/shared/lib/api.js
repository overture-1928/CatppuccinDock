import {translatedError} from "./locale.js"
import { appUrl } from "./navigation.js";
import {accountFetch, announceLogout, bindAccount} from "./accountRequests.js";
import { clearDrafts } from "./draftStorage.js";

const inflight=new Map()
export function setApiAccount(context) {
  inflight.clear();
  bindAccount(context);
}
export async function api(path, options = {}) {
  const read=(!options.method||options.method==="GET")&&!path.startsWith("auth/")&&!options.headers&&!options.signal&&!options.body&&Object.keys(options).every(k=>k==="method")
  if(!read){
    if(options.method&&options.method!=="GET"&&!["search/suggestions","hub/remote/"].some(v=>path.startsWith(v)))inflight.clear()
    return send(path,options)
  }
  if(inflight.has(path))return structuredClone(await inflight.get(path))
  const result=send(path,options)
  inflight.set(path,result)
  try{return await result}finally{if(inflight.get(path)===result)inflight.delete(path)}
}

async function send(path, options) {
  const response = await accountFetch(appUrl(`api/${path}`), {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
    headers: { "Content-Type": "application/json", "X-CatppuccinDock": "1", ...options.headers },
  });
  let data = {};
  if (response.status !== 204 && response.status !== 205) {
    try {
      data = await response.json();
    } catch (cause) {
      if (cause?.name==="AbortError") throw cause;
      if (response.ok) {
        const message = path.startsWith("auth/") ? "인증 서버 응답을 확인할 수 없습니다. 잠시 후 다시 시도하세요."
          : "서버 응답을 확인할 수 없습니다. 다시 불러와 변경 사항을 확인하세요.";
        throw new Error(translatedError(message,response.status),{cause});
      }
    }
  }
  if (!response.ok) {
    const error = new Error(translatedError(typeof data?.detail === "string" ? data.detail : "요청을 처리하지 못했어요. 입력 내용을 확인해 주세요.",response.status));
    error.status = response.status;
    const issue = response.headers.get("X-Dock-Issue");
    if (issue) {
      error.issue = issue;
      const wait = Number(response.headers.get("Retry-After"));
      if (wait > 0 && wait <= 60) error.retryAfter = Date.now() + wait * 1000;
    }
    throw error;
  }
  if (path === 'auth/logout') announceLogout();
  return data;
}

export async function logout() {
  await api("auth/logout", { method: "POST" });
  clearDrafts();
  window.location.replace(appUrl("login/"));
}
