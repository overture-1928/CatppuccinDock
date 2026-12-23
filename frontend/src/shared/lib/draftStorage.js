import { basePath } from "./navigation.js";

export const draftKey = "dock:app-drafts:v1:" + basePath;

export function clearDrafts() {
  try { sessionStorage.removeItem(draftKey); } catch { /* Storage is optional. */ }
}
