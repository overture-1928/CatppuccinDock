// Compare geometry and display flags separately. A resize on one screen
// should not undo another screen's independent footer or lock change.
const parts = [["x", "y", "w", "h"], ["locked"], ["footer"], ["priority"], ["deck"], ["layer"], ["reading"]];
const samePart = (a, b, part) => part.every((k) => (a[k] ?? false) === (b[k] ?? false));
const same = (a, b) => (a && b ? parts.every((p) => samePart(a, b, p)) : a === b);
const index = (rows) => new Map(rows.map((t) => [t.i, t]));
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function differences(current, target, base) {
  const present = index(current),
    wanted = index(target),
    initial = base && index(base),
    changes = [];
  const ids = initial
    ? new Set([...initial.keys(), ...wanted.keys()])
    : new Set([...present.keys(), ...wanted.keys()]);
  for (const id of ids) {
    const before = initial?.get(id),
      local = wanted.get(id),
      remote = present.get(id);
    if (same(local, remote) || (initial && same(local, before))) continue;
    let conflict = !!initial && !same(remote, before);
    let next = local;
    if (local && remote && before) {
      next = { ...remote };
      conflict = false;
      for (const part of parts) {
        if (samePart(local, before, part)) continue;
        if (!samePart(remote, before, part) && !samePart(local, remote, part)) conflict = true;
        for (const k of part) {
          if (local[k] == null) delete next[k];
          else next[k] = local[k];
        }
      }
    }
    if (!same(next, remote))
      changes.push({ id, remote, next, conflict, action: !next ? "제거" : !remote ? "추가" : "변경" });
  }
  return changes;
}

// Keep unrelated cards in place. If the restored position is occupied,
// move the incoming card down and show the adjustment in the preview.
export function previewChanges(current, changes, chosen) {
  const picked = changes.filter((c) => chosen.includes(c.id));
  const moving = picked.filter((c) => c.next && (!c.remote || !samePart(c.remote, c.next, parts[0])));
  const result = index(current);
  const shifted = [];
  for (const c of picked) {
    if (!c.next || moving.includes(c)) result.delete(c.id);
    else result.set(c.id, c.next);
  }
  for (const c of moving.sort((a, b) => a.next.y - b.next.y || a.next.x - b.next.x)) {
    const tile = { ...c.next };
    const occupied = [...result.values()].sort((a, b) => a.y - b.y);
    for (const other of occupied) if (!tile.layer && overlaps(tile, other)) tile.y = other.y + other.h;
    if (tile.y !== c.next.y) shifted.push(c.id);
    result.set(c.id, tile);
  }
  return { tiles: [...result.values()].sort((a, b) => a.y - b.y || a.x - b.x), shifted };
}
