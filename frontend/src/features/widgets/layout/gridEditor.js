import {slide} from "./canvas.js";

function intersection(a,b) {
  return !a.layer && !b.layer && a.x < b.x+b.w && b.x < a.x+a.w && a.y < b.y+b.h && b.y < a.y+a.h;
}

export function conflicts(tiles) {
  const ids=new Set();
  for(let i=0;i<tiles.length;i++){
    for(let j=0;j<i;j++){
      if(intersection(tiles[i],tiles[j])){
        ids.add(tiles[i].i);
        ids.add(tiles[j].i);
      }
    }
  }
  return ids;
}

// For a fixed width the first usable row is either row 0 or the bottom
// edge of an obstacle. Keep horizontal movement minimal at equal heights.
export function arrangeTiles(tiles,pack=false,selected=""){
  const fixed=tiles.filter(t=>t.layer || t.locked);
  const rows=tiles.filter(t=>!t.layer&&!t.locked).sort((a,b)=>a.y-b.y||a.x-b.x);
  if(!pack)rows.sort((a,b)=>Number(b.i===selected)-Number(a.i===selected));
  const placed=[...fixed].sort((a,b)=>a.y-b.y);
  // Reserve the positions of cards that do not need to move before filling gaps.
  const moving=[];
  for(const t of rows){
    if(pack||placed.some(v=>intersection(t,v)))moving.push(t);
    else placed.push(t);
  }
  placed.sort((a,b)=>a.y-b.y);
  for(const t of moving){
    const choices=Array.from({length:13-t.w},(_,x)=>x).sort((a,b)=>Math.abs(a-t.x)-Math.abs(b-t.x));
    const candidates=choices.map(x=>{
      const slot={...t,x,y:0};
      for(const v of placed){
        if(intersection(v,slot))slot.y=v.y+v.h;
      }
      return slot;
    });
    placed.push(candidates.sort((a,b)=>a.y-b.y)[0]);
    placed.sort((a,b)=>a.y-b.y);
  }
  const byId=new Map(placed.map(t=>[t.i,t]));
  return tiles.map(t=>byId.get(t.i));
}

const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function initialGrid(tiles){
  return {past:[],present:tiles,future:[]};
}
export function editGrid(state,action){
  const {past,present,future}=state;
  if(action.type==="reset")return initialGrid(action.tiles);
  if(action.type==="undo")return past.length?{past:past.slice(0,-1),present:past.at(-1),future:[present,...future]}:state;
  if(action.type==="redo")return future.length?{past:[...past,present],present:future[0],future:future.slice(1)}:state;
  const tiles=action.type==="move"?slide(present,action.id,action.patch):action.tiles;
  if(!tiles||equal(tiles,present))return state;
  return {past:[...past.slice(-29),present],present:tiles,future:[]};
}

export function recoverGrid(text,layout,available){
  try{
    const data=JSON.parse(text);
    if(!data||data.revision!==layout.revision||data.base!==layout.base_revision||!Array.isArray(data.tiles))return null;
    const ids=new Set(data.tiles.map(t=>t.i));
    if(ids.size!==data.tiles.length||data.tiles.some(t=>!available.has(t.i)||
      ![t.x,t.y,t.w,t.h].every(Number.isInteger)||t.x<0||t.x+t.w>12||t.y<0||t.y>120000||
      t.w<3||t.w>12||t.h<3||t.h>16))return null;
    if(layout.tiles.some(t=>t.locked&&!equal(t,data.tiles.find(v=>v.i===t.i))))return null;
    return equal(data.tiles,layout.tiles)?null:data.tiles;
  }catch{return null}
}
