import assert from "node:assert/strict";
import test from "node:test";
import { matchVisits, stepLink, visibleLinks } from "../src/features/bookmarks/visitHistory.js";

const day = 86400;
const now = 100 * day;
const items = [
  {id:"new",at:now,count:1},
  {id:"week",at:now-7*day,count:8},
  {id:"old",at:now-32*day,count:3},
  {id:"missing",at:now-35*day,count:10},
];
const links=new Map([
  ["new",{name:"소식",location:"개인 / 뉴스",tags:["날씨"]}],
  ["week",{name:"저장소",location:"개발 / 관리",url:"https://git.test",favorite:true}],
  ["old",{name:"장비",location:"개발 / 운영"}],
]);
const ids=(query="",scope="any",order="recent")=>matchVisits(items,links,query,scope,order,now).map(r=>r.id);

test("recent history searches visible bookmarks by initials, URL, tags and location",()=>{
  assert.deepEqual(ids("ㄴㅆ"),["new"]);
  assert.deepEqual(ids("git.test"),["week"]);
  assert.deepEqual(ids("개발 ㅈㅂ"),["old"]);
  assert.deepEqual(ids("","others"),["new","old"]);
});
test("visit filters use last visit and stable ordering, preserving server order",()=>{
  assert.deepEqual(ids("","week"),["new","week"]);
  assert.deepEqual(ids("","once"),["new"]);
  assert.deepEqual(ids("","older"),["old"]);
  assert.deepEqual(ids("","any","often"),["week","old","new"]);
  assert.deepEqual(ids("","any","oldest"),["old","week","new"]);
  assert.deepEqual(ids(),["new","week","old"]);
});
test("shelf arrows enter from either side and stop at the boundaries",()=>{
  assert.equal(stepLink("ArrowRight",-1,8),0);
  assert.equal(stepLink("ArrowLeft",-1,8),7);
  assert.equal(stepLink("Home",4,8),0);
  assert.equal(stepLink("End",0,8),7);
  assert.equal(stepLink("ArrowRight",7,8),7);
  assert.equal(stepLink("ArrowLeft",0,8),0);
  assert.equal(stepLink("End",1,0),-1);
  assert.equal(stepLink("Tab",1,3),-1);
});
test("shelf only measures the two boundaries of a long uneven list",()=>{
  let reads=0;
  const elements=Array.from({length:1000},(_,i)=>({getBoundingClientRect(){
    reads++;
    return {left:i*30,right:i*30+20+i%4};
  }}));
  assert.deepEqual(visibleLinks(elements,{left:4507,right:4700}),{start:151,end:157});
  assert.ok(reads<=20);
  assert.deepEqual(visibleLinks(elements,{left:20,right:30}),{start:0,end:0});
  assert.deepEqual(visibleLinks([],{left:5,right:20}),{start:0,end:0});
});
