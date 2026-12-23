const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function reconcile(base,patch,latest,choices={}){
  const conflicts=[];
  function merge(key,old,mine,theirs){
    if(same(old,mine)||same(mine,theirs))return theirs;
    if(same(old,theirs))return mine;
    if(choices[key]==="mine")return mine;
    if(choices[key]!=="server")conflicts.push({key,mine,theirs});
    return theirs;
  }
  const data={...latest};
  for(const [field,own] of Object.entries(patch)){
    if(["revision","history"].includes(field))continue;
    if(!["tiles","lists","marks","equipment","smart","spaces","runbooks","modes","routes","formulas","sessions","preferences","policies","catalog"].includes(field)){
      data[field]=merge(field,base[field],own,latest[field]);continue;
    }
    const index=rows=>new Map((rows||[]).map(r=>[r.id,r]));
    const old=index(base[field]), mine=index(own), remote=index(latest[field]);
    const ids=new Set([...remote.keys(),...mine.keys()]);
    data[field]=[...ids].map(id=>{
      const a=old.get(id),b=mine.get(id),c=remote.get(id),key=field+"/"+id;
      if(!a||!b||!c)return merge(key,a,b,c);
      return Object.fromEntries([...new Set([...Object.keys(a),...Object.keys(b),...Object.keys(c)])]
        .map(k=>[k,merge(key+"/"+k,a[k],b[k],c[k])]));
    }).filter(Boolean);
  }
  return {conflicts,data};
}
export function resolveConflict(conflicts){
  return new Promise(resolve=>{
    const signal=new CustomEvent("dock:resolve-settings",{cancelable:true,detail:{conflicts,resolve}});
    if(window.dispatchEvent(signal))resolve(null);
  });
}
export function arrangement(rows,source,selected){
  const chosen=source.filter(t=>selected.includes(t.i));
  const replacing=new Set(chosen.map(t=>t.i));
  const others=rows.filter(t=>!replacing.has(t.i));
  const collision=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
  let dy=0;
  while(chosen.some(t=>others.some(r=>collision({...t,y:t.y+dy},r))))dy++;
  return [...others,...chosen.map(t=>({...t,y:t.y+dy}))];
}
export function priority(row,services,soon){
  if(services.some(s=>s.id===row.item?.integration_id&&s.error))return 3;
  return soon&&["kanban","calendar"].includes(row.tool?.id)?2:0;
}
export function fitCount(sizes,space,more=42){
  if(sizes.reduce((a,b)=>a+b,0)<=space)return sizes.length;
  let used=more;
  for(let i=0;i<sizes.length;i++)if((used+=sizes[i])>space)return i;
  return sizes.length;
}
export function safeRead(key,fallback){
  try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}
}
export function resumeStore(owner){
  const key="dock:resume:v1:"+owner;
  const enabled=()=>safeRead(key+":enabled",false)===true;
  const rows=safeRead(key,[]);
  const memory=new Map(enabled()&&Array.isArray(rows)?rows.filter(r=>Array.isArray(r)&&typeof r[0]==="string"&&r.length===2):[]);
  memory.save=()=>{
    if(enabled())try{localStorage.setItem(key,JSON.stringify([...memory].slice(-200)))}catch{/* storage disabled */}
  };
  memory.enabled=enabled;
  memory.toggle=value=>{
    try{
      localStorage.setItem(key+":enabled",JSON.stringify(value));
      if(value)memory.save();else localStorage.removeItem(key);
    }catch{/* keep changes in memory */}
  };
  return memory;
}

export function groupFeatures(commands,counts={},favorites=[]){
  const groups=["검색어 고정","즐겨찾기","자주 사용","관련 기능"];
  return commands.map(row=>{
    const key=row.identity||row.pin;
    const used=key?Number(counts[key])||0:0;
    const rank=row.section.includes("검색어 고정")?0:key&&favorites.includes(key)?1:used>1?2:3;
    return {...row,group:groups[rank],rank,used};
  }).sort((a,b)=>a.rank-b.rank||(a.rank===2?b.used-a.used:0));
}

// A late settings response must not displace an exact command under Enter.
export function featureResults(commands, settings, term, counts, favorites) {
  const ordered = groupFeatures(commands, counts, favorites);
  const normalize = text => text.trim().normalize("NFC").toLowerCase();
  const query = normalize(term);
  const first = [], exact = [], rest = [];
  for (const row of ordered) {
    if (row.rank === 0 || row.section.includes("개인 호출명")) first.push(row);
    else if (query && normalize(row.label) === query) exact.push(row);
    else rest.push(row);
  }
  return [...first, ...exact, ...settings, ...rest];
}

export function musicFooter({override,pinned,inPlayer,items,configured,video}){
  if(override!=null)return override;
  if(pinned)return true;
  if(!inPlayer||!items.includes("music"))return false;
  // The main player already shows the video controls. Keep direct audio transport
  // available for device files, and always honor explicit footer choices.
  return !video||!!configured?.includes("music");
}
