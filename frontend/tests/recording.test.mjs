import {test} from "node:test";
import assert from "node:assert/strict";
import {compareFrames,duration,frameAt,validRecording} from "../src/features/apps/recorder/recording.js";
test("archive playback handles irregular timestamps without leaking future measurements",()=>{
  const data={version:1,frames:[[12,{}],[85,{}],[128,{}]],tiles:[],formulas:[]};
  assert.ok(validRecording(data));
  assert.ok(!validRecording({...data,frames:[data.frames[1],data.frames[0]]}));
  assert.ok(!validRecording({...data,frames:[]}));
  assert.equal(duration(data),116);
  assert.equal(frameAt(data,50)[0],85);
  assert.equal(frameAt(data,50,true)[0],12);
  assert.equal(frameAt(data,116,true)[0],128);
  assert.equal(frameAt(data,117,true),null);
});
test("zero, missing, unchanged and non-numeric metrics remain distinct",()=>{
  const a=[10,{s:{cpu:10,stable:3,drop:2,empty:0,skip:"test"}}];
  const b=[12,{s:{cpu:2,stable:3,empty:6},device:{new:0}}];
  const diff=compareFrames(a,b);
  assert.equal(diff.length,5);
  const get=key=>diff.find(d=>d.key===key);
  assert.equal(get("cpu").percent,-80);
  assert.equal(get("stable").changed,false);
  assert.equal(get("empty").delta,6);
  assert.equal(get("empty").percent,null);
  assert.equal(get("drop").to,null);
  assert.equal(get("new").from,null);
  assert.equal(get("new").to,0);
});
