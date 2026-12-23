// All observations use Unix seconds. Missing samples must never become a zero.
export function applies(mode, day, clock, app, active=()=>false) {
  if (mode.app && mode.app!==app) return false;
  if (mode.trigger && !active(mode)) return false;
  if (!mode.trigger && !mode.app && !mode.start && !mode.days.length) return false;
  if (mode.start && !mode.end) return false;
  let weekday=new Date(day+"T12:00:00Z").getUTCDay();
  if (mode.start && mode.start!==mode.end){
    if(mode.start<mode.end){
      if(clock<mode.start||clock>=mode.end)return false;
    }else if(clock<mode.end)weekday=(weekday+6)%7;
    else if(clock<mode.start)return false;
  }
  return !mode.days.length || mode.days.includes(weekday);
}
export function resolveAddress(link,route,host,services,external){
  if(!route||link.managed)return link;
  if(route.host && host.toLowerCase()!==route.host.toLowerCase())return external;
  if(route.service){
    const service=services.find(s=>s.id===route.service);
    if(!service?.at||service.error)return external;
  }
  try {
    const url=new URL(route.local);
    if(["https:","http:"].includes(url.protocol)&&!url.username&&!url.password)return {...link,url:url.href};
  }catch{/* keep the regular bookmark */}
  return external;
}
export function eventId(item){
  const text=[item.at,item.kind,item.source,item.message].join("|");
  let k=0;
  for(let i=0;i<text.length;i++)k=(Math.imul(31,k)+text.charCodeAt(i))|0;
  return Math.floor(item.at)+"-"+(k>>>0);
}
export const unitGroups=[{B:1,KB:1e3,MB:1e6,GB:1e9,TB:1e12,KiB:1024,MiB:1024**2,GiB:1024**3,TiB:1024**4},{ms:1,s:1000,min:60000,h:3600000}];
export function convertUnit(value,source,target){
  if(!Number.isFinite(value))return null;
  if(!target||target===source)return value;
  const family=unitGroups.find(g=>g[source]&&g[target]);
  return family?value*(family[source]/family[target]):null;
}
export function evaluateFormula(formula,read){
  const target=formula.first?.convert||formula.first?.source_unit;
  const a=convertUnit(read(formula.first),formula.first?.source_unit,formula.first?.convert);
  if(!Number.isFinite(a))return null;
  if(formula.operator==="value")return a;
  const second=formula.second;
  const b=convertUnit(read(second),second?.source_unit,second?.source_unit&&target&&formula.operator!=="*"?target:second?.convert);
  if(!Number.isFinite(b))return null;
  const value={"+":a+b,"-":a-b,"*":a*b,"/":a/b,"%":100*a/b}[formula.operator];
  return Number.isFinite(value)?value:null;
}
export function snapshot(server,series,at){
  if(!server)return {};
  if(!at)return server.metrics||{};
  return (series?.[server.id]||[]).find(([time])=>Math.floor(time/3600)===Math.floor(at/3600))?.[1]||{};
}
export function numbers(data){
  return Object.keys(data||{}).filter(key=>Number.isFinite(data[key]));
}
export function stats(series,field,zone="UTC"){
  const values=series.filter(([,v])=>Number.isFinite(v?.[field])).map(([at,v])=>[at,v[field]]).sort((a,b)=>a[0]-b[0]);
  if(!values.length)return null;
  const [last,current]=values.at(-1), first=values[0][0];
  const mean=rows=>rows.reduce((n,r)=>n+r[1],0)/rows.length;
  const missing=Math.max(0,Math.round((last-first)/3600)+1-values.length);
  const hour=new Intl.DateTimeFormat("en-GB",{timeZone:zone,hour:"2-digit"});
  const sameHour=values.slice(0,-1).filter(([t])=>hour.format(t*1000)===hour.format(last*1000));
  const base=mean(sameHour);
  const sigma=Math.sqrt(sameHour.reduce((n,r)=>n+(r[1]-base)**2,0)/sameHour.length);
  const anomaly=sameHour.length>=4 && Math.abs(current-base)>Math.max(sigma*3,Math.abs(base)*0.1,0.001);
  const trend=values.slice(-168), span=trend.at(-1)[0]-trend[0][0];
  const x=trend.reduce((n,r)=>n+r[0],0)/trend.length,y=mean(trend);
  const slope=span?86400*trend.reduce((n,r)=>n+(r[0]-x)*(r[1]-y),0)/trend.reduce((n,r)=>n+(r[0]-x)**2,0):0;
  const pct=/percent|pct|%|사용률|사용량.*비율/i.test(field);
  const disk=/storage|volume|disk|스토리지|디스크|용량|공간|filesystem/i.test(field);
  const free=/available|free|남은|여유/i.test(field);
  const days=span>=86400&&trend.length>=12&&disk&&current>=0 ?
    (free&&slope<0?current/-slope:!free&&pct&&current<=100&&slope>0?(100-current)/slope:null):null;
  return {current,first,last,missing,anomaly,base:sameHour.length>=4?base:null,slope,days,values};
}
export function changesFor(source,dest){
  const key=t=>[t.x,t.y,t.w,t.h].join(",");
  return dest.map(t=>{
    const old=source.find(a=>a.i===t.i);
    return {id:t.i,before:old,after:t,changed:!old||key(old)!==key(t)};
  }).filter(v=>v.changed);
}
export function recommendation(pool,active,stats,blocked=[]){
  return pool.filter(t=>!t.file&&t.id!==active?.id&&!blocked.includes(t.id))
    .map(t=>({t,weight:(t.artist&&t.artist===active?.artist?6:0)+(t.genre&&t.genre===active?.genre?4:0)+
      Math.min(3,stats[t.id]?.plays||0)-Math.min(5,stats[t.id]?.skips||0)}))
    .sort((a,b)=>b.weight-a.weight).map(r=>r.t);
}
