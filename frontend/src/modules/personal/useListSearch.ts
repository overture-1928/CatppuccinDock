import { useEffect, useRef } from "react";

// A second Find while the input is focused is left to the browser.
export function useListSearch() {
  const search = useRef<HTMLInputElement>(null);
  useEffect(()=>{
    function find(e: KeyboardEvent) {
      const input = search.current;
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase()!=="f" || e.defaultPrevented || e.isComposing ||
        e.altKey || e.shiftKey || !input?.getClientRects().length || input.closest("[inert]") ||
        document.querySelector("dialog[open]") || document.activeElement===input) return;
      e.preventDefault();
      input.closest("section")?.scrollTo(0,0);
      input.focus();
      input.select();
    }
    document.addEventListener("keydown",find);
    return ()=>document.removeEventListener("keydown",find);
  },[]);
  return search;
}
