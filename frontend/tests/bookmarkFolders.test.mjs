import test from "node:test";
import assert from "node:assert/strict";
import { batchSize, destinations, folderLimit, folderSize, launchBatch, openFolderLink, planFolder } from "../src/features/bookmarks/bookmarkFolders.js";

const home = { name: "Home", ids: ["a","b"] };
const work = { name: "Work", ids: ["c","d"] };
const saved = [home,work];

test("folder plans preserve order, deduplicate IDs and list emptied folders",()=>{
  const plan = planFolder(saved,null,"  Daily  ",["d","b","a","a"]);
  assert.deepEqual(plan.moves,[
    { name:"Home", count:2, empty:true },
    { name:"Work", count:1, empty:false },
  ]);
  assert.deepEqual(plan.folders,[
    { name:"Work", ids:["c"] },
    { name:"Daily", ids:["d","b","a"] },
  ]);
  assert.deepEqual(home.ids,["a","b"]);
  assert.deepEqual(work.ids,["c","d"]);
});

test("folder plans keep their slot and reject stale edits and name collisions",()=>{
  assert.ok(planFolder(saved,work,"Work",["c","d","d"]).unchanged);
  assert.deepEqual(planFolder(saved,home,"New",["b","a"]).folders,[{name:"New",ids:["b","a"]},work]);
  assert.ok(planFolder(saved,home," Work ",["a"]).error);
  assert.ok(planFolder(saved,{...home,ids:["b","a"]},"New",["a"]).error);
  assert.ok(planFolder([work],home,"New",["b"]).error);
  assert.ok(planFolder(saved,home,"Home",[]).error);
  assert.ok(planFolder(saved,null,"  ",["x"]).error);
  assert.ok(planFolder(saved,null,"a\nb",["x"]).error);
});

test("folder limits apply to the final membership after transfers",()=>{
  const full = Array.from({length:folderLimit},(_,i)=>({name:String(i),ids:[String(i)]}));
  assert.ok(planFolder(full,null,"New",["more"]).error);
  assert.equal(planFolder(full,null,"New",["1"]).folders.length,folderLimit);
  const ids = Array.from({length:folderSize},(_,i)=>String(i));
  assert.ok(planFolder([],null,"New",[...ids,"more"]).error);
  assert.equal(planFolder([],null,"New",[...ids,"1"]).target.ids.length,folderSize);
});

test("folder destinations suppress unsafe links and duplicate addresses without dropping fragments or queries",()=>{
  const urls = ["https://EXAMPLE.test","https://example.test/","https://example.test/?q=2","https://example.test/#more",
    "javascript:alert(1)","https://name:pw@example.test","file:///etc",""];
  const result = destinations(urls.map((url,id)=>({id,url})));
  assert.deepEqual(result.links.map(item=>item.id),[0,2,3]);
  assert.equal(result.duplicates,1);
  assert.equal(openFolderLink(urls[4]),false);
});

test("a blocked tab stops the batch immediately, leaving a resumable ordered tail",()=>{
  const links = Array.from({length:batchSize+3},(_,i)=>({url:String(i)}));
  const calls = [];
  const partial = launchBatch(links,url=>{calls.push(url);return calls.length<3;});
  assert.deepEqual(calls,["0","1","2"]);
  assert.deepEqual(partial.opened,links.slice(0,2));
  assert.deepEqual(partial.remaining,links.slice(2));
  assert.equal(partial.blocked,true);
  const next = launchBatch(partial.remaining,()=>true);
  assert.equal(next.opened.length,batchSize);
  assert.equal(next.blocked,false);
  assert.deepEqual(next.remaining,links.slice(-1));
  assert.deepEqual(launchBatch(next.remaining,()=>false).opened,[]);
});
