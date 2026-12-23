import test from "node:test";
import assert from "node:assert/strict";
import {noteTasks, toggleChecklist, checklist, checkLine, continueChecklist} from "../src/features/widgets/noteTasks.js";

test("selection toggles checkboxes without changing other lines",()=>{
  const text="제목\n- 할 일\n다음 항목\n끝";
  const first=toggleChecklist(text,3,text.length-1);
  assert.equal(first.text,"제목\n- [ ] 할 일\n- [ ] 다음 항목\n끝");
  const second=toggleChecklist(first.text,first.start,first.end);
  assert.equal(second.text,"제목\n- [x] 할 일\n- [x] 다음 항목\n끝");
  assert.deepEqual(toggleChecklist("",0,0),{text:"- [ ] ",start:6,end:6});
});
test("task extraction ignores completed entries and avoids silent truncation",()=>{
  const src="1) 검토\n- [X] 제출\n* 검토\n- [ ] 확인\t하기\n\n"+'가'.repeat(161);
  assert.deepEqual(noteTasks(src),{names:["검토","확인 하기"],completed:1,tooLong:1});
});

test("inline checklist preserves spaces, indentation, repeated text and CRLF",()=>{
  const note="🏕️  일정\r\n + [X] 예매\r\n\t[ ] 예매  \r\n1. [ ]예매\r\n- [ ] ";
  const {total,done,lines}=checklist(note);
  assert.equal(total,3);
  assert.equal(done,1);
  assert.equal(checkLine(note,lines[2].at),note.replace("\t[ ]","\t[x]"));
  assert.equal(checkLine(note,0),note);
  assert.equal(checkLine(note,lines[1].at),note.replace("[X]","[ ]"));
  assert.deepEqual(noteTasks(note,true),{names:["예매"],completed:1,tooLong:0});
  assert.deepEqual(noteTasks(note).names,["🏕️ 일정","예매"]);
  assert.equal(toggleChecklist("1) [X] 항목",0,1).text,"1) [ ] 항목");
});

test("enter continues a list at line end, then removes an empty marker",()=>{
  const value="  * [x] 점검";
  const next=continueChecklist(value+"\n끝",value.length,value.length);
  assert.equal(next.text,value+"\n  * [ ] \n끝");
  assert.equal(continueChecklist(next.text,next.start,next.end).text,value+"\n\n끝");
  assert.equal(continueChecklist(value,2,2),undefined);
  assert.equal(continueChecklist(value,0,value.length),undefined);
  const numbered="9) [ ] 가져가기";
  assert.equal(continueChecklist(numbered,numbered.length,numbered.length).text,numbered+"\n10) [ ] ");
});
