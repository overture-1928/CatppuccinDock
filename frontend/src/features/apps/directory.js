// Keep the sort order of the toolbar and the filtered directory identical.
// Pins removed by an update, and duplicates from older clients, are ignored.
export function readPins(catalog, ids) {
  const known = new Map(catalog.map(item => [item.id, item]));
  return [...new Set(ids)].flatMap(id => known.has(id) ? [known.get(id)] : []);
}

export function orderPins(pins, ordered) {
  const selected = new Set(ordered);
  const next = readPins(pins, ordered);
  if(next.length !== ordered.length) return pins;
  let index = 0;
  return pins.map(pin => selected.has(pin.id) ? next[index++] : pin);
}

export function savedApps(catalog, index) {
  return catalog.filter(app => index[app.id]?.count > 0)
    .sort((a,b) => index[b.id].updated - index[a.id].updated);
}
