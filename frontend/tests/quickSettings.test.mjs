import test from "node:test";
import assert from "node:assert/strict";
import { quickSettings, settingsPath } from "../src/features/settings/quickSettings.js";

const base = [
  {id:"preferences",name:"개인 설정"},
  {id:"grafana",name:"Grafana",group:"integrations"},
  {id:"kubernetes",name:"Kubernetes",group:"integrations"},
  {id:"proxmox",name:"내 Proxmox"},
];
const connections = [
  {provider:"grafana",id:"north-1",name:"일반 서버",state:"ok",token:"private"},
  {provider:"grafana",id:"south",name:"운영 서버",state:"error"},
  {provider:"prometheus",id:"other",name:"운영 서버",state:"disabled"},
];

test("setting choices only use visible sections, whitelist connection fields and leave terms out of URLs",()=>{
  assert.deepEqual(quickSettings(base,connections,"SSO"),[]);
  assert.deepEqual(quickSettings(base,connections,"Prometheus"),[]);
  const found=quickSettings(base,connections,"그라파나 ㅇㅇ ㅅㅂ");
  assert.equal(found.length,1);
  assert.equal(found[0].state,"error");
  assert.equal(settingsPath(found[0]),"admin/?section=grafana&anchor=connection-south");
  assert.equal(JSON.stringify(quickSettings(base,connections,"일반")).includes("private"),false);
});

test("service results accept shortcuts, go directly to setup and never duplicate entries",()=>{
  const sections=[{id:"footer",name:"하단바"},...base];
  const list=quickSettings(sections,connections,"Ｇｒａｆａｎａ");
  assert.equal(list[0].kind,"service");
  assert.equal(list.filter(row=>row.section==="grafana"&&row.kind==="service").length,1);
  assert.equal(list.at(-1).anchor,"footer-widgets");
  assert.equal(quickSettings(sections,connections,"k8s",true)[0].section,"kubernetes");
  assert.equal(quickSettings(sections,connections,"pve")[0].anchor,"proxmox");
  assert.equal(quickSettings(sections,connections,"크롬 설치")[0].anchor,"install");
  assert.deepEqual(quickSettings(sections,connections,"크롬 설치",true),[]);
  const all=quickSettings(sections,connections,"",true);
  assert.equal(all.length,5);
  assert.equal(new Set(all.map(row=>row.key)).size,all.length);
});

test("security searches target the relevant card and generic settings text does not match every provider",()=>{
  const sections=[{id:"security",name:"보안"},...base];
  for(const [keyword,anchor] of [["WebAuthn","passkeys"],["2FA","two-factor"],["비밀번호 변경","password"]]){
    const row=quickSettings(sections,[],keyword)[0];
    assert.equal(settingsPath(row),"admin/?section=security&anchor="+anchor);
  }
  assert.equal(quickSettings(sections,[],"설정을 엽니다").length,0);
  assert.deepEqual(quickSettings([{id:"preferences",name:"개인 설정 · 앱 설치"}],[],"설치").map(r=>r.anchor),["install"]);
});
