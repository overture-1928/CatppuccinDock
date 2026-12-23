import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectLinkLines, linksFromText, markdownLinks } from "../src/features/bookmarks/collections.js";
import { selectImports, importSummary } from "../src/features/bookmarks/importSelection.js";

test("copying Markdown and pasting it back preserves escaped labels and complex addresses",()=>{
  const list = linksFromText("https://docs.test/a(b)?sort=x&filter=y#intro [문서] <작업> \\방\nhttps://a.test/");
  assert.deepEqual(linksFromText(markdownLinks(list)),list);
  assert.equal(linksFromText("1. [링크](https://docs.test/q(a))")[0].url,"https://docs.test/q(a)");
  assert.equal(linksFromText("* https://docs.test/ 일 정")[0].name,"일 정");
});
test("line numbers include empty lines, mixed formats and unsupported schemes do not sneak in",()=>{
  const result = inspectLinkLines("\n[bad](javascript:alert(1))\nhttps://ok.test\n- [bad](https://u:p@site.test/)\nrandom\n\nhttps:///broken");
  assert.equal(result.rows.length,1);
  assert.deepEqual(result.invalid,[2,4,5,7]);
  assert.throws(()=>linksFromText("https://ok.test/\n[bad](file:///temp)"),/2번째/);
});
test("one copy per URL across folders, hidden selections, explicit replacement and excluded items",()=>{
  const rows = [{url:"a",id:"0"},{url:"a",id:"1",duplicate_in_file:true},{url:"b",id:"2"},
    {url:"c",id:"3",existing:true},{url:"d",id:"4",restricted:true}];
  const all = selectImports([],rows,true);
  assert.deepEqual([...all.values()],["0","2"]);
  const folder = rows.slice(1);
  assert.deepEqual(importSummary(rows,folder,all),{count:1,hidden:1,canAdd:false,total:2});
  const swap = selectImports(all,[rows[1]],true,true);
  assert.deepEqual([...selectImports(swap,[rows[0]],false).values()],["1","2"]);
  assert.deepEqual([...selectImports(all,folder,false).values()],["0"]);
  assert.deepEqual([...selectImports([],folder,true).values()],["1","2"]);
});
