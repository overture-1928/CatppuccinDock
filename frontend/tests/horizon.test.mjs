import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { address, destination, relocate, toggleGroup } from "../src/features/bookmarks/sites/sites.js";
import { readGrid, ranked, intersect } from "../src/features/workspace/research/query.js";

test("relocation respects path boundaries, protocol, port and managed links", () => {
  const source = "https://host:7443/old";
  const rows = [source + "/a?q=%2F#1", source + "2", "https://host/old", "http://host:7443/old", source].map(
    (url, i) => ({ url, id: String(i), managed: i === 4 }),
  );
  assert.deepEqual(
    relocate(rows, source, "https://other:9000/docs/").map((r) => r.next),
    ["https://other:9000/docs/a?q=%2F#1"],
  );
  assert.equal(relocate(rows, source + "?", "https://other"), null);
  assert.deepEqual(toggleGroup(["1"], "0", { 0: "a", 2: "a" }, rows), ["1", "0", "2"]);
});
test("input addresses isolate substitutions from the host and path separators", () => {
  for (const url of ["file:///page", "https://{value}.host/", "https://a:pw@host", "https://host\\@other"])
    assert.equal(address(url), null);
  assert.equal(destination("https://host/a/{value}", "../new?x"), "https://host/a/..%2Fnew%3Fx");
  assert.equal(destination("https://host/a/{value}", ".."), "");
});
test("search keeps nonmatching calls and ignores prototype names", () => {
  const a = { id: "a", score: 5 },
    b = { id: "b", score: 1 },
    all = () => [a, b];
  assert.deepEqual(ranked([a], all, "constructor"), [{ ...a, priority: 10, because: "이름 일치" }]);
  assert.equal(ranked([a], all, "사이트", { keywords: { 사이트: "b" } })[0].id, "b");
  assert.equal(ranked(all(), all, "foo", { ranking: { foo: "b" } }, ["a"])[0].id, "b");
  assert.deepEqual(intersect([a], all(), true, true), [b]);
  assert.deepEqual(intersect([b], all(), false, true), [b]);
});
test("table parses multiline fields and missing numeric cells without inventing values", () => {
  const x = readGrid('제목,금액\r\n"하나\n둘",-5.5\n"큰""따옴표",\n셋,10');
  assert.equal(x.cols[1].total, 4.5);
  assert.equal(x.cols[1].missing, 1);
  assert.equal(x.rows[1][0], '큰"따옴표');
  assert.equal(readGrid('x,y\n1,"2'), null);
  assert.equal(readGrid("x\ty\nabc\tdef").cols[1].total, null);
});
test("extension restore contract reuses an open tab once per match and creates only missing tabs", async () => {
  const source = readFileSync(
    new URL("../../backend/app/modules/hub/workspace/extension/popup.js", import.meta.url),
    "utf8",
  );
  const controls = {},
    calls = [],
    tabs = [
      { id: 1, windowId: 3, url: "https://host.org/" },
      { id: 2, windowId: 4, url: "https://other.org/" },
    ];
  const get = (id) => (controls[id] ??= {});
  const api = {
    storage: { local: { get: async () => ({}) } },
    tabs: {
      query: async () => tabs,
      get: async (id) => tabs.find((t) => t.id === id),
      update: async (id, opt) =>
        Object.assign(
          tabs.find((t) => t.id === id),
          opt,
        ),
      move: async (id, opt) =>
        Object.assign(
          tabs.find((t) => t.id === id),
          opt,
        ),
      create: async (opt) => {
        const t = { ...opt, id: tabs.length + 1 };
        tabs.push(t);
        calls.push(t);
        return t;
      },
    },
    windows: { create: async ({ url }) => ({ id: 5, tabs: [await api.tabs.create({ url, windowId: 5 })] }) },
  };
  const ctx = { URL, chrome: api, document: { getElementById: get, querySelector: get } };
  vm.runInNewContext(source, ctx);
  const file = {
    name: "한 묶음",
    format: "dock.windows/1",
    windows: [
      [
        { url: tabs[0].url, pinned: true },
        { url: tabs[1].url, pinned: false },
      ],
      [{ url: tabs[1].url, pinned: true }],
    ],
  };
  const plan = ctx.planRestore(file, [{ tabs }]);
  await ctx.restorePlan(plan);
  assert.equal(tabs[0].pinned, true);
  assert.equal(tabs[1].windowId, 3);
  assert.equal(tabs[1].index, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].pinned, true);
  assert.throws(() =>
    ctx.planRestore({ ...file, windows: [[{ url: "javascript:alert(1)", pinned: true }]] }, []),
  );
});
test("a single redirect never triggers relocation and read conditions respect the start time", async () => {
  const { nextDestination, readStatus } = await import("../src/features/bookmarks/sites/sites.js");
  const rows = [
    { at: 6000, destination: "https://new.test/" },
    { at: 5999, destination: "https://new.test/" },
  ];
  assert.equal(nextDestination(rows, "https://old.test/").repeat, false);
  rows.push({ ...rows[0], at: 2300 });
  assert.equal(nextDestination(rows, "https://old.test/").repeat, true);
  assert.equal(nextDestination(rows, "https://new.test/"), null);
  const rule = { state: "waiting", condition: "visit", since: 100, until: 300 };
  assert.equal(readStatus(rule, 99, 210, 120), "waiting");
  assert.equal(readStatus(rule, 125, 0, 400), "done");
  assert.equal(readStatus({ ...rule, condition: "archive" }, 500, 0, 400), "overdue");
  assert.equal(readStatus({ ...rule, state: "kept" }, 500, 0, 400), "kept");
});
test("join rejects ambiguous matches, reports units, filters and keeps distinct zeroes", async () => {
  const { tableRows, mergeTables, collection } = await import("../src/modules/custom/collections.js");
  const l = [
      { id: 1, name: "one" },
      { id: 2, name: "two" },
    ],
    r = [
      { idx: "1", value: 0 },
      { idx: 2, value: 5 },
      { idx: "2", value: 7 },
    ];
  const data = mergeTables({ rows: l, key: "id", unit: "ms" }, { rows: r, key: "idx", unit: "s" });
  assert.equal(data.matched, 1);
  assert.equal(data.rows[0].value, 0);
  assert.equal(data.rows[1].value, undefined);
  assert.ok(data.issues.includes("중복 키 · 2"));
  assert.ok(data.issues.includes("단위 차이 · ms / s"));
  assert.equal(tableRows({ data: { guests: l } }, "data.guests").length, 2);
  assert.equal(tableRows({}, "__proto__.rows"), undefined);
  const result = collection(
    { blocks: [{ extract: { side: "left", key: "id" } }], collection: { where: "name", equals: "one" } },
    { 0: { rows: l } },
  );
  assert.deepEqual(result.rows, [l[0]]);
});
test("request budget estimates overlapping widgets and prioritizes important readings", async () => {
  const { makeBudget, readingCost } = await import("../src/features/workspace/personal/budget.js");
  const item = {
    widget_type: "prometheus.query",
    integration_id: "s",
    id: "a",
    config: { refresh_interval: 30 },
  };
  const rows = readingCost([
    { item, key: "k" },
    { item, key: "k" },
  ]);
  assert.equal(rows[0].calls, 2);
  assert.equal(rows[0].overlap, 2);
  const scheduler = makeBudget(),
    controller = new AbortController(),
    log = [];
  scheduler.configure({ limit: 1, important: ["b"] });
  const later = scheduler.read(item, controller.signal, () => log.push("a"));
  const first = scheduler.read({ ...item, id: "b" }, controller.signal, () => log.push("b"));
  await first;
  assert.deepEqual(log, ["b"]);
  scheduler.configure({ limit: 0 });
  await later;
  assert.deepEqual(log, ["b", "a"]);
});
test("a missing monitor hour is not an outage; sparse history defers burn dates", async () => {
  const { estimate } = await import("../src/features/operations/monitoring/operations.js");
  const now = 3600 * 1000;
  const rows = Object.fromEntries(
    Array.from({ length: 720 }, (_, i) => [now - 3600 * (i + 1), [12, i === 0 ? 1 : 0, 120]]),
  );
  const full = estimate(rows, { interval: 300 }, 99.9, now);
  assert.ok(full.windows.every((w) => w.valid && w.at > now));
  assert.ok(Math.abs(full.month.coverage - 1) < 0.001);
  assert.equal(full.cells.at(-1).failed, 1);
  const sparse = estimate({ [now - 3600]: [12, 1, 120] }, { interval: 300 }, 99.9, now);
  assert.ok(sparse.windows.every((w) => w.at === null));
  assert.equal(sparse.cells[0].count, 0);
  assert.equal(sparse.cells[0].ok, false);
});
test("a recovery resolves only preceding alerts of its kind, not new incidents or incomplete tasks", async () => {
  const { workQueue } = await import("../src/features/operations/monitoring/operations.js");
  const events = [
    { kind: "alarm", id: "one", message: "cloud · 연결 실패", at: 10 },
    { kind: "alarm", message: "cloud · 조건 충족 · 75", id: "two", at: 11 },
    { kind: "recovery", message: "cloud · 연결 복구", id: "three", at: 12 },
    { kind: "alarm", id: "four", message: "cloud · 연결 실패", at: 13 },
  ];
  const queue = workQueue(events, [{ id: "a", done: false }], { two: { category: "answer", task: "a" } });
  assert.deepEqual(
    queue.map((r) => r.finished),
    [true, false, false, false],
  );
  assert.equal(workQueue(events, [{ id: "a", done: true }], { two: { task: "a" } })[1].finished, true);
});

