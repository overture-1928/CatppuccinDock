import {test} from "node:test";
import assert from "node:assert/strict";
import {applies,resolveAddress,eventId,evaluateFormula,snapshot,stats,changesFor,recommendation} from "../src/features/operations/monitoring/signals.js";
import {findBookmarks} from "../src/features/search/search.js";

test("night mode uses the start day after midnight and matches a selected app",()=>{
  const mode={days:[1],app:"music",start:"22:00",end:"02:00"};
  assert.ok(applies(mode,"2026-12-14","22:00","music"));
  assert.ok(applies(mode,"2026-12-15","01:59","music"));
  assert.equal(applies(mode,"2026-12-15","02:00","music"),false);
  assert.equal(applies(mode,"2026-12-15","01:59","notes"),false);
  assert.equal(applies({days:[]},"2026-12-14","01:59","music"),false);
});
test("internal URLs require a matching host and healthy service when set",()=>{
  const original={url:"https://home.example/"},route={local:"https://internal.local/",host:"home",service:"s"};
  const resolve=(service,host="home")=>resolveAddress(original,route,host,[service],original);
  assert.equal(resolve({id:"s",at:100}).url,route.local);
  assert.equal(resolve({id:"s",at:100},"outside"),original);
  assert.equal(resolve({id:"s",at:100,error:"unavailable"}),original);
  assert.equal(resolve({id:"s"}),original);
  assert.equal(resolveAddress(original,{local:"javascript:void(0)"},"home",[],original),original);
  assert.equal(resolveAddress(original,{local:"https://bad@home"},"home",[],original),original);
});
test("observations use the selected hour and never substitute live readings for gaps",()=>{
  const s={id:"p",metrics:{cpu:10}},series={p:[[3600,{cpu:0}]]};
  assert.equal(snapshot(s,series,3601).cpu,0);
  assert.deepEqual(snapshot(s,series,7300),{});
  assert.equal(snapshot(s,series,null).cpu,10);
  const formula={first:"a",second:"b",operator:"%"};
  assert.equal(evaluateFormula(formula,k=>({a:5,b:20})[k]),25);
  assert.equal(evaluateFormula(formula,k=>({a:5,b:0})[k]),null);
  assert.equal(evaluateFormula(formula,k=>({a:5})[k]),null);
});
test("capacity projection requires a full day and rolling anomalies use comparable hours",()=>{
  const series=Array.from({length:97},(_,i)=>[3600*i,{disk_pct:20+i/2,cpu:i===96?92:20}]);
  assert.equal(stats(series.slice(0,24),"disk_pct").days,null);
  assert.ok(Math.abs(stats(series,"disk_pct").days-32/12)<1e-8);
  assert.equal(stats(series,"cpu").anomaly,true);
  assert.equal(stats(series.slice(1),"cpu").anomaly,false);
  assert.equal(stats(series.filter((_,i)=>i!==8),"cpu").missing,1);
  assert.equal(stats(series,"unknown"),null);
});
test("changes, event identity, and listening recommendations remain deterministic",()=>{
  const before=[{i:"test",x:1,y:0,w:4,h:3}];
  assert.equal(changesFor(before,before).length,0);
  assert.equal(changesFor(before,[{...before[0],w:5}])[0].id,"test");
  const event={at:200,kind:"music",message:"one"};
  assert.notEqual(eventId(event),eventId({...event,message:"two"}));
  const pool=[{id:"1",artist:"A"},{id:"2",artist:"A"},{id:"3"},{id:"4",file:true},{id:"5",artist:"A"}];
  assert.deepEqual(recommendation(pool,pool[0],{},["2"]).map(t=>t.id),["5","3"]);
});
test("Korean initials use the refreshed index after edits",()=>{
  const link={name:"음악 검색",url:"https://example.org",id:"s"};
  const tabs=[{name:"A",categories:[{name:"B",links:[link]}]}];
  assert.equal(findBookmarks(tabs,"ㅇㅇ ㄱㅅ").length,1);
  link.name="달력";
  assert.equal(findBookmarks(tabs,"ㅇㅇ").length,0);
  assert.equal(findBookmarks(tabs,"ㄷㄹ").length,1);
});

