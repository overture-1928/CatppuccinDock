import { useFormState } from "../../shared/core/forms";
import type { StartPage } from "../../shared/core/portal";
import { api } from "../../shared/lib/api.js";

// Search and the shelf both edit the live portal. Search results are copies.
export function useFavorite(portal: StartPage) {
  const state = useFormState(() => ({ busy: "", error: "", conflict: false }));
  async function toggle(id: string) {
    if (state.busy) return;
    const link = portal.tabs
      .flatMap((tab) => tab.categories.flatMap((category) => category.links))
      .find((link) => link.id === id);
    if (!link) return;
    const previous = link.favorite;
    state.conflict = false;
    state.busy = id;
    state.error = "";
    link.favorite = !previous;
    try {
      await api("bookmark-tools/" + encodeURIComponent(id) + "/favorite", {
        method: "PUT",
        body: JSON.stringify({ favorite: link.favorite }),
      });
    } catch (cause) {
      link.favorite = previous;
      state.error = (cause as Error).message;
    } finally {
      state.busy = "";
    }
  }
  async function setMany(ids: string[], favorite: boolean) {
    if (state.busy || !ids.length) return false;
    state.error = "";
    state.conflict = false;
    state.busy = "batch";
    try {
      await api("bookmark-tools/favorites", {
        method: "PUT", body: JSON.stringify({ids, favorite}),
      });
      const changed = new Set(ids);
      for (const tab of portal.tabs) for (const group of tab.categories) {
        for (const link of group.links) if (changed.has(link.id)) link.favorite = favorite;
      }
      return true;
    } catch (cause) {
      state.error = (cause as Error).message;
      state.conflict = (cause as {status?: number}).status === 409;
      return false;
    } finally {
      state.busy = "";
    }
  }
  return { state, toggle, setMany };
}

export type Favorites = ReturnType<typeof useFavorite>;
