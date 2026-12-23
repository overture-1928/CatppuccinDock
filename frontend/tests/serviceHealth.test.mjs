import test from "node:test";
import assert from "node:assert/strict";
import { countServices, serviceState, serviceClock, serviceWhen, serviceView, serviceReport, responseTime } from "../src/shared/lib/serviceHealth.js";

const statuses = [
  {state:"up",elapsed_ms:30,checked_at:40},
  {state:"auth",checked_at:50},
  {state:"down",change:"recovered",elapsed_ms:0},
  {state:"up",change:"slow",elapsed_ms:576,median_ms:90,checked_at:2},
  {state:"up",change:"recovered",elapsed_ms:40},
  {state:"pending",change:"slow"},
];
const rows = statuses.map((s,id)=>({...s,detail:"internal",location:"myself / 홈랩",link:{
  id,name:["사진 백업","배포","서버","메모","도구","뉴스"][id],url:"https://"+id+".test/path?token=hidden",tags:["dev"],
}}));
const view = (q="",filter="all",sort="attention") => serviceView(rows,q,filter,sort,"ko-KR");
const ids = result=>result.rows.map(s=>s.link.id);

test("service status treats auth as reachable, prioritizes failures and separates current changes",()=>{
  assert.deepEqual(rows.map(serviceState),["up","up","down","slow","recovered","pending"]);
  assert.deepEqual(countServices(rows),{up:2,down:1,recovered:1,pending:1,slow:1});
  assert.deepEqual(ids(view()),[2,3,4,5,0,1]);
  assert.deepEqual(ids(view("","slow")),[3]);
  assert.deepEqual(ids(view("","all","recent")).slice(0,3),[1,0,3]);
  assert.deepEqual(ids(view("","all","latency")).slice(0,4),[3,4,0,2]);
  assert.deepEqual(rows.map(s=>s.link.id),[0,1,2,3,4,5]);
});
test("search matches initials, category, tag and host, counts across filters and ignores URL secrets",()=>{
  assert.deepEqual(ids(view("ㅅㅈ 0.test ㅎㄹ #dev mySELF")),[0]);
  assert.equal(view("홈랩","down").totals.slow,1);
  assert.equal(view("token").totals.all,0);
});
test("service report contains only result text and uses the configured date and clock",()=>{
  const clock = {timezone:"America/New_York",format:"12h"};
  assert.equal(serviceClock(40,clock,true),"1969-12-31 07:00 PM");
  assert.equal(serviceClock(40,{timezone:"Asia/Seoul",format:"24h"},true),"1970-01-01 09:00");
  assert.equal(serviceClock(40,{timezone:"Asia/Seoul",format:"12h"}),"09:00 AM");
  assert.equal(serviceClock(40,clock,true),"1969-12-31 07:00 PM");
  const then = Date.parse("2026-04-15T14:59Z") / 1000;
  const now = new Date("2026-04-15T15:01Z");
  assert.equal(serviceWhen(then,{timezone:"Asia/Seoul"},now),"04.15");
  assert.equal(serviceWhen(then,{timezone:"UTC"},now),"14:59");
  assert.equal(serviceWhen(40,clock,now),"1969.12.31");
  assert.equal(serviceWhen(null,clock,now),"");
  assert.equal(responseTime(0),"0 ms");
  assert.equal(responseTime(null),"");
  const report = serviceReport(view("","up").rows,clock);
  assert.equal(report.split("\n").length,2);
  assert.match(report,/사진 백업 · 정상 · 30 ms · 1969-12-31 07:00 PM/);
  assert.doesNotMatch(report,/internal|test|hidden|token|undefined|dev|myself/);
});
