import test from "node:test";
import assert from "node:assert/strict";
import { findAgenda } from "../src/features/calendar/agenda.js";
import { hasPreparation, meetingDraft, meetingSearch, meetingSummary, parsePlace, resolveMeeting } from "../src/features/calendar/meetingPreparation.js";

const data = meetingDraft({notes:"운영 검토",links:["b","bad","a","b"],tasks:["c"],documents:["wiki"]});
const items = {
  links:[{id:"a",name:"서버 A",url:"https://bidden.test/key"},{id:"b",name:"서버 B"}],
  tasks:[{id:"c",name:"결과 정리",done:true},{id:"e",name:"다른 작업"}],
  documents:[{id:"wiki",title:"기준서",body:"문서 본문"}],
};

test("meeting drafts keep missing IDs while summaries only resolve available references in order",()=>{
  assert.deepEqual(data.links,["b","bad","a"]);
  assert.ok(hasPreparation(data));
  assert.equal(hasPreparation(meetingDraft({notes:"   "})),false);
  assert.equal(hasPreparation(meetingDraft({notes:"운영"})),true);
  const selected=resolveMeeting(data,items);
  assert.deepEqual(selected.links.map(item=>item.name),["서버 B","서버 A"]);
  assert.deepEqual(selected.tasks.map(item=>item.name),["결과 정리"]);
  const text=meetingSummary({title:"주간 보고",time:"11:00",place:"동관 https://team.test/path?q=key"},"2032-06-23",data.notes,selected);
  assert.match(text,/2032-06-23 · 11:00 · 동관/);
  assert.match(text,/\[x\] 결과 정리/);
  assert.match(text,/기준서/);
  assert.doesNotMatch(text,/https|문서 본문|다른 작업|key|bad/);
});

test("meeting place text keeps room names, groups identical links and omits credentials",()=>{
  const place=parsePlace("장소 3층 https://examPle.test HTTPS://example.test/ https://example.test/#work https://user:pwd@foo.test");
  assert.equal(place.text,"장소 3층");
  assert.deepEqual(place.links,[{url:"https://example.test/",host:"example.test"},{url:"https://example.test/#work",host:"example.test"}]);
});

test("preparation search uses linked names and notes, skips omitted dates and respects edited occurrences",()=>{
  const prepared=meetingSearch({s:data,missing:{links:["missing"]}},items);
  const rows=[{id:"s",title:"팀 회의",place:"https://meet.test/session-secret",day:"2032-06-16",time:"09:00",repeat:"매주",exceptions:{
    "2032-06-23":{time:"10:30",title:"주간 보고",minutes:30},"2032-06-30":null,
  }}];
  const search=query=>findAgenda(rows,[{name:"운영",due:"2032-06-16"}],{query,kind:"prepared",from:"2032-06-01",to:"2032-06-30",prepared});
  assert.ok(!prepared.has("missing"));
  assert.deepEqual(search("ㅇㅇ ㄱㅌ").map(r=>r.day),["2032-06-16","2032-06-23"]);
  assert.deepEqual(search("기준서 주간").map(r=>r.time),["10:30"]);
  assert.equal(search("서버").length,2);
  assert.equal(search("결과").length,2);
  for(const word of ["다른 작업","문서 본문","bidden","session-secret"]) assert.equal(search(word).length,0);
});