import { pickInterval, logEvents, metricMap } from "../src/features/operations/monitoring/operations.js";
test("timeline supports reverse brushing, click and midnight crossing", () => {
  assert.deepEqual(pickInterval(5, 105, 0.8, 0.3), [35, 85]);
  assert.deepEqual(pickInterval(5, 105, 0.3, 0.295), [35]);
  assert.equal(logEvents(["23:59:59 UTC · retry"], 86401)[0].at, 86399);
  assert.equal(logEvents(["00:00:01 UTC · up"], 86399)[0].at, 86401);
  const map = metricMap(
    [
      [3600, { cpu: 0 }],
      [7200, { other: 2 }],
    ],
    "cpu",
    { 3600: { cpu: 1 }, 7200: { cpu: 6 } },
    10800,
  );
  assert.equal(map.length, 24);
  assert.equal(map.filter((m) => m.ok).length, 1);
  assert.equal(map.at(-2).value, 0);
});

import { summaryOf, contrast, mix } from "../src/shared/lib/quality.js";
test("chart summary and composited color checks keep zeroes and reject invalid readings", () => {
  const { low, high, jump } = summaryOf([
    [10, 0],
    [20, NaN],
    [30, 5],
    [40, -3],
  ]);
  assert.equal(low.at, 40);
  assert.equal(high.v, 5);
  assert.deepEqual(jump, { from: 30, to: 40, delta: -8 });
  assert.equal(contrast([0, 0, 0], [255, 255, 255]), 21);
  assert.deepEqual(mix([255, 0, 0, 51], [0, 0, 0]), [51, 0, 0]);
});

