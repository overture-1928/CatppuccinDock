import {ReadingPreview,ReadingVisible} from "../widgets/useWidgetReading";
import { useContext, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { OwnerContext, PortalContext } from "../../shared/core/portal";
import { api } from "../../shared/lib/api.js";
import { dayAt } from "../../shared/lib/planner.js";
import { toolStatus } from "./summary.js";
import type { Tool } from "./catalog";

export function ToolStatus({ tool, interval }: { tool: Tool; interval: number }) {
  const visible=useContext(ReadingVisible);
  const preview=useContext(ReadingPreview);
  const owner = useContext(OwnerContext);
  const page = useContext(PortalContext);
  const date = dayAt(new Date(), String(page?.clock.timezone || "Asia/Seoul"));
  const query = useQuery({
    queryKey: ["workspace", owner, tool.id],
    queryFn: ({ signal }) => api("workspace/" + tool.id, { signal }),
    staleTime: Math.min(30, Math.max(10, interval)) * 1000,
    refetchInterval: preview ? false : Math.max(10, interval) * 1000,
    enabled: visible && !!owner && !tool.local,
  });
  const status = useMemo(
    () => query.data && toolStatus(tool.id, query.data.records, date),
    [query.data, tool.id, date],
  );
  if (tool.local) return <>이 기기에서 처리</>;
  if(!query.isError&&query.data&&query.data.records?.length===0)return <span data-empty="true">{status||"항목 없음"}</span>;
  return <>{query.isError ? "조회 실패" : status || "불러오는 중…"}</>;
}
