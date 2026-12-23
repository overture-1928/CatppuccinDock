import { z } from "zod";
import { createContext } from "react";

export const bookmark = z.looseObject({
  id: z.string(), name: z.string(), url: z.string(), icon: z.string(), category_id: z.string(), position: z.number(), favorite: z.boolean(), managed: z.boolean(),
  icon_color: z.string().nullish(),
});
const group = z.looseObject({ position: z.number(), tab_id: z.string(), id: z.string(), name: z.string(), links: z.array(bookmark) });
const attribution = z.object({
  page_url: z.string(), title: z.string().nullish(), author: z.string().nullish(),
  license: z.string().nullish(), license_url: z.string().nullish(),
});
const tab = z.looseObject({
  position: z.number(), background_source: attribution.nullish().catch(null),
  id: z.string(), name: z.string(), background_id: z.string().nullish(), categories: z.array(group),
});
export const portal = z.looseObject({
  tabs: z.array(tab).min(1), recentBookmarks: z.array(z.string()).optional(),
  clock: z.record(z.string(), z.unknown()), openLastVisitedTab: z.boolean().optional(),
  animationMode: z.string().optional(), tabAnimation: z.boolean().optional(),
});
export type StartPage = z.infer<typeof portal>;
export type Bookmark = z.infer<typeof bookmark>;
export type DockItem =
  | { kind: "tab"; item: StartPage["tabs"][number] }
  | { kind: "category"; item: StartPage["tabs"][number]["categories"][number] }
  | { kind: "bookmark"; item: Bookmark };
export const OwnerContext = createContext("");
export const PortalContext = createContext<StartPage | null>(null);
export const bookmarkStatuses = z.record(z.string(), z.object({
  state:z.string(), detail:z.string().nullish(), checked_at:z.number().nullish(),
  http_status:z.number().nullish(), refreshing:z.boolean().optional(),
  change:z.string().optional(), median_ms:z.number().optional(), elapsed_ms:z.number().optional(),
}));
