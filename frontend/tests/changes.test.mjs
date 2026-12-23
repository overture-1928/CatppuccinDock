import test from "node:test";
import assert from "node:assert/strict";
import {musicFooter,groupFeatures,featureResults,arrangement,fitCount,reconcile,priority} from "../src/features/dock/companion/changes.js";
import {timeLeft,rollup,findMeeting} from "../src/features/music/library/musicTools.js";
import {findBookmarks} from "../src/features/search/search.js";

test("independent edits merge by identity without overwriting new records",()=>{
 const initial={id:"a",level:"summary",footer:false,apps:[]};
 const old={tiles:[initial]};
 const patch={tiles:[{...initial,footer:true}]};
 const incoming={revision:"b",tiles:[{...initial,level:"full"},{id:"b"}]};
 const merged=reconcile(old,patch,incoming);
 assert.deepEqual(merged.conflicts,[]);
 assert.deepEqual(merged.data.tiles,[{...initial,footer:true,level:"full"},{id:"b"}]);
 assert.equal(merged.data.revision,"b");
});
test("same setting, deleted records and choices",()=>{
 const row={id:"one",name:"one",tracks:[]};
 const before={lists:[row]},next={lists:[{...row,name:"two"}]},server={lists:[{...row,name:"three"}]};
 const result=reconcile(before,next,server);
 assert.equal(result.conflicts[0].key,"lists/one/name");
 assert.equal(reconcile(before,next,server,{"lists/one/name":"mine"}).data.lists[0].name,"two");
 assert.equal(reconcile(before,next,{lists:[]}).conflicts[0].key,"lists/one");
});
test("copy keeps unselected cards and preserves distances",()=>{
 const row={i:"a",x:0,y:0,w:6,h:3};
 const copy=arrangement([{...row,i:"b"}],[row,{...row,i:"c",x:6}],["a","c"]);
 assert.deepEqual(copy.map(v=>v.y),[0,3,3]);
 assert.equal(row.y,0);
});
test("actual width including more button and service priority",()=>{
 assert.equal(fitCount([20,40,70],130),3);
 assert.equal(fitCount([20,40,70],100,38),2);
 assert.equal(fitCount([20,40,70],55),0);
 assert.ok(priority({item:{integration_id:"a"}},[{id:"a",error:true}],false)>priority({tool:{id:"calendar"}},[],true));
});
test("queue estimate subtracts current position and excludes unknown lengths",()=>{
 const tracks=[{id:"past"},{id:"song"},{id:"end"},{id:"unknown"}];
 assert.deepEqual(timeLeft(tracks,tracks[1],{past:90,song:120,end:240},60),{count:2,unknown:1,seconds:300});
});
test("monthly listening and meeting window",()=>{
 const stats=rollup([{date:"2025-12-01",seconds:61,hour:13,genre:"OST",artist:"A"}],"2025-12");
 assert.deepEqual(stats.slots,[0,0,61,0]);
 const rows=[{id:"b",time:"10:00",minutes:30}];
 assert.equal(findMeeting(rows,"",595,5,r=>r).end,630);
 assert.equal(findMeeting(rows,"",630,5,r=>r),undefined);
});
test("bookmark index invalidates on edits and keeps Korean initial matching",()=>{
 const l={id:"a",name:"장보기",url:"https://example.test",tags:[]};
 const tabs=[{name:"test",categories:[{name:"group",links:[l]}]}];
 assert.equal(findBookmarks(tabs,"ㅈㅂㄱ").length,1);
 l.name="지도";l.tags.push("위치");
 assert.equal(findBookmarks(tabs,"ㅈㅂㄱ").length,0);
 assert.equal(findBookmarks(tabs,"#위치").length,1);
})

test("feature groups prioritize locked queries and then explicit favorites",()=>{
 const rows=["a","b","c","d"].map(id=>({identity:id,section:id==="a"?"앱 · 검색어 고정":"기능"}));
 assert.deepEqual(groupFeatures(rows,{b:1,c:7},["d"]).map(v=>v.identity),["a","d","c","b"]);
});
test("copy ignores selections not placed on the source device",()=>{
 const row={i:"b",x:0,y:0,w:6,h:3};
 assert.deepEqual(arrangement([row],[],["b"]),[row]);
});
test("known queue duration uses elapsed time and missing metadata is excluded",()=>{
 const song={id:"a",duration:230};
 assert.deepEqual(timeLeft([song,{id:"b"}],song,{},30),{count:1,unknown:1,seconds:200});
});

test("music footer respects an explicit choice and keeps local transport available",()=>{
 const options={items:["music"],inPlayer:true};
 assert.equal(musicFooter(options),true);
 assert.equal(musicFooter({...options,video:true}),false);
 assert.equal(musicFooter({...options,video:true,configured:["music"]}),true);
 assert.equal(musicFooter({...options,video:true,override:true}),true);
 assert.equal(musicFooter({...options,pinned:true,override:false}),false);
 assert.equal(musicFooter({...options,inPlayer:false}),false);
});

test("feature search keeps explicit choices and exact titles before settings matches", () => {
  const commands = [
    {section:"앱", identity:"a", label:"공유 권한 관리 도구"},
    {section:"전송", identity:"b", label:"공유 권한 관리"},
    {section:"전송 · 검색어 고정", identity:"c", label:"내 바로가기"},
  ];
  const settings = {label:"그룹 관리", identity:"d"};
  const results = featureResults(commands,[settings]," 공유 권한 관리 ",{a:8},["a"]);
  assert.deepEqual(results.map(x=>x.identity),["c","b","d","a"]);
  assert.equal(results[2],settings);
  assert.equal(featureResults(commands.slice(0,2),[],"공유 권한 관리")[0].identity,"b");
});
