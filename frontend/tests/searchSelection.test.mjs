import test from "node:test";
import assert from "node:assert/strict";
import { extendWindow, firstPage, stepResult, selectRange, selectionRows, refineSelection, reviewSelection } from "../src/features/search/searchSelection.js";

test("every result is keyboard reachable in both directions with a bounded DOM",()=>{
  for (const total of [0,1,7,8,9,20,44,45,52,10000]) for (const extras of [0,4]) {
    const count=total+extras;
    for(const direction of [1,-1]){
      let state={start:0,end:firstPage,active:-1};
      for(let i=0;i<count*2;i++){
        state=stepResult({...state,total,extras},direction>0?"ArrowDown":"ArrowUp");
        const {active,start,end}=state;
        const shown=Math.min(end,total)-start;
        const logical=active<shown?start+active:total+active-shown;
        assert.equal(logical,direction>0?i%count:count-1-i%count);
        assert.ok(active>=0&&active<shown+extras&&shown<=44);
      }
    }
  }
});
test("page keys cross the first window, clamp at the edges and handle empty results",()=>{
  const first={start:0,end:8,active:0,total:56,extras:0};
  assert.deepEqual(stepResult(first,"PageDown"),{start:0,end:20,active:8});
  assert.equal(stepResult({...first,total:0},"ArrowDown").active,-1);
  assert.equal(stepResult(first,"PageUp").active,0);
  const far=stepResult({...first,extras:1,total:10000,active:8},"PageUp");
  assert.equal(far.start+far.active,9992);
  assert.ok(far.active>=0 && far.active<44);
  assert.deepEqual(extendWindow(0,44,45),{start:1,end:45});
  assert.deepEqual(extendWindow(1,45,45,-1),{start:0,end:44});
});
test("range selection works in either direction and an anchor outside the current result does not leak in",()=>{
  const rows=Array.from({length:520},(_,i)=>({id:"k"+i}));
  const chosen=selectRange(["elsewhere"],rows,"k4","k1",true);
  assert.deepEqual(chosen.ids,["elsewhere","k1","k2","k3","k4"]);
  assert.deepEqual(selectRange(chosen.ids,rows,"k1","k4",true).ids,["elsewhere"]);
  assert.deepEqual(selectRange([],rows,"unrelated","k7",true).ids,["k7"]);
  const capped=selectRange([],rows,"k0","k519",true);
  assert.equal(capped.ids.length,500);
  assert.equal(capped.skipped,20);
});
test("review resolves current titles in pick order and keeps private content out of exports",()=>{
  const rows=selectionRows([{name:"Home",categories:[{name:"Read",links:[
    {id:"a",name:"One",note:"private",url:"https://a.test"},
    {id:"b",name:"Two",tags:["private"],url:"https://b.test"},
  ]}]}],["b","missing","a"]);
  assert.deepEqual(rows.map(r=>r.id),["b","a"]);
  assert.equal(rows[0].location,"Home / Read");
  assert.ok(!JSON.stringify(rows).includes("private"));
});

import { movePreview, movePayload, planTags, planRename, restoreTagPlan } from "../src/features/bookmarks/selectionPlan.js";

test("multi-tag preview excludes unchanged rows, removes only requested tags and leaves other links alone",()=>{
  const rows=[{id:"a"},{id:"b"}], old={a:["문서","확인"],b:["작업"],c:["문서"]};
  const add=planTags(rows,old,"#문서, 확인, 문서");
  assert.deepEqual([...add.changed],["b"]);
  assert.deepEqual(add.tags.b,["작업","문서","확인"]);
  const remove=planTags(rows,add.tags,"문서,확인",true);
  assert.deepEqual(remove.tags,{b:["작업"],c:["문서"]});
  assert.deepEqual(old.a,["문서","확인"]);
  assert.equal(planTags(rows,old,"A".repeat(31)).invalid,true);
  const full={a:Array.from({length:20},(_,i)=>String(i))};
  assert.deepEqual([...planTags(rows,full,"new").overflow],["a"]);
  assert.equal(planTags(rows,full,"0").overflow.size,0);
});
test("moving excludes links in place and checks expected source categories",()=>{
  const payload=movePayload([{id:"a",category_id:"one"},{id:"b",category_id:"two"}],"two");
  assert.deepEqual(payload,{action:"move",ids:["a"],category_id:"two",expected_categories:{a:"one"}});
});

