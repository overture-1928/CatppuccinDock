import {jelly} from "../../dock/panels/logic"
import {sourceKey} from "../../workspace/media/playlist"
import { useRef, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { stored, remember } from "../../../shared/core/storage";
import { api } from "../../../shared/lib/api";

export function usePositions(h, enabled = true) {
  return useQuery({
    queryKey: ["playback", h.owner],
    queryFn: () => api("hub/orbit/continue"),
    enabled: h.ready && enabled,
    staleTime: 5000,
    refetchInterval: 60000,
  });
}
export function mark(item, position, length, remove = false) {
  if (!Number.isFinite(position) || position < 0 || !item?.id) return Promise.resolve();
  return api("hub/orbit/continue", {
    method: "PUT",
    keepalive: true,
    body: JSON.stringify({
      id: item.id,
      title: item.title.slice(0, 240),
      kind: item.kind,
      remove,
      position: Math.round(position),
      length: Number.isFinite(length) ? Math.round(length) : 0,
    }),
  });
}
export function useMediaEvents(item, external) {
  const remember = useRef(0);
  const save = (audio, force = false) => {
    if (!item || external || audio.currentTime < 1) return;
    if (!force && Date.now() - remember.current < 12000) return;
    remember.current = Date.now();
    mark(item, audio.currentTime, audio.duration).catch(() => {});
  };
  return {
    onLoadedMetadata: (e) => {
      if (item?.position > 0 && item.position < e.currentTarget.duration)
        e.currentTarget.currentTime = item.position;
    },
    onTimeUpdate: (e) => save(e.currentTarget),
    onPause: (e) => save(e.currentTarget, true),
    onEnded: () => {
      if (item && !external) mark(item, 0, 0).catch(() => {});
    },
  };
}
export function scoreTracks(catalog, liked, usage, hour, mode) {
  const daypart = Math.floor(hour / 6);
  return catalog
    .map((t) => {
      const stats = usage[t.id] || {},
        likes = liked.some((v) => v.id === t.id),
        plays = stats.plays || 0,
        skips = stats.skips || 0,
        match = stats.hours?.[daypart] || 0;
      const value = (likes ? 6 : 0) + 2 * Math.log1p(plays) + match * 2 - skips * 3;
      return {
        ...t,
        rank: mode === "발견" ? -plays - skips * 2 : mode === "자주 듣는 곡" ? plays - skips : value,
        reason: (likes ? "좋아요 · " : "") + "재생 " + plays + " · 건너뜀 " + skips + " · 이 시간대 " + match,
      };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 30);
}
export function useTaste(owner, active, playing, version, clock, controls, sync, paused,groups=[]) {
  const key = "dock:listens:" + owner;
  const [items, update] = useState(() => {
    try {
      return JSON.parse(stored(key)) || {};
    } catch {
      return {};
    }
  });
  const state = useRef({}),
    current = useRef(null);
  current.current = { active, clock, controls, sync, paused };
  function count(skip = false) {
    const { active: t, clock } = current.current;
    const id=sourceKey(t)
    if (!t || (t.file&&!groups.some(g=>g.keys.includes(id)))) return;
    const hour = Math.floor(+clock.slice(0, 2) / 6);
    update((old) => {
      const prev = old[id] || { plays: 0, skips: 0, hours: [0, 0, 0, 0] };
      const hours = [...prev.hours];
      if (!skip) hours[hour]++;
      return Object.fromEntries(
        Object.entries({
          ...old,
          [id]: {
            hours,
            plays: prev.plays + Number(!skip),
            skips: prev.skips + Number(skip),
            at: Date.now(),
          },
        })
          .sort((a, b) => b[1].at - a[1].at)
          .slice(0, 400),
      );
    });
  }
  useEffect(() => {
    remember(key, JSON.stringify(items));
  }, [key, items]);
  useEffect(() => {
    if (playing && active && state.current.version !== version) {
      state.current = { version, at: Date.now() };
      count();
    }
    if (paused || !playing || !active || active.file || (!sync && !jelly(active.id))) return;
    const controller = controls.current;
    const save = () => {
      if (current.current.paused) return;
      const pos = controller?.position?.(),
        len = controller?.length?.();
      if (pos > 1)
        mark({ ...active, kind: jelly(active.id) ? "audio" : "youtube" }, pos, len).catch(
          () => {},
        );
    };
    const timer = setInterval(save, 15000);
    window.addEventListener("pagehide", save);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [playing, active, version, controls, sync, paused]);
  return {
    items,
    clear: () => update({}),
    skip: () => {
      const c = controls.current;
      if (state.current.version === version && c && c.position() < Math.max((c.length() || 0) * 0.7, 10))
        count(true);
    },
  };
}
