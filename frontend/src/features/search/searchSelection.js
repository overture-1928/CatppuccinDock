import { textMatcher } from "../../shared/lib/textMatcher.js";
import { selectionLimit, updateSelection } from "../bookmarks/collections.js";

export const firstPage = 8;
const increment = 12;
const windowLimit = firstPage + 3 * increment;

export function extendWindow(start, end, total, direction = 1) {
  if (direction < 0) {
    start = Math.max(0,start-increment);
    return {start,end:Math.min(end,start+windowLimit)};
  }
  end = Math.min(total,end+increment);
  return {start:Math.max(start,end-windowLimit),end};
}

// The popup has one logical list. Bookmarks outside the rendered window
// still come before commands, web search and suggestions.
export function stepResult({start, end, total, extras, active},key) {
  const count=total+extras;
  if (!count) return {start:0,end:firstPage,active:-1};
  const forward=key==="ArrowDown" || key==="PageDown";
  const page=key==="PageDown" || key==="PageUp";
  const shown=Math.max(0,Math.min(end,total)-start);
  const position=active<shown ? start+active : total+active-shown;
  let index;
  if(active<0) index=forward ? (page ? Math.min(firstPage,count)-1 : 0) : count-1;
  else if(page) index=Math.min(count-1,Math.max(0,position+(forward ? firstPage : -firstPage)));
  else index=(position+(forward ? 1 : -1)+count)%count;
  if(index>=total) return {start,end,active:shown+index-total};
  if(index<start || index>=end) {
    if(index===0) { start=0; end=firstPage; }
    else if(index>=end+increment || index<start-increment) {
      end=Math.min(total,index+firstPage);
      start=Math.max(0,end-windowLimit);
    }
    else ({start,end}=extendWindow(start,end,total,index<start?-1:1));
  }
  return {start,end,active:index-start};
}

export function selectRange(ids, rows, anchor, id, shift, limit = selectionLimit) {
  const from=shift ? rows.findIndex(row=>row.id===anchor) : -1;
  const to=rows.findIndex(row=>row.id===id);
  if(to<0) return {ids,skipped:0};
  const range=from<0?[id]:rows.slice(Math.min(from,to),Math.max(from,to)+1).map(r=>r.id);
  return updateSelection(ids,range,!ids.includes(id),limit);
}

export function selectionRows(tabs, ids) {
  const wanted=new Set(ids), links=new Map();
  if (!wanted.size) return [];
  for(const tab of tabs) for(const group of tab.categories) for(const link of group.links) {
    if(wanted.has(link.id)) links.set(link.id,{
      id:link.id, name:link.name, url:link.url, icon:link.icon, favorite:link.favorite, location:tab.name+" / "+group.name,
    });
  }
  return Array.from(ids,id=>links.get(id)).filter(Boolean);
}

// Aliases are often intentional. Collapse exact addresses in the selection only.
// Preserve query strings, fragments and the first selected copy, including its title.
export function reviewSelection(rows, query = "", duplicates = false) {
  const groups = new Map();
  for (const row of rows) {
    const address = row.url.trim();
    if (!address) continue;
    if (!groups.has(address)) groups.set(address, []);
    groups.get(address).push(row);
  }
  const repeated = [...groups.values()].filter(group => group.length > 1);
  const matches = textMatcher(query);
  const includes = row => matches([row.name, row.url, row.location].join(" "));
  const copies = new Set();
  const shown = [];
  if (duplicates) {
    for (const group of repeated) {
      // A matching alias brings its entire group into view, including the one kept.
      if (!group.some(includes)) continue;
      shown.push(...group);
      for (const row of group.slice(1)) copies.add(row.id);
    }
  } else {
    shown.push(...rows.filter(includes));
  }
  return {shown, copies, groups:repeated.length};
}

export function refineSelection(ids, rows, keep) {
  const matched = new Set(rows.map(row => row.id));
  return ids.filter(id => matched.has(id) === keep);
}
