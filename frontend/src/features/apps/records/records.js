import { textMatcher } from "../../../shared/lib/textMatcher.js";

export function readListOptions(value) {
  try {
    const saved=JSON.parse(value);
    const pins=Array.isArray(saved?.pins) ? saved.pins.filter(id=>typeof id==="string" && id) : [];
    return {compact:saved?.compact===true,pins:[...new Set(pins)],...orderOptions(saved)};
  } catch {
    return {compact:false,pins:[]};
  }
}

// Keep the original order and exclude internal ids and historical revisions.
export function searchableRecord(row) {
  return [...Object.entries(row).flatMap(([key,v])=>
    key!=="id" && (typeof v==="string" || typeof v==="number") ? [v] : []),
    ...(row.aliases || [])].join(" ");
}

export function recordHint(row) {
  return [row.day || row.date || row.due || row.birthday || row.warranty || row.first, row.time, row.project || row.category || row.company ||
    row.shop || row.location || row.trip || row.group || row.deck || row.author || row.language || row.severity,
    row.quantity, row.phone].filter(v=>v!==undefined && v!==null && v!=="").join(" · ");
}

export function indexRecords(items,pins,query,onlyPinned=false) {
  const ids=new Set(pins);
  const match=textMatcher(query);
  const pinned=[], rest=[];
  for (const row of items) {
    const marked=ids.has(row.id);
    if(onlyPinned && !marked)continue;
    if(query && !match(searchableRecord(row)))continue;
    (marked?pinned:rest).push(row);
  }
  return pinned.concat(rest);
}

const orders = ["title", "title-desc", "date", "date-desc"];
function orderOptions(value) {
  return {
    ...(orders.includes(value?.order) ? { order:value.order } : {}),
    ...(value?.pinsFirst===true ? { pinsFirst:true } : {}),
  };
}

export function withPins(options, live, ids, enabled) {
  const present = new Set(live.map(row=>row.id));
  const pins = new Set(options.pins.filter(id=>present.has(id)));
  for(const id of ids) {
    if(enabled && present.has(id))pins.add(id);
    else pins.delete(id);
  }
  return {...options,pins:[...pins]};
}

const dateLabels = {day:"날짜",due:"기한",birthday:"생일",warranty:"보증 만료일",first:"첫 결제일"};
export function dateField(rows) {
  const key=Object.keys(dateLabels).find(k=>rows.some(row=>typeof row[k]==="string" && row[k]));
  return key ? {key,label:dateLabels[key]} : null;
}

export function arrangeRecords(items, options, field, locale) {
  const {order,pinsFirst}=options;
  const pins=new Set(options.pins);
  if(!order&&!pinsFirst)return items;
  const title=order?.startsWith("title") ? new Intl.Collator(locale,{numeric:true,sensitivity:"base"}) : null;
  const sign=order?.endsWith("-desc")?-1:1;
  return items.slice().sort((a,b)=>{
    if(pinsFirst && pins.has(a.id)!==pins.has(b.id))return pins.has(a.id)?-1:1;
    if(title)return sign*title.compare(a.title,b.title);
    if(field&&order?.startsWith("date")) {
      const x=a[field.key],y=b[field.key];
      if(!x||!y)return Number(!x)-Number(!y);
      return sign*(x.localeCompare(y) || String(a.time??"").localeCompare(String(b.time??"")));
    }
    return 0;
  });
}

export function toggleRange(selected, matches, anchor, id, checked) {
  const start=matches.findIndex(r=>r.id===anchor);
  const end=matches.findIndex(r=>r.id===id);
  const next=new Set(selected);
  if(end<0)return next;
  const from=start<0?end:start;
  for(const row of matches.slice(Math.min(from,end),Math.max(from,end)+1)) {
    if(checked)next.add(row.id);
    else next.delete(row.id);
  }
  return next;
}