import { prioritize, restorePlan, roomOptions } from "../src/features/widgets/templates/placements.js";
test("placement plans protect locks and keep low priority cards separate", () => {
  const locked = { i: "wiki", locked: true, x: 0, y: 0, w: 12, h: 3 };
  const b = { ...locked, i: "kanban", y: 3, locked: false };
  const opts = roomOptions([locked, b], { i: "shopping" }, "pair");
  assert.equal(opts[0].rows[1].w, 6);
  assert.equal(opts[1].rows[1].deck, "pair");
  assert.equal(opts[1].rows[0].deck, undefined);
  assert.equal(opts[2].rows[2].priority, "page");
  assert.equal(restorePlan([locked], [b]), null);
  assert.deepEqual(restorePlan([locked], [{ ...locked, w: 4 }]), [locked]);
  assert.equal(prioritize([locked, { ...b, priority: "keep" }], false)[0].i, b.i);
});

import {bounds,passages,segments,locateWords} from "../src/features/workspace/research/reading.js"
test("quotation anchors survive edits, missing text stays missing and OCR finds a phrase",()=>{
 const row={quote:"감자",start:1,before:"현관",after:"밭"}
 assert.equal(bounds("밭감자 앞 현관감자밭",row).start,8)
 assert.equal(bounds("감귤",row),null)
 assert.equal(passages("한 문장. 두 문장!\n다른 문단.")[2].index,1)
 assert.equal(segments(["영수증","단가","계약서","서명"]).length,2)
 assert.equal(locateWords({text:"단위 금액",words:[[0,2],[3,5]]},"단위 금액").length,2)
})


