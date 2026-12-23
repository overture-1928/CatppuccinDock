// History is independent of the order shown in the library.
export function createShuffle(random = Math.random) {
  let cycle = new Set(), trail = [], future = [], members = "";
  function reset() {
    cycle = new Set();
    trail = [];
    future = [];
    members = "";
  }
  function select(rows, current, direction = 1, wrap = true, allowed = rows) {
    const index = new Map(rows.map(row => [row.id, row]));
    const signature = [...index.keys()].sort().join("|");
    if (members !== signature) {
      reset();
      members = signature;
    }
    const id = current?.id;
    if (direction < 0) {
      const previous = trail.pop();
      if (!previous) return current;
      future.push(id);
      return index.get(previous);
    }
    cycle.add(id);
    let next = future.pop();
    if(next&&!allowed.some(t=>t.id===next))next=undefined;
    if (!next) {
      let remaining = allowed.filter(row => !cycle.has(row.id));
      if (!remaining.length) {
        if (!wrap) return;
        cycle.clear();
        remaining = allowed.length > 1 ? allowed.filter(row => row.id !== id) : allowed;
      }
      next = remaining[Math.floor(random() * remaining.length)]?.id;
    }
    if (!next) return;
    cycle.add(next);
    if (index.has(id)) trail.push(id);
    if (trail.length > 500) trail.shift();
    return index.get(next);
  }
  function remaining(rows,current,allowed=rows){
    const same=members===rows.map(row=>row.id).sort().join("|");
    return allowed.filter(row=>row.id!==current?.id&&(!same||future.includes(row.id)||!cycle.has(row.id)));
  }
  return { select, reset, remaining };
}

export function playlistDelta(list, remote) {
  const local = new Set(list.tracks.map(t => t.id));
  const incoming = new Map(remote.tracks.map(t => [t.id, t]));
  const previous = new Set(list.imported);
  return {
    added: [...incoming.values()].filter(t => !local.has(t.id)),
    // A truncated response cannot prove a removal. Never flag locally added songs.
    removed: remote.more || list.youtube_list !== remote.id ? [] :
      list.tracks.filter(t => previous.has(t.id) && !incoming.has(t.id)),
  };
}
export function applyDelta(list, remote, keys) {
  const { added, removed } = playlistDelta(list, remote);
  const drop = new Set(removed.filter(t => keys.has(t.id)).map(t => t.id));
  const take = added.filter(t => keys.has(t.id));
  const tracks = [...list.tracks.filter(t => !drop.has(t.id)), ...take];
  const tracked = list.youtube_list === remote.id ? (list.imported || []) : [];
  const managed = new Set([...tracked, ...take.map(t => t.id)]);
  return { ...list, youtube_list: remote.id, tracks,
    imported: tracks.filter(t => managed.has(t.id)).map(t => t.id) };
}

