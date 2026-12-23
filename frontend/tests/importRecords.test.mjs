import test from "node:test";
import assert from "node:assert/strict";
import { compareRecords, differences, importProblem, mergeRecords, readImport } from "../src/features/apps/records/importRecords.js";
const a={id:"a",title:"가",items:[{b:2,c:3}]};
const b={id:"b",title:"나"};
const c={id:"c",title:"다"};
const d={id:"d",title:"라"};
const parse=records=>readImport(JSON.stringify({format:"CatppuccinDock.app/1",app:"wiki",records}),"wiki");
test("portable app import checks envelope, limits, records and duplicate identifiers",()=>{
  assert.deepEqual(parse([a]),[a]);
  for (const invalid of [[a,a],[null],[{...a,title:" "}],[{...a,id:"무효"}],[{...a,id:2}],Array(1001).fill(a)])
    assert.throws(()=>parse(invalid));
  assert.throws(()=>readImport("null","wiki"));
  assert.throws(()=>readImport("[]","time"));
  assert.throws(()=>readImport("{","time"));
  assert.throws(()=>readImport(JSON.stringify({format:"CatppuccinDock.app/1",app:"wiki",records:[]}),"time"));
});
test("portable import merges selected changes and keeps order, ignoring JSONB key order",()=>{
  const incoming=[{...a,items:[{c:3,b:2}]},{...b,title:"새 이름"},d];
  const before=[b,c,a];
  const diff=compareRecords(before,incoming);
  assert.deepEqual(diff.added,[d]);
  assert.deepEqual(diff.same,[a]);
  assert.deepEqual(diff.retained,[c]);
  assert.deepEqual(diff.changed,[incoming[1]]);
  assert.deepEqual(differences(b,incoming[1]),["title"]);
  assert.deepEqual(mergeRecords(before,incoming,new Set(["d"])),[d,b,c,a]);
  assert.deepEqual(mergeRecords(before,incoming,new Set(["b"])),[incoming[1],c,a]);
  assert.equal(compareRecords([a,b],[b,a]).identical,false);
  assert.equal(compareRecords([a],[incoming[0]]).identical,true);
});
test("portable import identifies duplicate journals, wiki aliases, concurrent timers and total limit",()=>{
  assert.ok(importProblem([{...a,day:"2024-01-02"},{...b,day:"2024-01-02"}],"journal"));
  assert.ok(importProblem([{...a,aliases:[b.title]},b],"wiki"));
  assert.ok(importProblem([{start:1},{start:2}],"time"));
  assert.ok(importProblem(Array(1001),"feeds"));
  assert.equal(importProblem(Array(1000),"feeds"),"");
});
