// Use the canonical URLs from the server preview. A different folder can supply
// the label for the same URL, but only one row per URL may be submitted.
export function importable(row) {
  return !row.existing && !row.restricted;
}

export function selectImports(previous, rows, check, replace = false) {
  const next = new Map(previous);
  for (const row of rows) {
    if (!importable(row)) continue;
    if (check) {
      if (replace || !next.has(row.url)) next.set(row.url, row.id);
    } else if (next.get(row.url) === row.id) next.delete(row.url);
  }
  return next;
}

export function importSummary(rows, visible, selection) {
  const checked = row => selection.get(row.url) === row.id;
  const count = visible.filter(checked).length;
  const available = new Set(visible.filter(importable).map(row => row.url));
  return {
    count, hidden: selection.size - count,
    canAdd: [...available].some(url=>!selection.has(url)),
    total: new Set(rows.filter(importable).map(row => row.url)).size,
  };
}
