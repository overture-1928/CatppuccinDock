import {tr} from "../lib/locale"
import { z } from "zod";
import { api } from "../lib/api.js";

export async function request<T>(path: string, schema: z.ZodType<T>, options?: RequestInit): Promise<T> {
  const data: unknown = await api(path, options);
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error(tr("서버 응답 형식을 확인하세요."));
  return parsed.data;
}

export const sessionSchema = z.object({
  authenticated: z.boolean(),
  account_context: z.string().nullish(),
  username: z.string().nullable(),
  role: z.string().nullable(),
  setup_required: z.boolean(),
  mfa_required: z.boolean(),
  sso_enabled: z.boolean(),
  password_login_enabled: z.boolean(),
  sso_label: z.string(),
});
export type Session = z.infer<typeof sessionSchema>;
