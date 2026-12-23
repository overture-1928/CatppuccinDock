import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { directoryRows, findServices, serviceGroup, serviceGroups } from "../src/features/integrations/serviceDirectory.js";

test("every current integration menu item is categorized once", () => {
  const source = readFileSync(new URL("../src/modules/sources/list.ts",import.meta.url),"utf8").split("type Field")[0];
  const ids = [...source.matchAll(/^ {2}"?([a-z0-9_-]+)"?:\s*\{/gm)].map(m=>m[1]);
  const keys = serviceGroups.flatMap(group=>group.keys);
  assert.deepEqual(keys.sort(), [...ids,"prometheus","adguard","jellyfin","kuma","proxmox","sync","import"].sort());
  assert.equal(new Set(keys).size,keys.length);
  assert.equal(serviceGroup("new-service").name,"기타");
});

test("directory groups saved servers, prioritizes problems and combines search with filters", () => {
  const list = directoryRows([
    {id:"proxmox",name:"내 Proxmox"}, {id:"docker",name:"Docker"},
    {id:"prometheus", name:"Prometheus"}, {id:"kuma",name:"Uptime Kuma"}
  ],[
    {provider:"kuma", name:"거실 서버", state:"ok"},
    {provider:"kuma", name:"집", state:"error"},
    {provider:"prometheus",name:"외부 서버",state:"disabled"},
    {provider:"private",name:"비공개",state:"ok"}
  ],["docker"]);
  const result=(query="",scope="all",category="")=>findServices(list,query,scope,category).map(r=>r.section.id);
  assert.deepEqual(result(),["kuma","prometheus","docker","proxmox"]);
  assert.equal(list[0].issues,1);
  assert.deepEqual(result("프록스목스"),["proxmox"]);
  assert.deepEqual(result("ㅍㄹㅁㅌㅇㅅ"),["prometheus"]);
  assert.deepEqual(result("ㄱㅅ ㅅㅂ","saved"),["kuma"]);
  assert.deepEqual(result("","issues"),["kuma"]);
  assert.deepEqual(result("","pins"),["docker"]);
  assert.deepEqual(result("서버","saved",serviceGroup("kuma").name),["kuma","prometheus"]);
  assert.deepEqual(result("비공개"),[]);
});

test("only matching servers are actionable and search terms cannot span different hosts",()=>{
  const directory=directoryRows([{id:"grafana",name:"Grafana"}],[
    {provider:"grafana",name:"거실",state:"ok"},
    {provider:"grafana",name:"개발",state:"error"},
    {provider:"grafana",name:"예비",state:"disabled"},
  ],[]);
  const servers=(query,scope="saved",state="")=>findServices(directory,query,scope,"",state)
    .flatMap(item=>item.rows.map(r=>r.name));
  assert.deepEqual(servers("그라파나 ㄱㅅ"),["거실"]);
  assert.deepEqual(servers("거실 개발"),[]);
  assert.deepEqual(servers("거실","issues"),[]);
  assert.deepEqual(servers("","issues"),["개발"]);
  assert.deepEqual(servers("","saved","disabled"),["예비"]);
  assert.equal(directory[0].rows.length,3);
});
