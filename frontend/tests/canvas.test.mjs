import {test} from "node:test";
import assert from "node:assert/strict";
import {slide,overlaps,locationFlags} from "../src/features/widgets/layout/canvas.js";
import {advanceFaults,freshness} from "../src/features/operations/monitoring/faults.js";
import {evaluateFormula,convertUnit} from "../src/features/operations/monitoring/signals.js";
import {smartTracks} from "../src/features/music/library/mixes.js";
import {edition,preferred,tasteRank,queueHistory,filterTrack} from "../src/features/music/library/musicPrefs.js";
import {limitedRead} from "../src/features/widgets/loadGate.js";
import {readingSchedule} from "../src/features/widgets/readingPolicy.js";
import {ownedKeys,retrySave} from "../src/features/dock/editor/recovery.js";

test("legacy side placement, explicit bookmark-only and library-only",()=>{
  assert.equal(locationFlags({}, {}, false).rail,true);
  assert.equal(locationFlags({}, {side:false}, false).rail,false);
  assert.equal(locationFlags({rail:true}, {side:false}, false).rail,true);
  assert.deepEqual(locationFlags({},undefined,true),{home:false,library:true,top:false,footer:false,rail:false});
});
test("canvas clamps coordinates, detects intersections and respects locks",()=>{
  const rows=[{i:"a",x:0,y:0,w:6,h:3},{i:"b",x:6,y:0,w:6,h:3,locked:true}];
  assert.deepEqual(rows,slide(rows,"b",{x:2}));
  assert.ok(!overlaps(rows));
  assert.ok(overlaps(slide(rows,"a",{x:1})));
  assert.equal(slide(rows,"a",{x:100})[0].x,6);
});
test("temporary failure, slow recovery, flapping, expiry and maintenance",()=>{
  let prior={};
  const step=(now,error,maintenance={})=>{
    const next=advanceFaults(prior,[{id:"s",error}],{delay:180,hold:60,maintenance},now*1000);
    prior=next.states;
    return next.active.length;
  };
  assert.equal(step(0,true),0);
  assert.equal(step(179,true),0);
  assert.equal(step(180,true),1);
  assert.equal(step(181,false),1);
  assert.equal(step(201,true),1);
  assert.equal(step(202,false),1);
  assert.equal(step(262,false),0);
  assert.equal(step(290,true,{s:400000}),0);
  assert.equal(step(400,true),0);
  assert.equal(step(580,true),1);
  assert.equal(step(581,true,{s:700000}),0);
  assert.equal(freshness({at:10},150000),"late");
  assert.equal(freshness({at:10},370000),"stale");
  assert.equal(freshness({error:true},370000),"error");
});
test("formula unit conversion keeps unknown readings and invalid dimensions missing",()=>{
  assert.equal(convertUnit(2048,"MiB","GiB"),2);
  assert.equal(convertUnit(500,"ms","s"),.5);
  assert.equal(convertUnit(null,"s","ms"),null);
  assert.equal(convertUnit(20,"ms","GB"),null);
  assert.equal(evaluateFormula({first:{source_unit:"GB",value:5},second:{source_unit:"MB",value:2000},operator:"-"},s=>s.value),3);
});
test("smart lists support union, intersection and exclusions",()=>{
  const rows=[{id:"a",artist:"A"},{id:"b",artist:"B"},{id:"c",artist:"B",title:"Live"}];
  const rule={artist:"B",liked:true,match:"any",exclude:"live, remix"};
  assert.deepEqual(smartTracks(rows,rule,[rows[0]],{},{}),rows.slice(0,2));
  assert.deepEqual(smartTracks(rows,{...rule,match:"all"},[rows[0]],{},{}),[]);
});
test("music sources, edition, filters and taste ranking",()=>{
  const a={id:"12345678901",artist:"Sky",title:"Sun"},b={...a,id:"jf:s:21",album:"Live"},c={...a,artist:"River"};
  assert.equal(preferred(a,[b],["jf","youtube"],()=>false,()=>false),b);
  assert.equal(preferred(a,[b],["jf","youtube"],()=>false,()=>true),a);
  assert.equal(edition(b),"라이브");
  assert.equal(filterTrack(b,{source:"jf",time:"normal",album:"LIVE"},180),true);
  assert.equal(filterTrack(b,{time:"short"},null),false);
  assert.deepEqual(tasteRank([a,c],{"a:River":1}),[c,a]);
});
test("bounded queue undo, redo and branching",()=>{
  let edits={past:[],future:[]};
  for(let i=0;i<40;i++)edits=queueHistory(edits,[i],"edit");
  assert.equal(edits.past.length,20);
  edits=queueHistory(edits,[40],"undo");
  assert.deepEqual(edits.future,[[40]]);
  assert.deepEqual(queueHistory(edits,[39],"redo").past.at(-1),[39]);
  assert.deepEqual(queueHistory(edits,[39],"edit").future,[]);
});
test("concurrent widget load limit and queued cancellation",async()=>{
  const controller=new AbortController();
  let active=0,peak=0,calls=0;
  const load=async()=>{active++;peak=Math.max(peak,active);calls++;await new Promise(r=>setTimeout(r,2));active--};
  const tasks=Array.from({length:75},()=>limitedRead("A",controller.signal,load));
  const cancel=new AbortController();
  const dropped=limitedRead("A",cancel.signal,load);
  cancel.abort();
  await assert.rejects(dropped);
  await Promise.all(tasks);
  assert.equal(peak,3);
  assert.equal(calls,75);
  const policy=readingSchedule(60000,false,true);
  assert.equal(policy.refetchInterval({state:{}}),120000);
  assert.equal(policy.refetchInterval({state:{error:{}}}),30000);
});
test("retry only transient errors, isolate storage",async()=>{
  let calls=0;
  await retrySave(async()=>{if(++calls<3)throw new TypeError()},async()=>{});
  assert.equal(calls,3);
  await assert.rejects(retrySave(async()=>{calls++;throw {status:409}}));
  assert.equal(calls,4);
  const keys=["dock:archive:aa","dock:archive:a","dock:canvas:a:desktop","dock:music:queue:bb","key"];
  const rows=ownedKeys("a",{length:keys.length,key:i=>keys[i],getItem:()=>"{}"});
  assert.deepEqual(rows.map(r=>r.key).sort(),keys.slice(1,3));
});

import {batchQueue} from "../src/features/music/library/musicPrefs.js";
test("queue multi-selection keeps the playing item, respects queue order, and tolerates stale ids",()=>{
  const rows=["A","B","C","D","E"].map(id=>({id}));
  const selected=new Set(["E","A","C","F"]);
  const ids=action=>batchQueue(rows,selected,"C",action).map(r=>r.id).join("");
  assert.equal(ids("next"),"BCAED");
  assert.equal(ids("end"),"BCDAE");
  assert.equal(ids("remove"),"BCD");
  assert.equal(batchQueue(rows,selected,undefined,"next")[0].id,"A");
  assert.equal(rows[0].id,"A");
});
