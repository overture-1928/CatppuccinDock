import {test} from "node:test";
import assert from "node:assert/strict";
import { readingCursor, readingDetails, readingText, unchangedSaves, visitMatches, withinPeriod } from "../src/features/bookmarks/readingQueue.js";
import { textMatcher } from "../src/shared/lib/textMatcher.js";
import { selectRange } from "../src/features/search/searchSelection.js";
import { filterLinks, defaults } from "../src/features/bookmarks/bookmarkFilters.js";
import { updateSelection } from "../src/features/bookmarks/collections.js";

test("read later combines location, tag and Korean initials without searching private notes",()=>{
  const text=readingText({name:"배포 문서",url:"https://docs.test",tags:["작업"],notes:"private"},"dev · 편집");
  assert.ok(textMatcher("ㅂㅍ dev #작업")(text));
  assert.equal(textMatcher("private")(text),false);
});

test("read later uses dock days across midnight and calendar month boundaries",()=>{
  const links=[{id:"a",name:"a",url:"https://a.test/a"},{id:"b",name:"b",url:"https://b.test"}];
  const result=readingDetails([{id:"1",name:"t",categories:[{name:"c",links}]}],
    {a:Date.parse("2026-02-28T15:01:00Z")/1000},"Asia/Seoul");
  assert.equal(result.size,1);
  assert.equal(result.get("a").date,"2026-03-01");
  assert.equal(result.get("a").site,"a.test");
  assert.ok(withinPeriod("2026-03-01","2026-03-07","week"));
  assert.equal(withinPeriod("2026-03-01","2026-03-08","week"),false);
  assert.ok(withinPeriod("2026-03-01","2026-03-31","month"));
  assert.equal(withinPeriod("2026-03-01","2026-03-30","month"),false);
  assert.equal(withinPeriod("","2026-03-31","month"),false);
});

test("read later range honours the smaller read limit and preserves filtered choices",()=>{
  const rows=[{id:"a"},{id:"b"},{id:"c"}];
  const batch=selectRange(["hidden","a"],rows,"a","c",true,3);
  assert.deepEqual(batch,{ids:["hidden","a","b"],skipped:1});
  assert.deepEqual(updateSelection(batch.ids,["b","c"],false,3).ids,["hidden","a"]);
  assert.deepEqual(selectRange(["hidden"],rows,"hidden","c",true).ids,["hidden","c"]);
});

test("saved searches recalculate queue membership, retaining explicit order and hiding unready scopes",()=>{
  const links=[{id:"a",name:"a"},{id:"b",name:"b"},{id:"c",name:"c"}];
  const saved=new Set(["b","a"]);
  const filter=(scope,order="rank")=>filterLinks(links,{...defaults,scope,order},{saved}).map(l=>l.id);
  assert.deepEqual(filter("later"),["b","a"]);
  assert.deepEqual(filter("later","name"),["a","b"]);
  assert.deepEqual(filter("unsaved"),["c"]);
  saved.delete("a");
  assert.deepEqual(filter("unsaved"),["a","c"]);
  for (const scope of ["later","unsaved"]) assert.deepEqual(filterLinks(links,{...defaults,scope}),[]);
});

test("recorded visits are compared against the exact saved instant and never guessed for unknown saves",()=>{
  assert.equal(visitMatches("opened",102.75,102.5),false);
  assert.equal(visitMatches("opened",102.75,102.75),true);
  assert.equal(visitMatches("unseen",102.75,103),false);
  assert.equal(visitMatches("unseen",102.75,undefined),true);
  assert.equal(visitMatches("unseen",undefined,undefined),false);
  assert.equal(visitMatches("",undefined,undefined),true);
});

test("a reading run and recovered selection omit missing or re-saved bookmarks without changing the order",()=>{
  const sequence=["c","a","b","d"];
  const ids=unchangedSaves(sequence,{a:1,b:2,c:3,d:4},{a:13,b:2,c:3,e:5});
  assert.deepEqual(ids,["c","b"]);
  assert.deepEqual(readingCursor(sequence,"a",new Set(ids)),{ids,index:1});
  assert.equal(readingCursor(sequence,"c",new Set(ids)).index,0);
  assert.equal(readingCursor(sequence,"d",new Set(ids)).index,1);
  assert.deepEqual(readingCursor(sequence,"b",new Set()),{ids:[],index:-1});
  assert.deepEqual(unchangedSaves(["d","e"],{d:0},{d:0,e:5}),["d"]);
});
