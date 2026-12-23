import {test} from "node:test";
import assert from "node:assert/strict";
import { recoveryRows, recoveryMatches, recoverySelection } from "../src/features/bookmarks/linkRecovery.js";

const now=1000000;
const rows=recoveryRows([
  {mode:"deleted",entry:"t",id:"a",name:"서버 문서",site:"docs.example",location:"업무 / 참고",saved:true,original:false,expires:now+8*86400},
  {mode:"deleted",entry:"u",id:"b",name:"도서관",site:"book.example",favorite:true,original:true,expires:now+86400},
  {mode:"moved",entry:"v",id:"c",name:"공유 폴더",current:"취미 / 링크",blocked:"changed"},
  {mode:"moved",entry:"w",id:"c",name:"공유 폴더",current:"개발 / 자료",blocked:""},
]);
const matches=(query="",filter="",mode="deleted",entry="")=>recoveryMatches(rows,{query,filter,mode,entry},now).map(r=>r.id);

test("recovery combines Korean initials, host and path across tab and category snapshots",()=>{
  assert.deepEqual(matches("ㅅㅂ docs ㅊㄱ"),["t/a"]);
  assert.deepEqual(matches("도서관","","deleted","t"),[]);
  assert.deepEqual(matches("개발","","moved"),["w/c"]);
  assert.deepEqual(matches("","available","moved"),["w/c"]);
});

test("expiration, saved and missing destination filters remain independent",()=>{
  assert.deepEqual(matches("","expiry"),["u/b"]);
  assert.deepEqual(matches("","saved"),["t/a"]);
  assert.deepEqual(matches("","favorite"),["u/b"]);
  assert.deepEqual(matches("","orphan"),["t/a"]);
});

test("recovery keeps pick order but drops stale, repeated and blocked entries",()=>{
  assert.deepEqual(recoverySelection(rows,["u/b","gone","v/c","t/a","u/b"]).map(r=>r.bookmark),["b","a"]);
  const large = Array.from({length:120},(_,i)=>({id:String(i),bookmark:i}));
  assert.equal(recoverySelection(large,large.map(r=>r.id)).length,100);
});
