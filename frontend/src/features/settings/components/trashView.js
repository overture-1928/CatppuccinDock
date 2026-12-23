import { textMatcher } from "../../../shared/lib/textMatcher.js";

const restoreOrder = ["tab", "category", "bookmark", "bookmarks", "tasks", "read-later"];
export const recoverable = item => restoreOrder.includes(item.kind);
export const soon = (item, now) => item.expires_at - now <= 7*86400;

export function trashView({items, selected, kind, query, expiring, sort, reviewing, index}, now) {
  const matches = textMatcher(query);
  const picked = new Set(selected);
  const rows = items.filter(item => recoverable(item) && picked.has(item.id))
    .sort((a,b) => restoreOrder.indexOf(a.kind) - restoreOrder.indexOf(b.kind));
  const results = items.filter(item => (!kind || item.kind === kind)
    && (!expiring || soon(item, now)) && matches(item.label));
  if (sort === "expiry") results.sort((a,b) => a.expires_at - b.expires_at);
  else if (sort === "name") results.sort((a,b) => a.label.localeCompare(b.label,undefined,{numeric:true}));
  const eligible = new Set(results.filter(recoverable).map(r => r.id));
  const outside = rows.filter(r => !eligible.has(r.id)).length;
  const review = reviewing && rows.length > 0;
  const list = review ? rows : results;
  const size = 12;
  const total = Math.ceil(list.length / size);
  const page = Math.max(0, Math.min(index, total - 1));
  const slice = i => list.slice(i * size, (i + 1) * size);
  return {rows, results, eligible, outside, review, total, page,
    visible:slice(page), all:eligible.size > 0 && [...eligible].every(id => picked.has(id)),
    preview:i => ({start:i * size, count:list.length, labels:slice(i).map(r => r.label)})};
}
