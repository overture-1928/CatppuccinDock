import test from "node:test";
import assert from "node:assert/strict";
import {entryFields, initialFieldValue, fieldIssue} from "../src/features/apps/records/entry.js";

test("entry fields preserve zero, normalize pasted lines and resolve the initial option", () => {
  assert.equal(initialFieldValue(["n","횟수","number",10], {n:0}), "0");
  assert.equal(initialFieldValue(["body","내용","area"], {body:"a\r\nb\rc"}), "a\nb\nc");
  const stage=["stage","단계",[["todo","할 일"],["done","완료"]],"done"];
  assert.equal(initialFieldValue(stage), "done");
  assert.equal(initialFieldValue(stage,{stage:"legacy"}), "todo");
  assert.equal(initialFieldValue(["day","날짜","date","2026-11-01"], {day:""}), "");
});

test("entry fields group consecutive short items without changing the original schema", () => {
  const fields=[["day","","date"],["title"],["time"],["qty"],["body","","area"],["url","","url"],["group"]];
  assert.deepEqual(entryFields(fields).map(({field,paired})=>[field[0],paired]),[
    ["title",false],["day",true],["time",true],["qty",false],["body",false],["url",false],["group",false],
  ]);
  assert.equal(fields[0][0],"day");
});

test("entry validation distinguishes empty required fields from malformed or out of range values", () => {
  const check=(validity, attrs={}) => fieldIssue({willValidate:true,required:true,value:"3",validity,...attrs});
  assert.equal(check({valid:true},{value:" \n"}),"필수 항목을 입력하세요.");
  assert.equal(check({valid:true},{required:false,value:""}),"");
  assert.equal(check({badInput:true,valueMissing:true}),"입력 형식을 확인하세요.");
  assert.equal(check({stepMismatch:true}),"입력 단위를 확인하세요.");
  assert.equal(check({rangeOverflow:true}),"허용 범위를 확인하세요.");
  assert.equal(check({rangeUnderflow:true},{willValidate:false}),"");
  assert.match(check({typeMismatch:true},{type:"url"}),/http/);
});
