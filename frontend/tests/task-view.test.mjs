import assert from "node:assert/strict";
import test from "node:test";
import {taskView, taskMarkdown} from "../src/features/widgets/taskView.js";

const date = "2028-02-28";
const tasks = [
  {name:"회의 준비 10", due:date, done:false},
  {name:"회의 준비 2", due:"2028-02-29", important:true, done:false},
  {name:"회의 안내", due:null, done:false},
  {name:"지난 일", due:"2027-12-31", done:false},
  {name:"마감", due:"2028-03-05", done:true},
  {name:"다음 주", due:"2028-03-06", done:false},
  {name:"지난 회의", due:"2028-02-27", done:true},
];
const names = options => taskView(tasks,date,options).list.map(t=>t.name);
test("the task list combines initials, dates, status and numeric-aware order without mutating tasks",()=>{
  assert.deepEqual(names({query:"ㅎㅇㅈㅂ",sort:"name"}),["회의 준비 2","회의 준비 10"]);
  assert.deepEqual(names({query:"ㅎㅇ 02-29",status:"important"}),["회의 준비 2"]);
  assert.deepEqual(names({query:"회의",sort:"date"}),["지난 회의","회의 준비 10","회의 준비 2","회의 안내"]);
  assert.deepEqual(names({query:"회의",scope:"undated"}),["회의 안내"]);
  assert.equal(tasks[0].name,"회의 준비 10");
  assert.equal(names({})[0],"회의 준비 2");
});
test("calendar day ranges span leap day and include today, excluding completed tasks only for overdue",()=>{
  assert.deepEqual(names({scope:"overdue"}),["지난 일"]);
  assert.deepEqual(names({scope:"tomorrow"}),["회의 준비 2"]);
  assert.deepEqual(names({scope:"2028-02-27"}),["지난 회의"]);
  assert.deepEqual(names({scope:"today"}),["회의 준비 10"]);
  assert.deepEqual(names({scope:"week",sort:"date"}),["회의 준비 10","회의 준비 2","마감"]);
  assert.deepEqual(taskView(tasks,date,{scope:"week",status:"important"}).counts,{all:3,open:2,due:1,important:1,done:1});
  assert.deepEqual(names({scope:"overdue",status:"done"}),[]);
});
test("plain Markdown copy escapes inline markup and keeps one task per line",()=>{
  const items = [{done:true,important:true,name:"[회의]\n*자료* <tag>",due:date}, tasks[2]];
  assert.equal(taskMarkdown(items),"- [x] ★ \\[회의\\] \\*자료\\* \\<tag\\> (2028-02-28)\n- [ ] 회의 안내");
});
