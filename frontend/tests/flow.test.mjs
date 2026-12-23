import {test} from "node:test";
import assert from "node:assert/strict";
import {releaseReport,deploymentRows,selectMetrics,capacity,deadlines,metricShape,shapeChanges,affectedBy,dateOffset,widgetLimits} from "../src/features/dock/companion/planning.js";
import {fitMusic,listReview,toggleTracks} from "../src/features/music/library/musicPlans.js";
import {loadDraft,storeDraft,pendingChanges} from "../src/features/dock/editor/draft.js";

test("deployment averages ignore incomplete hours, mixed deployment buckets and absent data",()=>{
  const series=[0,1,2,3,4,5,6].map(i=>[i*3600,{cpu:i,load:i<2?1:null,zero:i<3?0:1}]);
  const result=releaseReport(series,3.5*3600,3,6.5*3600);
  const cpu=result.find(m=>m.key==="cpu");
  assert.deepEqual(cpu.samples,[3,2]);
  assert.equal(cpu.before,1);
  assert.equal(cpu.after,4.5);
  assert.equal(result.find(m=>m.key==="load").delta,null);
  assert.equal(result.find(m=>m.key==="zero").percent,null);
});
test("inventory calculations only reserve capacity on the requested host",()=>{
  const rows=capacity({id:"a",cpu:8,ram:20},[{host:"a",cpu:2,ram:4},{host:"b",cpu:10,ram:80}],[{cpu:3,ram:5,count:2}],20);
  assert.ok(Math.abs(rows[0].left+1.6)<1e-8);
  assert.equal(rows[1].left,2);
  assert.equal(capacity({id:"a",cpu:0.3,ram:0},[{host:"a",cpu:0.1,ram:0}],[{cpu:0.2,ram:0,count:1}],0)[0].left,0);
  assert.equal(dateOffset("2024-02-28",1),"2024-02-29");
});
test("monitor stores types without values and does not flag transport failures",()=>{
  const base=metricShape({metrics:{cpu:0,foo:"private"}});
  assert.deepEqual(base,{cpu:"number",foo:"string"});
  assert.equal(shapeChanges(base,metricShape({error:true,metrics:{foo:1}})).length,0);
  assert.equal(shapeChanges(base,{cpu:"string",time:"number"}).length,3);
  assert.equal(affectedBy("s","cpu",[{id:"1",title:"widget",integration_id:"s"}],[{name:"formula",first:{server:"s",field:"cpu"}}],[{id:"widget-1",metric:"cpu"}]).length,2);
});
test("display reasons are independent for each surface",()=>{
  const t={home:false,apps:["kanban"],until_tab:"b",expires:15};
  assert.deepEqual(widgetLimits(t,9,"b","home",""),["북마크 숨김"]);
  assert.deepEqual(widgetLimits(t,19,"b","tools","calendar"),["표시 기한 만료","앱 제한"]);
  assert.deepEqual(widgetLimits(t,9,"b","tools","kanban"),[]);
});
test("time fit chooses complete songs even if the first song looks better",()=>{
  const tracks=[460,350,250,null].map((duration,i)=>({id:String(i),duration}));
  const result=fitMusic(tracks,600);
  assert.equal(result.unknown,1);
  assert.deepEqual(result.rows.map(t=>t.id),["1","2"]);
  assert.equal(fitMusic([tracks[0],tracks[0]],1000).seconds,460);
  assert.deepEqual(fitMusic(tracks,150).rows,[]);
});
test("list comparison includes suggestions for variants and separates both directions",()=>{
  const first={id:"a",title:"Home",artist:"test"},same={...first,title:"Rare",id:"b"};
  const result=listReview([first,same],[{...first,id:"version",title:"Home (live)"},same]);
  assert.equal(result.common.length,1);
  assert.equal(result.send[0].other.id,"version");
  assert.equal(result.receive.length,1);
});
test("failed write drafts stay in the tab by account and book, invalid data ignored",()=>{
  const values=new Map();
  globalThis.sessionStorage={setItem:(k,v)=>values.set(k,v),getItem:k=>values.get(k),removeItem:k=>values.delete(k)};
  try{
    const row={source:{revision:"v"},patch:{lists:[]},at:162};
    storeDraft("a","music-shelf",row);
    assert.equal(loadDraft("b","music-shelf"),null);
    assert.deepEqual(loadDraft("a","music-shelf").patch,row.patch);
    storeDraft("a","music-shelf",null);
    assert.equal(loadDraft("a","music-shelf"),null);
  }finally{delete globalThis.sessionStorage}
});

import {isStaleFrame} from "../src/features/apps/recorder/recording.js";
test("elapsed deltas reject gaps in hourly and live samples",()=>{
  assert.equal(isStaleFrame([0,{}],3599),false);
  assert.equal(isStaleFrame([0,{}],3600),true);
  assert.equal(isStaleFrame([0,{},{}],119),false);
  assert.equal(isStaleFrame([0,{},{}],120),true);
});
test("repeated failures recover separate settings together within a revision",()=>{
  const source={revision:"v",tiles:[{id:"a",top:false},{id:"b"}]};
  const prior={source,patch:{reserve:true,tiles:[{id:"a",top:true},{id:"c"}]}};
  const patch={tiles:[{id:"a",top:false,rail:true},{id:"b"}]};
  assert.deepEqual(pendingChanges(source,prior,patch),{reserve:true,tiles:[{id:"a",top:true,rail:true},{id:"c"}]});
  assert.equal(pendingChanges({...source,revision:"new"},prior,patch),patch);
});
test("upcoming schedules include legacy renewals and overdue checks without old warranties",()=>{
  const result=deadlines([{name:"NAS",due:"2026-02-17",warranty:"2026-02-18"}],
    {backup:{kind:"인증정보",label:"backup",replacement:"2026-03-03",warranty:"2026-03-10"}},"2026-02-24");
  assert.deepEqual(result.map(r=>[r.type,r.date]),[["점검","2026-02-17"],["갱신","2026-03-03"]]);
});

test("bulk song choice keeps other searches and respects destination capacity",()=>{
  const keep=["a0","b3"];
  const next=toggleTracks(keep,["a0","a1","a2"],1);
  assert.deepEqual(next,["a0","b3","a1"]);
  assert.deepEqual(toggleTracks(next,["a1"],0),keep);
  assert.deepEqual(toggleTracks(keep,["b1"],0),keep);
  assert.deepEqual(toggleTracks(next,["a0","a1"],0),["b3"]);
});
test("an updated release feed can reorder applications without losing identity",()=>{
  const one={app:"alpha",at:"2026-01-02T01:30:00Z",revision:"a"};
  const two={...one,app:"beta",at:"2026-01-02T01:32:00Z"};
  const key=deploymentRows([one])[0].key;
  const rows=deploymentRows([one,two,one,{...one,at:"invalid"}]);
  assert.equal(rows.length,2);
  assert.equal(rows[1].key,key);
  assert.notEqual(rows[0].key,key);
});
test("metric comparison filters partial ranges, increases and decreases",()=>{
  const data=releaseReport([[0,{cpu:2,RAM:8}],[3600,{cpu:3,RAM:4,new:2}]],3600,1,7200);
  assert.deepEqual(selectMetrics(data,"","up",1).map(v=>v.key),["cpu"]);
  assert.deepEqual(selectMetrics(data,"ra","down",1).map(v=>v.key),["RAM"]);
  assert.deepEqual(selectMetrics(data,"","incomplete",1).map(v=>v.key),["new"]);
  assert.equal(selectMetrics(data,"","complete",1).length,2);
});
