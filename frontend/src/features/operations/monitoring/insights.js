const hours = 3600;
export function dayKey(at, zone) {
  const date = new Date(at * 1000);
  return new Intl.DateTimeFormat("sv-SE", { timeZone:zone, year:"numeric", month:"2-digit", day:"2-digit" }).format(date);
}
export function compare(series, field, now) {
  const hour = Math.floor(now / hours);
  const points = new Map(series.map(([at,v]) => [Math.floor(at / hours),v[field]]));
  return [0,24,168].map(delta => Array.from({ length:24 }, (_,i)=>{
    const v=points.get(hour-23+i-delta);
    return Number.isFinite(v)?v:null;
  }));
}
export function incidents(history, servers, events, key, zone) {
  const rows=[];
  const series=history.series||{};
  const metrics=[];
  const window=new Map();
  const localDay = at=>{
    if(!window.has(at)) window.set(at,dayKey(at,zone));
    return window.get(at);
  };
  for (const s of servers) {
    const samples=series[s.id]||[];
    const buckets=new Map();
    for (const [at, data] of samples) {
      if (localDay(at)!==key) continue;
      for(const [field,value] of Object.entries(data)){
        if(!Number.isFinite(value)) continue;
        if(!buckets.has(field)) buckets.set(field,[]);
        buckets.get(field).push(value);
      }
    }
    for (const [field, values] of buckets){
      metrics.push({id:s.id,name:s.name,field,count:values.length,mean:values.reduce((a,b)=>a+b)/values.length,
        max:Math.max(...values),delta:values.length>1?values.at(-1)-values[0]:null});
    }
    const change=history.comparisons?.[s.id];
    if(change&&localDay(change.at)===key)rows.push({at:change.at,id:s.id,message:s.name+" 연결 변경",kind:"변경"});
  }
  for (const e of events) {
    if(localDay(e.at)!==key || !["alarm","recovery","activity"].includes(e.kind))continue;
    rows.push({at:e.at,kind:{alarm:"장애",recovery:"복구",activity:"활동"}[e.kind],message:e.message});
  }
  return {metrics, rows:rows.sort((a,b)=>b.at-a.at)};
}

// Rank related changes against the hours *before* the incident. Do not impute missing data.
export function causes(series, servers, at, source, edges) {
  const atHour=Math.floor(at / hours)*hours;
  const related=new Set([source]);
  for(const id of related)for(const edge of edges)if(edge.source===id)related.add(edge.target);
  const findings=[];
  for(const s of servers) {
    const samples=(series[s.id]||[]).filter(([t])=>t<=atHour && t>=atHour-24*hours);
    const recent=samples.filter(([t])=>t>=atHour-hours);
    const history=samples.filter(([t])=>t<atHour-hours);
    for(const [time,v] of recent)for(const [field,value] of Object.entries(v)){
      const baseline=history.map(([,data])=>data[field]).filter(Number.isFinite);
      if(baseline.length<3||!Number.isFinite(value))continue;
      const mean=baseline.reduce((a,b)=>a+b,0)/baseline.length;
      const sd=Math.sqrt(baseline.reduce((a,b)=>a+(b-mean)**2,0)/baseline.length);
      const score=Math.abs(value-mean)/Math.max(sd,Math.abs(mean)*0.1,0.01);
      if(score>=2)findings.push({id:s.id,name:s.name,time,field,value,mean,score,related:related.has(s.id)});
    }
  }
  return findings.sort((a,b)=>Number(b.related)-Number(a.related)||b.score-a.score).slice(0,10);
}

export function patterns(log, allowed) {
  const hours=Array(24).fill(0), pairs=new Map(), count=new Map();
  const recent=new Map();
  for (const [id,at] of log) {
    if(!allowed.has(id)) continue;
    hours[new Date(at).getHours()]++;
    count.set(id,(count.get(id)||0)+1);
    for(const [other,time] of recent) {
      if(at-time>600000)recent.delete(other);
      else if(id!==other){
        const pair=[other,id].sort().join("/");
        pairs.set(pair,(pairs.get(pair)||0)+1);
      }
    }
    recent.set(id,at);
  }
  const top=m=>[...m].sort((a,b)=>b[1]-a[1]).slice(0,5);
  return {hours, pairs:top(pairs), popular:top(count)};
}
