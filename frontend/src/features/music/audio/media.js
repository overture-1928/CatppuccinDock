import { useEffect, useRef } from "react";
import { api } from "../../../shared/lib/api";
export function useStats(enabled, track, playing, version) {
  const session = useRef(null);
  useEffect(() => {
    if (!enabled || !track || !playing) return;
    if (session.current?.version !== version || session.current?.id !== track.id)
      session.current = { version, id: track.id, first: true };
    const entry = session.current;
    let last = performance.now();
    function report() {
      const seconds = Math.min(65, Math.floor((performance.now() - last) / 1000));
      if (seconds < 1) return;
      last += seconds * 1000;
      const body = {
        title: track.title.slice(0, 240),
        artist: (track.artist || "").slice(0, 160),
        seconds,
        start: entry.first,
      };
      entry.first = false;
      api("hub/pulse/listens", { method: "POST", body: JSON.stringify(body), keepalive: true }).catch(
        () => {},
      );
    }
    const timer = setInterval(report, 30000);
    window.addEventListener("pagehide", report);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", report);
      report();
    };
  }, [enabled, track, playing, version]);
}
export function useFade(sleep, controls, volume) {
  useEffect(() => {
    if (!sleep) return;
    let base = volume,
      paused = false;
    const change = (value) => {
      const player = controls.current;
      if (!player) return;
      if (typeof player.volume === "function") player.volume(value);
      else player.volume = value / 100;
    };
    function tick() {
      const player = controls.current,
        left = sleep.until - Date.now();
      if (!player || paused || left > sleep.fade) return;
      if (base == null) base = player.volume * 100;
      if (left <= 0) {
        player.pause();
        paused = true;
        change(base);
      } else change(Math.min(base, (base * left) / sleep.fade));
    }
    tick();
    const timer = setInterval(tick, 300);
    return () => {
      clearInterval(timer);
      if (base != null) change(base);
    };
  }, [sleep, controls, volume]);
}
