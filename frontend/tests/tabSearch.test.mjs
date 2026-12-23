import test from "node:test";
import assert from "node:assert/strict";
import {searchTabs} from "../src/features/search/tabSearch.js";

const tabs=[
  {name:"도구",categories:[]},
  {name:"개발",categories:[
    {name:"문서",links:[{name:"배포 설명서",url:"/local"}]},
    {name:"클러스터 상태",links:[{name:"관측",url:"https://example.test/private?q=hidden"}]},
  ]},
];

test("tab search uses visible titles, initials and hostnames without inspecting URL parameters",()=>{
  assert.deepEqual(searchTabs(tabs,"").map(r=>r.index),[0,1]);
  assert.equal(searchTabs(tabs,"ㄱㅂ ㅂㅍ")[0].hint,"문서 › 배포 설명서");
  const [hit]=searchTabs(tabs,"ㅋㄹㅅㅌ example");
  assert.equal(hit.index,1);
  assert.equal(hit.category,tabs[1].categories[1]);
  assert.equal(searchTabs(tabs,"hidden").length,0);
  assert.equal(searchTabs(tabs,"private").length,0);
  assert.equal(searchTabs(tabs,"도구")[0].index,0);
});
