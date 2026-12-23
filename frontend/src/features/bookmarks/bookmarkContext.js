import { analyzeBookmarkUrl } from "./bookmarkUrls.js";
import { markdownLink } from "./collections.js";
import { textMatcher } from "../../shared/lib/textMatcher.js";

// Locations are based on the stored URL, even if a network rule rewrites a link when it opens.
export function bookmarkPlaces(tabs, link, aliases = {}) {
  const family = aliases[link.id];
  const locations = [], targets = [];
  let current;
  for (const tab of tabs) for (const group of tab.categories) {
    const path = tab.name + " / " + group.name;
    let hasAlias = false;
    for (const item of group.links) {
      const source = item.id === link.id;
      const alias = !!family && aliases[item.id] === family;
      if (alias) hasAlias = true;
      if (source) current = { id: item.id, path, name: item.name };
      else if (alias || item.url === link.url)
        locations.push({ id: item.id, path, name: item.name, alias });
    }
    if (group.id !== link.category_id)
      targets.push({ id: group.id, path, count: group.links.length, hasAlias });
  }
  return { locations: current ? [current, ...locations] : locations, targets };
}

export function locationMatches(rows, query) {
  const match = textMatcher(query);
  return rows.filter(row => match([row.path, row.name].join(" ")));
}

// Both forms are explicit: never rewrite a saved URL or clean a protected query.
export function copyFormats(link, url) {
  const info = analyzeBookmarkUrl(url);
  const formats = [];
  if (url !== link.url) formats.push({kind:"stored", text:link.url});
  if (info?.removed.length) formats.push({kind:"clean", text:info.cleaned, count:info.removed.length});
  if (info && !info.restricted) {
    formats.push({kind:"markdown", text:markdownLink({name:link.name, url:info.href})});
  }
  formats.push({kind:"title", text:link.name});
  return formats;
}