import {numbers,renameWiki} from "../src/features/workspace/research/reading.js"
test("wiki graph rename and numeric source comparison",()=>{
 const a={title:"기존",id:"abc",body:"원본"}
 const b={title:"링크",id:"def",body:"메모 [[기존]] + [[기존]]"}
 const changed=renameWiki([a,b],a,{...a,title:"신규"},false)
 assert.equal(changed[1].body,"메모 [[신규]] + [[신규]]")
 assert.deepEqual(changed[1].versions,[b.body])
 const copy=renameWiki([a,b],a,{...a,title:"신규"},true)
 assert.deepEqual(copy[0].aliases,["기존"])
 assert.equal(copy[1].body,b.body)
 const result=numbers("10만원 100,000원 2 TiB 2048GiB\n2026-03-01")
 assert.equal(result[0].value,result[1].value)
 assert.equal(result[2].value,result[3].value)
 assert.equal(result[4].line,2)
})


import {gib,evacuate,allocation,backups,windows,failurePoints} from "../src/features/operations/monitoring/fleet.js"
test("offline evacuation accounts for contention, unknown resources, reserves and locks",()=>{
 const guest={node:"a",name:"lab",maxcpu:4,maxmem:6*gib,maxdisk:12*gib}
 const node={node:"b",status:"online",maxcpu:8,maxmem:16*gib,maxdisk:40*gib}
 const input={nodes:[node],guests:[guest,{...guest},{...guest,lock:"backup"},{...guest,maxdisk:0}]}
 const result=evacuate(input,"a",10)
 assert.equal(result[0].target,"b")
 assert.match(result[1].error,/CPU/)
 assert.match(result[2].error,/backup/)
 assert.match(result[3].error,/예약량/)
 assert.equal(guest.node,"a")
 assert.equal(allocation(guest,{1:[10,10,10*gib,1.5,6*gib]},86400000).values[0].save,2)
 assert.equal(allocation(guest,{1:[10,10,10*gib,1.5,6*gib]},86400000).values[1].warning,true)
 assert.equal(allocation(guest,{1:[10,10,10*gib,1.5,6*gib]},864000000),null)
})
test("maintenance follows dependencies and calendar exceptions in a separate time zone",()=>{
 const deps=[{source:"root",target:"service"}]
 const settings={dependencies:deps,maintenance:[]}
 const when=Date.parse("2026-12-14T00:00:00Z")/1000
 const event={id:"day",title:"검토",time:"09:00",minutes:30,day:"2026-12-07",repeat:"매주"}
 const check=e=>windows(when,60,"root",settings,{day:["service"]},[e],"Asia/Seoul")
 assert.equal(check(event)[0].cost,1800)
 assert.equal(check({...event,exceptions:{"2026-12-14":null}})[0].cost,0)
 assert.equal(failurePoints(["root","service"],[{id:"root",name:"Host"}],[],deps,{}).length,1)
 const copies=backups({a:{name:"old",disk:"A",hours:1,at:0},b:{disk:"a",parent:"a",at:5000,hours:1}},5100)
 assert.equal(copies[1].same,true)
 assert.deepEqual(copies[1].stale,["old"])
})


