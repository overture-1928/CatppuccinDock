import test from "node:test";
import assert from "node:assert/strict";
import {withinScope, siteName, scopeOptions, visitDates} from "../src/features/bookmarks/shelfScope.ts";

const rows=[
  {id:"one",tabId:"a",category_id:"cat-1",tabName:"업무",categoryName:"문서",tags:["설계","자료"],site:"intranet:8443"},
  {id:"two",tabId:"b",category_id:"cat-2",tabName:"개인",categoryName:"문서",tags:["자료"],site:"intranet"},
];

test("shelf filters use stable ids for the same category name and intersect tags with sites",()=>{
  const options=scopeOptions(rows);
  assert.deepEqual([...options.categories.values()],["업무 / 문서","개인 / 문서"]);
  assert.deepEqual([...scopeOptions(rows,"b").categories.keys()],["cat-2"]);
  assert.deepEqual(options.tags,["설계","자료"]);
  const filter={category:"cat-1",site:"intranet:8443",tag:"자료"};
  assert.deepEqual(rows.filter(r=>withinScope(r,filter)),[rows[0]]);
  assert.equal(withinScope(rows[1],{tag:"설계"}),false);
  assert.equal(withinScope(rows[0],{...filter,tab:"b"}),false);
  assert.equal(withinScope(rows[1],{}),true);
});

test("site label excludes login, path, query and fragments and keeps non-default ports",()=>{
  assert.equal(siteName("https://person:test@Example.org:8443/private?id=2#top"),"example.org:8443");
  assert.equal(siteName("unavailable"),"");
});

test("visit periods apply to last visit in the dock timezone, inclusive of the end date",()=>{
  const dates=visitDates([{id:"a",at:Date.parse("2026-10-01T14:59:59Z")/1000},
    {id:"b",at:Date.parse("2026-10-01T15:00:00Z")/1000}],"Asia/Seoul");
  assert.equal(dates.get("a"),"2026-10-01");
  assert.equal(dates.get("b"),"2026-10-02");
  const range={from:"2026-10-01",until:"2026-10-01"};
  assert.equal(withinScope({...rows[0],visitedDay:dates.get("a")},range),true);
  assert.equal(withinScope({...rows[0],visitedDay:dates.get("b")},range),false);
  assert.equal(withinScope(rows[0],range),false);
});
