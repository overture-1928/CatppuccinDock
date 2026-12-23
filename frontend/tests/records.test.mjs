import test from "node:test";
import assert from "node:assert/strict";
import {appFile,readImport} from "../src/features/apps/records/importRecords.js";
import {arrangeRecords, dateField, indexRecords, readListOptions, recordHint, toggleRange, withPins} from "../src/features/apps/records/records.js";

const rows=[
  {id:"internal",title:"업무 정리",body:"배포 확인",day:"2028-02-29",versions:["폐기 문구"]},
  {id:"beta", title:"기술 위키",aliases:["작업 목록"]},
  {id:"gamma",title:"업무 정리",quantity:12,shop:"마트"},
];
test("record search ignores hidden versions and ids and matches Korean initials and numbers",()=>{
  assert.deepEqual(indexRecords(rows,[],"ㅇㅁ ㅈㄹ ㅂㅍ"),[rows[0]]);
  assert.deepEqual(indexRecords(rows,[],"internal"),[]);
  assert.deepEqual(indexRecords(rows,[],"폐기 문구"),[]);
  assert.deepEqual(indexRecords(rows,[],"작업 목록"),[rows[1]]);
  assert.deepEqual(indexRecords(rows,[],"마트 12"),[rows[2]]);
  assert.equal(recordHint(rows[0]),"2028-02-29");
});
test("pins only reorder directory matches within the active filter",()=>{
  const pins=["gamma","removed","beta"];
  assert.deepEqual(indexRecords(rows,pins,""),[rows[1],rows[2],rows[0]]);
  assert.deepEqual(indexRecords(rows.slice(0,2),pins,"",true),[rows[1]]);
  assert.deepEqual(indexRecords(rows,pins,"업무",true),[rows[2]]);
  assert.equal(rows[0].id,"internal");
});
test("invalid preferences are ignored and saved ids are unique",()=>{
  for(const v of ["",null,"{","false",'{"compact":"true","pins":5}']){
    assert.deepEqual(readListOptions(v),{compact:false,pins:[]});
  }
  assert.deepEqual(readListOptions('{"compact":true,"pins":[0,"a","a",null,"b"]}'),{compact:true,pins:["a","b"]});
});

test("sorting is stable and leaves the app's own order and undated entries intact",()=>{
  const list=[
    {id:"a", title:"회의 10",day:"2027-01-12",time:"18:00"},
    {id:"b", title:"회의 2"},
    {id:"c", title:"회의 1",day:"2027-01-12",time:"10:00"},
    {id:"d", title:"회의 1",day:"2026-12-08"},
  ];
  const sorted=(order,pinsFirst=false)=>arrangeRecords(list,{pins:["b"],order,pinsFirst},dateField(list),"ko-KR").map(r=>r.id).join("");
  assert.equal(sorted("title"),"cdba");
  assert.equal(sorted("title-desc"),"abcd");
  assert.equal(sorted("date"),"dcab");
  assert.equal(sorted("date-desc"),"acdb");
  assert.equal(sorted("date",true),"bdca");
  assert.equal(sorted("",true),"bacd");
  assert.equal(sorted(""),"abcd");
  assert.equal(dateField([{birthday:"1999-01-01"}]).key,"birthday");
  assert.equal(dateField([{first:""}]),null);
});

test("view options keep only existing pin ids and supported choices",()=>{
  const saved=readListOptions('{"order":"title","pins":["removed","beta"],"pinsFirst":true,"query":"secret"}');
  const pinned=withPins(saved,rows,["gamma","missing","gamma"],true);
  assert.deepEqual(pinned,{pins:["beta","gamma"],compact:false,pinsFirst:true,order:"title"});
  assert.deepEqual(withPins(pinned,rows,["beta","gamma"],false).pins,[]);
  assert.deepEqual(readListOptions('{"order":"unknown","pinsFirst":"true"}'),{compact:false,pins:[]});
  assert.deepEqual(saved.pins,["removed","beta"]);
});

test("range selection respects the current filter and export round-trips just the review",()=>{
  const original=new Set(["beta"]);
  const visible=[rows[0],rows[2]];
  const all=toggleRange(original,visible,"gamma","internal",true);
  assert.deepEqual([...original],["beta"]);
  assert.equal(all.size,3);
  const remaining=toggleRange(all,visible,"beta","internal",false);
  assert.deepEqual([...remaining],["beta","gamma"]);
  assert.deepEqual([...toggleRange(all,visible,"internal","gamma",false)],["beta"]);
  const doc=appFile("contacts",rows.filter(r=>remaining.has(r.id)));
  assert.deepEqual(readImport(doc,"contacts"),rows.slice(1));
  assert.throws(()=>readImport(doc,"assets"));
});
