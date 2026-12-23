import { test } from "node:test";
import assert from "node:assert/strict";
import {dateReading,railRows,rearrange,replaceRule} from "../src/features/dock/companion/views.js";
import {eligible,smartTracks,similarTracks} from "../src/features/music/library/mixes.js";

test("rail uses screen filters and pinned order without mutating bookmarks",()=>{
  const base=["a","b","c","d"].map((i,x)=>({i,x,y:0}));
  const settings={a:{screens:["tools"],apps:["shopping"]},b:{pinned:true},c:{hide:["rail"]},d:{}};
  const order=rearrange([],base.map(t=>t.i),"d","a");
  const run=(view,app)=>railRows(base,k=>settings[k],order,view,app).map(t=>t.i);
  assert.deepEqual(run("tools","shopping"),["b","d","a"]);
  assert.deepEqual(run("tools","wiki"),["b","d"]);
  assert.deepEqual(run("today"),["b","d"]);
  assert.deepEqual(base.map(t=>t.i),["a","b","c","d"]);
  assert.deepEqual(replaceRule([{id:"a"},{id:"b"}],"b",null),[{id:"a"}]);
});
test("linked day excludes other days and income",()=>{
  const rows=[{day:"2026-12-01",kind:"수입",amount:50},{day:"2026-12-01",kind:"지출",amount:30},{day:"2026-12-02",kind:"지출",amount:20}];
  assert.equal(dateReading("ledger",rows,"2026-12-01"),"지출 30원 · 2건");
  assert.equal(dateReading("kanban",[{due:"2026-12-02"}],"2026-12-01"),"마감 0건");
});
const tracks=["Rain","Rain (Live)","Moon","Sun","Rain"].map((title,i)=>({id:"id"+i,title,artist:["a","a","b","c","a"][i]}));
test("smart lists combine likes, dates, plays and artist",()=>{
  const now=500000000;
  const result=smartTracks(tracks,{liked:true,plays:2,artist:"a",days:1,order:"popular"},tracks.slice(0,2),
    {id0:{plays:4},id1:{plays:2},id4:{plays:5}},{id0:1,id1:now,id4:now},now);
  assert.deepEqual(result,[tracks[1]]);
  assert.equal(similarTracks(tracks)[0].exact,false);
  assert.equal(similarTracks([tracks[0],tracks[4]])[0].exact,true);
});
test("selection excludes adjacent artists, recent and temporarily hidden songs",()=>{
  const now=500000000;
  const result=eligible(tracks,tracks[0],{gap:1,hours:1,blocked:{id2:now+1,id3:now-1}},[],{id3:{at:now-3600001}},now);
  assert.deepEqual(result,[tracks[3]]);
  assert.deepEqual(eligible(tracks,tracks[0],{gap:1,hours:1,blocked:{id2:now+1}},[],{id3:{at:now-360}},now),[]);
});
