import { queryOptions } from "@tanstack/react-query";
import { request } from "../../shared/core/api";
import { catalogSchema } from "./contracts";

export function catalogOptions(owner: string) {
  return queryOptions({
    queryKey: ["catalog", owner],
    queryFn: ({ signal }) => request("dashboard/catalog", catalogSchema, { signal }),
    staleTime: 30_000,
  });
}
