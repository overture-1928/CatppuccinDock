import test from "node:test";
import assert from "node:assert/strict";
import { bookmarkPlaces, copyFormats, locationMatches } from "../src/features/bookmarks/bookmarkContext.js";

test("the quick menu separates a linked alias from an independent bookmark with the same stored address",()=>{
  const link={id:"me",category_id:"a",name:"개발 도구",url:"https://example.test"};
  const tabs=[{name:"회사",categories:[
    {id:"b",name:"공유 자료",links:[{...link,id:"alias"}]},
    {id:"a",name:"원본",links:[link]},
    {id:"c",name:"모니터링",links:[{...link,id:"other"},{...link,id:"unrelated",url:"https://example.test/other"}]},
  ]}];
  const {locations,targets}=bookmarkPlaces(tabs,link,{me:"family",alias:"family"});
  assert.deepEqual(locations.map(row=>row.id),["me","alias","other"]);
  assert.equal(locations[1].alias,true);
  assert.equal(locations[2].alias,false);
  assert.deepEqual(targets.map(row=>[row.id,row.hasAlias,row.count]),[["b",true,1],["c",false,2]]);
  assert.deepEqual(locationMatches(targets,"ㅎㅅ ㅁㄴㅌ").map(r=>r.id),["c"]);
  assert.deepEqual(locationMatches(locations,"개발 공유").map(r=>r.id),["alias"]);
  assert.equal(bookmarkPlaces(tabs,link).locations.some(row=>row.alias),false);
});

test("copy formats preserve the routed and stored URLs and only strip known tracking fields on request",()=>{
  const link={name:"[Docs]",url:"https://outside.example.test/"};
  const current="https://inside.example.test/guide?utm_source=feed&codeword=a%20b&gclid=click#how";
  const byKind=Object.fromEntries(copyFormats(link,current).map(row=>[row.kind,row]));
  assert.equal(byKind.stored.text,link.url);
  assert.equal(byKind.clean.text,"https://inside.example.test/guide?codeword=a%20b#how");
  assert.equal(byKind.clean.count,2);
  assert.equal(byKind.markdown.text,"[\\[Docs\\]](<"+current+">)");
  assert.equal(byKind.title.text,link.name);
  assert.equal(copyFormats(link,link.url).length,2);
});

test("protected links expose no cleanup or Markdown transformation",()=>{
  for(const url of ["https://a:b@site.test/","https://site.test/?utm_id=x&api_key=abc","https://site.test/#session=xyz","javascript:alert(1)"]){
    assert.deepEqual(copyFormats({name:"Example",url},url),[{kind:"title",text:"Example"}]);
  }
});
