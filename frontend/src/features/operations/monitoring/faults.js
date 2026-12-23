export function advanceFaults(previous,services,{delay=0,hold=0,maintenance={}}={},now=Date.now()){
  const states={},active=[];
  let at=Infinity;
  for(const s of services){
    if(maintenance[s.id]>now){at=Math.min(at,maintenance[s.id]);continue}
    const old=previous[s.id];
    if(s.error){
      const since=old?.since??now;
      const on=!!old?.on||since+delay*1000<=now;
      states[s.id]={since,on};
      if(!on)at=Math.min(at,since+delay*1000);
    }else if(old?.on){
      const ok=old.ok??now;
      if(ok+hold*1000>now){
        states[s.id]={ok,on:true};
        at=Math.min(at,ok+hold*1000);
      }
    }
    if(states[s.id]?.on)active.push(s.id);
  }
  return {states,active,at};
}

export function freshness(s,now=Date.now()){
  if(s.error)return "error";
  if(!s.at)return "pending";
  const age=now/1000-s.at,period=Math.max(10,s.refresh_interval||s.interval||60);
  return age>period*5?"stale":age>period*2?"late":"ok";
}