import {layers,moveLayer,readingOrder} from "../src/features/widgets/templates/placements.js"
import {blueprint,applyPattern,bindDefinition,definitions,measurePlan,marketPlan} from "../src/features/workspace/research/patterns.js"
test("paint and reading order remain independent",()=>{
 const x=layers([{i:"a",x:0,y:0},{i:"b",x:1,y:0}])
 const changed=moveLayer(x,"a","layer",1)
 assert.equal(changed[0].layer,2)
 assert.equal([...changed].sort(readingOrder)[0].i,"a")
 assert.equal(layers(changed,false)[0].layer,0)
})
test("dependent metrics remap formula inputs without copying actions, sync units and preserve presentation",()=>{
 const w={widget_type:"custom.canvas",id:"origin",config:{blocks:[{kind:"number",amount:5,action:"go"},{kind:"text"},{kind:"formula",definition:{key:"m",name:"두 배"},content:"A * 2",color:"red",unit:"개"}]}}
 const [d]=definitions([w])
 const blocks=bindDefinition(d,[{kind:"text"}],"g")
 assert.equal(blocks[2].content,"B * 2")
 assert.equal(blocks[1].action,undefined)
 assert.equal(blocks[2].definition,undefined)
 blocks[2].color="teal"
 w.config.blocks[2].unit="원"
 const [plan]=measurePlan(d,[{widget_type:"custom.canvas",id:"child",config:{blocks}}])
 assert.equal(plan.dirty,true)
 assert.equal(plan.widget.config.blocks[2].unit,"원")
 assert.equal(plan.widget.config.blocks[2].color,"teal")
 assert.equal(measurePlan(d,[plan.widget])[0].dirty,false)
})
test("template upgrades exclude private data and expose field conflicts",()=>{
 const base={title:"old",columns:1,blocks:[{kind:"prometheus",field:"query",color:"red",label:"A"}]}
 const local={title:"old",config:{...base,blocks:[{...base.blocks[0],server:"mine",color:"teal",content:"private"}]}}
 const release={title:"new",columns:2,key:"k",version:"v",blocks:[{...base.blocks[0],label:"B",color:"blue"}]}
 const {widget,changes}=marketPlan(local,base,release,[])
 assert.equal(widget.config.blocks[0].label,"B")
 assert.equal(widget.config.blocks[0].color,"teal")
 assert.equal(widget.config.blocks[0].content,"private")
 assert.equal(changes.filter(c=>c.conflict).length,1)
 assert.equal(marketPlan(local,base,release,[],{"A.color":true}).widget.config.blocks[0].color,"blue")
 const parent={id:"p",config:{...base,blocks:[{kind:"formula",color:"red",content:"1"}]}}
 const child={config:{...parent.config,blueprint:blueprint(parent),blocks:[{...parent.config.blocks[0],color:"green"}]}}
 parent.config.blocks[0]={kind:"formula",color:"blue",content:"2"}
 const plan=applyPattern(child,parent)
 assert.equal(plan.widget.config.blocks[0].color,"green")
 assert.equal(plan.widget.config.blocks[0].content,"2")
 assert.equal(plan.saved.length,1)
})


import {parseLens,differences} from "../src/features/widgets/templates/lenses.js"
test("sentence filters keep time, unit ranges, negative values and query-specific departures",()=>{
 const date="2024-03-08",p=q=>parseLens(q,date)
 const a=p("지난달 집 서버에서 실패한 백업")
 assert.equal(a.phrase,"집 서버 백업")
 assert.equal(a.before,"2024-02-29")
 assert.equal(a.state,"failed")
 assert.equal(p("5만 원 이상 지출").low,50000)
 assert.equal(p("500ms부터 2초까지").high,2000)
 assert.equal(p("1MiB 이상 파일").low,1048576)
 assert.equal(p("최근 2일 지표 -10~20").low,-10)
 assert.equal(p("!기능 실패한 시험"),null)
 assert.deepEqual(differences([{ref:"b"}],{a:"예전"}),{added:[{ref:"b"}],removed:[{ref:"a",title:"예전"}]})
})


import { failures,buildCosts,canary,impact,contractChecks,fileDelta,previewState,deploymentRows } from "../src/features/operations/release/engineering.js"
test("reruns stay inside a project, deployment comparisons require comparable traffic and windows cross midnight",()=>{
 const row={id:"a",project:"app",env:"prod",pipeline:"lint",sha:"123",release:"v1",tests:{one:"fail"},at:1000,queue:10,cache_mb:5,duration:90,hourly:3600,sample_minutes:5,requests:120,errors:3,latency:24,links:["service"],files:[]}
 const b={...row,id:"b",at:1090,tests:{one:"pass"},release:"v2",errors:0,queue:40,files:["test.js"],issue:"123",note:"done",hit:true,duration:50}
 assert.equal(failures([row,b,{...b,env:"preview"}])[0].loss,40)
 assert.equal(failures([row,{...b,project:"other"}]).length,0)
 assert.equal(buildCosts([row,b])[0].cost,140)
 assert.equal(buildCosts([row,b])[0].saved,40)
 assert.match(canary(row,b),/-2.50/)
 assert.match(canary(row,{...b,requests:4}),/표본 부족/)
 assert.match(canary(row,{...b,requests:2000}),/편중/)
 assert.match(canary(row,{...b,at:1500}),/관측 구간/)
 assert.deepEqual(impact([row,b],row,b)[0].files,["test.js"])
 const contract={key:"K",kind:"정수",project:"p",version:"1",environment:"계약"}
 assert.deepEqual(contractChecks([contract,{...contract,present:true,environment:"시험",version:"2"}])[0].checks,["누락","버전 차이","누락"])
 assert.deepEqual(fileDelta({files:{a:"x",b:"y"}},{a:"x",c:"y"}),["c","b"])
 assert.match(previewState({status:"open",expiry:1},100),/진행 중/)
 const w={id:"v",start:Date.parse("2026-05-01T14:50:00Z")/1000,title:"app",build:1200,approval:0,rollback:0,maintenance:0}
 assert.equal(deploymentRows([w],"2026-05-02","Asia/Seoul")[0].until,"00:10")
})


