import { typedTags } from "./bookmarkAnnotations.js";

export function planTags(rows, previous, value, remove=false) {
  const requested=typedTags(value);
  return tagPlan(rows, previous, requested, before => remove
    ? before.filter(tag=>!requested.includes(tag))
    : [...before,...requested.filter(tag=>!before.includes(tag))]);
}

// Only substitute where at least one source exists. Preserve the position of
// an existing destination, even if one of the old names occurs before it.
export function planRename(rows, previous, value, target) {
  const requested=typedTags(value);
  const targets=typedTags(target);
  const destination=targets.length===1 ? targets[0] : "";
  const sources=new Set(requested.filter(tag=>tag!==destination));
  const plan=tagPlan(rows,previous,requested,before=>{
    if(!destination || !before.some(tag=>sources.has(tag)))return before;
    let placed=before.includes(destination);
    return before.flatMap(tag=>{
      if(!sources.has(tag))return [tag];
      if(placed)return [];
      placed=true;
      return [destination];
    });
  });
  return {...plan,destination,multiple:targets.length>1,
    invalid:plan.invalid || Array.from(destination).length>30};
}

function tagPlan(rows,previous,requested,apply) {
  const changes=[];
  const tags={...previous};
  const changed=new Set();
  const overflow=new Set();
  for(const row of rows) {
    const before=previous[row.id] || [];
    const after=apply(before);
    if(sameTags(before,after))continue;
    if(after.length>Math.max(before.length,20))overflow.add(row.id);
    changes.push({id:row.id,before:previous[row.id]??null,after:after.length?after:null});
    if(after.length)tags[row.id]=after;
    else delete tags[row.id];
    changed.add(row.id);
  }
  return {
    tags, changed, changes, overflow, requested,
    invalid: requested.some(tag=>Array.from(tag).length>30),
    tooMany: Object.keys(tags).length>2000,
  };
}

const sameTags=(a,b)=>a===b || (a!=null && b!=null && a.length===b.length && a.every((v,i)=>v===b[i]));

// History contains only touched IDs, never a snapshot of the owner's settings.
// Validate the entire batch before saving a single revision.
export function restoreTagPlan(current, live, changes, forward) {
  const tags={...current};
  for(const {id,before,after} of changes) {
    const expected=forward ? before : after;
    const replacement=forward ? after : before;
    if(!live.has(id) || !sameTags(current[id]??null,expected))return null;
    if(replacement===null)delete tags[id];
    else tags[id]=replacement;
  }
  return tags;
}

export function movePayload(rows, categoryId) {
  const changed=rows.filter(r=>r.category_id!==categoryId);
  return {
    action:"move",
    category_id:categoryId,
    ids:changed.map(row=>row.id),
    expected_categories:Object.fromEntries(changed.map(row=>[row.id,row.category_id])),
  };
}

// Keep the tray order. A destination copy wins, then the first selected link.
// This is a preview of the latest portal snapshot, never a bookmark deletion.
export function movePreview(rows, destination, skipRepeats) {
  const duplicates=new Set();
  const present=new Set(destination.links.map(row=>row.url?.trim()).filter(Boolean));
  for(const row of rows) {
    if(row.category_id===destination.id)continue;
    const address=row.url?.trim();
    if(!address)continue;
    if(present.has(address))duplicates.add(row.id);
    else present.add(address);
  }
  const payload=movePayload(skipRepeats ? rows.filter(row=>!duplicates.has(row.id)) : rows,destination.id);
  return {payload,duplicates,after:destination.links.length+payload.ids.length};
}
