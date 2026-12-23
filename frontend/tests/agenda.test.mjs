import test from "node:test";
import assert from "node:assert/strict";
import { findAgenda, placeWithLink, selectedSlot, timelineBlocks } from "../src/features/calendar/agenda.js";
const day="2028-02-29";
const event=(id,time,minutes,extra={})=>({id,title:id,time,minutes,day,repeat:"한 번",...extra});
test("overlap chains have stable lanes and release space for the next cluster",()=>{
  const rows=[event("a","09:00",60),event("b","09:30",60),event("c","10:00",60),event("d","11:00",60)];
  const slots=timelineBlocks(rows,day);
  assert.deepEqual(slots.map(r=>[r.column,r.columns]),[[0,2],[1,2],[0,2],[0,1]]);
});
test("short events and midnight continuations never overflow the day or obscure each other",()=>{
  const rows=[event("night","23:50",55,{day:"2028-02-28"}),event("a","00:00",2),event("b","00:02",3),
    event("c","23:59",5),event("boundary","23:30",30,{day:"2028-02-28"})];
  const slots=timelineBlocks(rows,day);
  assert.equal(slots.length,4);
  assert.equal(slots[0].date,"2028-02-28");
  assert.equal(slots[0].continued,true);
  assert.equal(slots[0].end,45);
  assert.equal(slots[0].columns,3);
  assert.equal(slots[3].end,1440);
  assert.ok(slots.every(({start,end})=>start>=0&&end-start>=22));
});
test("agenda results respect changed and skipped instances and the original month anchor",()=>{
  const series=event("회의","13:00",30,{day:"2028-01-31",repeat:"매월",exceptions:{
    "2028-02-29":{title:"개발 회의",place:"소회의실",time:"14:00",minutes:25},"2028-04-30":null}});
  const scope={from:"2028-01-01",to:"2028-05-31"};
  assert.deepEqual(findAgenda([series],[],scope).map(r=>r.day),["2028-01-31",day,"2028-03-31","2028-05-31"]);
  assert.equal(findAgenda([series],[],{...scope,query:"ㄱㅂ 소회"})[0].time,"14:00");
  const weekly=event("동기화","12:00",30,{day:"2020-02-04",repeat:"매주"});
  assert.equal(findAgenda([weekly],[],{from:day,to:day})[0].day,day);
});
test("agenda search validates dates, limits the range and filters by task or event",()=>{
  const tasks=[{name:"문서 확인",due:day,done:true},{name:"기한 없음",due:null}];
  const options={from:"2028-01-01",to:"2028-12-31",kind:"tasks"};
  assert.deepEqual(findAgenda([event("a","12:00",30)],tasks,options).map(r=>r.task),tasks.slice(0,1));
  for(const from of ["","2028-02-30","2027-12-31","2029-02-02"])
    assert.equal(findAgenda([],[],{...options,from}),null);
});
test("forward and reverse drag use the same interval and taps stop at midnight",()=>{
  assert.deepEqual(selectedSlot(day,480,570),selectedSlot(day,570,480));
  assert.deepEqual(selectedSlot(day,480,570),{day,time:"08:00",minutes:90});
  assert.deepEqual(selectedSlot(day,1425),{day,time:"23:45",minutes:15});
});
test("bookmark attachments preserve a venue and reject duplicates, credentials and truncation",()=>{
  const url="https://example.org/call";
  assert.equal(placeWithLink("강당",url),"강당 "+url);
  assert.equal(placeWithLink("강당 "+url,url),"강당 "+url);
  assert.equal(placeWithLink("x".repeat(181),url),null);
  assert.equal(placeWithLink("","javascript:void(0)"),null);
  assert.equal(placeWithLink("","https://user:pass@example.org"),null);
});