test("rename preserves order and merges only matching tags in the selected bookmarks",()=>{
  const tags={a:["one","x","two","keep"],b:["x","other","y"],c:["other"],d:["x"]};
  const rows=["a","b","c"].map(id=>({id}));
  const result=planRename(rows,tags,"#x, y","keep");
  assert.deepEqual(result.tags,{a:["one","two","keep"],b:["keep","other"],c:["other"],d:["x"]});
  assert.deepEqual([...result.changed],["a","b"]);
  assert.equal(planRename(rows,tags,"x","x").changed.size,0);
  assert.equal(planRename(rows,tags,"x","one,two").multiple,true);
  assert.equal(planRename(rows,tags,"x","🍵".repeat(31)).invalid,true);
});

test("tag history protects remote changes, missing links, tag order and untouched data in both directions",()=>{
  const rows=["a","b","c"].map(id=>({id}));
  const tags={a:["keep","work"],c:[]};
  const add=planTags(rows,tags,"old");
  const live=new Set(["a","b","c"]);
  const latest={...add.tags,remote:["news"]};
  const restored=restoreTagPlan(latest,live,add.changes,false);
  assert.deepEqual(restored,{...tags,remote:["news"]});
  assert.deepEqual(restoreTagPlan(restored,live,add.changes,true),latest);
  assert.equal(restoreTagPlan({...latest,c:["remote"]},live,add.changes,false),null);
  assert.equal(restoreTagPlan({...restored,a:["work","keep"]},live,add.changes,true),null);
  assert.equal(restoreTagPlan(latest,new Set(["a","c"]),add.changes,false),null);
  const remove=planTags(rows,latest,"old",true);
  assert.deepEqual(restoreTagPlan(remove.tags,live,remove.changes,false),latest);
  const rename=planRename(rows,latest,"old","work");
  assert.deepEqual(restoreTagPlan(rename.tags,live,rename.changes,false),latest);
});

test("selection review finds Korean shorthand, full paths and duplicate aliases while preserving pick order",()=>{
  const rows=[
    {id:"c",name:"문서",url:"https://a.test",location:"개발 / 자료"},
    {id:"x",name:"일정",url:"https://b.test",location:"생활 / 도구"},
    {id:"d",name:"참고",url:"https://a.test?q=1",location:"개발 / 자료"},
    {id:"a",name:"도움말",url:"https://a.test",location:"기획 / 필수"},
    {id:"b",name:"도움말",url:"https://a.test#example",location:"기획 / 필수"},
    {id:"f",name:"위키",url:"https://b.test",location:"기획 / 필수"},
  ];
  const ids=rows.map(r=>r.id);
  const result=reviewSelection(rows,"ㄷㅇㅁ",true);
  assert.equal(result.groups,2);
  assert.deepEqual(result.shown.map(row=>row.id),["c","a"]);
  assert.deepEqual([...result.copies],["a"]);
  const found=reviewSelection(rows,"ㄱㅎ a.test").shown;
  assert.deepEqual(refineSelection(ids,found,true),["a","b"]);
  assert.deepEqual(refineSelection(ids,found,false),["c","x","d","f"]);
  assert.deepEqual([...reviewSelection(rows,"",true).copies],["a","f"]);
  assert.deepEqual(rows.map(r=>r.id),ids);
});

test("move preview leaves existing URLs and later copies behind only by request",()=>{
  const rows=[
    {id:"c",category_id:"source",url:"https://foo.test"},
    {id:"x",category_id:"source",url:"https://bar.test"},
    {id:"b",category_id:"elsewhere",url:"https://bar.test"},
    {id:"a",category_id:"dest",url:"https://foo.test"},
    {id:"q",category_id:"source",url:"https://foo.test?x=1"},
  ];
  const dest={id:"dest",links:[rows[3]]};
  const all=movePreview(rows,dest,false), filtered=movePreview(rows,dest,true);
  assert.equal(all.after,5);
  assert.deepEqual(all.payload,movePayload(rows,"dest"));
  assert.deepEqual([...filtered.duplicates],["c","b"]);
  assert.equal(filtered.after,3);
  assert.deepEqual(filtered.payload.ids,["x","q"]);
  assert.deepEqual(filtered.payload.expected_categories,{x:"source",q:"source"});
});
