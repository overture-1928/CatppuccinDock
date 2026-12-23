import test from "node:test";
import assert from "node:assert/strict";
import { restorePicks, syncOptions } from "../src/features/settings/components/proxySelection.js";
import { monitorSignal, monitorRows } from "../src/features/settings/monitorReport.js";

const rows = ["work", "home", "dev"].map((name,i) => ({id:String(i), url:"https://"+name+".example/", name}));
test("preview offsets cannot transfer a selection to a new URL, changed name or duplicate", () => {
  const next = [{...rows[2],id:"0"}, {...rows[0],id:"1"}, {...rows[1],id:"2",name:"new"}];
  assert.deepEqual(restorePicks(rows,next,["0","1"],"private"),["1"]);
  next[1].published=true;
  assert.deepEqual(restorePicks(rows,next,["0"],"library"),[]);
  next[0].existing=true;
  assert.deepEqual(restorePicks(rows,next,["2"],"private"),[]);
  assert.deepEqual(restorePicks(rows,next,["2"],"library"),["0"]);
  assert.deepEqual(restorePicks(rows,[],["0","1"],"library"),[]);
});

test("review checks both names and the kind even when the sync ID survives", () => {
  const old=rows.map(row=>({...row,kind:"changed",previous_name:"old"}));
  const next=[old[0],{...old[1],previous_name:"new"}, {...old[2],kind:"removed"}];
  assert.deepEqual(restorePicks(old,next,["0","1","2"],"sync"),["0"]);
});

test("sync options drop response data and normalize empty ports", () => {
  const options={enabled:true,scheme:"https",interval:300,public_port:null};
  assert.deepEqual(syncOptions({...options,public_port:"",interval:"300",revision:"marker",changes:[]}),options);
  assert.equal(syncOptions({...options,public_port:8888}).public_port,8888);
});

const up = ms=>({ms,state:"up"});
const down = {ms:20,state:"down"};
const make = (...history)=>({name:"서버",enabled:true,state:history.at(-1)?.state,history});
test("service signals use successful checks in the previous ten and prioritize recovery", () => {
  const signal = (...history)=>monitorSignal(make(...history));
  assert.deepEqual(signal(up(10),up(10),up(1000)),{});
  assert.deepEqual(signal(up(100),up(99),up(120),up(399)),{});
  assert.deepEqual(signal(up(100),up(99),up(120),up(400)),{change:"slow",median_ms:100,elapsed_ms:400});
  assert.deepEqual(signal(up(600),up(800),up(700),up(1100)),{});
  assert.deepEqual(signal(up(600),up(800),up(700),down,up(2000)),{change:"recovered"});
  assert.deepEqual(signal(up(20),...Array(8).fill(down),up(30),up(40),up(900)),{});
  assert.deepEqual(signal(up(200),down,down,down),{change:"repeated",streak:3});
});
test("issue filters consider active checks only and combine with initial consonant search", () => {
  const repeated=make(down,down);
  const entries=[repeated,{...repeated,enabled:false},{...repeated,name:"사진"},make(down)];
  assert.deepEqual(monitorRows(entries,{filter:"all",signal:"repeated",query:"ㅅㅂ"}),[repeated]);
});
