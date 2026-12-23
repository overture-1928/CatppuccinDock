import test from "node:test";
import assert from "node:assert/strict";
import { findQueued, moveQueued, queueAfter, parseSongLinks, addQueued } from "../src/features/music/queue/queueTools.js";

const song=n=>({id:"Q"+String(n).padStart(10,"0"),title:"곡 "+n,artist:"음악가"});
const tracks=Array.from({length:200},(_,n)=>song(n));
const [a,b,c,d]=tracks;
test("queue search keeps original indexes and recognizes initials across fields",()=>{
  const entry={...b,title:"비 오는 밤",artist:"바다",genre:"피아노"};
  assert.deepEqual(findQueued([a,entry,c],"ㅂㄷ ㅇㄴ ㅍㅇㄴ"),[{song:entry,index:1}]);
  assert.equal(findQueued([a,entry,c],"  ").length,3);
});
test("moving and scheduling a track uses stable ids, preserving the original object",()=>{
  const rows=[a,b,c,d];
  assert.deepEqual(moveQueued(rows,d.id,0),[d,a,b,c]);
  assert.equal(moveQueued(rows,"missing",1),rows);
  assert.equal(moveQueued(rows,b.id,4),rows);
  assert.deepEqual(queueAfter(rows,c.id,{...a, title:"changed"}),[b,c,a,d]);
  assert.equal(queueAfter(rows,b.id,c),rows);
  assert.equal(queueAfter(rows,c.id,c),rows);
  assert.deepEqual(queueAfter(rows,undefined,c),[c,a,b,d]);
  assert.deepEqual(rows,[a,b,c,d]);
});
test("pasted YouTube links preserve metadata, optional titles and line numbers",()=>{
  const strings=["https://youtu.be/"+a.id,"","https://music.youtube.com/watch?v="+b.id+"&list=abc Ignore",
    "https://www.youtube.com/watch?v="+b.id,"https://example.com/watch?v="+c.id,"not a link",
    "https://youtu.be/"+c.id+"?t=30 나의 노래","https://www.youtube.com/playlist?list=abc"];
  const result=parseSongLinks(strings.join("\r\n"),[b],[a]);
  assert.deepEqual(result,{songs:[b,{id:c.id,title:"나의 노래",artist:"YouTube"}],existing:1,repeats:1,rejected:[5,6,8]});
  assert.equal(result.songs[0],b);
});
test("bulk insert follows playback order without duplicating tracks",()=>{
  const rows=[a,b];
  assert.deepEqual(addQueued(rows,[a,c,c,d],a.id,true),[a,c,d,b]);
  assert.deepEqual(addQueued(rows,[c,d],undefined,true),[c,d,a,b]);
  assert.deepEqual(addQueued(rows,[a,c,d],b.id,false),[a,b,c,d]);
  assert.equal(addQueued(rows,[b]),rows);
});
test("a full queue permits reordering and refuses overflow without losing its tail",()=>{
  assert.equal(queueAfter(tracks,a.id,song(201)),null);
  assert.equal(queueAfter(tracks,a.id,tracks[199])[1],tracks[199]);
  assert.equal(addQueued(tracks.slice(0,-1),[song(201),song(202)]),null);
  assert.equal(addQueued(tracks.slice(0,-1),[a,song(201)]).length,200);
  assert.equal(tracks.at(-1).id,song(199).id);
});

import {draftApplied,pendingChanges} from "../src/features/dock/editor/draft.js";
import {reconcile} from "../src/features/dock/companion/changes.js";
test("a corrected retry clears only a fully saved note draft",()=>{
  const songA={id:"one",track:"a",at:20,text:"first"};
  const songB={id:"two",track:"b",at:70,text:"other"};
  const source={revision:"r1",marks:[]};
  const pending={source,patch:{marks:[songA]}};
  const retry={marks:[{...songA,text:"corrected"}]};
  const saved={marks:[{text:"corrected",id:"one",at:20,track:"a"}]};
  assert.equal(draftApplied(pending,source,retry,saved),true);
  assert.equal(draftApplied({...pending,patch:{...pending.patch,reserve:true}},source,retry,saved),false);
  const both={source,patch:pendingChanges(source,pending,{marks:[songB]})};
  assert.equal(draftApplied(both,source,retry,saved),false);
  assert.equal(draftApplied(both,source,retry,{marks:[songB,...saved.marks]}),true);
  assert.equal(draftApplied(both,source,retry,{marks:[{...songB,at:0},...saved.marks]}),false);
});
test("concurrent timestamped notes on other tracks merge, divergent text requires a decision",()=>{
  const a={id:"a",track:"one",at:7,text:"intro"};
  const b={id:"b",track:"two",at:9,text:"solo"};
  const base={marks:[a]};
  const mine={marks:[{...a,text:"edit"}]};
  const {data,conflicts}=reconcile(base,mine,{marks:[{...a,at:12},b]});
  assert.deepEqual(data.marks,[{...a,at:12,text:"edit"},b]);
  assert.equal(conflicts.length,0);
  assert.equal(reconcile(base,mine,{marks:[{...a,text:"elsewhere"}]}).conflicts[0].key,"marks/a/text");
});
