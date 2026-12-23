import {appUrl, basePath} from "./navigation.js";
import {tr} from "./locale.js";

const channel = "dock:sign-out:" + basePath;
let context = "";
let activeListener;
let generation = 0;

export function bindAccount(value) {
  generation++;
  context = value || "";
}

export function onOtherLogout(callback) {
  const receive = event => {
    if (event.key === channel && event.newValue) callback();
  };
  window.addEventListener("storage",receive);
  let listener;
  try {
    listener = new BroadcastChannel(channel);
    activeListener = listener;
    listener.onmessage = event => { if(event.data==="logout") callback(); };
  } catch { /* Browser storage events are the fallback. */ }
  return () => {
    if (activeListener === listener) activeListener = undefined;
    listener?.close();
    window.removeEventListener("storage",receive);
  };
}

export function announceLogout() {
  try {
    const sender = activeListener ?? new BroadcastChannel(channel);
    sender.postMessage("logout");
    if (sender !== activeListener) sender.close();
  } catch {
    try {
      localStorage.setItem(channel,String(Date.now()));
      localStorage.removeItem(channel);
    } catch { /* Focus and session polling still recheck the server. */ }
  }
}

// Account context is a precondition, not a login credential. It also covers
// binary file requests which cannot go through the JSON parser.
export async function accountFetch(url,options={}) {
  const origin = appUrl("api/");
  if (!url.startsWith(origin)) throw Error(tr("요청 주소를 확인하세요."));
  const path = url.slice(origin.length);
  const auth = /^auth\/(?:status|login|setup|mfa|passkeys\/(?:login|challenge))(?:\?|$)/.test(path);
  const started = generation;
  const headers = new Headers(options.headers);
  if (!auth && context) headers.set("X-Dock-Context",context);
  const response = await fetch(url,{...options,headers});
  if (!auth) {
    if (started !== generation) throw new DOMException("Session changed","AbortError");
    if (response.status===401 || (response.status===409 && response.headers.get("X-Dock-Issue")==="account-changed")) {
      window.dispatchEvent(new Event("dock:session-expired"));
    }
  }
  return response;
}
