import test from "node:test";
import assert from "node:assert/strict";
import {historyStep, matchInventory, metricSeries, metricStatus, moveItem, reorderVisible, sameLayout, snapshot} from "../src/features/statusbar/footerLayout.js";

test("footer sorting only replaces draggable positions when items are hidden or conditional",()=>{
  const order=["tabs","recent","weather","clock","settings","logout"];
  const visible=["tabs","clock","settings","logout"];
  const moved=moveItem(visible,"clock","Home");
  assert.deepEqual(reorderVisible(order,visible,moved),["clock","recent","weather","tabs","settings","logout"]);
  assert.equal(reorderVisible(order,visible,["clock","tabs",null,"settings"]),null);
  assert.equal(reorderVisible(order,visible,[...moved,"timer"]),null);
  assert.equal(reorderVisible(order,visible,moved.slice(1)),null);
  assert.deepEqual(moveItem(visible,"tabs","End"),["clock","settings","logout","tabs"]);
  assert.equal(moveItem(visible,"tabs",-1),visible);
});
test("layout snapshots keep the account's hidden items separate from restrictions",()=>{
  const state={order:["theme","tabs","clock"],hidden:["tabs","clock"],personal_hidden:["clock"]};
  const first=snapshot(state);
  state.order.reverse();
  assert.deepEqual(first,{order:["theme","tabs","clock"],hidden:["clock"]});
  const second=snapshot(state);
  const changes=historyStep({past:[],future:[]},first,second);
  assert.deepEqual(historyStep(changes,second,first,"undo"),{past:[],future:[second]});
  assert.deepEqual(historyStep({past:[],future:[second]},first,second,"redo"),changes);
  assert.ok(sameLayout({order:first.order,hidden:["tabs","clock"]},{order:first.order,hidden:["clock","tabs"]}));
});
test("monitor changes reconcile the layout without reviving removed entries",()=>{
  const draft={order:["metric:gone","clock","tabs"],hidden:["clock","metric:gone"]};
  const latest={order:["tabs","clock","metric:new"],hidden:["metric:new"]};
  assert.deepEqual(matchInventory(draft,latest),{order:["clock","tabs","metric:new"],hidden:["clock","metric:new"]});
});
test("graphs preserve gaps, zero and single observations without misreporting missing values",()=>{
  const series=metricSeries([0,null,1,2,NaN,undefined]);
  assert.deepEqual(series.segments.map(row=>row.length),[1,2]);
  assert.deepEqual([series.count,series.min,series.max,series.average,series.missing],[3,0,2,1,3]);
  assert.deepEqual(metricSeries([null]).segments,[]);
  assert.deepEqual(metricSeries([7]).segments,[[[32,12]]]);
});
test("monitor freshness and connection success are independent from target health",()=>{
  const widget={enabled:true,display:"status",interval:90,checked_at:500,result:{available:true,state:"down"}};
  assert.equal(metricStatus(widget,520),"down");
  assert.equal(metricStatus(widget,1000),"stale");
  assert.equal(metricStatus({...widget,enabled:false},1000),"paused");
  assert.equal(metricStatus({...widget,result:{available:false}},520),"error");
  assert.equal(metricStatus({...widget,checked_at:null,result:{}},520),"pending");
});
