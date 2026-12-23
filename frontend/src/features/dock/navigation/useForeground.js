import { useEffect, useRef } from "react";
import { write } from "../center/useHub";
import { stored, remember } from "../../../shared/core/storage";

import {eventService} from "../../operations/monitoring/analysis";
export function useForeground(h,maintenance) {
  const muted=useRef();
  muted.current=e=>maintenance&&maintenance[eventService(e,h.services||[])?.id]>Date.now();
  const enabled =
    h.ready &&
    h.settings.extra?.localNotify &&
    h.desk.prefs?.utility.primary_delay &&
    !h.forge.masked &&
    !h.shield;
  const open = useRef(h.setPanel);
  useEffect(() => {
    open.current = h.setPanel;
  }, [h.setPanel]);
  const { owner, remoteId } = h;
  useEffect(() => {
    if (!enabled || !("Notification" in window) || Notification.permission !== "granted") return;
    const key = "dock:foreground:" + owner;
    const device = stored(key) || remoteId;
    remember(key, device);
    let closed = false,
      busy = false,
      touched = false,
      lastTouch = 0;
    const shown = new Set();
    async function pulse() {
      if (closed || busy) return;
      busy = true;
      const interaction = touched;
      touched = false;
      try {
        const result = await write("delivery/pulse", { device, touched: interaction });
        if (closed) return;
        const delivered = [];
        for (const e of result.items) {
          if (!shown.has(e.id)&&!muted.current(e)) {
            const box = new Notification("CatppuccinDock", { body: e.message, tag: e.id });
            box.onclick = () => {
              if (!closed) {
                window.focus();
                open.current("알림");
              }
              box.close();
            };
            shown.add(e.id);
            if (shown.size > 300) shown.delete(shown.values().next().value);
          }
          delivered.push(e.id);
        }
        if (delivered.length && !closed) await write("delivery/pulse", { device, delivered });
      } catch {
        touched ||= interaction;
      } finally {
        busy = false;
      }
    }
    function poll() {
      if (navigator.locks?.request)
        navigator.locks
          .request(key, { ifAvailable: true }, (lock) => (lock ? pulse() : undefined))
          .catch(() => pulse());
      else pulse();
    }
    function touch() {
      touched = true;
      if (Date.now() - lastTouch > 3000) {
        lastTouch = Date.now();
        poll();
      }
    }
    poll();
    const timer = setInterval(poll, 8000);
    window.addEventListener("focus", touch);
    window.addEventListener("pointerdown", touch);
    window.addEventListener("keydown", touch);
    return () => {
      closed = true;
      clearInterval(timer);
      window.removeEventListener("focus", touch);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
    };
  }, [owner, enabled, remoteId]);
}
