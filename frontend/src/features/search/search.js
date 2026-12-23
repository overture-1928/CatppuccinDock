import { fold, shorthand, textMatcher } from "../../shared/lib/textMatcher.js";
import { bookmarkColor } from '../bookmarks/bookmarkColors.js';

export function suggestionProvider(engine) {
  return ['g', 'd', 'y'].includes(engine) ? engine : null;
}

export function parseQuery(input, engines, defaultEngine) {
  const value = input.trim();
  const [prefix, ...rest] = value.split(/\s+/);
  const explicit = prefix.startsWith('!') && Object.hasOwn(engines, prefix.slice(1));
  return { query: explicit ? rest.join(' ') : value, engine: explicit ? prefix.slice(1) : defaultEngine, explicit };
}

export function isUrl(value) {
  return /^https?:\/\//i.test(value) || /^www\./i.test(value)
    || /^([\w-]+\.)+[a-z]{2,}([/:?#].*)?$/i.test(value)
    || /^localhost(:\d+)?([/].*)?$/i.test(value)
    || /^(\d{1,3}\.){3}\d{1,3}(:\d+)?([/].*)?$/.test(value);
}

// Keep private excerpts out of ordinary search and the bookmark objects themselves.
export function noteExcerpt(text, query) {
  const line = text.normalize("NFKC").replace(/\s+/g, " ").trim();
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const lower = line.toLocaleLowerCase();
  let start = 0, end = 0;
  for (const term of terms) {
    const pos = lower.indexOf(term);
    if (pos >= 0) {
      start = pos;
      end = pos + term.length;
      break;
    }
    if (!/^[ᄀ-ᄒ]+$/.test(term)) continue;
    const compact = shorthand(line);
    const at = compact.indexOf(term);
    if (at < 0) continue;
    const positions = [...line.matchAll(/\S/g)];
    start = positions[at].index;
    end = positions[at + term.length - 1].index + 1;
    break;
  }
  const left = Math.max(0, start-14), right = Math.min(line.length, end+54);
  return {before:(left ? "…" : "")+line.slice(left,start), match:line.slice(start,end), after:line.slice(end,right)+(right<line.length ? "…" : "")};
}

const indexByLink = new WeakMap();
export function findBookmarks(tabs, input, notes = null) {
  const query = fold(input);
  const matches = textMatcher(input);
  const found = [];
  for (const tab of tabs) for (const category of tab.categories) for (const [index, link] of category.links.entries()) {
    const tags=(link.tags??[]).join(" #");
    let record=indexByLink.get(link);
    if(!record||record.title!==link.name||record.href!==link.url||record.tab!==tab.name||record.group!==category.name||record.tags!==tags){
      const name=fold(link.name),url=fold(link.url);
      record={title:link.name,href:link.url,tab:tab.name,group:category.name,tags,name,url,
        context:fold([name,url,tab.name,category.name,tags?"#"+tags:""].join(" "))};
      indexByLink.set(link,record);
    }
    const {name,url,context}=record;
    const note = notes?.[link.id]?.trim();
    if (notes ? !note || !matches(note) : !matches(context,record)) continue;
    const score = query ? (name === query ? 5 : name.startsWith(query) ? 4 : name.includes(query) ? 3 : url.includes(query) ? 2 : 1) : 0;
    found.push({ ...link, displayColor: bookmarkColor(link, index), tabId: tab.id, categoryId: category.id, tabName: tab.name, categoryName: category.name, score: notes ? (query && fold(note).startsWith(query) ? 2 : 1) : score });
  }
  return found.sort((a,b) => b.score - a.score);
}

export function webUrl(engines, engine, query) {
  return engines[engine][0] + encodeURIComponent(query);
}
