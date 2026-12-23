export function timeLeft(rows,current,durations,elapsed){
  const rest=rows.slice(Math.max(0,rows.findIndex(r=>r.id===current?.id)));
  const known=rest.map(r=>durations[r.id]||r.duration).filter(n=>Number.isFinite(n)&&n>0);
  return {count:known.length,unknown:rest.length-known.length,
    seconds:Math.max(0,Math.round(known.reduce((n,d)=>n+d,0)-(current?.id===rest[0]?.id&&(durations[current?.id]||rest[0]?.duration)?elapsed:0)))};
}
export function rollup(log,month){
  const artists={}, genres={},slots=[0,0,0,0];
  let total=0;
  for(const row of log){
    if(!month||!row?.date?.startsWith(month))continue;
    total+=row.seconds;
    for(const [map,label] of [[artists,row.artist],[genres,row.genre]])if(label)
      Object.defineProperty(map,label,{value:(Object.hasOwn(map,label)?map[label]:0)+row.seconds,enumerable:true,configurable:true});
    slots[Math.floor(row.hour/6)]+=row.seconds;
  }
  const best=map=>Object.entries(map).sort((a,b)=>b[1]-a[1]).slice(0,5);
  return {total,artists:best(artists),genres:best(genres),slots};
}
export function findMeeting(events,date,minute,lead,occurrence){
  for(const r of events){
    const e=occurrence(r,date);
    if(!e?.time)continue;
    const [h,m]=e.time.split(":").map(Number);
    const start=h*60+m;
    if(minute>=start-lead&&minute<start+e.minutes)return {...e,end:start+e.minutes};
  }
}
