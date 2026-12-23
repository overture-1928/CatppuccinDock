// Hourly samples may straddle the release. Compare only complete buckets on each side.
export function releaseReport(series,at,hours,now){
  const from=Math.floor(at/3600)*3600, to=Math.ceil(at/3600)*3600;
  const buckets=new Map(series.map(([t,v])=>[Math.floor(t/3600)*3600,v]));
  const fields=new Map();
  for(const [time,values] of buckets){
    if(time+3600>now)continue;
    const side=time<from&&time>=from-hours*3600?0:time>=to&&time<to+hours*3600?1:-1;
    if(side<0)continue;
    for(const [key,n] of Object.entries(values)){
      if(!Number.isFinite(n))continue;
      if(!fields.has(key))fields.set(key,[[],[]]);
      fields.get(key)[side].push(n);
    }
  }
  const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
  return Array.from(fields,([key,[left,right]])=>{
    const before=mean(left),after=mean(right);
    const delta=before===null||after===null?null:after-before;
    return {key,before,after,delta,percent:before&&delta!==null?100*delta/Math.abs(before):null,
      samples:[left.length,right.length]};
  }).sort((a,b)=>Math.abs(b.percent||0)-Math.abs(a.percent||0));
}

export function capacity(host,existing,plan,reserve){
  return ["cpu","ram"].map(field=>{
    const used=host.id?existing.filter(row=>row.host===host.id).reduce((sum,t)=>sum+t[field],0):0;
    const extra=plan.reduce((sum,t)=>sum+t[field]*t.count,0);
    const limit=host[field]*(100-reserve)/100;
    const left=limit-used-extra;
    return {field,used,extra,total:+host[field],left:Math.abs(left)<1e-9?0:left};
  });
}

export function metricShape(server){
  if(!server||server.error||!server.metrics)return null;
  const entries=Object.entries(server.metrics);
  if(!entries.length)return null;
  return Object.fromEntries(entries.map(([k,v])=>[k,v==null?"null":Array.isArray(v)?"array":typeof v]));
}
export function shapeChanges(base,next){
  if(!next||!base)return [];
  return [...new Set([...Object.keys(base),...Object.keys(next)])].flatMap(k=>{
    const old=Object.hasOwn(base,k)?base[k]:null;
    const value=Object.hasOwn(next,k)?next[k]:null;
    return value===old?[]:[{key:k,old,value}];
  });
}

export function affectedBy(server,field,widgets,formulas,tiles,links=[]){
  const affected=new Set();
  for(const item of widgets){
    if(item.integration_id!==server)continue;
    const tile=tiles.find(t=>t.id==="widget-"+item.id);
    if(field&&tile?.metric!==field&&item.config?.field!==field&&item.config?.metric!==field&&
      !item.config?.summary_fields?.includes?.(field))continue;
    affected.add("위젯 · "+(item.title||item.widget_type));
  }
  for(const f of formulas){
    if([f.first,f.second].some(s=>s&&(!s.server||s.server===server)&&(!field||s.field===field)))
      affected.add("계산식 · "+f.name);
  }
  if(!field){
    for(const tile of tiles)if(tile.watch===server)affected.add("장애 대체 · "+tile.id);
    for(const link of links)if(link.source===server||link.target===server)affected.add("의존 관계 · "+link.source+" → "+link.target);
  }
  return [...affected];
}

export function dateOffset(day,n){
  return new Date(Date.parse(day+"T00:00Z")+n*86400000).toISOString().slice(0,10);
}

export function widgetLimits(t,now,tab,place,app){
  const reasons=[];
  if(t.expires&&t.expires<=now)reasons.push("표시 기한 만료");
  if(t.until_tab&&t.until_tab!==tab)reasons.push("탭 제한");
  if(place==="home"&&t.home===false)reasons.push("북마크 숨김");
  if(place==="library"&&t.library===false)reasons.push("위젯 탭 숨김");
  if(["today","tools","widgets"].includes(place)){
    if(t.rail===false||t.hide?.includes("rail"))reasons.push("오른쪽 숨김");
    if(t.screens&&!t.screens.includes(place))reasons.push("화면 제한");
    if(place==="tools"&&t.apps?.length&&!t.apps.includes(app))reasons.push("앱 제한");
  }
  return reasons;
}

// Keep the original lifecycle record as the sole owner of renewal dates.
export function deadlines(equipment,devices,day,days=7){
  const last=dateOffset(day,days);
  const rows=[];
  function push(name,type,date,source){
    if(!date||date>last||(date<day&&type!=="점검"))return;
    rows.push({name,type,date,source});
  }
  for(const item of equipment){
    push(item.name,"점검",item.due,"fleet");
    push(item.name,"보증 만료",item.warranty,"fleet");
  }
  for(const device of Object.values(devices||{})){
    const auth=device.kind==="인증정보";
    push(device.label,auth?"인증 만료":"보증 만료",device.warranty,"lifecycle");
    push(device.label,auth?"갱신":"교체",device.replacement,"lifecycle");
  }
  return rows.sort((a,b)=>a.date.localeCompare(b.date));
}

// Reference the release itself, never a mutable position in the history list.
export function deploymentRows(records){
  const unique=new Map();
  for(const row of records){
    const epoch=Date.parse(row.at)/1000;
    if(!Number.isFinite(epoch))continue;
    const revision=row.revision||"",key=JSON.stringify([row.app,row.at,revision]);
    unique.set(key,{key,app:row.app,epoch,revision});
  }
  return [...unique.values()].sort((a,b)=>b.epoch-a.epoch);
}

export function selectMetrics(values,query,filter,hours){
  const term=query.trim().toLowerCase();
  return values.filter(v=>{
    if(!v.key.toLowerCase().includes(term))return false;
    if(filter==="up")return v.delta>0;
    if(filter==="down")return v.delta<0;
    if(filter==="incomplete")return v.samples.some(count=>count<hours);
    if(filter==="complete")return v.samples.every(count=>count===hours);
    return true;
  });
}
