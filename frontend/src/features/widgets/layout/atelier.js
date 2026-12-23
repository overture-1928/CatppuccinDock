import {eventId,evaluateFormula} from "../../operations/monitoring/signals.js";

export function surface(rule,location){
  const overrides=rule.parts?.[location];
  if(!overrides)return rule;
  return {...rule,hide:[...overrides,...(rule.hide?.includes("rail")?["rail"]:[])]};
}

export function notifications(events,services,book,maintenance={}){
  const groups=new Map(), result=[];
  const policies=new Map(book?.policies?.map(p=>[p.id,p]));
  const episodes=new Map();
  const sorted=[...services].sort((a,b)=>b.name.length-a.name.length);
  for(const e of [...events].sort((a,b)=>a.at-b.at)){
    const server=sorted.find(s=>s.id===e.source||s.name===e.source)||
      sorted.find(s=>s.name&&e.message?.includes(s.name));
    if(maintenance[server?.id]>Date.now())continue;
    const policy=policies.get(server?.id);
    if(!policy){result.push(e);continue}
    if(policy.importance==="mute")continue;
    const last=episodes.get(server.id);
    const cycle=(last?.cycle||0)+(last&&(e.at-last.at>1800||e.kind!==last.kind&&[last.kind,e.kind].includes("recovery"))?1:0);
    episodes.set(server.id,{cycle,at:e.at,kind:e.kind});
    const key=server.id+"/"+e.kind+"/"+cycle;
    if(!groups.has(key))groups.set(key,{policy,events:[]});
    groups.get(key).events.push(e);
  }
  for(const {policy,events:rows} of groups.values()){
    if(rows.length<policy.minimum)continue;
    const list=rows.sort((a,b)=>b.at-a.at);
    for(const e of policy.group?list.slice(0,1):list){
      result.push({...e,important:policy.importance==="urgent",count:policy.group?rows.length:1});
    }
  }
  return result.sort((a,b)=>b.at-a.at);
}

export function unread(events,book){
  const seen=new Set([...(book?.read||[]),...(book?.archived||[])]);
  return events.filter(e=>(e.important||e.kind==="alarm")&&!seen.has(eventId(e)));
}

export function thresholdCount(formula,series,subject,now){
  if(formula?.threshold==null||formula.threshold==="")return null;
  const indexes=new Map();
  for(const sensor of [formula.first,formula.second].filter(Boolean)){
    const id=sensor.server||subject;
    if(indexes.has(id))continue;
    const points=new Map();
    for(const [at,value] of series[id]||[]){
      if(at>=now-7*86400&&at<=now)points.set(Math.floor(at/3600),value);
    }
    indexes.set(id,points);
  }
  let count=0,valid=0,last=-2;
  for(const time of [...indexes.get(formula.first.server||subject).keys()].sort((a,b)=>a-b)){
    const value=evaluateFormula(formula,s=>indexes.get(s.server||subject)?.get(time)?.[s.field]);
    if(value==null)continue;
    valid++;
    if(formula.below?value<+formula.threshold:value>+formula.threshold){
      if(time!==last+1)count++;
      last=time;
    }
  }
  return {valid,count};
}
