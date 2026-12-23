const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function viewDelta(base,next){
  const old=new Map(base.tiles.map(t=>[t.id,t])),sequence=next.tiles.map(t=>t.id);
  return {revision:base.revision,fields:Object.fromEntries(Object.entries(next).filter(([key,value])=>
    !["history","revision","tiles"].includes(key)&&!same(value,base[key]))),
    changed:next.tiles.filter(t=>!same(old.get(t.id),t)),
    removed:[...old.keys()].filter(id=>!sequence.includes(id)),
    sequence:same([...old.keys()],sequence)?undefined:sequence};
}
const token=s=>s.toLowerCase().replace(/memory|메모리|ram/g,"mem").replace(/percentage|percent|pct|%/g,"ratio")
  .replace(/usage|used|utilization|사용량/g,"use").replace(/[^\p{L}\d]/gu,"");
export function fieldMatch(field,keys){
  if(keys.includes(field))return field;
  const found=keys.filter(k=>token(k)===token(field));
  return found.length===1?found[0]:null;
}
export function deviations(rows,zone){
  if(!rows?.length)return [];
  const format=new Intl.DateTimeFormat("en",{timeZone:zone,weekday:"short",hour:"2-digit",hourCycle:"h23"});
  const [now,values]=rows.at(-1),hour=format.format(now*1000),weeks=new Map();
  for(const [at,data] of rows){
    const age=(now-at)/604800;
    if(age>=0.95&&age<8.1&&format.format(at*1000)===hour)weeks.set(Math.round(age),data);
  }
  return Object.entries(values).flatMap(([key,value])=>{
    const past=[...weeks.values()].map(v=>v[key]).filter(Number.isFinite);
    if(past.length<2||!Number.isFinite(value))return [];
    const mean=past.reduce((a,b)=>a+b)/past.length;
    const sd=Math.sqrt(past.reduce((a,b)=>a+(b-mean)**2,0)/past.length);
    return Math.abs(value-mean)>Math.max(3*sd,Math.abs(mean)*.25,1e-6)?[{key,mean,value,count:past.length}]:[];
  });
}
export function diagnose(formulas,options,tiles,widgets,current,series){
  const sources=new Map(options.map(s=>[s.id,s])),issues=[],groups=new Map();
  for(const f of formulas){
    for(const s of [f.first,f.operator!=="value"&&f.second].filter(Boolean)){
      const src=sources.get(s.server||current);
      if(!src)issues.push(f.name+" · 연결된 서버 없음");
      else if(!Number.isFinite(src.metrics?.[s.field])&&!series[src.id]?.some(r=>Number.isFinite(r[1][s.field])))
        issues.push(f.name+" · "+s.field+" 값 없음");
      else if(s===f.second&&["/","%"].includes(f.operator)&&src.metrics?.[s.field]===0)issues.push(f.name+" · 분모가 0입니다");
    }
  }
  for(const t of tiles){
    if(t.group)groups.set(t.group,(groups.get(t.group)||0)+1);
    if(t.watch&&!sources.has(t.watch))issues.push(t.id+" · 장애 감지 서버 없음");
    if(t.fallback&&!widgets.some(w=>"widget-"+w.id===t.fallback&&w.enabled))issues.push(t.id+" · 교체할 위젯 없음");
  }
  for(const [group,n] of groups)if(n===1)issues.push(group+" · 함께 전환할 위젯 없음");
  for(const w of widgets)if(w.integration_id&&!sources.has(w.integration_id))issues.push((w.title||w.widget_type)+" · 서버 없음 또는 비활성");
  return [...new Set(issues)];
}
export function patterns(tabs,log){
  const names=new Map(),cats=new Map(),pairs=new Map();
  for(const t of tabs)for(const c of t.categories)for(const l of c.links)names.set(l.id,[t.name+" / "+c.name,l.name||l.title||l.url]);
  const seen=new Map(),counted=new Set();
  let last=0;
  for(const [id,at] of [...log].sort((a,b)=>a[1]-b[1])){
    if(!names.has(id))continue;
    const [cat]=names.get(id);
    cats.set(cat,(cats.get(cat)||0)+1);
    if(at-last>300000)counted.clear();
    for(const [prev,time] of seen){
      if(at-time>300000){seen.delete(prev);continue}
      if(prev===id)continue;
      const key=[prev,id].sort().map(k=>names.get(k)[1]).join(" + ");
      if(!counted.has(key))pairs.set(key,(pairs.get(key)||0)+1);
      counted.add(key);
    }
    seen.set(id,at);last=at;
  }
  const rank=rows=>[...rows].sort((a,b)=>b[1]-a[1]).slice(0,5);
  return {categories:rank(cats),pairs:rank(pairs)};
}
export function eventService(e,services){
  return services.find(s=>s.id===e.source||s.name===e.source)||
    [...services].sort((a,b)=>b.name.length-a.name.length).find(s=>s.name&&e.message?.includes(s.name));
}
