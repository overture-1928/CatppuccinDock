import { textMatcher } from "../../shared/lib/textMatcher.js";

// Keep original indices for keyboard shortcuts and the dock's tab selection.
export function searchTabs(tabs, query) {
  const match = textMatcher(query);
  return tabs.flatMap((tab,index)=>{
    if (!query.trim() || match(tab.name)) return [{tab,index}];
    for (const category of tab.categories) {
      const path = tab.name + " " + category.name;
      if (match(path)) return [{tab,index,category,hint:category.name}];
      for (const link of category.links) {
        let host = "";
        try { host = new URL(link.url).hostname; } catch { /* Local shortcuts can be relative. */ }
        if (match(path + " " + link.name + " " + host))
          return [{tab,index,category,hint:category.name + " › " + link.name}];
      }
    }
    return [];
  });
}
