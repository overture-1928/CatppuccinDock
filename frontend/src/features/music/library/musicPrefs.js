export const providers={jf:"Jellyfin",koel:"Koel",youtube:"YouTube"};
export const source=t=>t.file?"local":t.id.startsWith("jf:")?"jf":t.id.startsWith("koel:")?"koel":"youtube";
export const norm=s=>String(s||"").trim().normalize("NFKC").toLowerCase().replace(/\s+/g," ");
export function preferred(song,rows,order,same,blocked){
  if(!order?.length||song.file)return song;
  const match=t=>!t.file&&!blocked(t)&&(same(song,t)||!!song.artist&&norm(song.artist)===norm(t.artist)&&norm(song.title)===norm(t.title));
  for(const type of order){
    const found=[song,...rows].find(t=>source(t)===type&&match(t));
    if(found)return found;
  }
  return song;
}
export function filterTrack(t,filters,seconds){
  if(filters.source&&source(t)!==filters.source)return false;
  if(!norm(t.artist).includes(norm(filters.artist))||!norm(t.album).includes(norm(filters.album)))return false;
  if(!filters.time)return true;
  if(!seconds)return filters.time==="unknown";
  return filters.time==="short"?seconds<180:filters.time==="normal"?seconds>=180&&seconds<360:filters.time==="long"&&seconds>=360;
}
export function tasteRank(rows,prefs={}){
  const score=t=>(prefs["a:"+t.artist]||0)+(prefs["g:"+t.genre]||0);
  return [...rows].sort((a,b)=>score(b)-score(a));
}
export function edition(t){
  const text=[t.edition,t.title,t.album].join(" ");
  return /remaster|리마스터/i.test(text)?"리마스터":/deluxe|expanded|디럭스/i.test(text)?"디럭스":/\blive\b|라이브/i.test(text)?"라이브":"일반판";
}
export function queueHistory(state,rows,mode){
  if(mode==="reset")return {past:[],future:[]};
  const [from,to]=mode==="redo"?["future","past"]:["past","future"];
  if(mode==="edit")return {past:[...state.past.slice(-19),rows],future:[]};
  return {...state,[from]:state[from].slice(0,-1),[to]:[...state[to],rows]};
}

// Keep the playing track in place and preserve the queue's order within both groups.
export function batchQueue(rows,ids,current,action){
  const selected=t=>t.id!==current&&ids.has(t.id);
  const chosen=rows.filter(selected);
  if(!chosen.length)return rows;
  const rest=rows.filter(t=>!selected(t));
  if(action==="remove")return rest;
  if(action==="end")return [...rest,...chosen];
  if(action==="next"){
    rest.splice(rest.findIndex(t=>t.id===current)+1,0,...chosen);
    return rest;
  }
  return rows;
}
