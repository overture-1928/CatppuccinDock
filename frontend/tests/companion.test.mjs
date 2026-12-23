import {test} from "node:test";
import assert from "node:assert/strict";
import {createShuffle, playlistDelta, applyDelta} from "../src/features/music/library/playback.js";
import {compare,causes,incidents,patterns,dayKey} from "../src/features/operations/monitoring/insights.js";

test("shuffle exhausts every track, follows back/forward history and avoids adjacent repeats",()=>{
  const rows=["a","b","c","d"].map(id=>({id}));
  const shuffle=createShuffle(()=>0.9);
  const first=shuffle.select(rows,rows[0]);
  const second=shuffle.select(rows,first);
  assert.equal(shuffle.select(rows,second,-1),first);
  assert.equal(shuffle.select(rows,first),second);
  const last=shuffle.select(rows,second);
  assert.equal(new Set([rows[0],first,second,last]).size,4);
  assert.deepEqual(shuffle.remaining(rows,last),[]);
  assert.equal(shuffle.select(rows,last,1,false),undefined);
  assert.notEqual(shuffle.select(rows,last),last);
  assert.equal(shuffle.select([first],first),first);
});
test("playlist sync only removes managed IDs confirmed missing by a complete response",()=>{
  const [a,b,c,d]=["a","b","c","d"].map(id=>({id}));
  const list={youtube_list:"same",tracks:[a,b,c],imported:["a","b"]};
  const remote={id:"same",tracks:[a,d,d]};
  assert.deepEqual(playlistDelta(list,remote),{added:[d],removed:[b]});
  assert.deepEqual(playlistDelta(list,{...remote,more:true}).removed,[]);
  assert.deepEqual(playlistDelta(list,{...remote,id:"other"}).removed,[]);
  assert.deepEqual(applyDelta(list,remote,new Set(["b","c","d"])),{youtube_list:"same",tracks:[a,c,d],imported:["a","d"]});
  assert.deepEqual(applyDelta(list,remote,new Set(["d"])).tracks,[a,b,c,d]);
});
test("chart preserves gaps and aligns calendar hours, anomaly includes upstream dependencies",()=>{
  const now=3600*1000;
  const data=Array.from({length:12},(_,i)=>[now-(11-i)*3600,{cpu:i===11?99:10}]);
  const lines=compare([...data,[now-168*3600,{cpu:0}]],"cpu",now);
  assert.deepEqual(lines.map(r=>r.at(-1)),[99,null,0]);
  const result=causes({db:data},[{id:"db",name:"db"}],now,"web",[{source:"web",target:"api"},{source:"api",target:"db"},{source:"db",target:"web"}]);
  assert.equal(result[0].mean,10);
  assert.equal(result[0].related,true);
});
test("daily summary respects the dock time zone, excludes previous day",()=>{
  const at=Date.parse("2026-12-14T15:00Z")/1000,zone="Asia/Seoul";
  const key=dayKey(at,zone);
  assert.equal(key,"2026-12-15");
  const r=incidents({series:{x:[[at-3600,{m:11}],[at,{m:8}],[at+3600,{m:0}]]}},[{id:"x"}],[{at:at-1,kind:"alarm"},{at,kind:"recovery"}],key,zone);
  assert.equal(r.rows.length,1);
  assert.equal(r.metrics[0].mean,4);
  assert.equal(r.metrics[0].delta,-8);
});
test("usage pairs respect ten minutes and deleted bookmarks",()=>{
  const p=patterns([["a",0],["b",600001],["a",700000],["c",702000]],new Set(["a","b"]));
  assert.deepEqual(p.pairs,[["a/b",1]]);
  assert.equal(p.hours.reduce((a,b)=>a+b),3);
})
