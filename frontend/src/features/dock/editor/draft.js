// Only the current tab can resume a failed settings write. Never store a transport error.
function draftKey(owner,name){return "dock:unsaved:"+owner+":"+name}
export function loadDraft(owner,name){
  if(!owner)return null;
  try{
    const row=JSON.parse(sessionStorage.getItem(draftKey(owner,name)));
    if(row&&typeof row.source?.revision==="string"&&row.patch&&typeof row.patch==="object"&&Number.isFinite(row.at)){
      return {...row,persisted:true};
    }
  }catch{/* Storage unavailable */}
  return null;
}
export function storeDraft(owner,name,row){
  if(!owner)return false;
  const key=draftKey(owner,name);
  try{
    if(!row)sessionStorage.removeItem(key);
    else sessionStorage.setItem(key,JSON.stringify(row));
    return true;
  }catch{
    try{sessionStorage.removeItem(key)}catch{/* Fall back to the query cache */}
    return false;
  }
}

// A later failed edit was made against the same last saved version.
// Carry independent edits forward. For the same value prefer the newest edit.
export function pendingChanges(source,prior,patch){
  if(!prior||prior.source.revision!==source.revision||prior.patch===patch)return patch;
  const changes={...prior.patch,...patch};
  for(const key of ["tiles","lists","marks","equipment","modes","formulas","preferences","sessions","policies"]){
    if(!Array.isArray(patch[key])||!Array.isArray(prior.patch[key]))continue;
    const base=new Map((source[key]||[]).map(row=>[row.id,row]));
    const previous=new Map(prior.patch[key].map(row=>[row.id,row]));
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const next=patch[key].flatMap(row=>{
      const old=base.get(row.id),saved=previous.get(row.id);
      previous.delete(row.id);
      if(!old)return [row];
      if(!saved)return same(row,old)?[]:[row];
      const result={...row};
      for(const prop of Object.keys(saved)){
        if(same(old[prop],row[prop]))result[prop]=saved[prop];
      }
      return [result];
    });
    changes[key]=next.concat([...previous.values()].filter(row=>!base.has(row.id)));
  }
  return changes;
}

// A retry may correct a note before saving it. Only retire the recovery
// draft if the response includes every outstanding edit, including other songs.
export function draftApplied(pending,source,patch,saved){
  if(!pending)return false;
  if(pending.patch===patch)return true;
  return Object.keys(pending.patch).every(key=>{
    if(JSON.stringify(pending.patch[key])===JSON.stringify(saved[key]))return true;
    if(key!=="marks" || pending.source.revision!==source.revision ||
       ![patch.marks,pending.patch.marks,saved.marks].every(Array.isArray))return false;
    const expected=pendingChanges(source,pending,patch).marks;
    const actual=new Map(saved.marks.map(row=>[row.id,row]));
    return actual.size===expected.length && expected.every(note=>{
      const row=actual.get(note.id);
      return row && row.track===note.track && row.at===note.at && row.text===note.text;
    });
  });
}
