const normalize = value=>String(value||"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const versionTags=/\s*[([](?:official|remaster|music video|lyrics?|live|cover|acoustic|remix|version|audio|hd|mv|가사|라이브)[^\])]*[\])]/gi;
export function similarTracks(rows) {
  const buckets=new Map();
  for(const track of rows){
    const key=normalize(track.title.replace(versionTags,""));
    if(!key)continue;
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push(track);
  }
  return [...buckets.values()].filter(b=>b.length>1).map(tracks=>({
    exact:new Set(tracks.map(t=>normalize(t.title)+"/"+normalize(t.artist))).size===1,tracks
  }));
}
export function smartTracks(rows, rule, liked, stats, added, now=Date.now()){
  const likes=new Set(liked.map(r=>r.id));
  const count=t=>stats[t.id]?.plays||0;
  const exclude=(rule.exclude||"").split(",").map(normalize).filter(Boolean);
  return rows.filter(t=>{
    if(exclude.some(k=>normalize([t.title,t.artist,t.album].join(" ")).includes(k)))return false;
    const tests=[];
    if(rule.liked)tests.push(likes.has(t.id));
    if(rule.plays)tests.push(count(t)>=rule.plays);
    if(rule.days)tests.push(added[t.id]>=now-rule.days*86400000);
    if(rule.artist)tests.push(normalize(t.artist).includes(normalize(rule.artist)));
    return !tests.length||(rule.match==="any"?tests.some(Boolean):tests.every(Boolean));
  })
    .sort((a,b)=>rule.order==="title"?a.title.localeCompare(b.title,"ko"):
      rule.order==="popular"?count(b)-count(a):(added[b.id]||0)-(added[a.id]||0)).slice(0,200);
}
export function eligible(rows,current,rules,history,stats,now=Date.now()){
  const artists=rules.gap?new Set([current,...history.filter(t=>t.id!==current?.id)]
    .slice(0,rules.gap).map(t=>normalize(t?.artist)).filter(Boolean)):new Set();
  return rows.filter(t=>!(rules.blocked?.[t.id]>now) &&
    (!rules.hours||!(stats[t.id]?.at>now-rules.hours*3600000))&& !artists.has(normalize(t.artist)));
}
