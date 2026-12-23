import { textMatcher } from "../../shared/lib/textMatcher.js";

export const recoveryLimit = 100;

// An earlier move and a later deletion may refer to the same bookmark.
// The selection belongs to a particular history entry, even after refresh.
export function recoveryRows(rows) {
  return rows.map(row=>({
    ...row, bookmark:row.id, id:row.entry+"/"+row.id,
    text:[row.name,row.site,row.location,row.current].join(" "),
  }));
}

export function recoveryMatches(rows, {mode, query, filter, entry}, now) {
  const match = textMatcher(query);
  return rows.filter(r=>r.mode===mode && (!entry || r.entry===entry) && match(r.text) && (
    !filter || (filter==="expiry" && r.expires-now<=7*86400) ||
    (filter==="orphan" && !r.original) || (filter==="available" && !r.blocked) ||
    (filter==="favorite" && r.favorite) || (filter==="saved" && r.saved)
  ));
}

export function recoverySelection(rows, ids) {
  if (!ids.length) return [];
  const byId = new Map(rows.filter(r=>!r.blocked).map(r=>[r.id,r]));
  const selected = [];
  const unique = new Set();
  for (const key of ids) {
    const row = byId.get(key);
    if (row && !unique.has(row.bookmark)) {
      selected.push(row);
      unique.add(row.bookmark);
    }
    if (selected.length===recoveryLimit) break;
  }
  return selected;
}
