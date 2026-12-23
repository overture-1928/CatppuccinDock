export function validRecording(data){
  return data?.version===1 && Array.isArray(data.frames) && data.frames.length>0 &&
    Array.isArray(data.tiles) && Array.isArray(data.formulas) &&
    data.frames.every((f,i)=>Array.isArray(f)&&Number.isFinite(f[0])&&(!i||data.frames[i-1][0]<=f[0])&&
      f[1]&&typeof f[1]==="object"&&(!f[2]||(Array.isArray(f[2].tiles)&&Array.isArray(f[2].formulas))));
}

export function duration(data){
  return data.frames.at(-1)[0]-data.frames[0][0];
}

// In elapsed-time mode never use a measurement from the future.
export function frameAt(data,step,elapsed=false){
  if(!data)return null;
  const frames=data.frames;
  if(!elapsed)return frames[Math.round((frames.length-1)*step/100)];
  if(step>duration(data))return null;
  let lo=0,hi=frames.length;
  while(lo+1<hi){
    const mid=Math.floor((lo+hi)/2);
    if(frames[mid][0]-frames[0][0]<=step)lo=mid;
    else hi=mid;
  }
  return frames[lo];
}

export function isStaleFrame(frame,age){
  return !!frame&&age>=(frame[2]?120:3600);
}

export function compareFrames(a,b){
  const rows=[];
  const ids=new Set([...Object.keys(a[1]),...Object.keys(b[1])]);
  for(const id of ids){
    const left=a[1][id]||{},right=b[1][id]||{};
    for(const key of new Set([...Object.keys(left),...Object.keys(right)])){
      const from=Number.isFinite(left[key])?left[key]:null;
      const to=Number.isFinite(right[key])?right[key]:null;
      if(from===null&&to===null)continue;
      const delta=from===null||to===null?null:to-from;
      const percent=delta!==null&&from!==0?100*delta/Math.abs(from):null;
      rows.push({id,key,from,to,delta,percent,changed:from!==to});
    }
  }
  return rows.sort((a,b)=>Number(b.changed)-Number(a.changed)||Math.abs(b.percent??0)-Math.abs(a.percent??0));
}
