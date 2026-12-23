import {recovering} from "../dock/navigation/runtime"
import { useNavigate, useSearchParams } from "react-router";
import type { ReadingCards } from "./widgetNavigation";
import { refreshable } from "./readingPolicy";
import { useCallback, useEffect, useState } from "react";
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import { request } from "../../shared/core/api";
import { stored, remember } from "../../shared/core/storage";
import type {NoteDraft} from "./NoteField";
import type { Picker } from "./Editor";
import { useBookmarkGrid, type GridUndo } from "./useBookmarkGrid";
import { catalogOptions } from "./catalog";
import { dashboardSchema } from "./contracts";

export function useDashboard(owner: string, personal: boolean, device="", onGridChange?:(change:GridUndo)=>void) {
  const client = useQueryClient();
  const bookmarks = useBookmarkGrid(owner,device,onGridChange);
  const catalog = useQuery(catalogOptions(owner));
  const [noteDraft,keepDraft]=useState<NoteDraft>();
  const [placedTile,setPlacedTile]=useState("");
  const [intent, setIntent] = useState<{action:"open"|"edit"|"locate";id:string}|{action:"note"}|{action:"create";picker:Picker}>();
  const readingKey = ["reading",owner];
  const [pauseUntil, setPauseUntil] = useState(0);
  useEffect(() => {
    if (!pauseUntil) return;
    const timer = window.setTimeout(() => {
      setPauseUntil(0);
      void client.refetchQueries({
        queryKey: ["reading", owner], type: "active",
        predicate: q => q.meta?.dockReading === true && refreshable(q),
      }, {cancelRefetch:false});
    }, Math.max(0, pauseUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [pauseUntil, client, owner]);
  function pause(minutes: number) {
    setPauseUntil(Date.now() + minutes * 60000);
  }
  const [readingCards] = useState<ReadingCards>(() => new Map());
  function retryFailed(hash?: string) {
    return client.refetchQueries({
      queryKey: readingKey, type: "active",
      predicate: q => (!hash || q.queryHash === hash) && refreshable(q, true),
    }, {cancelRefetch:false});
  }
  const fetching = useIsFetching({queryKey:readingKey});
  const path = "dashboard/layout";
  const queryKey = ["dashboard", owner];
  const dashboard = useQuery({
    queryKey, queryFn: ({ signal }) => request(path, dashboardSchema, { signal }),
  });
  const key = "dock:view:" + owner;
  const [selection, setSelection] = useState(() => recovering()||new URLSearchParams(location.search).has("dockTab")?"bookmarks":stored(key));
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const target = personal ? params.get("app") : null;
  const view = target ? (target === "calendar" ? "today" : "tools") : selection === "widgets" || (selection === "today" && personal) ? selection : "bookmarks";
  const selectView = useCallback((next: "widgets" | "today" | "bookmarks") => {
    // The calendar reads day and record when its lazy view mounts. Re-selecting
    // that tab must not erase the deep link while its data is still loading.
    if (target && !(target === "calendar" && next === "today")) navigate("/");
    setSelection(next);
    if(!recovering())remember(key, next);
  }, [key, target, navigate]);
  const showWidgets = useCallback((show: boolean) => selectView(show ? "widgets" : "bookmarks"), [selectView]);
  const hasRemote = dashboard.data?.widgets.some(w=>w.enabled && (w.widget_type==="personal.app" || !w.widget_type.startsWith("personal.")));
  function refresh() {
    const refreshReading = client.refetchQueries({queryKey:readingKey, type:"active", predicate:q=>refreshable(q)}, {cancelRefetch:false});
    if (view !== "widgets") return refreshReading;
    return Promise.all([refreshReading,client.refetchQueries({queryKey:["workspace",owner],type:"active"},{cancelRefetch:false})]);
  }
  return {noteDraft,keepDraft,placedTile,setPlacedTile,pause, pauseUntil, readingCards, retryFailed, bookmarks, target, intent, setIntent, catalog, refresh, fetching, hasRemote, queryKey, path, dashboard, count: dashboard.data?.widgets.length ?? 0, visible: view === "widgets", view, selectView, showWidgets };
}
