// The preview describes the current directory. The server still decides access.
export function audience(link, users, groups) {
  if (!link.published) return [];
  const direct = new Set(link.user_ids);
  const selectedGroups = new Set(link.group_ids);
  const fromGroup = new Map();
  if (link.access_mode === "restricted") {
    for (const group of groups) {
      if (!selectedGroups.has(group.id)) continue;
      for (const id of group.user_ids) {
        if (!fromGroup.has(id)) fromGroup.set(id, []);
        fromGroup.get(id).push(group.name);
      }
    }
  }
  return users.flatMap(user => {
    if (!user.active) return [];
    const admin = user.role === "admin";
    const all = link.access_mode !== "restricted";
    const via = fromGroup.get(user.id) ?? [];
    if (!all && !admin && !direct.has(user.id) && !via.length) return [];
    return [{id:user.id, name:user.username, admin, all, direct:direct.has(user.id), via}];
  });
}

export function selectionDiff(before, after) {
  const initial = new Set(before);
  const next = new Set(after);
  return {
    added: [...next].filter(id=>!initial.has(id)),
    removed: [...initial].filter(id=>!next.has(id)),
  };
}

export function toggleResults(selected, results) {
  const ids = new Set(results.filter(row=>!row.added).map(row=>row.id));
  const current = new Set(selected);
  return [...ids].every(id=>current.has(id))
    ? selected.filter(id=>!ids.has(id))
    : [...new Set([...selected, ...ids])];
}

export function remainingSelection(selected, refreshed) {
  const allowed = new Set(refreshed.filter(row=>!row.added).map(row=>row.id));
  return selected.filter(id=>allowed.has(id));
}
