/**
 * Pack in reading order. Each tile rests on the floor or another tile,
 * so the grid's vertical compactor won't move a later tile above it.
 * @param {Array<{id:string|null, layout:{x:number,y:number,w:number,h:number}}>} rows
 */
export function arrangeWidgets(rows) {
  const floor = Array(12).fill(0);
  let lastX = -1, lastY = 0;
  return rows.map(({ id, layout: { w, h } }) => {
    let x = 0, y = Infinity;
    for (let start = 0; start <= 12 - w; start++) {
      const top = Math.max(...floor.slice(start, start + w));
      if (top < lastY || (top === lastY && start <= lastX) || top >= y) continue;
      x = start;
      y = top;
    }
    floor.fill(y + h, x, x + w);
    lastX = x;
    lastY = y;
    return { id, layout: { x, y, w, h } };
  });
}

/**
 * @template T
 * @param {T[]} rows
 * @param {number} index
 * @param {number} destination
 */
export function moveWidget(rows, index, destination) {
  if (index === destination || index < 0 || destination < 0 || index >= rows.length || destination >= rows.length)
    return rows;
  const next = rows.slice();
  next.splice(destination, 0, ...next.splice(index, 1));
  return next;
}
