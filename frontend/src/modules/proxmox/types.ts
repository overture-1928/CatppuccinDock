import type { actionLabels, columnLabels, sectionLabels } from "../../features/integrations/proxmox.js";

export type Layout = {
  sections: { id: keyof typeof sectionLabels; visible: boolean; width: string }[];
  columns: (keyof typeof columnLabels)[];
  metrics: string[];
  bookmark_ids: string[];
};

export type Action = keyof typeof actionLabels;
export type Task = {
  id: string;
  state: "submitting" | "running" | "ok" | "failed" | "unknown";
  action: Action;
  target: string;
  detail?: string;
  created_at: number;
};
export type Resource = {
  id: string;
  name: string;
  node: string;
  status: string;
  type: string;
  cpu: number;
  mem: number;
  maxmem: number;
  vmid?: number;
  template?: boolean;
};

export type IntentParameters = {
  value?: number | "";
  name?: string;
  newid?: number | "";
  snapname?: string;
  storage?: string;
  target?: string;
};
export type Intent = {
  intent: string;
  target: string;
  label: string;
  dangerous: boolean;
  parameters: Record<string, string | number | boolean>;
  confirmation: string;
};

export interface Connection {
  id: string;
  config: Layout & { name: string; base_url: string; enabled: boolean };
  data: {
    summary?: Record<string, unknown>;
    guests?: Resource[];
    nodes?: Resource[];
    storage?: { id: string; storage: string; node: string; disk: number; maxdisk: number }[];
  };
  error?: string | null;
  checked_at?: number | null;
  next_check: number;
  refreshing: boolean;
}
