import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { request } from "../../shared/core/api";
import { dashboardSchema, type Instance } from "./contracts";

const tile = z.object({
  i: z.string(),
  priority: z.string().optional(),
  deck: z.string().optional(),
  layer: z.int().optional(),
  reading: z.int().optional(),
  locked: z.boolean().optional(),
  side: z.boolean().optional(),
  footer: z.boolean().optional(),
  x: z.int(),
  y: z.int(),
  w: z.int(),
  h: z.int(),
});
const grid = z.object({ base_revision: z.string().optional(), revision: z.string(), tiles: z.array(tile) });
const result = grid.extend({ dashboard: dashboardSchema.nullable() });
export type GridUndo = { device: string; before: z.infer<typeof tile>[]; after: z.infer<typeof tile>[] };
type Input = z.infer<typeof grid> & {
  follow_common?: boolean;
  undo?: boolean;
  create?: Omit<Instance, "id">;
};

export function useBookmarkGrid(owner: string, device = "", onChange?: (action: GridUndo) => void) {
  const client = useQueryClient();
  const queryKey = ["bookmark-grid", owner, device];
  // Persist layout coordinates only, scoped to this account and browser tab.
  // Neither connection credentials nor widget contents enter sessionStorage.
  const recoveryKey = "dock:grid:unsaved:" + owner;
  const [pending, setPending] = useState<Record<string, GridUndo>>(() => {
    try {
      return z
        .record(z.string(), z.object({ device: z.string(), before: z.array(tile), after: z.array(tile) }))
        .parse(JSON.parse(sessionStorage.getItem(recoveryKey) || "{}"));
    } catch {
      return {};
    }
  });
  useEffect(() => {
    try {
      if (Object.keys(pending).length) sessionStorage.setItem(recoveryKey, JSON.stringify(pending));
      else sessionStorage.removeItem(recoveryKey);
    } catch {
      /* Private browsing may restrict storage. In-memory recovery remains available. */
    }
  }, [pending, recoveryKey]);
  function dismiss(key = device) {
    setPending((old) => {
      const next = { ...old };
      delete next[key];
      return next;
    });
  }
  const path = "dashboard/bookmarks" + (device ? "?device=" + device : "");
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => request(path, grid, { signal }),
  });
  const update = useMutation({
    mutationFn: ({ undo: _undo, ...payload }: Input) =>
      request(path, result, {
        method: "PUT",
        body: JSON.stringify({ base_revision: query.data?.base_revision, ...payload }),
      }),
    onMutate: () => ({ key: queryKey, before: query.data?.tiles }),
    onSuccess: async ({ dashboard, revision, tiles, base_revision }, input, previous) => {
      const savedKey = previous?.key ?? queryKey;
      if (!input.follow_common && !input.undo && previous?.before)
        onChange?.({ device: savedKey[2], before: previous.before, after: tiles });
      await client.cancelQueries({ queryKey: savedKey });
      if (dashboard) {
        await client.cancelQueries({ queryKey: ["dashboard", owner] });
        client.setQueryData(["dashboard", owner], dashboard);
      }
      client.setQueryData(savedKey, { revision, tiles, base_revision });
      void client.invalidateQueries({ queryKey: ["dock-operations", owner] });
      if (!savedKey[2])
        void client.invalidateQueries({
          queryKey: ["bookmark-grid", owner],
          predicate: (q) => !!q.queryKey[2],
        });
    },
    onError: async (error, input, previous) => {
      if (
        "status" in error &&
        error.status === 409 &&
        previous?.before &&
        !input.create &&
        !input.undo &&
        !input.follow_common
      ) {
        const key = previous.key[2];
        setPending((old) => ({
          ...old,
          [key]: { device: key, before: previous.before!, after: input.tiles },
        }));
      }
      await Promise.all(
        [previous?.key ?? queryKey, ["dashboard", owner]].map((key) =>
          client.invalidateQueries({ queryKey: key }),
        ),
      );
    },
  });
  return { query, update, conflict: pending[device], dismiss };
}
