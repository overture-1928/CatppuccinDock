import { useEffect } from "react";
import { runtime, recovering } from "../../dock/navigation/runtime";
import { deskSections } from "../../dock/panels/sections";
import { stored, remember } from "../../../shared/core/storage";
const path = (h) => "dock:upgrade:" + h.owner + ":" + h.size;
export function snapshot(h) {
  const menu = Object.fromEntries(
    Object.entries(deskSections).flatMap(([section, items]) =>
      Object.entries(items).map(([title, id]) => [id, section + " / " + title]),
    ),
  );
  return {
    build: runtime(h.owner).read().build,
    menu,
    keys: [
      ...Object.keys(h.settings),
      ...Object.keys(h.extra || {}).map((k) => "extra." + k),
      ...Object.keys(h.desk.prefs?.utility || {}).map((k) => "utility." + k),
    ],
    tiles: h.board.bookmarks.query.data?.tiles || [],
    types: Object.fromEntries(
      (h.board.dashboard.data?.widgets || []).map((w) => ["widget-" + w.id, w.widget_type]),
    ),
  };
}
export function previous(h) {
  try {
    return JSON.parse(stored(path(h)) || "{}");
  } catch {
    return {};
  }
}
export function compareRelease(a, b) {
  if (!a) return [];
  return [
    ...a.keys.filter((k) => !b.keys.includes(k)).map((k) => "사라진 설정 · " + k),
    ...Object.entries(a.menu)
      .filter(([id, label]) => b.menu[id] !== label)
      .map(([id, label]) => label + " → " + (b.menu[id] || "메뉴 없음")),
  ];
}
export function useReleaseSnapshot(h) {
  const ready =
    h.ready && !!h.desk?.prefs && !!h.board.bookmarks.query.data && !!h.board.dashboard.data && !recovering();
  useEffect(() => {
    if (!ready) return;
    const data = snapshot(h),
      old = previous(h);
    remember(
      path(h),
      JSON.stringify({ current: data, last: old?.current?.build === data.build ? old.last : old?.current }),
    );
  }, [ready, h.owner, h.size, h.board.bookmarks.query.data?.revision, h.board.dashboard.data?.revision]);
}
