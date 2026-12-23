import type { LucideIcon } from "lucide-react";
import { z } from "zod";
import type { ComponentType, ReactNode } from "react";

const choices = z.record(z.string(), z.string()).nullable();
const scalar = z.object({
  type: z.enum(["integer", "number", "string", "boolean"]),
  title: z.string().optional(), default: z.union([z.number(), z.string(), z.boolean()]).optional(),
  minimum: z.number().optional(), maximum: z.number().optional(),
  minLength: z.number().optional(), maxLength: z.number().optional(),
  format: z.enum(["uri", "url", "date"]).optional(), enum: z.array(z.string()).optional(),
});
type ObjectField = { title?: string; type: "object"; properties: Record<string, Field>; default?: Record<string, unknown> };
type ArrayField = { title?: string; type: "array"; items: Field; default?: unknown[]; minItems?: number; maxItems?: number };
export type Field = z.infer<typeof scalar> | ObjectField | ArrayField;

const field: z.ZodType<Field> = z.lazy(() => z.union([
  scalar,
  z.object({
    type: z.literal("object"), title: z.string().optional(), properties: z.record(z.string(), field),
    default: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    type: z.literal("array"), title: z.string().optional(), items: field, default: z.array(z.unknown()).optional(),
    minItems: z.number().optional(), maxItems: z.number().optional(),
  }),
]));

// Only resolve local Pydantic definitions. Ignore remote and recursive schemas.
function inlineDefinitions(input: unknown) {
  if (!input || typeof input !== "object") return input;
  const defs = ("$defs" in input ? input.$defs : {}) as Record<string, unknown>;
  let remaining = 512;
  function visit(node: unknown, depth: number): unknown {
    if (--remaining < 0 || depth > 12 || !node || typeof node !== "object") return null;
    const raw = node as Record<string, unknown>;
    // Nullable model references and list items from optional Pydantic fields.
    if (Array.isArray(raw.anyOf) && raw.anyOf.length === 2 && raw.anyOf.some(v=>v?.type==="null")) {
      const variant = raw.anyOf.find(v=>v?.type!=="null");
      if (!variant || typeof variant !== "object") return null;
      const overrides = {...raw};
      delete overrides.anyOf;
      if (overrides.default === null) delete overrides.default;
      return visit({...variant, ...overrides}, depth+1);
    }
    if (typeof raw.$ref === "string") {
      const key = raw.$ref.match(/^#\/\$defs\/([a-zA-Z0-9_.-]+)$/)?.[1];
      if (!key || !defs || !Object.hasOwn(defs, key)) return null;
      const overrides = { ...raw };
      delete overrides.$ref;
      return visit({ ...defs[key] as object, ...overrides }, depth + 1);
    }
    // Pydantic emits dictionaries with literal keys as propertyNames + additionalProperties.
    const names = (raw.propertyNames as {enum?:unknown} | undefined)?.enum;
    if (raw.type === "object" && Array.isArray(names) && names.length <= 8 &&
        names.every(k => typeof k === "string" && /^[\p{L}0-9_-]{1,32}$/u.test(k) &&
          !["constructor","prototype","__proto__"].includes(k)) && raw.additionalProperties) {
      return {...raw, properties: Object.fromEntries(names.map(k => [k, visit(raw.additionalProperties, depth + 1)]))};
    }
    if (raw.type === "array") return { ...raw, items: visit(raw.items, depth + 1) };
    if (raw.properties && typeof raw.properties === "object") {
      return { ...raw, properties: Object.fromEntries(Object.entries(raw.properties).map(([k, v]) => [k, visit(v, depth + 1)])) };
    }
    return raw;
  }
  return visit(input, 0);
}

export const definition = z.object({
  module: z.string(), module_name: z.string(), name: z.string(), version: z.number(),
  schema_version: z.number(), size: z.tuple([z.int().min(3).max(12), z.int().min(3).max(12)]),
  connections: choices, sources: choices,
  options: z.preprocess(inlineDefinitions, z.object({ properties: z.record(z.string(), field) })),
});
export const catalogSchema = z.record(z.string(), z.unknown()).transform(entries => {
  const valid: Record<string, Definition> = Object.create(null);
  for (const [type, raw] of Object.entries(entries)) {
    const result = definition.safeParse(raw);
    if (result.success && type.startsWith(result.data.module + ".")) valid[type] = result.data;
  }
  return valid;
});
const instance = z.object({
  id: z.string().nullable(), title: z.string(), widget_type: z.string(),
  schema_version: z.number(), enabled: z.boolean(),
  source_id: z.string().nullable(), integration_id: z.string().nullable(),
  config: z.record(z.string(), z.unknown()),
  layout: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
});
export const dashboardSchema = z.object({ widgets: z.array(instance), revision: z.string() });
export type Instance = z.infer<typeof instance>;
export type Definition = z.infer<typeof definition>;
export type Summary = {
  fields: Record<string, string>;
  values: (value: unknown, item: Instance) => Record<string, ReactNode> | string | null;
};
export type FieldEditorProps = {
  field: Field; value: unknown; change: (value: unknown) => void;
  connectionId: string; widgets: Instance[];
};
export type DesignerProps = {
  item: Instance | null; seed?: Instance; widgets: Instance[]; catalog: Record<string, Definition>;
  bookmark: boolean; saving: boolean; error?: string;
  save: (item: Instance) => void; back: () => void; remove?: () => void;
};
export type Renderer = {
  designer?: ComponentType<DesignerProps>;
  minRows?: (item:Instance, width:number, row:number) => number;
  icon?: LucideIcon;
  description?: string;
  summary?: Summary;
  compact?: (value: unknown, item: Instance) => ReactNode;
  fieldEditors?: Record<string, ComponentType<FieldEditorProps>>;
  schemaVersion: number;
  render: (value: unknown, item: Instance) => ReactNode;
} & ({ local: true } | {
  local?: false;
  dataKey: (item: Instance) => string;
  load: (item: Instance, signal: AbortSignal, previous?: unknown) => Promise<unknown>;
});
export type Module = { id: string; version: number; widgets: Record<string, Renderer> };
