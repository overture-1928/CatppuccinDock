import {test} from "node:test";
import assert from "node:assert/strict";
import {viewDelta,fieldMatch,deviations,diagnose,patterns,eventService} from "../src/features/operations/monitoring/analysis.js";
import {albumKey,albumTracks,changesFor,feedbackRank,mergeReview,monthly} from "../src/features/music/library/musicInsights.js";
import {notifications} from "../src/features/widgets/layout/atelier.js";

test("send only changed view fields and updated tiles, preserve independent order",()=>{
  const a={id:"a"},b={id:"b"},base={revision:"r1",history:[{}],reserve:120,tiles:[a,b]};
  const next={...base,history:[],reserve:180,tiles:[{...b,group:"n"},a]};
  assert.deepEqual(viewDelta(base,next),{revision:"r1",fields:{reserve:180},changed:[next.tiles[0]],removed:[],sequence:["b","a"]});
  assert.deepEqual(viewDelta(next,{...next,tiles:[a]}).removed,["b"]);
});
test("separate consecutive alert episodes on recovery and service",()=>{
  const events=["alarm","alarm","recovery","alarm","alarm"].map((kind,i)=>({kind,source:"a",at:i+1,message:"db"}));
  const services=[{id:"a",name:"db"},{id:"b",name:"db2"}];
  const out=notifications(events.reverse(),services,{policies:[{id:"a",minimum:2,group:true}]});
  assert.deepEqual(out.map(e=>[e.at,e.count]),[[5,2],[2,2]]);
  assert.equal(eventService({source:"a",message:"db2"},services).id,"a");
  assert.equal(eventService({message:"db2 down"},services).id,"b");
});
test("reject ambiguous matches and diagnose broken fields without hiding zero values",()=>{
  assert.equal(fieldMatch("MemoryUsage",["mem_used","disk"]),"mem_used");
  assert.equal(fieldMatch("RAM usage",["mem_used","memory_used"]),null);
  const found=diagnose([{name:"ratio",first:{field:"n"},operator:"/",second:{field:"n"}}],[{id:"s",metrics:{n:0}}],[{group:"g",id:"a",watch:"gone"}],[],"s",{});
  assert.equal(found.length,3);
});
test("only compare distinct weeks in the same local hour",()=>{
  const rows=[[0,{n:10}],[3600,{n:90}],[604800,{n:10}],[1209600,{n:99}]];
  assert.equal(deviations(rows.slice(0,3),"Asia/Seoul").length,0);
  assert.equal(deviations(rows,"Asia/Seoul")[0].mean,10);
});
test("bookmark combinations count once per session",()=>{
  const out=patterns([{name:"dev",categories:[{name:"logs",links:[{id:"a",name:"A"},{id:"b",name:"B"}]}]}],[["a",1],["b",100],["a",110],["b",500000],["a",500100]]);
  assert.deepEqual(out.pairs,[["A + B",2]]);
  assert.equal(out.categories[0][1],5);
});
test("release id joins compilation artists while keeping editions separate",()=>{
  const a={release:"r",artist:"a",number:2,album:"hits"},b={...a,artist:"b",number:1};
  assert.equal(albumKey(a),albumKey(b));assert.notEqual(albumKey(a),albumKey({...a,release:"s"}));
  assert.deepEqual(albumTracks([a,b]),[b,a]);
});
test("playlist duplicates, alternate recordings, discovery and recommendation feedback",()=>{
  const a={id:"a",title:"A",artist:"I"},b={...a,id:"b",title:"A (live)"};
  const report=mergeReview([a],[{tracks:[b,a]}]);
  assert.equal(report.duplicates,1);assert.equal(report.results[0].other,a);
  assert.deepEqual(changesFor([b],[a]),{added:[b],removed:[a]});
  assert.equal(feedbackRank([a,b],[{id:"a",feedback:"less"}])[0],b);
  const stats=monthly([{day:"2026-10-01",track:a},{day:"2026-11-01",track:a},{day:"2026-11-02",track:b}],"2026-11");
  assert.equal(stats.fresh,1);
});
