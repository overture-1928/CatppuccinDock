import test from "node:test";
import assert from "node:assert/strict";
import {matchZones,zoneChoices,zoneClock} from "../src/shared/lib/timeZones.js";

test("time zone search matches Korean names, initials, underscores and browser zones",()=>{
  const rows=zoneChoices("Asia/Seoul","Asia/Seoul",null,["Asia/Seoul","Europe/Lisbon"]);
  assert.equal(rows.filter(r=>r.id==="Asia/Seoul").length,1);
  assert.equal(rows[0].id,"Asia/Seoul");
  for(const [term,zone] of [["대한민국","Asia/Seoul"],["ㄴㅇ","America/New_York"],["new york","America/New_York"],
    ["hong_kong","Asia/Hong_Kong"],["Lisbon","Europe/Lisbon"],["UTC","UTC"]]){
    assert.equal(matchZones(rows,term)[0].id,zone);
  }
  assert.deepEqual(matchZones(rows,"no match"),[]);
});

test("a draft clock follows daylight saving time, clock style and incomplete input",()=>{
  const sample=time=>zoneClock("America/New_York","12h","en-US",Date.parse(time));
  assert.match(sample("2026-01-05T18:00:00Z"),/01:00 PM GMT-5/);
  assert.match(sample("2026-06-05T18:00:00Z"),/02:00 PM GMT-4/);
  assert.match(zoneClock("Asia/Seoul","24h","ko-KR",Date.parse("2026-01-05T12:00:00Z")),/21:00/);
  assert.equal(zoneClock("Asia/","24h","en-US",0),"");
});
