import {mergeReview} from "./musicInsights.js";

// A song can be used once. Traverse the seconds backwards so the current
// track cannot become its own predecessor. Earlier tracks win ties.
export function fitMusic(tracks,seconds){
  const limit=Math.min(10800,Math.max(0,Math.floor(seconds)||0));
  const duration=tracks.map(t=>Number.isFinite(t.duration)&&t.duration>0?Math.ceil(t.duration):0);
  const indices=new Int32Array(limit+1).fill(-1);
  const counts=new Uint16Array(limit+1);
  const seen=new Set();
  let total=0;
  for(let i=0;i<tracks.length&&total<limit;i++){
    const d=duration[i];
    if(!d||seen.has(tracks[i].id))continue;
    seen.add(tracks[i].id);
    for(let s=limit;s>=d;s--){
      if(indices[s]!==-1||s!==d&&indices[s-d]===-1||counts[s-d]>=200)continue;
      indices[s]=i;counts[s]=counts[s-d]+1;total=Math.max(total,s);
    }
  }
  const rows=[];
  for(let s=total;s>0;s-=duration[indices[s]])rows.push(tracks[indices[s]]);
  return {rows:rows.reverse(),seconds:total,unknown:duration.filter(v=>!v).length};
}

export function listReview(left,right){
  const only=(a,b)=>mergeReview(b,[{tracks:a}]).results;
  const common=left.filter(t=>right.some(r=>t.id===r.id));
  return {common,send:only(left,right),receive:only(right,left)};
}

// Limit a bulk action to the current direction and search results. Selections
// from other searches still count towards the destination's remaining slots.
export function toggleTracks(checked,keys,remaining){
  const selected=new Set(checked);
  if(keys.every(id=>selected.has(id))){
    for(const id of keys)selected.delete(id);
  }else{
    for(const id of keys){
      if(remaining<=0)break;
      if(!selected.has(id)){selected.add(id);remaining--}
    }
  }
  return [...selected];
}
