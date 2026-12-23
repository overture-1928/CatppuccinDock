import { create } from "zustand";

const storageKey = "catppuccindock:theme";
type Theme = "latte" | "mocha";
type Preference = Theme | "system";
const scheme = window.matchMedia?.("(prefers-color-scheme: dark)");

function readPreference(): Preference {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === "latte" || saved === "mocha") return saved;
  } catch { /* Storage is optional. */ }
  return "system";
}

function resolve(preference: Preference): Theme {
  if (preference !== "system") return preference;
  return scheme?.matches ? "mocha" : "latte";
}

export const useThemePreference = create<Preference>(() => readPreference());
export const useTheme = create<Theme>(() => resolve(useThemePreference.getState()));
function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}
function refresh() {
  useTheme.setState(resolve(useThemePreference.getState()), true);
}
apply(useTheme.getState());
useTheme.subscribe(apply);
useThemePreference.subscribe(refresh);
scheme?.addEventListener?.("change", refresh);

export function setTheme(value: Preference) {
  if (value !== "latte" && value !== "mocha" && value !== "system") return;
  useThemePreference.setState(value, true);
  try {
    if (value === "system") localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, value);
  } catch { /* Keep this page usable. */ }
}

export function toggleTheme() {
  setTheme(useTheme.getState() === "mocha" ? "latte" : "mocha");
}

function sync() {
  useThemePreference.setState(readPreference(), true);
  refresh();
}
window.addEventListener("pageshow", sync);
window.addEventListener("storage", event => {
  if (event.key === storageKey || event.key === null) sync();
});