import {evidence,against,meetingLines,replaceLines} from "../src/features/operations/release/evidence.js"
import {infer} from "../src/features/widgets/templates/sample.js"
test("evidence ties contradictory numbers and missing citations to the right document",()=>{
 const rows=evidence("서버 사용률 80% [1]. 전등 색상 [9].",[{title:"A",snippet:"서버 사용률 80%."},{title:"B",snippet:"서버 사용률 45%."}])
 assert.equal(rows[0].hit.title,"A")
 assert.equal(rows[0].other.title,"B")
 assert.equal(rows[1].flag,"근거 부족")
 assert.deepEqual(rows[1].invalid,[9])
 assert.equal(replaceLines("로그\n비공개\n서울 서버",[1],"서울","$&"),"로그\n$& 서버")
 const action=meetingLines("담당자: 민수 · 내일 13:45까지 배포 예정","2026-12-31")[0]
 assert.deepEqual([action.owner,action.day,action.time],["민수","2027-01-01","13:45"])
 const result=against({history:{day:[[1,190,2],[20,100,2],[23,0,0],[30,200,2]]}},20,40,"above",80)
 assert.equal(result.outside[0].value,95)
 assert.equal(result.inside[0].value,50)
 assert.equal(result.count,2)
})
test("sample shape skips secrets, infers sparse columns, and never guesses keys from object prototypes",()=>{
 const {flat,groups}=infer(JSON.stringify({authorization:"omit",site:{name:"test",token:"skip",requests:[{id:"a",value:10},{id:"b",value:"no",cpu:80}]}}))
 assert.deepEqual(flat.map(v=>v.name),["site.name"])
 assert.equal(groups[0].path,"site.requests")
 assert.equal(groups[0].key,"id")
 assert.equal(groups[0].list[2].complete,false)
 assert.equal(groups[0].list[1].type,"number/string")
})


import {timeline,distribution,openings,instant,teamTime,teamSlots,replan} from "../src/features/workspace/personal/planner.js"
test("planning considers travel, predecessors, next date, optional linked moves and recurring exceptions",()=>{
 const start="2027-01-10"
 const event={id:"weekly",title:"정기",day:start,time:"09:00",minutes:60,repeat:"매주"}
 const trip={...event,id:"trip",title:"출장",time:"10:30",repeat:"한 번"}
 const rows=[event,trip]
 assert.deepEqual(openings(rows,start,480,780,15,60),[[705,780]])
 const plan=replan(rows,start,start,"10:05","trip",[],{trip:{after:["weekly"],travel:15}},()=>"x")
 assert.equal(plan.warnings.length,2)
 const next=replan(rows,start,"2027-01-11","10:00","weekly",["trip"],{},()=>"x")
 assert.equal(next.plan[0].exceptions[start],null)
 assert.equal(next.plan[2].repeat,"한 번")
 assert.equal(next.plan[1].time,"11:30")
 assert.equal(next.plan[1].day,"2027-01-11")
 assert.equal(event.exceptions,undefined)
})
test("timezone compares actual future offsets and rejects daylight-saving gaps",()=>{
 const zone="America/New_York",cities=[{zone,start:"09:00",end:"17:00"}]
 assert.equal(instant("2027-03-14","02:30",zone),null)
 assert.equal(teamTime("2027-01-10","13:00","UTC",cities)[0].working,false)
 assert.equal(teamTime("2027-07-10","13:00","UTC",cities)[0].working,true)
 assert.equal(teamSlots("2027-07-10","UTC",cities).length,16)
})
test("forecast serializes owners, flags cycles and excludes estimates without an actual duration",()=>{
 const rows=["a","b","c"].map(id=>({id,title:id}))
 const work={a:{assignee:"one",minutes:90},b:{assignee:"one",minutes:60},c:{minutes:45,after:["a"]}}
 assert.equal(timeline(rows,work).end,150)
 assert.equal(timeline(rows,work,["b"]).end,195)
 work.a.after=["c"]
 assert.equal(timeline(rows,work).unresolved.length,2)
 assert.equal(distribution({a:{kind:"Read",planned:60,spent:90},b:{kind:"read",spent:0}},"read").factor,1.5)
})


