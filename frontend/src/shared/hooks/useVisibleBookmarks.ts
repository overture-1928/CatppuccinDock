import { useEffect, useState, type RefObject } from "react";
import { api } from "../lib/api.js";
import type { Status } from "../ui/ServiceStatus";

export function useVisibleBookmarks(root: RefObject<HTMLElement | null>, layout: string) {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    const visible = new Set<Element>();
    // The edge of a folded row may still intersect the preview. Recheck its
    // inert state when a page changes even if it never crossed the boundary.
    function publish() {
      const next = [
        ...new Set(
          [...visible]
            .filter((item) => item.isConnected && !item.closest("[inert]"))
            .map((item) => item.getAttribute("data-bookmark-id")!)
            .filter(Boolean),
        ),
      ];
      setIds((old) => (old.length === next.length && old.every((id, i) => id === next[i]) ? old : next));
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      publish();
    });
    setIds([]);
    // The bookmark pane can mount after the lazy grid, or move to a new layout.
    const selector = ".startpage-content [data-bookmark-id]";
    const panel = root.current?.querySelector(".startpage-panel");
    panel?.querySelectorAll(selector).forEach((node) => observer.observe(node));
    const mounts = new MutationObserver((changes) => {
      for (const change of changes)
        for (const node of change.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(selector)) observer.observe(node);
          node.querySelectorAll(selector).forEach((link) => observer.observe(link));
        }
      if (changes.some((change) => change.type === "attributes")) publish();
    });
    if (panel) mounts.observe(panel, { childList: true, subtree: true, attributeFilter: ["inert"] });
    return () => {
      mounts.disconnect();
      observer.disconnect();
    };
  }, [root, layout]);
  return ids;
}

export function useBookmarkStatus(ids: string[], enabled: boolean, paused=false) {
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  useEffect(() => {
    if (!enabled || paused || !ids.length) return;
    let timer: number, request: AbortController | undefined;
    function schedule(delay: number) {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(load, delay);
    }
    async function load() {
      const controller = new AbortController();
      request = controller;
      let refreshing = false;
      try {
        for (let i = 0; i < ids.length; i += 200) {
          const batch = ids.slice(i, i + 200);
          const result = await api("bookmark-status/refresh", {
            method: "POST",
            body: JSON.stringify({ bookmark_ids: batch }),
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          setStatuses((current) => {
            const next = { ...current };
            for (const id of batch) {
              if (result.statuses[id]) next[id] = result.statuses[id];
              else delete next[id];
            }
            return next;
          });
          refreshing ||= result.refreshing;
        }
      } catch {
        /* Keep the most recent status during transient network errors. */
      } finally {
        if (!controller.signal.aborted) schedule(refreshing ? 1500 : 60_000);
      }
    }
    function stop() {
      clearTimeout(timer);
      request?.abort();
    }
    function resume() {
      if (document.hidden) stop();
      else schedule(0);
    }
    schedule(120);
    document.addEventListener("visibilitychange", resume);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", resume);
    };
  }, [ids, enabled, paused]);
  return enabled ? statuses : {};
}
