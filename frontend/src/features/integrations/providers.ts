import { extended } from "../../modules/sources/list";
import { z } from "zod";
import type { LucideIcon } from "lucide-react";

export type Service = {
  name: string;
  icon: LucideIcon;
  description: string;
  placeholder: string;
  statusPage?: boolean;
} & ({ auth: "none" } | { auth: "optional-bearer" | "basic" | "api-key" | "proxmox"; secret: string });

// Match the module's directory name, never a path supplied by an account.
const bundled = import.meta.glob<Service>("../../modules/*/service.ts", { eager: true, import: "default" });
export const services: Record<string, Service> = Object.assign(Object.create(null),extended);
for (const [path, service] of Object.entries(bundled)) {
  const id = path.split("/").at(-2)!;
  services[id] = service;
}

export const connection = z.object({
  diagnosis: z.object({
    kind:z.string(), retry_in:z.number(), last_good:z.number().nullable(),
  }).optional(),
  id: z.string(), has_token: z.boolean(), checked_at: z.number().nullable(), error: z.string(),
  config: z.object({
    name: z.string(), base_url: z.string(), enabled: z.boolean(), allow_private: z.boolean(),
    manage:z.boolean().optional(), scope:z.string().optional(),bearer: z.boolean().optional(), username: z.string().optional(), slug: z.string().optional(),
  }),
});
export type Server = z.infer<typeof connection>;
