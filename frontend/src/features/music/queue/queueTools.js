import { videoId } from "../music.js";
import { textMatcher } from "../../../shared/lib/textMatcher.js";

export const queueLimit = 200;

export function findQueued(rows, text) {
  const match=textMatcher(text);
  return rows.map((song,index)=>({song,index})).filter(({song})=>
    !text.trim() || match([song.title, song.artist, song.genre].filter(Boolean).join(" ")));
}

// Addresses and drag payloads are resolved against the live queue, never the
// index of a filtered search row. A full queue can still be reordered.
export function moveQueued(rows, id, destination) {
  const from=rows.findIndex(t=>t.id===id);
  if(from<0 || !Number.isInteger(destination) || destination<0 || destination>=rows.length || destination===from)return rows;
  const next=rows.slice();
  next.splice(destination,0,...next.splice(from,1));
  return next;
}

export function queueAfter(rows, current, song) {
  if(song.id===current)return rows;
  const existing=rows.find(t=>t.id===song.id);
  if(!existing && rows.length>=queueLimit)return null;
  const next=rows.filter(t=>t.id!==song.id);
  const index=next.findIndex(t=>t.id===current)+1;
  if(existing && rows[index]===existing)return rows;
  next.splice(index,0,existing||song);
  return next;
}

export function parseSongLinks(text, catalog, queued) {
  const known=new Map(catalog.map(song=>[song.id,song]));
  const present=new Set(queued.map(song=>song.id));
  const seen=new Set(), rejected=[];
  const songs=[];
  let repeats=0,existing=0;
  text.split(/\r?\n/).forEach((line,i)=>{
    const row=line.trim();
    if(!row)return;
    const [url,...words]=row.split(/\s+/);
    const id=/^https?:\/\//i.test(url) ? videoId(url) : undefined;
    if(!id){rejected.push(i+1);return;}
    if(seen.has(id)){repeats++;return;}
    seen.add(id);
    if(present.has(id)){existing++;return;}
    songs.push(known.get(id)||{id,title:Array.from(words.join(" ")).slice(0,240).join("")||"YouTube · "+id,artist:"YouTube"});
  });
  return {songs,existing,repeats,rejected};
}

export function addQueued(rows, songs, current, playNext) {
  const seen=new Set(rows.map(t=>t.id));
  const fresh=songs.filter(t=>{
    if(seen.has(t.id))return false;
    seen.add(t.id);
    return true;
  });
  if(!fresh.length)return rows;
  if(rows.length+fresh.length>queueLimit)return null;
  const next=rows.slice();
  next.splice(playNext ? rows.findIndex(t=>t.id===current)+1 : next.length,0,...fresh);
  return next;
}