import {fairQueue,fitQueue,mergeSources,alternateSet,transferReady,subtitles,replaceSong} from "../src/features/workspace/media/playlist.js"
test("fair queue rotates requesters and duration choices do not duplicate or overrun",()=>{
 const list=[{id:1,requester:1,votes:5,seconds:200},{id:2,requester:1,votes:4,seconds:150},{id:3,requester:2,votes:1,seconds:150}]
 assert.deepEqual(fairQueue(list).map(r=>r.id),[1,3,2])
 const result=fitQueue(list,300)
 assert.equal(result.seconds,300)
 assert.deepEqual(result.rows.map(r=>r.id),[2,3])
 const groups=mergeSources(mergeSources([],"a","b","a"),"b","c","c")
 assert.deepEqual(alternateSet(groups,"a").keys,["a","b","c"])
 assert.deepEqual(replaceSong(list,list[1],{id:4}).map(r=>r.id),[1,4,3])
})
test("handoff requires matching command and track acknowledgement and subtitles skip invalid ranges",()=>{
 const pending={expires:10,target:"desk",source:"song",token:"abc"}
 const v={id:"desk",playing_id:"song",playing:true,transfer:"abc"}
 for(const patch of [{id:"other"},{playing_id:"other"},{playing:false},{transfer:"stale"}]){
 assert.equal(transferReady(pending,[{...v,...patch}],"song",9),false)
 }
 assert.equal(transferReady(pending,[v],"song",11),false)
 assert.equal(transferReady(pending,[v],"song",9),true)
 const cues=subtitles("1\r\n00:01:00,100 --> 00:01:01,000\r\nhello\r\n\r\n2\r\n00:01:00,000 --> 00:00:01,000\r\nhello")
 assert.deepEqual(cues,[{start:60.1,end:61,text:"hello"}])
})


import {cash,ingredients,reconcile,replacement} from "../src/features/operations/inventory/house.js"
test("bank import separates repeats, opposite account transfers, exact references and impossible dates",()=>{
 const data=[["일자","내역","금액","번호"],["20261201","A","-1,000","a"],["2026.12.2","송금","1,000","b"],["2026-12-01","A","-1000","a"],["2026-2-30","B","100","c"]]
 const result=reconcile(data,{date:"일자",title:"내역",amount:"금액",reference:"번호"},"둘",[{id:"c",day:"2026-12-02",bank:"하나",amount:1000,kind:"지출",title:"송금"}],[])
 assert.equal(result[0].entry.amount,1000)
 assert.equal(result[1].reason,"다른 통장 이체 후보")
 assert.equal(result[2].add,false)
 assert.ok(result[3].issue)
 assert.equal(reconcile(data,{date:"일자",title:"내역",amount:"금액",reference:"번호"},"둘",[result[0].entry],[])[0].issue,"가져온 거래 번호")
})
test("month-end cash balances, projected replacement and grouped ingredients",()=>{
 const acc={balance:100,day:"2028-01-31",payments:[{id:"a",day:"2028-01-31",monthly:true,amount:-50},{id:"b",day:"2028-02-15",amount:100}]}
 const base=cash(acc,"2028-03-31")
 assert.equal(base.entries[2].day,"2028-02-29")
 assert.equal(base.minimum,50)
 assert.equal(cash(acc,"2028-03-31",{key:"a/2028-02-29",day:"2028-02-01"}).minimum,0)
 assert.equal(replacement({start:"2027-02-01",days:90,initial:0,current:70,limit:100,daily:10},"2027-02-02").due,"2027-02-05")
 assert.equal(ingredients({ingredients:"쌀|100|g\n쌀|50|g",servings:2},4,[{name:"쌀",amount:40,unit:"g"}])[0].missing,260)
})


import {migrate, shown} from "../src/features/widgets/templates/forms.js"
test("form branches, merge before deletion and invalid dates",()=>{
 const fields=[{id:"a",type:"text"},{id:"b",type:"text",when:"a",equals:"show"},{id:"c",type:"text",when:"b",equals:"yes"},{id:"d",type:"text"}]
 const app={fields,rows:["2024.02.29","2025/2/29"].map((d,i)=>({id:i,values:{a:"first",b:"yes",c:"third",d}}))}
 assert.deepEqual([...shown(fields,app.rows[0].values)],["a","d"])
 const draft={fields:[fields[0],{...fields[3],type:"date"},{id:"f",type:"formula",name:"fee",option:"A*2"}]}
 const v=migrate(app,draft,{from:"c",to:"a",sep:"/"})
 assert.equal(v.rows[0].values.a,"first/third")
 assert.equal(v.rows[0].values.d,"2024-02-29")
 assert.deepEqual(v.issues.map(v=>v.i),[1])
 assert.deepEqual(v.affected,["fee = A*2"])
 assert.equal(app.rows[0].values.c,"third")
})


