import { useEffect } from "react";
export function useTransport(active, playing, actions, controls, hidden) {
  useEffect(() => {
    if (!active || hidden) return;
    const seek = (n) => {
      const current = controls.current;
      if (current?.length()) current.seek(Math.max(0, Math.min(current.length(), current.position() + n)));
    };
    const shortcuts = {
      Space: "togglePlayback",
      KeyM: "mute",
      ArrowUp: () => actions.current.louder(),
      ArrowDown: () => actions.current.quieter(),
      KeyN: "next",
      KeyP: "previous",
      ArrowLeft: () => seek(-10),
      ArrowRight: () => seek(10),
    };
    const key = (e) => {
      if (
        !e.target.closest?.(".music") ||
        e.target.closest("input,textarea,select,[contenteditable],dialog") ||
        e.isComposing ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.defaultPrevented
      )
        return;
      if (e.code === "Space" && e.target.closest("button,a")) return;
      const fn = shortcuts[e.code];
      if (!fn) return;
      e.preventDefault();
      if (typeof fn === "function") fn();
      else if (!e.repeat) actions.current[fn]();
    };
    document.addEventListener("keydown", key);
    const session = navigator.mediaSession;
    const handlers = {
      play: () => actions.current.play(),
      pause: () => actions.current.pause(),
      previoustrack: () => actions.current.previous(),
      nexttrack: () => actions.current.next(),
      seekbackward: (v) => seek(-(v.seekOffset || 10)),
      seekforward: (v) => seek(v.seekOffset || 10),
      seekto: (v) => controls.current?.seek(v.seekTime),
    };
    if (session) {
      const supported = [];
      for (const [k, fn] of Object.entries(handlers))
        try {
          session.setActionHandler(k, fn);
          supported.push(k);
        } catch {
          /* Unsupported hardware action. */
        }
      if (window.MediaMetadata)
        session.metadata = new MediaMetadata({ title: active.title, artist: active.artist || "" });
      session.playbackState = playing ? "playing" : "paused";
      return () => {
        document.removeEventListener("keydown", key);
        for (const k of supported) session.setActionHandler(k, null);
        session.metadata = null;
        session.playbackState = "none";
      };
    }
    return () => document.removeEventListener("keydown", key);
  }, [active, playing, actions, controls, hidden]);
}
