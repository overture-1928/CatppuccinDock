import { api } from "../../../shared/lib/api";
import { remote } from "../../dock/center/Bridge";
const post = (path, data = {}) => api(path, { method: "POST", body: JSON.stringify(data) });
const base = (s) => "integrations/proxmox/" + encodeURIComponent(s.id);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function inventory(s) {
  if (!s) throw Error("실행 서버 연결을 확인하세요.");
  if (s.provider !== "proxmox") return remote(s.id, "containers");
  const c = await post(base(s) + "/refresh");
  if (c.error) throw Error(c.error);
  return {
    controls: true,
    rows: (c.data?.guests || []).filter((v) => !v.template).map((v) => ({ ...v, state: v.status })),
  };
}
export async function readTarget(s, key) {
  const data = await inventory(s);
  const exact = data.rows.find((v) => v.id === key),
    byName = data.rows.filter((v) => v.name === key);
  if (!exact && byName.length > 1) throw Error("이름이 중복됩니다. 실행 대상 ID를 지정하세요.");
  const row = exact || byName[0];
  if (!row) throw Error("실행 대상을 찾지 못했습니다.");
  return {
    row,
    params: { item: row.id, confirm: row.name, revision: data.revision },
    controls: data.controls,
  };
}
export async function operate(s, t, action) {
  if (!t.controls) throw Error("연결에서 관리자 제어를 허용하세요.");
  if (s.provider !== "proxmox") return remote(s.id, action, t.params);
  const path = base(s);
  const intent = await post(path + "/intents", {
    resource: t.row.id,
    action: { stop: "shutdown", restart: "reboot" }[action] || action,
    parameters: {},
  });
  const {confirmText} = await import("../../../shared/core/confirm.js");
  const typed = await confirmText(intent.target + " · " + intent.label + " 실행 확인", intent.confirmation);
  if (!typed || typed !== intent.confirmation) throw Error("실행을 취소했습니다.");
  return post(path + "/execute", { intent: intent.intent, confirmation: typed });
}
export async function waitReady(s, target, stop, signal, monitor = "") {
  for (let i = 0; i < 30; i++) {
    await sleep(s.provider === "proxmox" ? 4000 : 2200);
    signal.throwIfAborted();
    const t = await readTarget(s, target);
    const ready = stop
      ? ["stopped", "exited", "created"].includes(t.row.state)
      : t.row.state === "running" && !/unhealthy|health: starting/i.test(t.row.status || "");
    if (!ready) continue;
    if (!stop && monitor) {
      const check = await post("bookmark-status/refresh", { bookmark_ids: [monitor] });
      if (check.statuses[monitor]?.state !== "up") continue;
    }
    signal.throwIfAborted();
    return;
  }
  throw Error("준비 시간 초과 · 상태와 가용성 감시를 확인하세요.");
}