import {forecast,simulate} from "../src/features/operations/monitoring/costs.js"
test("measured retention and delayed tasks compare the original lane widths",()=>{
 assert.deepEqual(forecast({bytes:50,daily:10,readMs:4},10),{bytes:100,readMs:8})
 const jobs=[1,2].map(seconds=>({samples:[{due:200,seconds}]}))
 assert.equal(simulate(jobs,1,1,0).max,1)
 assert.equal(simulate(jobs,1,1,2).max,0)
 assert.equal(simulate(jobs,2,1,0).delayed,0)
})

import { drift,verifyExample,repair } from "../src/features/workspace/contract.js";
test("field replacement matches types and units without changing authentication or unrelated paths",()=>{
 const previous={type:"number",unit:"%"}
 const before={scope:"key|data.cpu|temp",baseline:{"data.cpu":previous,temp:{type:"number",unit:"°C"}},shape:{"data.usage":previous,power:{type:"number",unit:"W"},temp:{type:"number",unit:"°C"}}}
 const missing=drift(before)
 assert.equal(missing.length,1)
 assert.deepEqual(missing[0].options,["data.usage"])
 assert.equal(repair(before.scope,"data.cpu","data.usage"),"key|data.usage|temp")
 assert.equal(verifyExample('{"data":{"cpu":50,"unit":"%"}}',missing[0]),"검증 통과")
 assert.notEqual(verifyExample('{"data":{"cpu":"50"}}',missing[0]),"검증 통과")
 assert.notEqual(verifyExample('{"data":{"cpu":50,"unit":"W"}}',missing[0]),"검증 통과")
})
import {status,standby,water,finished,conflicts,opportunities,series} from "../src/features/operations/monitoring/sensors.js";
test("sensor continuity, appliance confirmations and quiet-hour water intervals",()=>{
 const readings=Array.from({length:6},(_,i)=>({at:7200+i*900,value:17}))
 assert.equal(status({every:15},readings,11700).state,"수신 중 · 값 고정")
 assert.equal(status({every:15},readings,13700).state,"수신 끊김")
 assert.equal(status({every:15},[{at:2,value:0,battery:8}],30).state,"배터리 낮음")
 const list=[{at:7200,value:23},{at:7500,value:2},{at:7800,value:3}]
 assert.equal(finished(list,5).at,7500)
 assert.equal(finished(list.slice(0,2),5),null)
 assert.equal(finished([...list,{at:8500,value:22}],5),null)
 const w=water([{at:7100,value:5},{at:7300,value:7},{at:7400,value:8},{at:7500,value:1}],[{at:7100,end:7400}],5)
 assert.deepEqual(w.warnings,[7400]);assert.deepEqual(w.resets,[7500])
 assert.equal(Object.values(w.hours).reduce((s,v)=>s+v,0),3)
 assert.equal(standby([{at:7100,value:3},{at:98000,value:5}],[{at:100,end:98100}],98100).extra,2)
})
test("sensor merge, command pairs and solar scheduling balance reserve",()=>{
 const base=new Date(2026,10,15,9,0).getTime()/1000
 const list=series({home:{sensors:[{id:"a"}],readings:[{sensor:"a",at:11,value:31}]},live:{a:[[11,5],[12,9]]}})
 assert.equal(list.a[0].value,31)
 const note={kind:"command",sensor:"a",text:"one",at:11,on:true}
 assert.equal(conflicts([note,{...note,at:16,text:"two",on:false}],10).length,1)
 assert.equal(conflicts([note,{...note,at:40,text:"two",on:false}],10).length,0)
 const data={forecast:[{at:base+3600,value:1100}],load:[{at:base-23*3600,value:500}],battery:[{at:base,value:400}]}
 const slot=opportunities(data,Object.keys(data).map(id=>({id,type:id})),base,1000,1,100)[0]
 assert.equal(slot.grid,100)
 assert.equal(slot.battery,300)
 assert.equal(slot.estimated,false)
})
