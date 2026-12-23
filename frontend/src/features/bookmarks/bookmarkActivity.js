import { useLayoutEffect, useState } from "react";
import { api } from "../../shared/lib/api.js";
import { basePath } from "../../shared/lib/navigation.js";

// All bookmark entry points (including search, shortcuts and middle-click) share this gate.
let paused = false;
export const visitsPaused = () => paused;
export function useVisitPause(owner) {
  const key = "dock:visits-paused:" + basePath + ":" + owner;
  const [value, set] = useState(() => {
    try { return sessionStorage.getItem(key) === "1"; }
    catch { return false; }
  });
  useLayoutEffect(() => {
    paused = value;
    return () => { paused = false; };
  }, [value]);
  function change(next) {
    set(next);
    try {
      if (next) sessionStorage.setItem(key, "1");
      else sessionStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }
  return { paused: value, change };
}

const pending = new Set();
export function recordBookmarkVisit(id, event) {
  if (paused || (event && event.type === "auxclick" && event.button !== 1)) return;
  window.dispatchEvent(new CustomEvent("dock:bookmark-visited", { detail: { id } }));
  const request = api("bookmark-tools/" + encodeURIComponent(id) + "/visit", {
    method: "POST", keepalive: true,
  }).catch(() => {});
  pending.add(request);
  request.finally(() => pending.delete(request));
}

export async function loadVisits(signal) {
  await Promise.all(pending);
  return api("bookmark-tools/recent", { signal });
}
