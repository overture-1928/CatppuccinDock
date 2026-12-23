const norm=s=>(s||"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const title=t=>norm(t.title.replace(/\s*[([].*?[)\]]/gu,"").replace(/\s+-\s+(live|remaster|acoustic|remix).*$/i,""));
export const albumKey=t=>t.album&&(t.release||norm(t.album)+"|"+norm(t.artist));
export function albumTracks(tracks){
  return tracks.slice().sort((a,b)=>(a.disc||1)-(b.disc||1)||(a.number||99999)-(b.number||99999));
}
export function mergeReview(current,lists){
  const seen=new Set(current.map(t=>t.id)),all=[...current],results=[];
  let duplicates=0;
  for(const p of lists)for(const t of p.tracks){
    if(seen.has(t.id)){duplicates++;continue}
    const other=all.find(v=>norm(v.artist)===norm(t.artist)&&title(t)===title(v));
    results.push({track:t,other,from:p.name});seen.add(t.id);all.push(t);
  }
  return {results,duplicates};
}
export function changesFor(current,prior){
  const before=new Set(prior.map(t=>t.id)),now=new Set(current.map(t=>t.id));
  return {added:current.filter(t=>!before.has(t.id)),removed:prior.filter(t=>!now.has(t.id))};
}
export function feedbackRank(rows,preferences){
  const tracks=new Map(),artists=new Map();
  for(const p of preferences){
    if(!p.feedback)continue;
    tracks.set(p.id,({more:2,repeat:-1,artist:-2,less:-3})[p.feedback]);
    if(p.artist&&["more","artist"].includes(p.feedback))artists.set(norm(p.artist),p.feedback==="more"?1:-2);
  }
  const score=t=>tracks.get(t.id)??artists.get(norm(t.artist))??0;
  return rows.slice().sort((a,b)=>score(b)-score(a));
}
export function monthly(rows,month){
  const seen=new Set(),now=new Map();
  for(const r of rows){
    if(!r.track||!r.day)continue;
    if(r.day.slice(0,7)<month)seen.add(r.track.id);
    if(r.day.startsWith(month)){
      const {id,title,artist}=r.track;
      now.set(id,{id,title,artist,count:(now.get(id)?.count||0)+1});
    }
  }
  return {top:[...now.values()].sort((a,b)=>b.count-a.count).slice(0,5),count:now.size,
    fresh:[...now.keys()].filter(id=>!seen.has(id)).length};
}
