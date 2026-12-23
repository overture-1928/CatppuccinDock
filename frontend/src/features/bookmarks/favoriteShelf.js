// Unranked bookmarks follow the saved positions in their normal portal order.
// Entries that disappeared or are no longer shared never produce placeholder links.
export function favoriteRows(links, order = [], tabId) {
  const available = new Map();
  for (const link of links) {
    if (link.favorite && (!tabId || link.tabId === tabId)) available.set(link.id, link);
  }
  const rows = [];
  for (const id of order) {
    const row = available.get(id);
    if (row) {
      rows.push(row);
      available.delete(id);
    }
  }
  return rows.concat([...available.values()]);
}

// Only move slots that were actually shown in this tab or search.
export function reorderFavorites(rows, visibleIds) {
  const moved = new Set(visibleIds);
  if (moved.size !== visibleIds.length) return null;
  let index = 0;
  const order = rows.map(row => moved.has(row.id) ? visibleIds[index++] : row.id);
  return index === moved.size ? order : null;
}

export function stepFavorite(ids, from, key) {
  const target = { ArrowUp:from-1, ArrowDown:from+1, Home:0, End:ids.length-1 }[key];
  if (!Number.isInteger(target) || from < 0 || from >= ids.length ||
      target < 0 || target >= ids.length || target === from) return null;
  const copy = ids.slice();
  copy.splice(target, 0, ...copy.splice(from,1));
  return copy;
}
