import {adapters} from "../../modules/sources/renderers";
import { Boxes } from "lucide-react";
import { services } from "../integrations/providers";
import type { Module, Renderer, Definition } from "./contracts";

const modules = import.meta.glob<Module>("../../modules/*/module.tsx", { eager: true, import: "default" });
const entries = new Map<string, { module: Module; renderer: Renderer }>();
const ids = new Set<string>();
for (const module of [...Object.values(modules),...adapters]) {
  if (ids.has(module.id)) throw new Error(`Duplicate module: ${module.id}`);
  ids.add(module.id);
  for (const [key, renderer] of Object.entries(module.widgets)) {
    if (!key.startsWith(module.id + ".") || entries.has(key)) throw new Error(`Invalid widget: ${key}`);
    entries.set(key, { module, renderer });
  }
}

export function resolve(type: string, spec?: Definition) {
  const entry = entries.get(type);
  if (entry && spec && entry.module.id === spec.module && entry.module.version === spec.version &&
      entry.renderer.schemaVersion === spec.schema_version) return entry.renderer;
}

export function widgetIcon(type: string, spec: Definition, grouped = false) {
  const serviceIcon = services[spec.module]?.icon;
  return (!grouped && resolve(type, spec)?.icon) || serviceIcon || Boxes;
}
