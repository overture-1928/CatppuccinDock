// Only move actual draggable items. Hidden and conditional entries still
// occupy positions in the server layout, even when the switcher is off.
export function reorderVisible(layout, visible, next) {
  const moving = new Set(visible);
  if (next.length !== moving.size || new Set(next).size !== moving.size ||
      next.some(id => !moving.has(id))) return null;
  let offset = 0;
  const order = layout.map(id => moving.has(id) ? next[offset++] : id);
  return offset === moving.size ? order : null;
}

export function snapshot({order, hidden, personal_hidden}) {
  return {order:[...order], hidden:[...(personal_hidden ?? hidden)]};
}

export function sameLayout(left, right) {
  return left.order.length === right.order.length && left.order.every((key,i)=>key===right.order[i]) &&
    left.hidden.length === right.hidden.length && left.hidden.every(key=>right.hidden.includes(key));
}

export function moveItem(order, key, direction) {
  const index = order.indexOf(key);
  if (index < 0) return order;
  const target = direction === "Home" ? 0 : direction === "End" ? order.length - 1 : index + direction;
  if (target < 0 || target >= order.length || index === target) return order;
  const next = [...order];
  next.splice(index,1);
  next.splice(target,0,key);
  return next;
}

// A metric can be added or removed while editing the default layout.
// Rebase the draft and its undo points without dropping new entries.
export function matchInventory(draft, saved) {
  const keys = new Set(saved.order);
  const known = new Set(draft.order);
  const hidden = new Set(draft.hidden);
  const order = [...draft.order.filter(key=>keys.has(key)), ...saved.order.filter(key=>!known.has(key))];
  return {order, hidden:order.filter(key=>known.has(key) ? hidden.has(key) : saved.hidden.includes(key))};
}

export function historyStep(history, before, after, direction) {
  const {past, future}=history;
  if (sameLayout(before,after)) return history;
  return {
    past: direction==="undo" ? past.slice(0,-1) : [...past.slice(-19),before],
    future: direction==="undo" ? [...future, before] : direction==="redo" ? future.slice(0,-1) : [],
  };
}

export function metricStatus(item, now) {
  if (!item.enabled) return "paused";
  if (item.result?.available === false || item.result?.detail && !item.result.available) return "error";
  if (!item.checked_at) return "pending";
  if (now-item.checked_at > Math.max(180,item.interval*3)) return "stale";
  if (!item.result?.available) return "pending";
  return item.display === "status" && item.result.state === "down" ? "down" : "ready";
}


export function metricSeries(points = []) {
  const values=points.filter(Number.isFinite);
  const count=values.length;
  if (!count) return {segments:[],count,missing:points.length};
  const min=Math.min(...values), max=Math.max(...values);
  const average=values.reduce((sum,v)=>sum+v/count,0);
  const segments=[];
  let current;
  points.forEach((value,index)=>{
    if (!Number.isFinite(value)) {
      current=null;
      return;
    }
    if (!current) {
      current=[];
      segments.push(current);
    }
    const x=points.length===1 ? 32 : index/(points.length-1)*62+1;
    const y=min===max ? 12 : 21-(value-min)/(max-min)*18;
    current.push([+x.toFixed(2),+y.toFixed(2)]);
  });
  return {segments,count,min,max,average,missing:points.length-count};
}

