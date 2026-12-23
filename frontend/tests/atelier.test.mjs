import {test} from "node:test";
import assert from "node:assert/strict";
import {notifications,unread,surface,thresholdCount} from "../src/features/widgets/layout/atelier.js";
import {applies,eventId} from "../src/features/operations/monitoring/signals.js";
import {permitted} from "../src/features/dock/companion/views.js";

test("location overrides preserve legacy rail visibility",()=>{
  const rule={hide:["cover","rail"],parts:{home:[],expanded:["next"]}};
  assert.deepEqual(surface(rule,"home").hide,["rail"]);
  assert.deepEqual(surface(rule,"expanded").hide,["next","rail"]);
  assert.equal(permitted({...rule,rail:true},"today"),false);
  assert.equal(permitted({rail:false},"today"),false);
  assert.equal(permitted({rail:true},"today"),true);
});
test("seven day comparisons count separate incident windows, ignoring missing values",()=>{
  const f={first:{server:"",field:"n"},operator:"/",second:{server:"b",field:"n"},threshold:1};
  const times=[0,195,196,197,199,200].map(i=>i*3600);
  const series={a:times.map(t=>[t,{n:9}]),b:times.map(t=>[t,{n:t===197*3600?0:2}])};
  assert.deepEqual(thresholdCount(f,series,"a",times.at(-1)),{valid:4,count:2});
  assert.equal(thresholdCount({...f,below:true},series,"a",times.at(-1)).count,0);
});
test("mode triggers combine with configured weekdays, clocks and app",()=>{
  const rule={trigger:"failure",days:[3],start:"22:00",end:"04:00",app:"music"};
  assert.equal(applies(rule,"2026-12-17","02:00","music",()=>true),true);
  assert.equal(applies(rule,"2026-12-17","02:00","music",()=>false),false);
  assert.equal(applies(rule,"2026-12-17","02:00","calendar",()=>true),false);
});
test("notification rules apply before reading without rewriting the raw feed",()=>{
  const services=[{id:"a",name:"A"},{id:"b",name:"B"}];
  const events=[1,2,3].map(at=>({at,kind:"warning",source:at===2?"b":"a",message:"test"}));
  const book={policies:[{id:"a",minimum:2,group:true,importance:"urgent"},{id:"b",importance:"mute"}]};
  const rows=notifications(events,services,book);
  assert.equal(rows.length,1);assert.equal(rows[0].count,2);
  assert.equal(rows[0].at,3);assert.equal(events[2].count,undefined);
  assert.equal(unread(rows,book).length,1);assert.equal(unread(rows,{read:[eventId(rows[0])]}).length,0);
});
