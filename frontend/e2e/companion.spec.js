import { test, expect } from "@playwright/test";
import { controlContrast } from "./controlContrast.js";

const headers = { "X-CatppuccinDock": "1" };
const path = "/api/hub/wave/companion";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const storage = process.env.DOCK_TEST_STORAGE;
if (storage) test.use({ storageState: storage });
let cookies;
test.beforeEach(async ({ page }) => {
  if (storage) return;
  if (cookies) return page.context().addCookies(cookies);
  const status = await (await page.request.get("/api/auth/status")).json();
  const account = { username: process.env.E2E_USERNAME, password: process.env.E2E_PASSWORD };
  const result = await page.request.post("/api/auth/" + (status.setup_required ? "setup" : "login"), {
    headers, data: status.setup_required ? { ...account, setup_code:process.env.E2E_SETUP_CODE } : account,
  });
  expect(result.status()).toBe(200);
  cookies = await page.context().cookies();
});
// A view switch can still be reading a mocked API response at the final assertion.
// Finish those handlers before Playwright disposes the request context.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});
async function withSettings(page, run) {
  const read = async () => (await page.request.get(path)).json();
  const initial = await read();
  try {
    await run();
  } finally {
    await page.unrouteAll({ behavior:"wait" });
    const { revision } = await read();
    if (revision !== initial.revision)
      expect((await page.request.put(path, {headers, data:{...initial,revision}})).status()).toBe(200);
  }
}
async function replace(page, endpoint, patch) {
  await page.route("**/api/" + endpoint, async route => {
    const response = await route.fetch();
    await route.fulfill({json:{...await response.json(), ...patch}});
  });
}
async function layout(page,footer=false) {
  await replace(page,"dashboard/bookmarks",{tiles:[
    {i:"music",x:0,y:0,h:5,w:12,footer}, {i:"shopping",x:0,y:5,h:3,w:6}, {i:"kanban",x:6,y:5,h:3,w:6},
  ]});
  await page.route("https://i.ytimg.com/**",route=>route.abort());
  await replace(page,"music/youtube",{connected:false});
  await page.goto("/");
  await expect(button(page,"음악 플레이어 뒷면")).toBeVisible();
}

test("switching pages preserves the playing iframe alongside ordered interactive summaries",async ({page})=>{
  let loads=0;
  await page.route("https://www.youtube.com/embed/**",route=>{
    loads++;
    return route.fulfill({contentType:"text/html",body:"<body>Video</body>"});
  });
  await page.route("https://www.youtube.com/iframe_api",route=>route.fulfill({
    contentType:"application/javascript",body:`window.YT={Player:class{
      constructor(el,{events}){this.events=events;events.onReady({target:this});this.playVideo()}
      playVideo(){this.events.onStateChange({data:1})}
      pauseVideo(){this.events.onStateChange({data:2})}
      getDuration(){return 150} getCurrentTime(){return 41} destroy(){}
    }};window.onYouTubeIframeAPIReady();`,
  }));
  await withSettings(page,async()=>{
    await layout(page);
    await button(page,"재생").first().click();
    await expect(page.getByLabel("재생 위치")).toHaveValue("41");
    await button(page,"음악 플레이어 뒷면").click();
    const face=page.locator(".cp-faces");
    await button(face,"메모").click();
    await face.getByLabel("재생 시점 메모").fill("간주 시작");
    await button(face,"0:41 저장").click();
    await expect(button(face,"0:41 · 간주 시작")).toBeVisible();
    await button(face,"재생 화면으로").click();
    await button(page,"캘린더").click();
    const rail=page.locator(".player-rail");
    const cards=rail.locator(".cp-rail-cards strong");
    await expect(cards).toHaveText(["장보기","칸반 보드"]);
    await expect(rail.locator("iframe")).toBeVisible();
    const box=await rail.locator("iframe").boundingBox();
    expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(200);
    expect((await page.locator(".startpage-content:not([inert])").boundingBox()).width).toBeGreaterThan(box.width);
    await rail.locator(".cp-rail-toggle").click();
    await expect(cards).toHaveCount(0);
    await rail.locator(".cp-rail-toggle").click();
    await rail.getByTitle("장보기 열기").click();
    await expect(page).toHaveURL(/app=shopping/);
    await expect(cards).toHaveText(["칸반 보드"]);
    await button(page,"위젯").first().click();
    await expect(cards).toHaveText(["장보기","칸반 보드"]);
    await expect(button(rail,"일시정지")).toBeVisible();
    await page.setViewportSize({width:390,height:844});
    await expect.poll(async()=> (await rail.boundingBox()).y+(await rail.boundingBox()).height <=
      (await page.locator(".startpage-statusbar").boundingBox()).y+1).toBe(true);
    await page.setViewportSize({width:1330,height:812});
    await button(page,"북마크").first().click();
    await expect(page.locator(".home-tile iframe")).toBeVisible();
    await expect(rail).toBeHidden();
    expect(loads).toBe(1);
  });
});

test("right column preference persists independently of the bookmark widget",async ({page})=>{
  await withSettings(page,async()=>{
    await layout(page);
    await button(page,"화면 순서 편집").click();
    await button(page,"장보기 표시 설정").click();
    await page.getByLabel("다른 화면의 오른쪽 요약").uncheck();
    await button(page,"위젯 설정 저장").click();
    await expect(page.locator(".cp-sheet")).toHaveCount(0);
    await button(page,"화면 편집 완료").click();
    await page.reload();
    await expect(page.locator(".home-tile[data-tile=shopping]")).toBeVisible();
    await button(page,"캘린더").click();
    await expect(page.locator(".cp-rail-cards strong")).toHaveText(["음악 플레이어","칸반 보드"]);
    await expect(page.locator(".player-rail header")).toBeHidden();
  });
});

test("song lookup works from both widget and global search",async({page})=>{
  await layout(page);
  await button(page,"위젯에서 음악 검색").click();
  const link="https://www.youtube.com/watch?v=abc123_-456";
  const input=page.getByLabel("위젯 음악 검색");
  await input.fill(link);
  await input.press("Enter");
  await expect(page.locator(".cp-song")).toContainText("abc123_-456");
  await button(page,"재생 화면으로").click();
  await page.keyboard.press("s");
  const field=page.getByRole("combobox",{name:"검색어",exact:true});
  await field.fill("!음악 "+link);
  await field.press("Enter");
  await expect(page.locator(".cp-song")).toContainText("abc123_-456");
  await field.press("ArrowDown");
  await expect(page.locator(".cp-song")).toBeFocused();
});

test("bookmark tray and service dependencies persist and observations render",async({page})=>{
  const at=Math.floor(Date.now()/3600000)*3600;
  const series=Array.from({length:6},(_,i)=>[at-(5-i)*3600,{cpu:i===5?90:10}]);
  await replace(page,"hub/feed",{services:["app","db"].map(id=>({id,name:id,provider:"prometheus",metrics:{cpu:90},at}))});
  await replace(page,"hub/observations",{series:{app:series}});
  await withSettings(page,async()=>{
    await page.goto("/");
    await button(page,"보관함과 서비스 분석").click();
    const sheet=page.locator(".cp-sheet");
    await sheet.getByLabel("보관할 북마크").selectOption({index:1});
    await button(sheet,"임시 보관").click();
    await expect(sheet.getByTitle("보관함에서 빼기").first()).toBeVisible();
    await button(sheet,"서비스 분석").click();
    await expect(sheet.locator(".cp-reading").first()).toContainText("cpu");
    await button(sheet,"의존 관계").click();
    await sheet.getByLabel("의존 대상").selectOption("db");
    await button(sheet,"연결 추가").click();
    await expect(button(sheet,"db 의존 관계 해제")).toBeVisible();
    await button(sheet,"원인 후보").click();
    await expect(sheet.locator(".cp-reading").first()).toContainText("10 → 90");
    await sheet.locator(".cp-reading").first().click();
    await expect(sheet.getByRole("img",{name:"cpu 24시간 비교"})).toBeVisible();
    await page.mouse.click(10,10);
    await expect(sheet).toHaveCount(0);
  });
});

test("the dock shares service readings and respects the first selected summary field",async({page})=>{
  const widget=(id, title, widget_type, config, integration_id=null)=>({
    id,title,widget_type,config,enabled:true,schema_version:1,integration_id,source_id:null,layout:{x:0,y:0,w:6,h:4},
  });
  const widgets=[
    widget("one","홈 서버","proxmox.overview",{metrics:["memory","cpu"]},"pve"),
    widget("two","할 일 메모","personal.note",{text:"첫 번째 줄\n두 번째 줄",color:"mauve",summary_fields:["length"]}),
  ];
  await replace(page,"dashboard/layout",{widgets});
  await replace(page,"dashboard/bookmarks",{tiles:widgets.map((w,i)=>({i:"widget-"+w.id,x:i*6,y:0,w:6,h:5}))});
  await page.route("**/api/dashboard/catalog",async route=>{
    const data=await (await route.fetch()).json();
    data["proxmox.overview"].connections={pve:"test"};
    await route.fulfill({json:data});
  });
  let reads=0;
  await page.route("**/api/integrations/proxmox/pve/refresh",route=>{
    reads++;
    return route.fulfill({json:{
      error:"",checked_at:Math.floor(Date.now()/1000),config:{name:"test",enabled:true},
      data:{nodes:[],guests:[],summary:{memory:37,cpu:12,storage:29}},
    }});
  });
  await page.goto("/");
  await expect(page.locator(".home-tile[data-tile=widget-one]")).toContainText("37");
  await button(page,"캘린더").click();
  const rail=page.locator(".player-rail");
  await expect(rail.getByTitle("홈 서버 열기")).toContainText("메모리 37% · CPU 12%");
  await expect(rail.getByTitle("할 일 메모 열기")).toContainText(Array.from(widgets[1].config.text).length+"자");
  expect(reads).toBe(1);
});

function silentWav(){
  const wave=Buffer.alloc(44+8000*60,128);
  Buffer.from("52494646641f000057415645666d74201000000001000100401f0000401f00000100080064617461401f0000","hex").copy(wave);
  wave.writeUInt32LE(wave.length-8,4);
  wave.writeUInt32LE(wave.length-44,40);
  return wave;
}

test("audio keeps its position in a compact row without a video slot",async({page})=>{
  await replace(page,"dashboard/bookmarks",{tiles:[{i:"kanban",x:0,y:0,h:3,w:6}]});
  await page.goto("/?app=music");
  const wave=silentWav();
  await page.getByLabel("음악 추가").setInputFiles({name:"local.wav",mimeType:"audio/wav",buffer:wave});
  const audio=page.locator("audio");
  await expect(audio).toHaveAttribute("src",/^blob:/);
  await audio.evaluate(async a=>{await a.play();a.currentTime=13;});
  await button(page,"캘린더").click();
  const rail=page.locator(".player-rail");
  await expect(rail.locator(".track-title")).toContainText("local.wav");
  await expect(rail.locator(".yt-frame")).toHaveCount(0);
  await expect(rail.locator(".cp-rail-cards")).toContainText("칸반 보드");
  expect((await rail.locator(".cp-rail-player").boundingBox()).height).toBeLessThan(200);
  await expect.poll(()=>audio.evaluate(a=>!a.paused && a.currentTime>13)).toBe(true);
  const volume=rail.getByRole("slider",{name:"음량"});
  await volume.fill("28");
  await expect.poll(()=>audio.evaluate(a=>a.volume)).toBe(0.28);
  await button(rail,"음소거").click();
  await expect.poll(()=>audio.evaluate(a=>a.volume)).toBe(0);
  await volume.press("m");
  await expect.poll(()=>audio.evaluate(a=>a.volume)).toBe(0.28);
  await audio.evaluate(a=>{a.volume=0.63;});
  await expect(volume).toHaveValue("63");
  await expect.poll(()=>audio.evaluate(a=>!a.paused && a.currentTime>13)).toBe(true);
  await button(rail,"일시정지").click();
  await expect.poll(()=>audio.evaluate(a=>a.paused)).toBe(true);
  await button(rail,"재생 종료").click();
  await expect(rail.locator("audio")).toHaveCount(0);
  await button(rail,"위젯 요약 접기").click();
  await expect.poll(async()=> (await rail.boundingBox()).width).toBeLessThan(70);
  await button(rail,"위젯 요약 펼치기").click();
  await expect(rail.locator(".cp-rail-cards strong")).toHaveText("칸반 보드");
});

async function withBook(page, endpoint, run){
  const read=async()=> (await page.request.get(endpoint)).json();
  const before=await read();
  try{await run(read)}finally{
    const {revision}=await read();
    if(before.revision!==revision){
      const snapshot=before.records?{records:before.records}:before;
      expect((await page.request.put(endpoint,{headers,data:{...snapshot,revision}})).status()).toBe(200);
    }
  }
}

test("surfaces reorder, resize, edit and check shopping without switching apps",async({page})=>{
  await withSettings(page,()=>withBook(page,"/api/workspace/shopping",async read=>{
    await layout(page);
    await button(page,"캘린더").click();
    const rail=page.locator(".player-rail"),grip=rail.getByRole("separator",{name:"오른쪽 위젯 너비"});
    await expect(grip).toBeVisible();
    const width=()=>rail.evaluate(e=>e.offsetWidth);
    const initial=await width();
    await grip.press("ArrowLeft");
    await expect.poll(width).toBeGreaterThan(initial);
    await grip.dblclick();
    await expect.poll(width).toBe(initial);
    await rail.getByTitle("오른쪽 위젯 편집").click();
    await rail.getByTitle("칸반 보드 위로").click();
    await expect(rail.locator(".cx-row-main strong")).toHaveText(["음악 플레이어","칸반 보드","장보기"]);
    await rail.getByTitle("오른쪽 위젯 편집").click();
    await button(rail,"장보기 빠른 조작").click();
    const detail=rail.locator(".cx-rail-detail");
    const name="우유 "+Date.now();
    const field=detail.getByRole("textbox",{name:"살 물건"});
    await field.fill(name);
    await field.press("Enter");
    await expect(detail).toContainText(name);
    await detail.getByRole("checkbox",{name}).click();
    await expect.poll(async()=> (await read()).records.find(r=>r.title===name)?.done).toBe(true);
    await page.reload();
    if(await button(page,"캘린더").getAttribute("aria-pressed")!=="true"&&!await rail.isVisible())await button(page,"캘린더").click();
    await expect(rail.locator(".cx-row-main strong")).toHaveText(["음악 플레이어","칸반 보드","장보기"]);
  }));
});

test("surfaces share preferences with favorites, history and undo",async({page})=>{
  await withSettings(page,async()=>{
    await layout(page);
    await button(page,"화면 순서 편집").click();
    await button(page,"장보기 표시 설정").click();
    const sheet=page.locator(".cp-sheet");
    for(const name of ["위젯 즐겨찾기","위젯 탭","하단바"])await sheet.getByLabel(name,{exact:true}).check();
    await sheet.getByLabel("북마크 크기").selectOption("summary");
    await expect(sheet.locator(".cx-preview")).toHaveAttribute("data-kind","summary");
    await sheet.locator(".cx-displays summary").click();
    await sheet.getByLabel("캘린더",{exact:true}).first().uncheck();
    await button(sheet,"위젯 설정 저장").click();
    await expect(sheet).toHaveCount(0);
    await button(page,"표시 설정 취소").click();
    await expect(button(page,"위젯 즐겨찾기")).toHaveCount(0);
    await button(page,"다시 실행").click();
    await expect(button(page,"위젯 즐겨찾기")).toBeVisible();
    await button(page,"화면 편집 완료").click();
    await button(page,"위젯 즐겨찾기").click();
    await expect(sheet.locator(".cx-manager")).toContainText("장보기");
    await button(sheet,"변경 이력").click();
    await expect(sheet).toContainText("변경 전 복원");
    await page.keyboard.press("Escape");
    await button(page,"캘린더").click();
    await expect(page.locator(".cp-rail-cards strong")).toHaveText(["음악 플레이어","칸반 보드"]);
    await button(page,"위젯").click();
    await expect(page.locator(".cx-shelf")).toContainText("장보기");
  });
});

test("surfaces keyboard search selects apps and service overview",async({page})=>{
  await replace(page,"hub/feed",{services:[{id:"prom",name:"test-telemetry",provider:"prometheus",metrics:{cpu:32},at:1700000000}]});
  await layout(page);
  await page.keyboard.press("s");
  const input=page.getByRole("combobox",{name:"검색어",exact:true});
  await input.fill("장보기");
  await input.press("Alt+3");
  await expect(button(page,"앱 범위")).toHaveAttribute("aria-pressed","true");
  await expect(page.getByRole("option").filter({hasText:"장보기"}).first()).toBeVisible();
  await input.fill("!서비스 test-telemetry");
  await expect(page.getByRole("option").filter({hasText:"test-telemetry"}).first()).toBeVisible();
  await input.press("Enter");
  await expect(page.locator(".cx-service")).toContainText("test-telemetry");
  await expect(page.locator(".cx-service")).toContainText("32");
});

test("surfaces smart music and selection rules persist",async({page})=>{
  await withBook(page,"/api/hub/wave/music-shelf",async read=>{
    await page.goto("/?app=music");
    await button(page,"보관함").click();
    const form=page.locator(".cx-mixes");
    await form.locator("summary").first().click();
    await form.getByPlaceholder("스마트 목록 이름").fill("내 추천");
    await form.getByLabel("좋아요만").check();
    await form.getByText(/곡 · 스마트 목록 저장/).click();
    await expect.poll(async()=> (await read()).smart.some(t=>t.name==="내 추천"&&t.liked)).toBe(true);
    await form.locator("summary").nth(1).click();
    await form.getByLabel("같은 가수 간격").selectOption("3");
    await form.getByLabel("최근 재생 제외").selectOption("24");
    await button(form,"규칙 저장").click();
    await expect.poll(async()=> (await read()).rules).toMatchObject({gap:3,hours:24});
    await page.reload();
    await button(page,"보관함").click();
    await form.locator("summary").first().click();
    await expect(form).toContainText("내 추천");
  });
});


test("surfaces remember app searches when returning from calendar",async({page})=>{
  await layout(page);
  await button(page,"캘린더").click();
  const open=page.locator(".player-rail").getByTitle("장보기 열기");
  await open.click();
  const filter=page.getByRole("searchbox",{name:"항목 검색"});
  await filter.fill("브라우저 테스트");
  await button(page,"캘린더").click();
  await open.click();
  await expect(filter).toHaveValue("브라우저 테스트");
});

test("surfaces undo and redo removal of the original dashboard widget",async({page})=>{
  const endpoint="/api/dashboard/layout";
  const read=async()=> (await page.request.get(endpoint)).json();
  const old=await read();
  const title="임시 날씨 "+Date.now();
  const widget={title,widget_type:"weather.current",layout:{x:0,y:Math.max(0,...old.widgets.map(t=>t.layout.y+t.layout.h)),w:4,h:3}};
  const added=await page.request.put(endpoint,{headers,data:{revision:old.revision,widgets:[...old.widgets,widget]}});
  expect(added.status()).toBe(200);
  const {id}=(await added.json()).widgets.find(t=>t.title===title);
  try{
    await page.goto("/");
    await button(page,"위젯").click();
    await button(page,"화면 순서 편집").click();
    const remove=button(page,title+" 삭제");
    await remove.click();
    await button(page.locator(".at-confirm"),"확인").click();
    await expect(remove).toHaveCount(0);
    await button(page,"위젯 변경 취소").click();
    await expect(remove).toBeVisible();
    await expect(page.locator('[id="widget-'+id+'"]')).toBeVisible();
    await button(page,"다시 실행").click();
    await expect(remove).toHaveCount(0);
  }finally{
    const current=await read();
    if(current.widgets.some(w=>w.id===id))
      expect((await page.request.put(endpoint,{headers,data:{revision:current.revision,widgets:current.widgets.filter(w=>w.id!==id)}})).status()).toBe(200);
  }
});


test("surfaces calendar selection drives ledger summaries and inputs",async({page})=>{
  await replace(page,"dashboard/bookmarks",{tiles:[{i:"ledger",x:0,y:0,h:3,w:12}]});
  await replace(page,"hub/wave/companion",{tiles:[{id:"ledger",follow_date:true,hide:[]}]});
  await page.goto("/");
  await button(page,"캘린더").click();
  const day=page.locator(".month-days button[data-other=false]").nth(10);
  const label=await day.getAttribute("aria-label");
  const date=label.slice(0,10);
  await day.click();
  const card=page.locator(".player-rail .cx-rail-card");
  await expect(card).toContainText(date.slice(5)+" · 지출");
  await button(card,"가계부 빠른 조작").click();
  await expect(card).toContainText(date+" · 캘린더 연결");
  await page.locator(".month-days button[data-other=false]").nth(11).click();
  await expect(card).not.toContainText(date+" · 캘린더 연결");
});


test("enhanced batch settings, collapsed details and reversible live preview",async({page})=>{
  await withSettings(page,async()=>{
    await layout(page);
    await button(page,"보관함과 서비스 분석").click();
    const sheet=page.locator(".cp-sheet");
    await button(sheet,"위젯 관리").click();
    await sheet.getByText(/여러 위젯 편집/).click();
    await sheet.locator(".dx-select").getByLabel("장보기",{exact:true}).check();
    await sheet.getByLabel("오른쪽 크기").selectOption("icon");
    await button(sheet,"1개 설정 적용").click();
    await expect.poll(async()=> (await (await page.request.get(path)).json()).tiles.find(t=>t.id==="shopping")?.rail_level).toBe("icon");
    await page.keyboard.press("Escape");
    await button(page,"캘린더").click();
    const icon=page.locator('.cx-rail-card[data-size=icon]').getByTitle("장보기 열기");
    await icon.hover();
    await expect(page.locator(".dx-peek")).toContainText("장보기");
    await button(page,"북마크").click();
    await button(page,"화면 순서 편집").click();
    await button(page,"장보기 표시 설정").click();
    await sheet.getByLabel("북마크 크기").selectOption("summary");
    await page.keyboard.press("Escape");
    await button(page,"장보기 표시 설정").click();
    await expect(sheet.getByLabel("북마크 크기")).toHaveValue("summary");
    await button(sheet,"현재 화면에 30초 미리 적용").click();
    await button(page,"미리보기 종료 · 설정으로").click();
    await expect(sheet.getByLabel("북마크 크기")).toHaveValue("summary");
    await button(sheet,"위젯 설정 저장").click();
    await expect(sheet).toHaveCount(0);
  });
});

test("enhanced service comparisons export a chart and save a runbook",async({page})=>{
  const at=Math.floor(Date.now()/3600000)*3600;
  const series=Array.from({length:6},(_,i)=>[at-(5-i)*3600,{cpu:10+i}]);
  await replace(page,"hub/feed",{services:["app","db"].map(id=>({id,name:id,provider:"prometheus",metrics:{cpu:15},at}))});
  await replace(page,"hub/observations",{series:{app:series,db:series}});
  await withSettings(page,async()=>{
    await page.goto("/");
    await button(page,"보관함과 서비스 분석").click();
    const sheet=page.locator(".cp-sheet");
    await button(sheet,"서비스 분석").click();
    await button(sheet,"비교·내보내기").click();
    await sheet.getByText(/함께 비교할 서버/).click();
    await sheet.getByLabel("db",{exact:true}).check();
    for(const kind of ["CSV","PNG"]){
      const download=page.waitForEvent("download");
      await button(sheet,kind).click();
      expect((await download).suggestedFilename().endsWith("."+kind.toLowerCase())).toBe(true);
    }
    await button(sheet,"서비스 종합").click();
    await sheet.getByText("개인 운영 매뉴얼").click();
    await sheet.getByLabel("복구 절차").fill("상태 표시등 확인");
    await button(sheet,"매뉴얼 저장").click();
    await expect(sheet).toHaveCount(0);
    const saved=await (await page.request.get(path)).json();
    expect(saved.runbooks.some(r=>r.steps==="상태 표시등 확인")).toBe(true);
  });
});

test("enhanced music folder, manual cover and calendar preferences persist",async({page})=>{
  const endpoint="/api/hub/wave/music-shelf";
  await withBook(page,endpoint,async read=>{
    const track={id:"ABCDEFGHIJK",title:"별빛",artist:"저녁"};
    const data={...await read(),lists:[{id:"night",name:"산책",tracks:[track]}],folders:[],start:"홈"};
    expect((await page.request.put(endpoint,{headers,data})).status()).toBe(200);
    await page.route("https://i.ytimg.com/**",route=>route.abort());
    await page.goto("/?app=music");
    await button(page,"보관함").click();
    await page.getByText(/폴더와 커버 관리/).click();
    await page.getByPlaceholder("새 폴더 이름").fill("외출");
    await button(page,"폴더 만들기").click();
    await expect.poll(async()=> (await read()).folders).toContain("외출");
    await page.getByLabel("폴더 이동").selectOption("외출");
    await expect.poll(async()=> (await read()).lists[0].folder).toBe("외출");
    await page.getByLabel("표지 선택").selectOption(track.id);
    await expect.poll(async()=> (await read()).lists[0].cover).toBe(track.id);
    await page.getByText("일정과 재생 오류").click();
    await page.getByLabel("일정 시작 전 일시정지").selectOption("3");
    await expect.poll(async()=> (await read()).pause_before).toBe(3);
    await page.reload();
    await button(page,"보관함").click();
    await page.getByText(/폴더와 커버 관리/).click();
    await expect(page.getByLabel("표지 선택")).toHaveValue(track.id);
  });
});

for(const [width,height] of [[1280,820],[820,1024],[390,844],[844,390],[360,740]]){
  test("visual regression · widget settings "+width,async({page})=>{
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:"reduce"});
    await replace(page,"hub/wave/companion",{tiles:[]});
    await layout(page);
    await button(page,"화면 순서 편집").click();
    await button(page,"장보기 표시 설정").click();
    const sheet=page.locator(".cp-sheet");
    await expect(sheet.getByLabel("북마크 크기")).toBeVisible();
    await page.evaluate("document.fonts.ready.then(()=>true)");
    await page.mouse.move(1,1);
    await expect(sheet).toHaveScreenshot("widget-options-"+width+".png",{
      animations:"disabled",mask:[sheet.locator(".dx-preview-value small")],maskColor:"#8891aa",maxDiffPixelRatio:0.008
    });
  });
}

test("enhanced bookmark workspace connects a widget and preserves a note",async({page})=>{
  await withSettings(page,async()=>{
    await layout(page);
    const sheet=page.locator(".cp-sheet");
    const open=async()=>{
      await button(page,"보관함과 서비스 분석").click();
      await button(sheet,"새 소식").click();
      await expect(sheet).toContainText("남은 일정과 할 일");
      await button(sheet,"북마크 정리").click();
      await sheet.getByLabel("북마크 작업 공간 열기").selectOption({index:1});
    };
    await open();
    await sheet.getByLabel("작업 메모").fill("장보기 기록 검토");
    await sheet.getByText("위젯 및 할 일 연결").click();
    await sheet.getByLabel("장보기",{exact:true}).check();
    await button(sheet,"작업 공간 저장").click();
    await expect(sheet).toHaveCount(0);
    await open();
    await expect(sheet.getByLabel("작업 메모")).toHaveValue("장보기 기록 검토");
    await expect(sheet.locator(".cx-shelf")).toContainText("장보기");
  });
});
test("enhanced concurrent widget settings can merge a chosen field",async({page})=>{
  await withSettings(page,async()=>{
    const read=async()=> (await page.request.get(path)).json();
    const before=await read();
    const prepare=async (data,level,footer)=> {
      const tiles=[...data.tiles.filter(r=>r.id!=="shopping"),{id:"shopping",level,footer}];
      expect((await page.request.put(path,{headers,data:{...data,tiles}})).status()).toBe(200);
    };
    await prepare(before,"auto",false);
    await layout(page);
    await button(page,"화면 순서 편집").click();
    await button(page,"장보기 표시 설정").click();
    const sheet=page.locator(".cp-sheet");
    await sheet.getByLabel("북마크 크기").selectOption("normal");
    await prepare(await read(),"icon",true);
    await button(sheet,"위젯 설정 저장").click();
    const conflict=page.getByRole("dialog",{name:"다른 창의 변경과 비교"});
    await conflict.getByLabel(/이 창/).first().check();
    await button(conflict,"선택한 값으로 병합").click();
    await expect(sheet).toHaveCount(0);
    expect((await read()).tiles.find(t=>t.id==="shopping")).toMatchObject({level:"normal",footer:true});
  });
});
test("enhanced widget variant is a new widget with its own settings",async({page})=>{
  const endpoint="/api/dashboard/layout";
  const read=async()=> (await page.request.get(endpoint)).json();
  const before=await read();
  const title="시험 날씨 "+Date.now();
  const widget={title,widget_type:"weather.current",layout:{x:0,y:Math.max(0,...before.widgets.map(t=>t.layout.y+t.layout.h)),w:4,h:3}};
  expect((await page.request.put(endpoint,{headers,data:{revision:before.revision,widgets:[...before.widgets,widget]}})).status()).toBe(200);
  try{
    await page.goto("/");
    await button(page,"위젯").click();
    await page.getByTitle(title+" 표시와 빠른 작업").click();
    await button(page,"복제 후 변경").click();
    await expect(page.getByLabel("위젯 제목",{exact:true})).toHaveValue(title+" 복사본");
    await button(page,"복사본 추가").click();
    await expect.poll(async()=> (await read()).widgets.filter(t=>t.title.startsWith(title)).length).toBe(2);
    const saved=(await read()).widgets.filter(t=>t.title.startsWith(title));
    expect(saved[0].id).not.toBe(saved[1].id);
  }finally{
    const current=await read();
    expect((await page.request.put(endpoint,{headers,data:{revision:current.revision,widgets:current.widgets.filter(w=>!w.title.startsWith(title))}})).status()).toBe(200);
  }
});


test("enhanced selected desktop widgets copy into the mobile grid",async({page})=>{
  const endpoint="/api/dashboard/bookmarks?device=mobile";
  const read=async()=> (await page.request.get(endpoint)).json();
  const before=await read();
  try{
    await layout(page);
    await button(page,"보관함과 서비스 분석").click();
    const sheet=page.locator(".cp-sheet");
    await button(sheet,"위젯 관리").click();
    await sheet.getByText(/여러 위젯 편집/).click();
    await sheet.locator(".dx-select").getByLabel("장보기",{exact:true}).check();
    await sheet.getByLabel("복사 대상 기기").selectOption("mobile");
    await button(sheet,"선택한 배치 복사").click();
    await button(page,"확인").last().click();
    await expect(page.locator(".at-confirm")).toHaveCount(0);
    await expect(sheet).toContainText("모바일에 1개 배치를 복사했습니다.");
    const after=await read();
    expect(after.tiles.some(t=>t.i==="shopping")).toBe(true);
    expect(after.tiles.filter(t=>t.i!=="shopping")).toEqual(before.tiles.filter(t=>t.i!=="shopping"));
  }finally{
    const current=await read();
    if(current.revision!==before.revision){
      const data=before.revision?{revision:current.revision,tiles:before.tiles}:
        {revision:current.revision,base_revision:before.base_revision,tiles:[],follow_common:true};
      expect((await page.request.put(endpoint,{headers,data})).status()).toBe(200);
    }
  }
});

test("studio saves a layout template, hands off the selected view and remembers footer presentation",async({page})=>{
  await withBook(page,"/api/hub/wave/work-modes",async read=>{
    await layout(page);
    await button(page,"보관함과 서비스 분석").click();
    const sheet=page.locator(".cp-sheet");
    await button(sheet,"작업 환경").click();
    await sheet.getByText("현재 구성으로 템플릿 만들기").click();
    await sheet.getByPlaceholder("구성 이름").fill("재택 근무");
    await button(sheet,"위젯 조합 저장").click();
    await expect.poll(async()=> (await read()).modes[0]?.layout?.length).toBe(3);
    await button(sheet,"배치 불러오기").click();
    await expect(sheet.locator(".ds-map")).toHaveCount(2);
    await button(sheet,"기기 간 이어하기").click();
    await sheet.getByPlaceholder("선택 사항").fill("저장소");
    await button(sheet,"현재 작업 보내기").click();
    await expect.poll(async()=> (await read()).handoff?.query).toBe("저장소");
    await page.keyboard.press("Escape");
    await button(page,"화면 순서 편집").click();
    await page.getByLabel("하단바 표시 방식").selectOption("아이콘");
    await button(page,"화면 편집 완료").click();
    await page.reload();
    await expect(page.locator(".startpage-statusbar")).toHaveAttribute("data-format","아이콘");
    await button(page,"보관함과 서비스 분석").click();
    await button(sheet,"작업 환경").click();
    await button(sheet,"기기 간 이어하기").click();
    await button(sheet,"작업 이어받기").click();
    await expect(page.locator('input[value="저장소"]').first()).toBeVisible();
  });
});

test("studio metric formulas follow the selected server and the historical hour",async({page})=>{
  const at=Math.floor(Date.now()/3600000)*3600;
  const services=["app","db"].map((id,i)=>({id,name:id,provider:"prometheus",metrics:{cpu:10+i*20,total:80},at}));
  await replace(page,"hub/feed",{services});
  await replace(page,"hub/observations",{series:{app:[[at,{cpu:16,total:80}]],db:[[at,{cpu:40,total:80}]]}});
  await withBook(page,"/api/hub/wave/work-modes",async read=>{
    await page.goto("/");
    await button(page,"보관함과 서비스 분석").click();
    const sheet=page.locator(".cp-sheet");
    await button(sheet,"서비스 분석").click();
    await button(sheet,"지표 탐색").click();
    await sheet.getByText("직접 계산식 만들기").click();
    await sheet.getByPlaceholder("계산 이름").fill("사용률");
    await sheet.getByLabel("첫 번째 지표").selectOption("cpu");
    await sheet.getByLabel("연산 방식").selectOption("%");
    await sheet.getByLabel("두 번째 지표").selectOption("total");
    await sheet.getByPlaceholder("강조 기준").fill("45");
    await button(sheet,"계산 지표 추가").click();
    await expect.poll(async()=> (await read()).formulas.length).toBe(1);
    await page.keyboard.press("Escape");
    const metrics=page.locator(".ds-linked:visible").first();
    await expect(metrics.locator("b")).toHaveText("12.5%");
    await metrics.getByLabel("연동할 서버").selectOption("db");
    await expect(metrics.locator("b")).toHaveText("37.5%");
    await metrics.getByLabel("공통 지표 시점").selectOption(String(at));
    await expect(metrics.locator(".ds-metric")).toHaveAttribute("data-alert","true");
    await expect(metrics.locator("b")).toHaveText("50%");
  });
});

test("studio music sessions and individual song preferences persist after reload",async({page})=>{
  const endpoint="/api/hub/wave/music-shelf";
  await withBook(page,endpoint,async read=>{
    const track={id:"ABCDEFGHIJK",title:"보관함 테스트",artist:"기타"};
    const data={...await read(),lists:[{id:"list1",name:"첫 목록",tracks:[track]}],selected:"list1",start:"홈",discover:false};
    expect((await page.request.put(endpoint,{headers,data})).status()).toBe(200);
    await page.route("https://i.ytimg.com/**",r=>r.abort());
    await page.goto("/?app=music");
    await button(page,"보관함").click();
    await page.getByText(/대기열 보관함 ·/).click();
    await page.getByPlaceholder("저장할 대기열 이름").fill("휴식");
    await button(page,"대기열 저장").click();
    await expect.poll(async()=> (await read()).sessions[0]?.tracks[0].title).toBe(track.title);
    await page.getByLabel("목록이 끝나면 취향 라디오 시작").click();
    await expect.poll(async()=> (await read()).radio).toBe(true);
    await button(page,"곡 수로 종료").click();
    await expect(button(page,"예약 취소")).toBeVisible();
    await page.reload();
    await button(page,"보관함 테스트 더보기").first().click();
    await page.getByText("곡별 설정",{exact:true}).first().click();
    const sheet=page.locator(".cp-sheet");
    await sheet.getByLabel("시작 위치 (초)").fill("30");
    await sheet.getByLabel("음량 (%)").fill("65");
    await button(sheet,"설정 저장").click();
    await expect.poll(async()=> (await read()).preferences[0]).toMatchObject({id:track.id,offset:30,volume:65});
    await button(page,"보관함").click();
    await expect(page.getByText(/대기열 보관함 · 1개/)).toBeVisible();
    await page.getByText("음악 목록과 설정 이전 버전").click();
    await expect(button(page,"버전 복원").first()).toBeVisible();
    await button(page,"버전 복원").first().click();
    await button(page,"확인").last().click();
    await expect.poll(async()=> (await read()).preferences.length).toBe(0);
  });
});

test("studio agenda resizes and moves a schedule in the day and week views",async({page})=>{
  const endpoint="/api/workspace/calendar";
  await withBook(page,endpoint,async read=>{
    const initial=await read();
    const day=new Date().toISOString().slice(0,10);
    const event={id:"studioAgenda",title:"시간 조절",day,repeat:"한 번",time:"10:00",minutes:30};
    expect((await page.request.put(endpoint,{headers,data:{revision:initial.revision,records:[event]}})).status()).toBe(200);
    await page.goto("/?app=calendar&day="+day);
    await button(page,"캘린더").first().click();
    const agenda=page.locator(".ds-agenda").first();
    await button(agenda,"주간").click();
    const row=agenda.locator(".ds-event").first();
    await row.press("Shift+ArrowDown");
    await expect.poll(async()=> (await read()).records[0].minutes).toBe(45);
    await expect(row).toBeEnabled();
    await row.scrollIntoViewIfNeeded();
    const rect=await row.boundingBox();
    await page.mouse.move(rect.x+12,rect.y+12);
    await page.mouse.down();
    await page.mouse.move(rect.x+12,rect.y+42,{steps:4});
    await page.mouse.up();
    await expect.poll(async()=> (await read()).records[0].time).toBe("10:30");
    await button(agenda,"월간").click();
    await expect(agenda.locator(".ds-days button")).toHaveCount(42);
  });
});


test("studio playback respects per-song volume, sleep, explicit resume and listening history",async({page})=>{
  const endpoint="/api/hub/wave/music-shelf";
  await withBook(page,endpoint,async read=>{
    const track={id:"ABCDEFGHIJK",title:"위젯 재생 시험",artist:"드럼"};
    const data={...await read(),lists:[{id:"list1",name:"첫 목록",tracks:[track]}],selected:"list1",start:"홈",discover:false,preferences:[{id:track.id,volume:56,offset:7}]};
    expect((await page.request.put(endpoint,{headers,data})).status()).toBe(200);
    await page.route("https://i.ytimg.com/**",r=>r.abort());
    await page.route("https://www.youtube.com/embed/**",r=>r.fulfill({contentType:"text/html",body:"Video"}));
    await page.addInitScript(()=>{
      globalThis.YT={Player:class{
        constructor(el,{events}){
          this.events=events;
          globalThis.testPlayer=this;
          events.onReady({target:this});
          this.playVideo();
        }
        getCurrentTime(){return 34}
        getDuration(){return 200}
        playVideo(){this.events.onStateChange({data:1})}
        pauseVideo(){this.events.onStateChange({data:2})}
        setVolume(value){this.volume=value}
        destroy(){}
      }};
    });
    await page.goto("/?app=music");
    await button(page,"보관함").click();
    await page.getByText(/대기열 보관함 ·/).click();
    await page.getByLabel("다음 접속 때 이어 듣기").selectOption("time");
    await page.getByLabel("남은 곡 수").fill("1");
    await button(page,"곡 수로 종료").click();
    await page.getByText(/감상 통계 ·/).click();
    await page.getByLabel("이 기기에서 감상 시간 기록").check();
    await button(page,"홈").click();
    await page.getByRole("button",{name:"재생 · "+track.title}).first().click();
    await expect(page.locator(".yt-frame iframe")).toHaveAttribute("src",/start=7$/);
    await expect.poll(()=>page.evaluate(()=>globalThis.testPlayer?.volume)).toBe(56);
    await page.evaluate(()=>globalThis.testPlayer.events.onStateChange({data:0}));
    await expect(page.locator(".music[data-playing=false]")).toBeVisible();
    await page.reload();
    await expect(page.locator(".yt-frame iframe")).toHaveCount(0);
    await button(page,"보관함").click();
    await page.getByText("음악 캘린더").click();
    await expect(button(page,"이날 곡 듣기")).toBeEnabled();
    await page.getByText(/대기열 보관함 ·/).click();
    await button(page,"이어 듣기 · "+track.title+" · 34초").click();
    await expect(page.locator(".yt-frame iframe")).toHaveAttribute("src",/start=34$/);
  });
});


test("atelier independent right rail, header and footer work without a bookmark slot",async({page})=>{
  await withSettings(page,async()=>{
    await layout(page);
    await button(page,"보관함과 서비스 분석").click();
    const sheet=page.locator(".cp-sheet");
    await button(sheet,"위젯 관리").click();
    await sheet.getByLabel("관리할 위젯 검색").fill("습관 트래커");
    await button(sheet,"습관 트래커 표시 설정").click();
    await expect(sheet.getByLabel("북마크",{exact:true})).toBeDisabled();
    await sheet.getByLabel("다른 화면의 오른쪽 요약").check();
    await sheet.getByLabel("상단바",{exact:true}).check();
    await sheet.getByLabel("하단바",{exact:true}).check();
    await sheet.getByLabel("오른쪽 높이").selectOption("160");
    await button(sheet,"위젯 설정 저장").click();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator('.home-tile[data-tile="habits"]')).toHaveCount(0);
    await expect(page.locator(".at-chip").filter({hasText:"습관 트래커"})).toBeVisible();
    const desktop=page.viewportSize();
    await page.setViewportSize({width:320,height:740});
    await button(page,"상단바 작업과 위젯 더보기").click();
    const compact=page.getByRole("dialog",{name:"상단바 작업과 위젯"});
    await expect(compact.locator(".at-chip").filter({hasText:"습관 트래커"})).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(compact).toHaveCount(0);
    await page.setViewportSize(desktop);
    await button(page,"캘린더").first().click();
    await expect(page.locator('.cx-rail-card[data-row="habits"]')).toBeVisible();
    const saved=(await (await page.request.get(path)).json()).tiles.find(t=>t.id==="habits");
    expect(saved).toMatchObject({height:160,rail:true,top:true,footer:true});
  });
});

test("atelier queue preview edits independently and MusicBrainz links album metadata",async({page})=>{
  const endpoint="/api/hub/wave/music-shelf";
  await withBook(page,endpoint,async read=>{
    const tracks=[{id:"ABCDEFGHIJK",title:"곡 하나",artist:"기타"},{id:"LMNOPQRSTUV",title:"곡 둘",artist:"기타"}];
    const data={...await read(),lists:[{id:"one",name:"내 곡",tracks}],sessions:[{id:"q1",name:"저장 순서",tracks}],start:"홈",discover:false};
    expect((await page.request.put(endpoint,{headers,data})).status()).toBe(200);
    await page.route("**/api/music/metadata",r=>r.fulfill({json:{tracks:[{artist:"기타",title:"곡 하나",album:"음반 하나"}]}}));
    await page.route("https://i.ytimg.com/**",r=>r.abort());
    await page.goto("/?app=music");
    await button(page,"보관함").click();
    await page.getByText(/대기열 보관함 ·/).click();
    await button(page,"미리보기·편집").click();
    const sheet=page.locator(".cp-sheet");
    await button(sheet,"곡 둘 위로").click();
    await button(sheet,"목록 저장").click();
    await expect.poll(async()=> (await read()).sessions[0].tracks[0].title).toBe("곡 둘");
    await expect(page.locator(".music[data-playing=true]")).toHaveCount(0);
    await page.getByText("보관함 관리",{exact:true}).click();
    await button(page,"MusicBrainz").click();
    await sheet.getByLabel("곡 정보 수정 대상").selectOption("ABCDEFGHIJK");
    await button(sheet,"곡 정보 검색").click();
    await button(sheet,"정보 적용").click();
    await expect.poll(async()=> (await read()).catalog[0]?.album).toBe("음반 하나");
    await page.keyboard.press("Escape");
    await button(page,"앨범·아티스트").click();
    await expect(sheet).toContainText("음반 하나");
  });
});

test("atelier click to edit an event and persist a new title",async({page})=>{
  const endpoint="/api/workspace/calendar";
  await withBook(page,endpoint,async read=>{
    const initial=await read(),day="2028-02-29";
    const event={id:"atAgenda",title:"첫 일정",day,repeat:"한 번",time:"10:00",minutes:30};
    expect((await page.request.put(endpoint,{headers,data:{revision:initial.revision,records:[event]}})).status()).toBe(200);
    const loading = Promise.withResolvers();
    await page.route("**/api/workspace/calendar", async route => {
      await loading.promise;
      await route.continue();
    }, { times: 1 });
    try {
      await page.goto("/?app=calendar&day="+day);
      await button(page,"캘린더").first().click();
      await expect(page).toHaveURL("/?app=calendar&day="+day);
    } finally {
      loading.resolve();
    }
    const agenda=page.locator(".ds-agenda").first();
    await button(agenda,"일간").click();
    await agenda.locator(".ds-event").first().click();
    const dialog=page.getByRole("dialog",{name:"일정 수정"});
    await dialog.getByLabel("일정 이름").fill("수정한 일정");
    await button(dialog,"일정 저장").click();
    await expect.poll(async()=> (await read()).records[0].title).toBe("수정한 일정");
    await button(page,"북마크").first().click();
    await expect(page).toHaveURL("/");
  });
});

test("atelier configure a service metric, inspect its inputs and revise its threshold",async({page})=>{
  const at=Math.floor(Date.now()/3600000)*3600;
  await replace(page,"hub/feed",{services:[{id:"srv",name:"시험 서버",provider:"prometheus",metrics:{cpu:25},at}]});
  await replace(page,"hub/observations",{series:{srv:[[at-3600,{cpu:12}],[at,{cpu:25}]]}});
  await withBook(page,"/api/hub/wave/work-modes",async read=>{
    await page.goto("/");
    await button(page,"보관함과 서비스 분석").click();
    const sheet=page.locator(".cp-sheet");
    await button(sheet,"위젯 관리").click();
    await button(sheet,"지표 위젯 만들기").click();
    await sheet.getByText("지표 위젯 구성 · 시험 서버").click();
    await sheet.getByRole("checkbox",{name:"cpu",exact:true}).check();
    await button(sheet,"선택한 지표 추가").click();
    await expect.poll(async()=> (await read()).formulas[0]?.first.server).toBe("srv");
    await sheet.locator(".ds-metric button[title=cpu]").click();
    await expect(sheet).toContainText("cpu · 데이터 출처");
    await sheet.getByText("계산 지표 관리 · 순서와 공유").click();
    await button(sheet,"수정").click();
    await sheet.getByPlaceholder("계산 이름").fill("서버 CPU");
    await sheet.getByPlaceholder("강조 기준").fill("20");
    await expect(sheet).toContainText("예상 경고 1회");
    await button(sheet,"계산 지표 저장").click();
    await expect.poll(async()=> (await read()).formulas[0]?.threshold).toBe(20);
    await button(sheet,"복제").click();
    await button(sheet,"계산 지표 추가").click();
    await expect.poll(async()=> (await read()).formulas.length).toBe(2);
    await button(sheet,"서버 CPU 복사 위로").click();
    await expect.poll(async()=> (await read()).formulas[0]?.name).toBe("서버 CPU 복사");
  });
});

test("atelier automatic failure mode can be renamed and changed without a new snapshot",async({page})=>{
  await replace(page,"hub/feed",{services:[{id:"db",provider:"jsonapi",name:"DB",at:100,error:true,metrics:{}}]});
  await withBook(page,"/api/hub/wave/work-modes",async read=>{
    await layout(page);
    await button(page,"보관함과 서비스 분석").click();
    const sheet=page.locator(".cp-sheet");
    await button(sheet,"작업 환경").click();
    await sheet.getByText("현재 구성으로 템플릿 만들기").click();
    await sheet.getByPlaceholder("구성 이름").fill("장애 점검");
    await sheet.getByLabel("자동 전환").selectOption("failure");
    await button(sheet,"위젯 조합 저장").click();
    await expect.poll(async()=> (await read()).modes[0]?.trigger).toBe("failure");
    await expect(button(page,"장애 점검")).toBeVisible();
    await button(sheet,"수정").click();
    await sheet.getByPlaceholder("구성 이름").fill("서버 점검");
    await button(sheet,"구성 수정 저장").click();
    await expect.poll(async()=> (await read()).modes.map(m=>m.name)).toEqual(["서버 점검"]);
    await expect(button(page,"서버 점검")).toBeVisible();
  });
});

test("atelier personal settings direct navigation focuses the setting and cancel discards drafts",async({page})=>{
  await page.goto("/admin/?section=preferences&anchor=personal-timezone");
  const target=page.locator('[data-settings-anchor="personal-timezone"] input');
  await expect(target).toBeFocused();
  const before=await target.inputValue();
  await target.fill("Pacific/Auckland");
  await button(page.locator(".personal-actions"),"취소").click();
  await expect(target).toHaveValue(before);
});

test("atelier manager and music library stay inside the dock across widths",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.route("https://i.ytimg.com/**",route=>route.abort());
  await page.goto("/?app=music");
  await button(page,"보관함").click();
  const check=async selector=>{
    const fit=await page.locator(selector).evaluateAll(nodes=>nodes.filter(node=>node.offsetWidth).map(node=>({
      x:node.getBoundingClientRect().x,width:node.getBoundingClientRect().right,
      overflow:node.scrollWidth-node.clientWidth, viewport:node.ownerDocument.defaultView.innerWidth,
    })));
    expect(fit.length).toBeGreaterThan(0);
    for(const box of fit){
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.width).toBeLessThanOrEqual(box.viewport+1);
      expect(box.overflow).toBeLessThanOrEqual(1);
    }
  };
  for(const width of [320,390,600,768,960,1024,1280,1440,1920]){
    await page.setViewportSize({width,height:840});
    if(!await button(page,"MusicBrainz").isVisible())await page.getByText("보관함 관리",{exact:true}).click();
    await expect(button(page,"MusicBrainz")).toBeVisible();
    await check(".startpage-panel,.at-catalog,.startpage-statusbar");
    await button(page,"보관함과 서비스 분석").click();
    await button(page.locator(".cp-sheet"),"위젯 관리").click();
    await expect(button(page,"지표 위젯 만들기")).toBeVisible();
    await check(".cp-sheet,.at-manage");
    await page.keyboard.press("Escape");
    await expect(page.locator(".cp-sheet")).toHaveCount(0);
  }
});

test("atelier grouped alerts, last good readings and incident replay",async({page})=>{
  const at=Math.floor(Date.now()/1000);
  const services=[{id:"srv",name:"MyServer",provider:"jsonapi",error:true,at,metrics:{}}];
  const events=[at-4,at-40].map(t=>({source:"srv",message:"MyServer 접속 지연",kind:"alarm",at:t}));
  await replace(page,"hub/feed",{services,events});
  await replace(page,"hub/observations",{series:{srv:[[at-3600,{cpu:12}],[at-55,{cpu:25}]]}});
  await withBook(page,"/api/hub/wave/work-modes",async read=>{
    await page.goto("/");
    await button(page,"보관함과 서비스 분석").click();
    const sheet=page.locator(".cp-sheet");
    await button(sheet,"새 소식").click();
    await sheet.getByText("서비스별 알림 정책").click();
    await sheet.getByLabel("묶어 보기").click();
    await expect(sheet.getByLabel("묶어 보기")).toBeChecked();
    await expect.poll(async()=> (await read()).policies[0]?.group).toBe(true);
    await button(sheet,"중요").click();
    await expect(sheet.locator(".ds-story")).toContainText("MyServer 접속 지연 · 2건");
    await button(sheet,"서비스 분석").click();
    await button(sheet,"서비스 종합").click();
    await expect(sheet.locator(".at-warning")).toContainText("마지막 정상 수집");
    await button(sheet,"원인 후보").click();
    await button(sheet,"선택 시점").click();
    await expect(sheet.getByLabel("장애 재현 시점")).toBeVisible();
    await expect(sheet).toContainText("cpu 25");
  });
});

test("atelier ListenBrainz history is fetched explicitly and matched to the account library",async({page})=>{
  const endpoint="/api/hub/wave/music-shelf";
  await withBook(page,endpoint,async read=>{
    const tracks=[{id:"ABCDEFGHIJK",title:"첫 번째",artist:"한강"},{id:"LMNOPQRSTUV",title:"다른 곡",artist:"한강"}];
    const data={...await read(),lists:[{id:"one",name:"테스트 음원",tracks}],start:"홈",discover:false};
    expect((await page.request.put(endpoint,{headers,data})).status()).toBe(200);
    const requests=[];
    await page.route("**/api/music/metadata",r=>{
      requests.push(r.request().postDataJSON());
      return r.fulfill({json:{tracks:[{artist:"한강",title:"첫 번째",album:"테스트",at:12345678}]}});
    });
    await page.route("https://i.ytimg.com/**",r=>r.abort());
    await page.goto("/?app=music");
    await button(page,"보관함").click();
    await page.getByText("보관함 관리",{exact:true}).click();
    await button(page,"ListenBrainz").click();
    const sheet=page.locator(".cp-sheet");
    await sheet.getByPlaceholder("ListenBrainz 공개 사용자 이름").fill("example");
    expect(requests).toEqual([]);
    await button(sheet,"기록 불러오기").click();
    await expect(sheet).toContainText("추천 1곡 재생 · 다른 곡");
    await expect(button(sheet,"재생")).toBeVisible();
    expect(requests).toEqual([{username:"example"}]);
  });
});

test("connections · selecting a placement does not create an unintended home slot",async({page})=>{
  await withSettings(page,async()=>{
    await layout(page);
    await button(page,"보관함과 서비스 분석").click();
    const sheet=page.locator(".cp-sheet");
    await button(sheet,"위젯 관리").click();
    await button(sheet,"미배치").click();
    await sheet.getByLabel("관리할 위젯 검색").fill("습관 트래커");
    await button(sheet,"배치").click();
    const saving=page.waitForRequest(r=>r.url().endsWith(path)&&r.method()==="PATCH");
    await button(sheet.locator(".cc-location"),"상단바").click();
    const patch=(await saving).postDataJSON();
    expect(patch.changed).toMatchObject([{id:"habits",top:true}]);
    expect(patch).not.toHaveProperty("tiles");
    await expect.poll(async()=> (await (await page.request.get(path)).json()).tiles.some(t=>t.id==="habits"&&t.top)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-tile="habits"]')).toHaveCount(0);
  });
});
test("connections · simulation previews a matching environment and releases lock",async({page})=>{
  const srv={id:"srv",name:"서버",provider:"jsonapi",error:false,metrics:{cpu:13}};
  await replace(page,"hub/feed",{services:[srv]});
  await replace(page,"hub/wave/work-modes",{modes:[{id:"mode",trigger:"failure",service:"srv",name:"장애 대응",days:[],tiles:[],layout:[],order:[]}]});
  await page.goto("/");
  await button(page,"보관함과 서비스 분석").click();
  const sheet=page.locator(".cp-sheet");
  await button(sheet,"작업 환경").click();
  await button(sheet,"현재 배치 잠금").click();
  await sheet.getByText("작업 환경 시뮬레이션",{exact:true}).click();
  await sheet.getByLabel("가정 조건").selectOption("failure");
  await sheet.getByLabel("가정 장애 서비스").selectOption("srv");
  await button(sheet,"화면에서 30초 미리보기").click();
  await button(page,"시뮬레이션 종료 · 장애 대응").click();
  await button(page,"전환 잠금 해제").click();
});
test("connections · anomaly and saved history use measured fields",async({page})=>{
  const at=Math.floor(Date.now()/3600000)*3600;
  const services=[{id:"server",name:"수집 서버",provider:"jsonapi",error:false,metrics:{cpu:79},at}];
  await replace(page,"hub/feed",{services});
  await replace(page,"hub/observations",{series:{server:[[at-1209600,{cpu:13}],[at-604800,{cpu:14}],[at-3600,{cpu:61}],[at,{cpu:79}]]}});
  await page.goto("/");
  await button(page,"보관함과 서비스 분석").click();
  const sheet=page.locator(".cp-sheet");
  await button(sheet,"서비스 분석").click();
  await button(sheet,"기록·진단").click();
  await expect(sheet.getByText(/평소 범위를 벗어난 지표 1개/)).toBeVisible();
  await button(sheet,"지금부터 녹화").click();
  await expect(sheet.locator(".cc-replay")).toContainText("cpu · 79");
  await button(sheet,"녹화 종료").click();
  await button(sheet,"기간 저장").click();
  await button(page.locator(".at-confirm"),"확인").click();
  await expect(sheet.locator(".cc-replay")).toContainText("cpu · 61");
  await button(sheet,"재현").click();
  await expect(sheet.locator(".cc-replay")).toContainText("cpu · 79");
});
test("connections · playlist edits survive outside click, merge excludes identical tracks",async({page})=>{
  const song={id:"ABCDEFGHIJK",title:"곡 하나",artist:"드럼"};
  await replace(page,"hub/wave/music-shelf",{lists:[{id:"a",name:"연습",tracks:[song]},{id:"b",name:"추가 목록",tracks:[song,{...song,id:"12345678901",title:"곡 둘"}]}]});
  await page.route("https://i.ytimg.com/**",r=>r.abort());
  await page.goto("/?app=music");
  await button(page,"보관함").click();
  await button(page,"목록 편집").click();
  const sheet=page.locator(".cp-sheet");
  await sheet.getByLabel("음악 목록 이름").fill("수정 중");
  await page.mouse.click(2,2);
  await button(page.locator(".at-confirm"),"취소").click();
  await expect(sheet.getByLabel("음악 목록 이름")).toHaveValue("수정 중");
  await sheet.getByText("다른 목록과 병합",{exact:true}).click();
  await sheet.getByRole("checkbox",{name:"추가 목록"}).check();
  await button(sheet,"편집 목록에 1곡 추가").click();
  await expect(sheet).toContainText("곡 둘");
  await page.keyboard.press("Escape");
  await button(page.locator(".at-confirm"),"확인").click();
  await expect(sheet).toHaveCount(0);
});
test("connections · query all registered music sources and restore temporary queue",async({page})=>{
  await replace(page,"hub/feed",{services:["koel","jellyfin"].map(id=>({id,provider:id,name:id,metrics:{},error:false}))});
  await replace(page,"hub/wave/music-shelf",{lists:[{id:"a",name:"음반",tracks:[{id:"ABCDEFGHIJK",title:"임시 음악",artist:"기타"}]}]});
  await page.route("https://i.ytimg.com/**",r=>r.abort());
  await page.route("https://www.youtube.com/embed/**",r=>r.fulfill({contentType:"text/html",body:"video"}));
  await page.addInitScript(()=>{
    globalThis.YT={Player:class{
      constructor(el,{events}){this.events=events;events.onReady({target:this});this.playVideo()}
      playVideo(){this.events.onStateChange({data:1})}
      pauseVideo(){this.events.onStateChange({data:2})}
      getDuration(){return 150} getCurrentTime(){return 41} destroy(){}
    }};
  });
  for(const [path,id] of [["audio/jellyfin","jf:jellyfin:123"],["koel/koel","koel:koel:123"]])
    await page.route("**/api/hub/desk/"+path,r=>r.fulfill({json:[{id,title:path,artist:"artist"}]}));
  await page.goto("/?app=music");
  const input=page.getByLabel("YouTube 음악 검색",{exact:true});
  await input.fill("music");await input.press("Enter");
  for(const name of ["audio/jellyfin","koel/koel"])await expect(page.getByRole("button",{name:"재생 · "+name})).toBeVisible();
  await button(page,"보관함").click();
  await button(page,"임시로 듣기").click();
  await button(page,"임시 재생 종료 · 기존 대기열로").click();
  await expect(page.locator(".music[data-playing=true]")).toHaveCount(0);
});

test("connections · continuous playback memory and single player",async({page})=>{
  test.skip(!process.env.DOCK_SOAK,"Set DOCK_SOAK=1 for repeated Chromium measurements");
  test.setTimeout(270000);
  await page.setViewportSize({width:1330,height:812});
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.route("https://www.youtube.com/embed/**",r=>r.fulfill({contentType:"text/html",body:"Video"}));
  await page.route("https://www.youtube.com/iframe_api",r=>r.fulfill({contentType:"application/javascript",body:`window.YT={Player:class{
    constructor(el,{events}){this.events=events;events.onReady({target:this});this.playVideo()}
    playVideo(){this.events.onStateChange({data:1})}
    pauseVideo(){this.events.onStateChange({data:2})}
    getDuration(){return 150} getCurrentTime(){return 41} destroy(){}
  }};window.onYouTubeIframeAPIReady();`}));
  await layout(page);
  await button(page,"재생").first().click();
  await page.locator("iframe").first().waitFor();
  const cd=await page.context().newCDPSession(page);
  await cd.send("Performance.enable");
  let baseline;
  for(let i=0;i<=200;i++){
    await button(page,"캘린더").first().click();
    await page.waitForTimeout(100);
    await button(page,"북마크").first().click();
    await page.waitForTimeout(160);
    if(i%40!==0)continue;
    await page.waitForTimeout(1250);
    await cd.send("Memory.prepareForLeakDetection");
    await cd.send("HeapProfiler.collectGarbage");
    const values=(await cd.send("Performance.getMetrics")).metrics;
    const metric=name=>values.find(m=>m.name===name).value;
    const metrics={heap:Math.round(metric("JSHeapUsedSize")/104857.6)/10,nodes:metric("Nodes"),listeners:metric("JSEventListeners")};
    console.log("transitions",i*2+2,metrics);
    await expect(page.locator("iframe")).toHaveCount(1);
    await expect(page.locator(".music[data-playing=true]")).toHaveCount(1);
    if(i===40)baseline=metrics;
    if(i>40){
      expect(metrics.heap).toBeLessThan(baseline.heap+12);
      expect(metrics.nodes).toBeLessThan(baseline.nodes+900);
      expect(metrics.listeners).toBeLessThan(baseline.listeners+350);
    }
  }
});

test("connections · group follows a server once and a failure swaps only the requested slot",async({page})=>{
  const widgets=["one","two","alert"].map((id,i)=>({
    id,title:"상태 "+id,widget_type:"adguard.dns",config:{metric:i===1?"blocked":"queries"},enabled:true,schema_version:1,
    integration_id:i===2?"b":"a",source_id:null,layout:{x:i%2*6,y:i===2?4:0,w:6,h:4},
  }));
  const at=Math.floor(Date.now()/1000);
  await replace(page,"hub/feed",{services:["a","b"].map(id=>({id,name:id,provider:"adguard",metrics:{queries:55},at,error:id==="b"}))});
  await replace(page,"dashboard/layout",{widgets});
  await replace(page,"dashboard/bookmarks",{tiles:[{i:"shopping",x:0,y:0,w:12,h:3},...widgets.slice(0,2).map((w,i)=>({i:"widget-"+w.id,x:6*i,y:3,w:6,h:4}))]});
  await replace(page,"hub/wave/companion",{tiles:[{id:"shopping",watch:"b",fallback:"widget-alert"},...widgets.slice(0,2).map(w=>({id:"widget-"+w.id,group:"연결"}))]});
  await page.route("**/api/dashboard/catalog",async route=>{
    const data=await (await route.fetch()).json();
    data["adguard.dns"].connections={a:"A 서버",b:"B 서버"};
    await route.fulfill({json:data});
  });
  const reads={a:0,b:0};
  await page.route("**/api/integrations/adguard/*/refresh**",route=>{
    const id=new URL(route.request().url()).pathname.split("/").at(-2);
    reads[id]++;
    return route.fulfill({json:{queries:id==="a"?55:92,blocked:id==="a"?2:11,ratio:5,latency:1,trend:[]}});
  });
  await page.goto("/");
  await expect(page.locator('.home-tile[data-tile="shopping"]')).toContainText("상태 alert");
  await expect(page.locator('.home-tile[data-tile="widget-one"]')).toContainText("55");
  await page.getByLabel("연결 연결 전환").first().selectOption("b");
  await expect(page.locator('.home-tile[data-tile="widget-one"]')).toContainText("92");
  await expect(page.locator('.home-tile[data-tile="widget-two"]')).toContainText("11건");
  expect(reads).toEqual({a:1,b:1});
});
test("connections · remember tabbed rail, hide only the selected screen",async({page})=>{
  await layout(page);
  await button(page,"캘린더").click();
  const rail=page.locator(".player-rail");
  await button(rail,"탭").click();
  await expect(rail.locator(".cx-rail-card")).toHaveCount(1);
  await button(rail,"칸반 보드").click();
  await expect(rail.locator(".cx-rail-card")).toHaveAttribute("data-row","kanban");
  await rail.getByTitle("오른쪽 위젯 편집").click();
  await button(rail,"이 화면에서 요약 숨기기").click();
  await expect(rail).toBeHidden();
  await button(page,"위젯").first().click();
  await expect(rail).toBeVisible();
  await button(page,"캘린더").first().click();
  await button(page,"오른쪽 위젯 표시").click();
  await expect(rail.locator(".cx-rail-card")).toHaveCount(1);
});

test("connections · end of temporary playlist restores the earlier song and offset",async({page})=>{
  const one={id:"ABCDEFGHIJK",title:"기본 음악",artist:"피아노"};
  const two={id:"12345678901",title:"임시 음악",artist:"기타"};
  await replace(page,"hub/wave/music-shelf",{lists:[{id:"a",name:"원래 목록",tracks:[one]},{id:"b",name:"잠시 듣기",tracks:[two]}],start:"홈",discover:false});
  await page.route("https://i.ytimg.com/**",r=>r.abort());
  await page.route("https://www.youtube.com/embed/**",r=>r.fulfill({contentType:"text/html",body:"Video"}));
  await page.addInitScript(()=>{
    globalThis.YT={Player:class{
      constructor(el,{events}){this.events=events;globalThis.currentYT=this;events.onReady({target:this});this.playVideo()}
      playVideo(){this.events.onStateChange({data:1})}
      pauseVideo(){this.events.onStateChange({data:2})}
      getDuration(){return 150} getCurrentTime(){return 41} destroy(){}
    }};
  });
  await page.goto("/?app=music");
  await page.getByRole("button",{name:"재생 · "+one.title}).first().click();
  const frame=page.locator(".yt-frame iframe");
  await expect(frame).toHaveAttribute("src",/ABCDEFGHIJK/);
  await button(page,"보관함").click();
  await page.locator(".cc-lists").getByText("잠시 듣기").click();
  await button(page,"임시로 듣기").click();
  await expect(frame).toHaveAttribute("src",/12345678901/);
  await expect(page.locator(".music[data-playing=true]")).toBeVisible();
  await page.evaluate(()=>globalThis.currentYT.events.onStateChange({data:0}));
  await expect(frame).toHaveAttribute("src",/ABCDEFGHIJK.*start=41$/);
});
test("connections · restore individual tracks while keeping later additions",async({page})=>{
  const endpoint="/api/hub/wave/music-shelf";
  await withBook(page,endpoint,async read=>{
    const a={id:"ABCDEFGHIJK",title:"이전 곡",artist:"합주"},b={id:"12345678901",title:"새 곡",artist:"독주"};
    for(const t of [a,b]){
      const data={...await read(),lists:[{id:"one",name:"공연",tracks:[t]}],selected:"",start:"홈",discover:false};
      expect((await page.request.put(endpoint,{headers,data})).status()).toBe(200);
    }
    await page.route("https://i.ytimg.com/**",r=>r.abort());
    await page.goto("/?app=music");
    await button(page,"보관함").click();
    await page.getByText("음악 목록과 설정 이전 버전",{exact:true}).click();
    await page.getByText("곡별 변경 비교",{exact:true}).first().click();
    await page.getByLabel("비교할 목록").first().selectOption("one");
    await page.getByRole("checkbox",{name:/삭제 · 이전 곡/}).check();
    await button(page,"선택 변경 복원").first().click();
    await button(page.locator(".at-confirm"),"확인").click();
    await expect.poll(async()=> (await read()).lists[0].tracks.map(t=>t.title)).toEqual(["이전 곡","새 곡"]);
  });
});

async function manager(page){
  await button(page,"보관함과 서비스 분석").click();
  const screen=page.locator(".cp-sheet");
  await button(screen,"위젯 관리").click();
  await expect(button(screen,"독 배치 편집기")).toBeVisible();
  return screen;
}

test("canvas · independent duplicate app card, drag in preview and restore one previous position",async({page})=>{
  const endpoint="/api/dashboard/layout",grid="/api/dashboard/bookmarks";
  const read=async url=>(await page.request.get(url)).json();
  const before=await read(grid);
  const name="개별 테스트 "+Date.now();
  try{
    await page.goto("/");
    const sheet=await manager(page);
    await button(sheet,"장보기 빠른 작업").click();
    await sheet.getByLabel("앱 위젯 이름").fill(name);
    await sheet.getByLabel("주요 정보").selectOption("count");
    await button(sheet,"별도 위젯 추가").click();
    await expect.poll(async()=> (await read(endpoint)).widgets.find(w=>w.title===name)?.config.display_mode).toBe("count");
    const created=(await read(endpoint)).widgets.find(w=>w.title===name);
    const id="widget-"+created.id;
    expect((await read(grid)).tiles.find(t=>t.i===id)).toMatchObject({side:false});
    await button(sheet,"독 배치 편집기").click();
    const target=button(sheet.locator(".ca-grid"),name);
    await target.scrollIntoViewIfNeeded();
    const rect=await target.boundingBox();
    await page.mouse.move(rect.x+10,rect.y+10);
    await page.mouse.down();
    await page.mouse.move(rect.x+rect.width+10,rect.y+10,{steps:10});
    await page.mouse.up();
    await button(sheet,"실행 취소").click();
    await expect(target).toHaveCSS("left","0px");
    await button(sheet,"다시 실행").click();
    await button(sheet,"편집기 닫기").click();
    await button(sheet,"독 배치 편집기").click();
    await expect(sheet.getByText(/작업하던 배치를 복구/)).toBeVisible();
    await target.press("Shift+ArrowLeft");
    await expect(target).toContainText("5 × 3");
    await target.press("Control+z");
    await expect(target).toContainText("6 × 3");
    await button(sheet,"배치 적용").click();
    await expect.poll(async()=> (await read(grid)).tiles.find(t=>t.i===id)?.x).toBe(6);
    await sheet.getByLabel("과거 배치").selectOption({index:1});
    await sheet.getByLabel(name,{exact:true}).and(sheet.locator("input")).check();
    await button(sheet,"선택 위치 복원").click();
    await button(sheet,"배치 적용").click();
    await expect.poll(async()=> (await read(grid)).tiles.find(t=>t.i===id)?.x).toBe(0);
    await page.reload();
    const fresh=await manager(page);
    await fresh.getByLabel("관리할 위젯 검색").fill(name);
    await button(fresh,"배치").click();
    await expect(button(fresh.locator(".cc-location"),"오른쪽")).toHaveAttribute("aria-pressed","false");
  }finally{
    const now=await read(grid);
    expect((await page.request.put(grid,{headers,data:{revision:now.revision,tiles:before.tiles}})).status()).toBe(200);
    const board=await read(endpoint);
    expect((await page.request.put(endpoint,{headers,data:{revision:board.revision,widgets:board.widgets.filter(w=>w.title!==name)}})).status()).toBe(200);
  }
});

test("canvas · archive comparison, connection map and timed maintenance",async({page})=>{
  const at=Math.floor(Date.now()/3600000)*3600;
  await replace(page,"hub/feed",{services:[{id:"test",provider:"jsonapi",name:"비교 서버",at,error:false,metrics:{cpu:79}}]});
  await replace(page,"hub/observations",{series:{test:[[at-3600,{cpu:13}],[at,{cpu:79}]]}});
  await withSettings(page,async()=>{
    await page.goto("/");
    const sheet=await manager(page);
    await button(sheet,"서비스 분석").click();
    await button(sheet,"서비스 종합").click();
    await sheet.getByText("연결 관계도와 변경 영향").click();
    await expect(sheet.getByPlaceholder("연결할 북마크 검색")).toBeVisible();
    await button(sheet,"점검 모드").click();
    await expect(button(sheet,"점검 종료")).toBeVisible();
    await button(sheet,"점검 종료").click();
    await expect(button(sheet,"점검 모드")).toBeVisible();
    await button(sheet,"기록·진단").click();
    await button(sheet,"기간 저장").click();
    await sheet.getByText(/녹화 보관함/).click();
    for(const title of ["기록 A","기록 B"]){
      await sheet.getByPlaceholder("녹화 이름").fill(title);
      await button(sheet,"현재 기록 보관").click();
    }
    await sheet.getByLabel("비교 녹화 1").selectOption({label:"기록 A"});
    await sheet.getByLabel("비교 녹화 2").selectOption({label:"기록 B"});
    await expect(sheet.locator(".ca-log")).toHaveCount(2);
    await sheet.getByLabel("비교 진행률").fill("100");
    await expect(sheet.locator(".ca-log").first()).toContainText("79");
    await expect(sheet.locator(".ca-deltas")).toContainText("달라진 지표가 없습니다");
    await sheet.getByLabel("비교 방식").selectOption("time");
    await sheet.getByLabel("비교 진행률").fill("1800");
    await expect(sheet.locator(".ca-log").first()).toContainText("13");
    await sheet.getByLabel(/변경만/).uncheck();
    await expect(sheet.locator(".ca-deltas")).toContainText("13 → 13");
    await button(sheet,"보기").first().click();
    await expect(button(sheet,"기록 삭제")).toHaveCount(0);
    await button(sheet,"현재 기록으로 돌아가기").click();
    await expect(button(sheet,"기록 삭제")).toBeVisible();
  });
});

test("canvas · 1500 bookmarks and 400 library widgets keep management virtualized",async({page})=>{
  await page.route("**/api/portal",async route=>{
    const data=await (await route.fetch()).json(),first=data.tabs[0].categories[0];
    data.tabs[0].categories=Array.from({length:15},(_,i)=>({...first,id:"g-"+i,name:"분류 "+i,
      links:Array.from({length:100},(_,j)=>({...first.links[0],id:"b-"+i+"-"+j,name:"링크 "+i+"-"+j}))}));
    await route.fulfill({json:data});
  });
  const widgets=Array.from({length:400},(_,i)=>({id:"n-"+i,title:"벤치 "+i,widget_type:"personal.note",
    config:{text:"중요",color:"mauve"},enabled:true,schema_version:1,integration_id:null,source_id:null,layout:{x:0,y:i*3,w:6,h:3}}));
  await replace(page,"dashboard/layout",{widgets});
  await page.goto("/");
  const start=Date.now();
  const sheet=await manager(page);
  await expect(sheet.locator(".cx-manager[data-windowed=true]")).toBeVisible();
  expect(await sheet.locator(".cx-manager .cp-row").count()).toBeLessThanOrEqual(18);
  await button(sheet,"배치됨").click();
  const at=Date.now();
  await sheet.getByLabel("관리할 위젯 검색").fill("벤치 399");
  await expect(button(sheet,"벤치 399 표시 설정")).toBeVisible();
  console.log("large fixture ms · open",at-start,"filter",Date.now()-at);
  await button(sheet,"미배치").click();
  await expect(sheet.locator(".cx-manager .cp-row")).toHaveCount(0);
});


test("canvas · paused song stays paused after temporary playback and recovers the original queue on reload",async({page})=>{
  const first={id:"ABCDEFGHIJK",title:"첫 곡",artist:"피아노"};
  const second={id:"12345678901",title:"임시 곡",artist:"기타"};
  await replace(page,"hub/wave/music-shelf",{lists:[{id:"a",name:"원래 목록",tracks:[first]},{id:"b",name:"잠시 듣기",tracks:[second]}],start:"홈",discover:false});
  await page.route("https://i.ytimg.com/**",r=>r.abort());
  await page.route("https://www.youtube.com/embed/**",r=>r.fulfill({contentType:"text/html",body:"Video"}));
  await page.addInitScript(()=>{
    globalThis.YT={Player:class{
      constructor(el,{events}){this.events=events;globalThis.currentYT=this;events.onReady({target:this});if(el.src.includes("autoplay=1"))this.playVideo()}
      playVideo(){this.events.onStateChange({data:1})}
      pauseVideo(){this.events.onStateChange({data:2})}
      getDuration(){return 150} getCurrentTime(){return 41} destroy(){}
    }};
  });
  await page.goto("/?app=music");
  await page.getByRole("button",{name:"재생 · "+first.title}).first().click();
  const frame=page.locator(".yt-frame iframe");
  await expect(page.locator(".music[data-playing=true]")).toBeVisible();
  await page.evaluate(()=>globalThis.currentYT.pauseVideo());
  await expect(page.locator(".music[data-playing=false]")).toBeVisible();
  await button(page,"보관함").click();
  await page.locator(".cc-lists").getByText("잠시 듣기").click();
  await button(page,"임시로 듣기").click();
  await expect(frame).toHaveAttribute("src",/12345678901/);
  await button(page,"임시 재생 종료 · 기존 대기열로").click();
  await expect(frame).toHaveAttribute("src",/ABCDEFGHIJK.*autoplay=0.*start=41$/);
  await expect(page.locator(".music[data-playing=false]")).toBeVisible();
  await button(page,"임시로 듣기").click();
  await expect(frame).toHaveAttribute("src",/12345678901/);
  await page.reload();
  await expect(page.getByText("임시 재생 전 대기열을 복원했습니다.")).toBeVisible();
  await expect(frame).toHaveCount(0);
  await page.getByRole("navigation",{name:"내 음악"}).getByRole("button",{name:/^대기열/}).click();
  await expect(page.getByRole("button",{name:"재생 · "+first.title}).first()).toBeVisible();
});
test("canvas · retry intermittent settings writes and recover a failed draft",async({page})=>{
  await withSettings(page,async()=>{
    let count=0;
    await page.route("**"+path,async route=>{
      if(route.request().method()==="PATCH"&&++count<4)return route.fulfill({status:503,json:{detail:"점검 중"}});
      await route.continue();
    });
    await page.goto("/");
    const sheet=await manager(page);
    await button(sheet,"습관 트래커 빠른 작업").click();
    await button(sheet,"즐겨찾기 추가").click();
    await expect.poll(()=>count).toBe(3);
    await button(sheet,"변경 이력").click();
    await button(sheet,"저장 재시도").click();
    await expect.poll(async()=> (await (await page.request.get(path)).json()).tiles.some(t=>t.id==="habits"&&t.favorite)).toBe(true);
    await expect(button(sheet,"저장 재시도")).toHaveCount(0);
    expect(count).toBe(4);
  });
});


test("canvas · mixed storage units and a persistent formula",async({page})=>{
  const at=Math.floor(Date.now()/3600000)*3600;
  await replace(page,"hub/feed",{services:[{id:"app",name:"스토리지",provider:"prometheus",metrics:{used:500,total:2},at}]});
  await replace(page,"hub/observations",{series:{app:[[at,{used:500,total:2}]]}});
  await withBook(page,"/api/hub/wave/work-modes",async read=>{
    await page.goto("/");
    const sheet=await manager(page);
    await button(sheet,"서비스 분석").click();
    await button(sheet,"지표 탐색").click();
    await sheet.getByText("직접 계산식 만들기").click();
    await sheet.getByPlaceholder("계산 이름").fill("디스크 점유율");
    await sheet.getByLabel("첫 번째 지표").selectOption("used");
    await sheet.getByLabel("첫 번째 입력 단위").selectOption("MB");
    await sheet.getByLabel("첫 번째 변환 단위").selectOption("GB");
    await sheet.getByLabel("연산 방식").selectOption("%");
    await sheet.getByLabel("두 번째 지표").selectOption("total");
    await sheet.getByLabel("두 번째 입력 단위").selectOption("GB");
    await button(sheet,"계산 지표 추가").click();
    await expect.poll(async()=> (await read()).formulas[0]?.first.convert).toBe("GB");
    await page.keyboard.press("Escape");
    await expect(page.locator(".ds-linked:visible").first().locator("b")).toHaveText("25%");
  });
});

test("canvas · sync new songs without deleting previous tracks",async({page})=>{
  const url="/api/hub/wave/music-shelf";
  await withBook(page,url,async read=>{
    const prev={id:"abcdefghijk",title:"기존 곡",artist:"하늘"},added={id:"ABCDEFGHIJK",title:"신곡",artist:"해"};
    const data={...await read(),lists:[{id:"sync",name:"동기화",watch:true,youtube_list:"PLabcdefghij",tracks:[prev],imported:[prev.id]}]};
    expect((await page.request.put(url,{headers,data})).status()).toBe(200);
    await replace(page,"music/youtube",{connected:true});
    await page.route("**/api/music/playlist",r=>r.fulfill({json:{tracks:[added],more:false}}));
    await page.route("https://i.ytimg.com/**",r=>r.abort());
    await page.goto("/?app=music");
    await expect.poll(async()=> (await read()).lists[0].tracks.map(t=>t.id),{timeout:8000}).toEqual([prev.id,added.id]);
    await button(page,"보관함").click();
    await page.getByText("음원 우선순위와 추천 취향",{exact:true}).click();
    await button(page,"Koel").click();
    await expect.poll(async()=> (await read()).sources[0]).toBe("koel");
  });
});


test("canvas · dock center follows the visible bar without opening on screen-edge hover",async({page})=>{
  await page.goto("/");
  const bar=page.locator(".dock-topbar"),footer=page.locator(".startpage-statusbar");
  await expect(button(bar,"독 센터")).toBeVisible();
  await expect(page.locator(".hub-edge")).toHaveCount(0);
  await button(page,"화면 순서 편집").click();
  await button(page,"상단 메뉴 숨기기").click();
  await button(page,"화면 편집 완료").click();
  await expect(button(footer,"독 센터")).toBeVisible();
  await button(footer,"독 센터").click();
  const center=page.locator(".hub-center");
  await expect(center).toBeVisible();
  const rect=await center.boundingBox();
  expect(Math.abs(rect.x+rect.width/2-page.viewportSize().width/2)).toBeLessThan(2);
  const nav=center.locator(".hc-menu");
  const items=nav.getByRole("button");
  await items.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(items.last()).toBeFocused();
  await button(center,"독 센터 메뉴 접기").click();
  await expect(nav).toBeHidden();
  await button(center,"독 센터 메뉴 펼치기").click();
  await expect(nav).toBeVisible();
  const heading=center.getByRole("heading",{name:"독 센터",exact:true});
  const pos=await heading.boundingBox();
  await page.mouse.move(pos.x+5,pos.y+8);
  await page.mouse.down();
  await page.mouse.move(pos.x+125,pos.y+8,{steps:8});
  await page.mouse.up();
  expect((await center.boundingBox()).x).toBeGreaterThan(rect.x+100);
  await heading.dblclick();
  await expect.poll(async()=>Math.abs((await center.boundingBox()).x-rect.x)).toBeLessThan(2);
  await page.setViewportSize({width:820,height:435});
  expect((await center.locator("fieldset.hc-content").boundingBox()).height).toBeGreaterThan(220);
  await page.mouse.click(4,4);
  await expect(center).toHaveCount(0);
});

test("canvas · filtered music queue selection preserves now playing and undo across temporary playback",async({page})=>{
  const tracks=["ABCDEFGHIJK","12345678901","ABCDEFGHIJ2","ABCDEFGHIJ3"].map((id,i)=>({id,title:"테스트 "+(i+1),artist:i%2?"피아노":"기타"}));
  await replace(page,"hub/wave/music-shelf",{lists:[{id:"a",name:"배치 편집",tracks}],start:"홈",discover:false});
  await page.route("https://i.ytimg.com/**",r=>r.abort());
  await page.route("https://www.youtube.com/embed/**",r=>r.fulfill({contentType:"text/html",body:"Video"}));
  await page.addInitScript(()=>{
    globalThis.YT={Player:class{
      constructor(el,{events}){events.onReady({target:this});events.onStateChange({data:1})}
      getDuration(){return 150} getCurrentTime(){return 12} destroy(){}
    }};
  });
  const queue=page.getByRole("navigation",{name:"내 음악"}).getByRole("button",{name:/^대기열/});
  await page.goto("/?app=music");
  await button(page,"보관함").click();
  await button(page,"목록 재생").click();
  await queue.click();
  await button(page,"여러 곡 선택").click();
  const picker=page.getByRole("dialog",{name:"대기열 일괄 편집"});
  await expect(picker.getByText("현재 곡",{exact:true})).toBeVisible();
  await page.setViewportSize({width:360,height:740});
  await picker.getByLabel("선택할 곡 검색").fill("피아노");
  await button(picker,"검색 결과 선택").click();
  await expect(picker.getByRole("status")).toHaveText("2곡 선택");
  expect(await picker.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await button(picker,"선택 제거").click();
  await page.setViewportSize({width:1300,height:850});
  const songs=page.locator(".music-list .track-copy strong");
  await expect(songs).toHaveText(["테스트 1","테스트 3"]);
  await button(page,"보관함").click();
  await button(page,"임시로 듣기").click();
  await button(page,"임시 재생 종료 · 기존 대기열로").click();
  await queue.click();
  await button(page,"되돌리기").click();
  await expect(songs).toHaveText(tracks.map(t=>t.title));
  await button(page,"다시 실행").click();
  await expect(songs).toHaveText(["테스트 1","테스트 3"]);
  await expect(page.locator(".yt-frame iframe")).toHaveAttribute("src",/ABCDEFGHIJK/);
});

test("canvas · reload a draft and repair only overlapping cards before applying",async({page})=>{
  const tiles=[{i:"shopping",x:0,y:0,w:6,h:3},{i:"kanban",x:6,y:0,w:6,h:3,locked:true}];
  await replace(page,"dashboard/bookmarks",{tiles});
  await page.goto("/");
  const sheet=await manager(page);
  await button(sheet,"독 배치 편집기").click();
  const move=button(sheet.locator(".ca-grid"),"장보기");
  await move.press("ArrowRight");
  await expect(sheet.locator(".ca-grid [data-conflict=true]")).toHaveCount(2);
  await expect(button(sheet,"배치 적용")).toBeDisabled();
  await page.reload();
  await manager(page);
  await button(sheet,"독 배치 편집기").click();
  await expect(sheet.getByText(/작업하던 배치를 복구/)).toBeVisible();
  await button(sheet,"겹침 풀기").click();
  await expect(sheet.locator(".ca-grid [data-conflict=true]")).toHaveCount(0);
  await expect(move).toHaveCSS("left","0px");
  await expect(sheet.locator(".ca-grid [data-fixed=true]")).toHaveCSS("top","0px");
  await button(sheet,"실행 취소").click();
  await expect(sheet.locator(".ca-grid [data-conflict=true]")).toHaveCount(2);
  await button(sheet,"변경 취소").click();
  await expect(button(sheet,"배치 적용")).toBeDisabled();
  await button(sheet,"편집기 닫기").click();
  await button(sheet,"독 배치 편집기").click();
  await expect(sheet.getByText(/작업하던 배치를 복구/)).toHaveCount(0);
});

async function jump(page,label){
  await button(page,"독 센터").click();
  const center=page.locator(".hub-center");
  await button(center.locator(".hc-menu"),"배치").click();
  await button(center.locator(".fc-jumps"),label).click();
  await expect(center).toBeHidden();
  return page.locator(".cp-sheet");
}
test("flow · center reaches editor, weekly activity and per-screen previews",async({page})=>{
  await layout(page);
  const sheet=await jump(page,"독 배치 편집기");
  await expect(sheet.locator(".ca-grid")).toBeVisible();
  await page.keyboard.press("Escape");
  await jump(page,"작업 초안");
  await button(sheet,"주간 활동").click();
  await expect(sheet.getByText("북마크 열기")).toBeVisible();
  await button(sheet,"이전 7일").click();
  await expect(button(sheet,"다음 7일")).toBeEnabled();
  await button(sheet,"상황별 구성").click();
  await sheet.getByText("작업 환경 시뮬레이션",{exact:true}).click();
  await sheet.getByLabel("미리 볼 기기").selectOption("mobile");
  await sheet.getByLabel("미리 볼 위치").selectOption("tools");
  await expect(sheet.getByText("불러오는 중…")).toHaveCount(0);
  await expect(sheet.locator(".fc-record").last()).toBeVisible();
});

test("flow · quick placement updates the selected widget without reopening the editor",async({page})=>{
  await withSettings(page,async()=>{
    await layout(page);
    await button(page,"화면 순서 편집").click();
    await button(page,"장보기 표시 위치").click();
    const option=button(page.locator(".fc-inline:popover-open"),"하단바");
    await expect(option).toBeVisible();
    const next=(await option.getAttribute("aria-pressed"))!=="true";
    await option.click();
    await expect.poll(async()=> (await (await page.request.get(path)).json()).tiles.find(t=>t.id==="shopping")?.footer).toBe(next);
    await expect(option).toHaveAttribute("aria-pressed",String(next));
    await page.keyboard.press("Escape");
    await expect(option).toBeHidden();
  });
});

test("flow · unsaved settings survive reload and can be applied once",async({page})=>{
  await withSettings(page,async()=>{
    let count=0;
    await page.route("**"+path,route=>route.request().method()==="PATCH"&&++count<4
      ?route.fulfill({status:503,json:{detail:"점검 중"}}):route.continue());
    await page.goto("/");
    const sheet=await manager(page);
    await button(sheet,"습관 트래커 빠른 작업").click();
    await button(sheet,"즐겨찾기 추가").click();
    await expect(button(sheet,"저장하지 못한 위젯 설정 확인")).toBeVisible();
    expect(count).toBe(3);
    await page.reload();
    await jump(page,"작업 초안");
    await button(sheet,"저장 다시 시도").click();
    await expect.poll(async()=> (await (await page.request.get(path)).json()).tiles.some(t=>t.id==="habits"&&t.favorite)).toBe(true);
    await expect(button(sheet,"저장 다시 시도")).toHaveCount(0);
    expect(count).toBe(4);
  });
});

test("flow · maintain equipment, find upcoming checks and test capacity on mobile",async({page})=>{
  await withBook(page,"/api/hub/wave/fleet",async read=>{
    await page.goto("/");
    const sheet=await jump(page,"서비스 분석");
    await button(sheet,"장비·용량").click();
    await button(sheet,"장비 등록").click();
    await sheet.getByLabel("장비 이름").fill("Storage 42");
    await button(sheet,"정비 이력 추가").click();
    await sheet.getByLabel("정비 내용").fill("팬 교체");
    await sheet.getByLabel("다음 점검").fill(await sheet.getByLabel("정비 날짜").inputValue());
    await button(sheet,"장비 저장").click();
    await expect.poll(async()=>(await read()).equipment[0]?.visits[0]?.note).toBe("팬 교체");
    await page.reload();
    await jump(page,"작업 초안");
    await button(sheet,"주간 활동").click();
    await expect(sheet.getByText("Storage 42 · 점검",{exact:false})).toBeVisible();
    await page.setViewportSize({width:360,height:740});
    await button(sheet,"장비 이력 보기").click();
    await expect(sheet.getByText("팬 교체",{exact:false})).toBeVisible();
    await expect(button(sheet,"장비·용량")).toBeInViewport({ratio:.9});
    await button(sheet,"용량 계획").click();
    await sheet.getByLabel("개수",{exact:true}).fill("10");
    await expect(sheet.getByText("13.2 부족")).toBeVisible();
    await expect(sheet.getByRole("meter",{name:"CPU 코어 예상 할당량"})).toHaveAttribute("aria-valuetext","20 할당 · 13.2 부족");
    expect(await sheet.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  });
});

test("flow · saved metric types notify on drift and releases compare completed hours",async({page})=>{
  const at=(Math.floor(Date.now()/3600000)-5)*3600;
  const server={id:"prom",name:"CPU",provider:"prometheus",metrics:{cpu:42},at,error:false};
  const feed={services:[server,{id:"argo",provider:"argocd",name:"GitOps",metrics:{ready:1},at,error:false}]};
  await replace(page,"hub/feed",feed);
  await replace(page,"hub/observations",{series:{prom:[[at-3600,{cpu:2}],[at+3600,{cpu:5}]]}});
  await page.route("**/api/hub/remote/argo",route=>route.fulfill({json:{deployments:[{app:"stage",at:new Date(at*1000).toISOString(),revision:"123"}]}}));
  await page.goto("/");
  const sheet=await jump(page,"서비스 분석");
  await button(sheet,"값의 출처").click();
  await sheet.getByLabel("분석 서비스").selectOption("prom");
  await sheet.getByText(/지표 변경 감시 ·/).click();
  await button(sheet,"현재 지표를 기준으로 저장").click();
  await expect(button(sheet,"감시 해제")).toBeVisible();
  server.metrics={cores:4};
  await page.reload();
  await button(page,"지표 변경 1").click();
  await expect(sheet.getByText("cpu · number → 누락")).toBeVisible();
  await button(sheet,"감시 해제").click();
  await expect(button(page,"지표 변경 1")).toHaveCount(0);
  await button(sheet,"배포 영향").click();
  await sheet.getByLabel("배포 기준").selectOption("argo");
  await expect(sheet.getByText("2 → 5")).toBeVisible();
  await expect(sheet.getByText("+3 (150%)")).toBeVisible();
});

test("flow · time fit excludes unknown lengths and assembles complete tracks",async({page})=>{
  const tracks=["AAAAAAAAAAA","BBBBBBBBBBB","CCCCCCCCCCC"].map((id,i)=>({id,title:"연주 "+i,artist:"연주자",duration:[180,170,0][i]}));
  await replace(page,"hub/wave/music-shelf",{lists:[{id:"a",name:"산책",tracks}],start:"홈",discover:false});
  await page.route("https://i.ytimg.com/**",r=>r.abort());
  await page.goto("/?app=music");
  await button(page,"보관함").click();
  await button(page,"시간 맞춤 재생").click();
  const dialog=page.getByRole("dialog",{name:"시간 맞춤 재생"});
  await dialog.getByLabel("선곡 범위").selectOption("list/a");
  await dialog.getByLabel("재생 시간(분)").fill("6");
  await expect(dialog.getByText("6분 중 5분 50초 · 2곡")).toBeVisible();
  await expect(dialog.getByText(/길이 미확인 1곡 제외/)).toBeVisible();
  await dialog.getByLabel("재생 시간(분)").fill("2");
  await expect(button(dialog,"이 구성으로 임시 재생")).toBeDisabled();
});
test("flow · syncing playlists adds only selected tracks in both directions",async({page})=>{
  const endpoint="/api/hub/wave/music-shelf";
  await withBook(page,endpoint,async read=>{
    const [a,b,c]=["AAAAAAAAAAA","BBBBBBBBBBB","CCCCCCCCCCC"].map((id,i)=>({id,title:"연주 "+i,artist:"연주자"}));
    const lists=[{id:"a",name:"집중",tracks:[a,c]},{id:"b",name:"산책",tracks:[b]}];
    expect((await page.request.put(endpoint,{headers,data:{...await read(),lists,selected:"a",start:"홈",discover:false}})).status()).toBe(200);
    await page.route("https://i.ytimg.com/**",r=>r.abort());
    await page.goto("/?app=music");
    await button(page,"보관함").click();
    await button(page,"목록 간 동기화").click();
    const dialog=page.getByRole("dialog",{name:"목록 간 동기화"});
    await dialog.getByLabel(/연주 0/).check();
    await dialog.getByLabel(/연주 1/).check();
    await button(dialog,"선택한 2곡 반영").click();
    await expect(dialog).toBeHidden();
    expect((await read()).lists.map(l=>l.tracks.map(t=>t.id))).toEqual([[a.id,c.id,b.id],[b.id,a.id]]);
  });
});

test("flow · time-limited playback looks up lengths on demand and stops after the last song",async({page})=>{
  const first={id:"ABCDEFGHIJK",title:"이어 듣기",artist:"피아노"};
  const second={id:"12345678901",title:"짧은 곡",artist:"기타"};
  await replace(page,"hub/wave/music-shelf",{lists:[{id:"a",name:"기존",tracks:[first]},{id:"b",name:"휴식",tracks:[second]}],start:"홈",discover:false});
  await replace(page,"music/youtube",{connected:true});
  const requests=[];
  await page.route("**/api/music/durations",route=>{
    requests.push(route.request().postDataJSON().ids);
    return route.fulfill({json:{[second.id]:90}});
  });
  await page.route("https://i.ytimg.com/**",r=>r.abort());
  await page.route("https://www.youtube.com/embed/**",r=>r.fulfill({contentType:"text/html",body:"Video"}));
  await page.addInitScript(()=>{
    globalThis.YT={Player:class{
      constructor(el,{events}){this.events=events;globalThis.currentYT=this;events.onReady({target:this});if(el.src.includes("autoplay=1"))this.playVideo()}
      playVideo(){this.events.onStateChange({data:1})}
      pauseVideo(){this.events.onStateChange({data:2})}
      getDuration(){return 150} getCurrentTime(){return 41} destroy(){}
    }};
  });
  await page.goto("/?app=music");
  await page.getByRole("button",{name:"재생 · "+first.title}).first().click();
  const frame=page.locator(".yt-frame iframe");
  await expect(page.locator(".music[data-playing=true]")).toBeVisible();
  await button(page,"보관함").click();
  await button(page,"시간 맞춤 재생").click();
  const dialog=page.getByRole("dialog",{name:"시간 맞춤 재생"});
  await dialog.getByLabel("선곡 범위").selectOption("list/b");
  expect(requests).toEqual([]);
  await button(dialog,"YouTube에서 1곡 길이 확인").click();
  await expect(dialog.getByText(/1분 30초 · 1곡/)).toBeVisible();
  expect(requests).toEqual([[second.id]]);
  await button(dialog,"이 구성으로 임시 재생").click();
  await expect(frame).toHaveAttribute("src",/12345678901/);
  await expect(page.locator(".music[data-playing=true]")).toBeVisible();
  await page.evaluate(()=>globalThis.currentYT.events.onStateChange({data:0}));
  await expect(frame).toHaveAttribute("src",/ABCDEFGHIJK.*autoplay=0.*start=41$/);
  await expect(page.locator(".music[data-playing=false]")).toBeVisible();
});

test("flow · center search opens linked lifecycle settings in both directions",async({page})=>{
  await page.goto("/");
  await button(page,"독 센터").click();
  const center=page.locator(".hub-center");
  await button(center,"독 센터 기능 검색").click();
  const search=center.getByLabel("독 센터 기능 찾기");
  await search.fill("장비 이력과 용량 계획");
  await search.press("Enter");
  const sheet=page.locator(".cp-sheet");
  await sheet.getByText(/기존 만료·교체 일정/).click();
  await button(sheet,"장비 수명과 인증 만료 관리").click();
  await button(center,"정비 이력과 용량 계획 열기").click();
  await expect(button(sheet,"장비 등록")).toBeVisible();
});

test("flow · approving an automation requires reviewing every possible effect",async({page})=>{
  const request={owner:1,name:"owner",title:"테스트 자동화",run:"r",steps:["if","task","alert"],
    at:Math.floor(Date.now()/1000),effects:[{kind:"task",id:"task1"},{kind:"alert",id:"alert1"}]};
  const decisions=[];
  await page.route("**/api/hub/plus/reviews",route=>{
    if(route.request().method()==="POST"){
      decisions.push(route.request().postDataJSON());
      return route.fulfill({json:{ok:true}});
    }
    return route.fulfill({json:decisions.length?[]:[request]});
  });
  await page.goto("/");
  await button(page,"독 센터").click();
  const center=page.locator(".hub-center");
  await button(center.locator(".hc-menu"),"자동화").click();
  await center.locator("summary").filter({hasText:"관리자 승인 대기함"}).click();
  const approve=button(center,"승인 후 실행");
  await expect(approve).toBeDisabled();
  await center.getByLabel(/할 일 추가 · task1/).check();
  await expect(approve).toBeDisabled();
  await center.getByLabel(/독 알림 · alert1/).check();
  await approve.click();
  await expect.poll(()=>decisions).toEqual([{owner:1,run:"r",approve:true,reviewed:["task1","alert1"]}]);
});

test("paths · filter widgets by location, return to the match and restore focus",async({page})=>{
  await withSettings(page,async()=>{
    await layout(page);
    const sheet=await manager(page);
    const input=sheet.getByLabel("관리할 위젯 검색");
    const scope=sheet.getByLabel("위젯 배치 위치");
    await scope.selectOption("home");
    await expect(sheet.locator(".cx-manager .cp-row")).toHaveCount(3);
    await input.fill("ㅈㅂㄱ");
    await expect(sheet.locator(".cx-manager .cp-row")).toHaveCount(1);
    await button(sheet,"장보기 표시 설정").click();
    await button(sheet,"위젯 목록으로").click();
    await expect(input).toHaveValue("ㅈㅂㄱ");
    await expect(scope).toHaveValue("home");
    await expect(button(sheet,"장보기 표시 설정")).toBeFocused();
    await button(sheet,"장보기 빠른 작업").click();
    await button(sheet,"표시 설정").click();
    await sheet.getByLabel("상단바",{exact:true}).check();
    await button(sheet,"저장 후 목록으로").click();
    await expect(input).toHaveValue("ㅈㅂㄱ");
    await expect(sheet.locator(".cx-title")).toContainText("상단바");
    await input.fill("등록하지않은위젯");
    await button(sheet,"필터 초기화").click();
    await expect(input).toHaveValue("");
    await expect(scope).toHaveValue("");
    await page.setViewportSize({width:360,height:740});
    await scope.selectOption("top");
    await expect(button(sheet,"장보기 표시 설정")).toBeInViewport();
    expect((await button(sheet,"장보기 표시 설정").boundingBox()).y).toBeLessThan((await button(sheet,"독 배치 편집기").boundingBox()).y);
    expect(await sheet.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
  });
});

test("paths · compare the same release on reload and stop if it is missing",async({page})=>{
  const at=(Math.floor(Date.now()/3600000)-8)*3600;
  const release={app:"portal",at:new Date(at*1000).toISOString(),revision:"stable"};
  const newer={app:"new",at:new Date((at+7200)*1000).toISOString(),revision:"latest"};
  let deployments=[release];
  await replace(page,"hub/feed",{services:[{id:"prom",name:"Backend",provider:"prometheus",metrics:{cpu:3},at},
    {id:"argo",provider:"argocd",name:"Deploy",at,metrics:{up:1}}]});
  await replace(page,"hub/observations",{series:{prom:[[at-3600,{cpu:2,ram:4}],[at+3600,{cpu:5,ram:1}]]}});
  await page.route("**/api/hub/remote/argo",route=>route.fulfill({json:{deployments}}));
  await page.goto("/");
  const sheet=await jump(page,"서비스 분석");
  await button(sheet,"배포 영향").click();
  await sheet.getByLabel("분석 서비스").selectOption("prom");
  await sheet.getByLabel("배포 기준").selectOption("argo");
  const selected=sheet.getByLabel("배포 선택");
  await expect(sheet.getByText("2 → 5")).toBeVisible();
  const original=await selected.inputValue();
  await sheet.getByLabel("배포 지표 분류").selectOption("down");
  await expect(sheet.getByText("2 → 5")).toHaveCount(0);
  await expect(sheet.getByText("4 → 1")).toBeVisible();
  await sheet.getByLabel("배포 지표 검색").fill("cpu");
  await expect(sheet.getByText("4 → 1")).toHaveCount(0);
  await button(sheet,"필터 초기화").click();
  deployments=[newer,release];
  await button(sheet,"이력 갱신").click();
  await expect(selected.locator("option")).toHaveCount(2);
  await expect(selected).toHaveValue(original);
  await expect(sheet.getByText("2 → 5")).toBeVisible();
  deployments=[newer];
  await button(sheet,"이력 갱신").click();
  await expect(sheet.getByRole("alert").filter({hasText:"이번 이력에 없습니다"})).toBeVisible();
  await expect(sheet.getByText("2 → 5")).toHaveCount(0);
  await selected.selectOption({index:1});
  await expect(sheet.getByText(/이번 이력에 없습니다/)).toHaveCount(0);
});

test("paths · only filtered playlist tracks move in each direction and temporary exclusions can be reversed",async({page})=>{
  const tracks=["AAAAAAAAAAA","BBBBBBBBBBB","CCCCCCCCCCC","DDDDDDDDDDD","EEEEEEEEEEE"].map((id,i)=>({
    id,title:["소나기","새벽","산책","바다","별빛"][i],artist:i<2?"피아노":"기타",duration:[180,175,160,140,130][i],
  }));
  const lists=[{id:"a",name:"출근",tracks:tracks.slice(0,3)},{id:"b",name:"퇴근",tracks:tracks.slice(3)}];
  await replace(page,"hub/wave/music-shelf",{lists,start:"홈",discover:false});
  await page.route("https://i.ytimg.com/**",r=>r.abort());
  await page.setViewportSize({width:390,height:800});
  await page.goto("/?app=music");
  await button(page,"보관함").click();
  await button(page,"목록 간 동기화").click();
  const dialog=page.getByRole("dialog",{name:"목록 간 동기화"});
  const input=dialog.getByLabel("비교할 곡 검색");
  await input.fill("ㅍㅇㄴ");
  await button(dialog,"퇴근에 추가할 검색 결과 선택").click();
  await expect(button(dialog,"선택한 2곡 반영")).toBeEnabled();
  await input.fill("바다");
  await button(dialog,"출근에 추가할 검색 결과 선택").click();
  await expect(button(dialog,"선택한 3곡 반영")).toBeEnabled();
  await button(dialog,"출근에 추가할 검색 결과 해제").click();
  await input.clear();
  await expect(dialog.getByLabel("소나기 · 피아노")).toBeChecked();
  await expect(dialog.getByLabel("산책 · 기타")).not.toBeChecked();
  await button(dialog,"모두 해제").click();
  await expect(button(dialog,"선택한 0곡 반영")).toBeDisabled();
  expect(await dialog.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
  await page.keyboard.press("Escape");
  await button(page,"시간 맞춤 재생").click();
  const timed=page.getByRole("dialog",{name:"시간 맞춤 재생"});
  await timed.getByLabel("선곡 범위").selectOption("list/a");
  await timed.getByLabel("재생 시간(분)").fill("6");
  await expect(timed.getByText(/5분 55초 · 2곡/)).toBeVisible();
  await button(timed,"소나기 이번 선곡에서 제외").click();
  await expect(timed.getByText(/5분 35초 · 2곡/)).toBeVisible();
  await button(timed,"소나기 선곡에 다시 포함").click();
  await expect(timed.getByText(/5분 55초 · 2곡/)).toBeVisible();
});

test("iteration · launch a changed recurring event by initials and place",async({page})=>{
  await replace(page,"workspace/calendar",{records:[{id:"recurring",title:"정산",day:"2098-03-01",time:"10:00",minutes:60,
    repeat:"매주",place:"회의실",exceptions:{"2098-03-08":{title:"특별 회의",place:"강당",time:"11:30",minutes:30}}}]});
  await page.goto("/");
  await expect(page.locator(".startpage-panel")).toBeVisible();
  await page.keyboard.press("Control+k");
  const dialog=page.getByRole("dialog",{name:"빠른 실행"});
  await button(dialog,"일정").click();
  const search=dialog.getByRole("combobox");
  await search.fill("ㅌㅂ 강당");
  await expect(dialog.getByRole("option")).toContainText("2098-03-08");
  await search.press("Enter");
  await expect(page).toHaveURL(/app=calendar.*day=2098-03-08.*record=recurring/);
  const current=page.locator('.day-event[data-selected="true"]');
  await expect(current).toContainText("특별 회의");
  await expect(current).toBeInViewport();
});
test("iteration · launcher keyboard navigation crosses a page and wraps without opening a link",async({page})=>{
  await page.route("**/api/portal",async route=>{
    const data=await (await route.fetch()).json(),first=data.tabs[0].categories[0];
    first.links=Array.from({length:45},(_,i)=>({...first.links[0],id:"bulk-"+i,name:"작업대 URL "+i}));
    await route.fulfill({json:data});
  });
  await page.setViewportSize({width:680,height:320});
  await page.goto("/");
  await expect(page.locator(".startpage-panel")).toBeVisible();
  await page.keyboard.press("Control+k");
  const dialog=page.getByRole("dialog",{name:"빠른 실행"});
  await button(dialog,"북마크").click();
  const search=dialog.getByRole("combobox");
  await search.fill("작업대");
  for(let i=0;i<4;i++)await search.press("PageDown");
  await expect(search).toHaveAttribute("aria-activedescendant","launch-32");
  await expect(dialog.locator("#launch-32")).toBeInViewport();
  await expect(dialog.getByRole("option")).toHaveCount(13);
  await button(dialog,"이전 결과").click();
  await expect(dialog.getByRole("option")).toHaveCount(32);
  await button(dialog,"다음 결과").click();
  await expect(dialog.locator("#launch-32")).toHaveAttribute("aria-posinset","33");
  await search.fill("작업대 URL");
  await search.press("ArrowUp");
  await expect(search).toHaveAttribute("aria-activedescendant","launch-44");
  await expect(dialog.locator("#launch-44")).toBeInViewport();
  await search.press("ArrowDown");
  await expect(dialog.locator("#launch-0")).toBeInViewport();
  await dialog.getByRole("button",{name:/^검색 결과 페이지 선택 · /}).click();
  const picker=dialog.locator(".page-menu");
  await expect(picker).toBeInViewport({ratio:1});
  await button(picker,"2").click();
  await expect(search).toBeFocused();
  await expect(search).toHaveAttribute("aria-activedescendant","launch-32");
  await button(dialog,"검색어 지우기").click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(button(dialog,"북마크")).toHaveAttribute("aria-pressed","true");
  await expect(search).toHaveAttribute("aria-activedescendant","launch-0");
  await search.press("Escape");
  await expect(dialog).toHaveCount(0);
});
test("iteration · mobile settings reveals active section and keyboard search restores focus",async({page})=>{
  await page.setViewportSize({width:360,height:740});
  await page.goto("/admin/?section=bookmarks");
  const menu=page.locator("#settings-menu");
  await expect(menu).toBeVisible();
  expect((await page.locator("#settings-heading").boundingBox()).y).toBeLessThan(320);
  await button(page,"전체 메뉴").click();
  await menu.locator(".nav-item").last().click();
  await expect(button(page,"전체 메뉴")).toHaveAttribute("aria-expanded","false");
  await expect(menu.locator(".active")).toBeInViewport({ratio:0.9});
  await page.keyboard.press("Control+k");
  const search=page.getByRole("searchbox",{name:"설정 기능 검색"});
  await expect(search).toBeFocused();
  await search.fill("북마크");
  await search.press("ArrowDown");
  await expect(page.locator(".settings-search-result").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".settings-search-result").nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await search.fill("크롬 앱 설치");
  await search.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-settings-anchor="install"]')).toBeVisible();
});

test("iteration · app import previews, reconciles concurrent saves and permits undo",async({page})=>{
  const endpoint="/api/workspace/shopping";
  await withBook(page,endpoint,async read=>{
    const item=(id,title)=>({id,title,shop:"시장",quantity:"1",done:false});
    const save=async records=>{
      const {revision}=await read();
      expect((await page.request.put(endpoint,{headers,data:{revision,records}})).status()).toBe(200);
    };
    const a=item("a","사과"),b=item("b","오이"),c=item("c","당근"),change={...a,quantity:"2"};
    await save([a,b]);
    await page.setViewportSize({width:360,height:740});
    await page.goto("/?app=shopping");
    await expect(page.locator(".ws-main")).toBeVisible();
    await button(page,"화면 순서 편집").click();
    async function upload(records){
      const chooser=page.waitForEvent("filechooser");
      await button(page,"데이터 가져오기").click();
      await (await chooser).setFiles({name:"import.json",mimeType:"application/json",
        buffer:Buffer.from(JSON.stringify({format:"CatppuccinDock.app/1",app:"shopping",records}))});
    }
    await upload([a,a]);
    await expect(page.locator(".ws-notice")).toContainText("중복");
    await upload([c,change]);
    const dialog=page.getByRole("dialog",{name:"가져오기 검토"});
    await expect(dialog.getByRole("checkbox",{name:"당근"})).toBeChecked();
    await button(dialog,"변경 1").click();
    await expect(dialog.getByRole("checkbox",{name:"사과"})).not.toBeChecked();
    await dialog.locator("summary").click();
    await expect(dialog.locator(".import-value code")).toHaveText(["1","2"]);
    await dialog.getByRole("checkbox",{name:"사과"}).check();
    await dialog.getByText("파일로 전체 교체").click();
    await expect(button(dialog,"전체 교체")).toBeDisabled();
    await dialog.getByText("파일로 전체 교체").click();
    expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    const recent={...a,quantity:"3"};
    await save([recent,b]);
    await button(dialog,"선택 반영").click();
    await expect(dialog.getByRole("alert")).toContainText("최신 기록");
    await expect(button(dialog,"선택 반영")).toBeDisabled();
    await dialog.getByRole("checkbox",{name:"당근"}).check();
    await button(dialog,"선택 반영").click();
    await expect(dialog).toHaveCount(0);
    expect((await read()).records).toEqual([c,recent,b]);
    await button(page.locator(".ws-meta"),"실행 취소").click();
    await expect.poll(async()=>(await read()).records).toEqual([recent,b]);
  });
});

test("iteration · trash retries offline reads and restores parents first, leaving failed rows selected",async({page})=>{
  const items=["bookmark","order","category","tab"].map((kind,i)=>({
    id:"test-"+kind,kind,label:["도서관","순서","도시","도구"][i],created_at:Date.now()/1000,expires_at:Date.now()/1000+86400,
  }));
  let attempts=0, conflicts=1;
  const calls=[];
  await page.route("**/api/trash",route=>++attempts===1?route.abort():route.fulfill({json:items}));
  await page.route("**/api/trash/*/restore",async route=>{
    const id=route.request().url().split("/").at(-2);
    calls.push(id);
    if(id==="test-bookmark" && conflicts-->0)return route.fulfill({status:409,json:{detail:"다른 화면에서 변경한 항목입니다."}});
    items.splice(items.findIndex(x=>x.id===id),1);
    await route.fulfill({json:{ok:true}});
  });
  await page.setViewportSize({width:360,height:740});
  await page.goto("/admin/?section=trash");
  await expect(page.getByRole("alert")).toContainText("목록을 갱신");
  await expect(page.getByText("휴지통이 비어 있습니다.")).toHaveCount(0);
  await button(page,"다시 시도").click();
  await page.getByLabel("휴지통 검색").fill("ㄷㅅㄱ");
  await expect(page.locator(".trash-list article")).toHaveCount(1);
  await button(page,"필터 초기화").click();
  await button(page,"복원 가능 항목 선택").click();
  await button(page,"선택 복원 · 3").click();
  await button(page.getByRole("dialog"),"확인").click();
  await expect(page.getByRole("alert")).toContainText("도서관");
  await expect(page.getByRole("checkbox",{name:"도서관 복원 선택"})).toBeChecked();
  await button(page,"선택 복원 · 1").click();
  await button(page.getByRole("dialog"),"확인").click();
  await expect(page.locator(".trash-list article")).toHaveCount(1);
  await expect(page.locator(".trash-list article")).toContainText("순서");
  expect(calls).toEqual(["test-tab","test-category","test-bookmark","test-bookmark"]);
  expect(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("iteration · small home keeps the default footer on screen even with failed weather",async({page})=>{
  await replace(page,"dashboard/bookmarks",{tiles:[]});
  await page.route("**/api/weather**",route=>route.fulfill({json:{available:false}}));
  await page.setViewportSize({width:360,height:740});
  await page.goto("/");
  const footer=page.locator(".startpage-statusbar");
  await expect(footer.locator(".weather-widget")).toBeVisible();
  await expect(footer).toBeInViewport({ratio:0.99});
  await page.setViewportSize({width:320,height:640});
  await expect(footer).toBeInViewport({ratio:0.99});
  await footer.locator(".weather-widget").click();
  const weather=page.getByRole("dialog",{name:"날씨 정보"});
  await expect(weather).toContainText("지금은 날씨 정보를 받을 수 없습니다.");
  await page.keyboard.press("Escape");
  await expect(weather).not.toBeVisible();
  await expect(footer.locator(".weather-widget")).toBeFocused();
});

test("iteration · scheduled item lookup recovers from a failed request without losing the search",async({page})=>{
  let available=false;
  await page.route("**/api/workspace/calendar",route=>available?route.fulfill({json:{revision:"",records:[
    {id:"fresh",title:"외부 방문",day:"2098-04-01",repeat:"한 번",time:"09:30",minutes:60}
  ]}}):route.fulfill({status:502,json:{detail:"잠시 후 다시 시도하세요."}}));
  await page.goto("/");
  await expect(page.locator(".startpage-panel")).toBeVisible();
  await page.keyboard.press("Control+k");
  const dialog=page.getByRole("dialog",{name:"빠른 실행"});
  await button(dialog,"일정").click();
  await dialog.getByRole("combobox").fill("외부");
  await expect(dialog.getByRole("alert")).toBeVisible();
  available=true;
  await button(dialog,"일정 다시 조회").click();
  await expect(dialog.getByRole("option")).toContainText("외부 방문");
  await expect(dialog.getByRole("combobox")).toHaveValue("외부");
});

test("iteration · favorites filter retains search and rolls back an unsuccessful change",async({page})=>{
  const writes=[];
  await page.route("**/api/portal",async route=>{
    const data=await (await route.fetch()).json(),first=data.tabs[0].categories[0];
    for(const tab of data.tabs)for(const cat of tab.categories)for(const link of cat.links)link.favorite=false;
    first.links=Array.from({length:3},(_,i)=>({...first.links[0],id:"pick-"+i,name:"자료실 "+i}));
    await route.fulfill({json:data});
  });
  await page.route("**/api/bookmark-tools/*/favorite",route=>{
    writes.push(route.request().postDataJSON());
    return writes.length===1?route.fulfill({status:409,json:{detail:"다시 확인하세요."}}):route.fulfill({json:{ok:true}});
  });
  await page.goto("/");
  await button(page,"즐겨찾기 고르기").click();
  const dialog=page.getByRole("dialog",{name:"즐겨찾기 관리"});
  const search=dialog.getByRole("searchbox");
  await search.fill("ㅈㄹㅅ");
  await dialog.getByRole("button",{name:/미저장/}).click();
  await expect(dialog.locator(".shelf-candidate")).toHaveCount(3);
  await search.press("ArrowDown");
  await expect(dialog.locator(".shelf-candidate").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.locator(".shelf-candidate")).toHaveCount(3);
  await button(dialog,"자료실 1 즐겨찾기 추가").click();
  await expect(dialog.locator(".shelf-candidate")).toHaveCount(2);
  await dialog.getByRole("button",{name:/저장됨/}).click();
  await expect(dialog.locator(".shelf-candidate")).toHaveCount(1);
  await expect(button(dialog,"자료실 1 즐겨찾기 해제")).toBeVisible();
  await expect(search).toHaveValue("ㅈㄹㅅ");
  await button(dialog,"즐겨찾기 관리 닫기").click();
  await expect(page.locator(".shelf-links")).toContainText("자료실 1");
  expect(writes).toEqual([{favorite:true},{favorite:true}]);
});

test("iteration · crowded dock lets mobile users reach the footer and fold the widgets",async({page})=>{
  await page.setViewportSize({width:360,height:740});
  await layout(page);
  const footer=page.locator(".startpage-statusbar");
  await footer.scrollIntoViewIfNeeded();
  await expect(footer).toBeInViewport({ratio:0.98});
  await button(page,"북마크 위젯 접기").click();
  await expect(button(page,"북마크 위젯 펼치기")).toBeVisible();
  await expect(footer).toBeInViewport({ratio:0.98});
  await button(page,"북마크 위젯 펼치기").click();
  await expect(button(page,"북마크 위젯 접기")).toBeVisible();
});

test("iteration · large launcher keeps a bounded result list on the last page",async({page})=>{
  await page.route("**/api/portal",async route=>{
    const data=await (await route.fetch()).json(),first=data.tabs[0].categories[0];
    data.tabs[0].categories=Array.from({length:15},(_,i)=>({...first,id:"launch-"+i,name:"분류 "+i,
      links:Array.from({length:100},(_,j)=>({...first.links[0],id:"b-"+i+"-"+j,name:"대량검증 "+i+"-"+j}))}));
    await route.fulfill({json:data});
  });
  await page.goto("/");
  await expect(page.locator(".startpage-panel")).toBeVisible();
  await page.keyboard.press("Control+k");
  const dialog=page.getByRole("dialog",{name:"빠른 실행"});
  await button(dialog,"북마크").click();
  const search=dialog.getByRole("combobox");
  await search.fill("대량검증");
  await search.press("ArrowUp");
  await expect(dialog.getByRole("option",{selected:true})).toHaveAttribute("aria-posinset","1500");
  await expect(dialog.getByRole("option",{selected:true})).toBeInViewport();
  expect(await dialog.getByRole("option").count()).toBeLessThanOrEqual(32);
  await search.press("ArrowDown");
  await expect(dialog.getByRole("option",{selected:true})).toHaveAttribute("aria-posinset","1");
});

test("iteration · long mobile tab labels stay on one row and the active tab scrolls into view",async({page})=>{
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({reducedMotion:"reduce"});
  await replace(page,"dashboard/bookmarks",{tiles:[]});
  await page.route("**/api/portal",async route=>{
    const data=await (await route.fetch()).json();
    data.tabs=[data.tabs[0],...Array.from({length:8},(_,index)=>({...data.tabs[0],id:"extra-"+index,
      name:"아주 긴 이름을 가진 작업 탭 "+(index+2),categories:[]}))];
    await route.fulfill({json:data});
  });
  await page.goto("/");
  const tabs=page.getByRole("group",{name:"탭 선택"});
  await expect(tabs.getByRole("button")).toHaveCount(9);
  for(const index of [9,4,1]){
    await page.keyboard.press(String(index));
    const selected=tabs.getByRole("button").nth(index-1);
    await expect(selected).toHaveAttribute("aria-current","page");
    await expect(selected).toBeInViewport({ratio:0.98});
    expect(await tabs.evaluate(el=>el.clientHeight)).toBeLessThan(48);
    expect(await page.locator(".startpage-statusbar").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test("resume · drafts travel through the app directory, support undo and only pinned drafts survive reload", async ({page}, info) => {
  await page.goto("/?app=wiki");
  const form = page.getByRole("dialog", {name:"문서 추가"});
  const bar = page.getByRole("group", {name:"닫은 편집창"});
  for (const title of ["보관할 초안", "잠시 쓴 문서"]) {
    await button(page,"문서 추가").click();
    await form.getByLabel("문서 이름").fill(title);
    await form.getByLabel("본문").fill("다음 줄\n미완성");
    await page.keyboard.press("Escape");
    await expect(bar).toContainText(title);
    if (title === "보관할 초안") await button(bar,"새로고침 후에도 유지").click();
  }
  await page.getByRole("navigation",{name:"앱 탐색"}).getByRole("link",{name:"하루 일기"}).click();
  await expect(bar).toHaveCount(0);
  await button(page,"전체 앱으로 돌아가기").click();
  const directory = page.getByRole("navigation",{name:"초안이 있는 앱"});
  await expect(directory).toContainText("개인 위키 2");
  await expect(directory).not.toContainText("미완성");
  await directory.getByRole("link").click();
  await page.setViewportSize({width:360,height:740});
  await expect(bar).toBeVisible();
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button(bar,"초안 목록").click();
  const list = page.getByRole("dialog",{name:"초안 목록"});
  await expect(list).toBeVisible();
  await page.screenshot({path:info.outputPath("draft-list.png")});
  await list.getByRole("button",{name:/보관할 초안/}).click();
  await expect(form.getByLabel("본문")).toHaveValue("다음 줄\n미완성");
  await page.keyboard.press("Escape");
  await button(bar,"초안 지우기").click();
  await button(page,"삭제 취소").click();
  await expect(button(bar,"새로고침 후에도 유지")).toHaveAttribute("aria-pressed","true");
  await page.reload();
  await expect(bar).toContainText("보관할 초안");
  await expect(button(bar,"다음 초안")).toHaveCount(0);
  await button(bar,"초안 지우기").click();
  await page.reload();
  await expect(button(page,"문서 추가")).toBeVisible();
  await expect(bar).toHaveCount(0);
});

test("resume · wiki rename choice and remote history survive pinned conflict review",async({page})=>{
  const endpoint="/api/workspace/wiki";
  await withBook(page,endpoint,async read=>{
    const row={id:"primary",title:"원래 제목",body:"초기 자료",section:"일반",versions:[]};
    const save=async item=>{
      const {revision}=await read();
      expect((await page.request.put(endpoint,{headers,data:{revision,records:[item]}})).status()).toBe(200);
    };
    await save(row);
    await page.goto("/?app=wiki");
    await button(page,"원래 제목 수정").click();
    const form=page.getByRole("dialog",{name:"항목 수정"});
    await form.getByLabel("문서 이름").fill("새 제목");
    await form.getByLabel("본문").fill("내 수정");
    await form.getByLabel("옛 이름 처리").selectOption("alias");
    await page.keyboard.press("Escape");
    await button(page,"새로고침 후에도 유지").click();
    await save({...row,body:"다른 기기",section:"변경",versions:["초기 자료"]});
    await page.reload();
    await button(page,"작성 이어가기").click();
    await button(form,"본문 내 입력 선택").click();
    await page.keyboard.press("Escape");
    await page.reload();
    await button(page,"작성 이어가기").click();
    await expect(button(form,"본문 내 입력 선택")).toHaveAttribute("aria-pressed","true");
    await button(form,"편집창에 반영").click();
    await expect(form.getByLabel("옛 이름 처리")).toHaveValue("alias");
    await expect(form.getByLabel("분류")).toHaveValue("변경");
    await button(form,"저장").click();
    await expect(form).toHaveCount(0);
    expect((await read()).records[0]).toMatchObject({title:"새 제목",aliases:["원래 제목"],body:"내 수정",versions:["다른 기기","초기 자료"]});
    await page.reload();
    await expect(button(page,"새 제목 수정")).toBeVisible();
    await expect(button(page,"작성 이어가기")).toHaveCount(0);
  });
});

test("resume · create a missing wiki link and find a page by alias through a cleared filter", async ({page})=>{
  const endpoint="/api/workspace/wiki";
  await withBook(page,endpoint,async read=>{
    const source={id:"source",title:"시작",body:"여기 [[  새 자료  ]]와 [[옛 제목]]",section:"자료실",versions:[]};
    const target={...source,id:"target",title:"참고",section:"참조",aliases:["옛 제목"],body:"찾는 글"};
    const {revision}=await read();
    expect((await page.request.put(endpoint,{headers,data:{revision,records:[source,target]}})).status()).toBe(200);
    await page.setViewportSize({width:360,height:760});
    await page.goto("/?app=wiki");
    const find=page.getByLabel("항목 검색");
    await find.fill("없을문자열");
    await expect(page.locator(".ws-reset-filter")).toHaveText("검색 결과 없음");
    await button(page,"검색 및 분류 초기화").click();
    await expect(find).toBeFocused();
    await page.locator(".ws-bar select").selectOption("자료실");
    await button(page,"새 자료 문서 만들기").click();
    const form=page.getByRole("dialog",{name:"문서 추가"});
    await expect(form.getByLabel("문서 이름")).toHaveValue("새 자료");
    await expect(form.getByLabel("분류")).toHaveValue("자료실");
    await form.getByLabel("본문").fill("다음 단계");
    await button(form,"저장").click();
    await expect(form).toHaveCount(0);
    await expect(page.locator(".ws-doc")).toHaveText("다음 단계");
    await expect(page.locator(".ws-card")).toContainText("이 문서를 참조하는 문서 · 1");
    await find.fill("옛 제목");
    await expect(page.locator(".ws-menu")).toContainText("참고");
    await button(page.locator(".ws-menu"),"시작").click();
    await button(page.locator(".ws-doc"),"새 자료").click();
    await expect(find).toHaveValue("");
    await expect(page.locator(".ws-doc")).toHaveText("다음 단계");
  });
});

test("resume · keyboard reveals offscreen app and music filters, phone panel keeps focus",async({page},info)=>{
  await page.setViewportSize({width:360,height:740});
  await page.goto("/?app=all");
  const apps=page.getByRole("group",{name:"앱 분류"});
  const end=apps.getByRole("button").last();
  await button(apps,"전체").press("End");
  await expect(end).toBeFocused();
  await expect(end).toBeInViewport({ratio:0.98});
  await end.press("Enter");
  await button(page,"왼쪽 패널 펼치기").click();
  const panel=page.getByRole("navigation",{name:"앱 탐색"});
  const first=button(panel,"왼쪽 패널 접기");
  await expect(first).toBeFocused();
  await first.press("Shift+Tab");
  expect(await panel.evaluate(n=>n.contains(n.ownerDocument.activeElement))).toBe(true);
  await page.keyboard.press("Tab");
  await expect(first).toBeFocused();
  await page.keyboard.press("Escape");
  await page.goto("/?app=music");
  const genres=page.getByRole("group",{name:"음악 분류"});
  await expect(genres).toBeVisible();
  await page.screenshot({path:info.outputPath("featured.png")});
  await button(genres,"전체").press("End");
  await expect(genres.getByRole("button").last()).toBeInViewport({ratio:0.98});
  await page.keyboard.press("Home");
  await expect(genres.getByRole("button").first()).toBeFocused();
});

test("resume · explicit tab storage respects the limit, failed writes and sign out",async({page})=>{
  const endpoint="/api/workspace/wiki";
  const before=await (await page.request.get(endpoint)).json();
  await page.goto("/?app=wiki");
  const dialog=page.getByRole("dialog",{name:"문서 추가"});
  for (let n=1; n<=4; n++) {
    await button(page,"문서 추가").click();
    await dialog.getByLabel("문서 이름").fill("임시 자료 "+n);
    await button(dialog,"탭에 보관").click();
    if (n<4) await expect(dialog).toHaveCount(0);
  }
  await expect(dialog.getByRole("alert")).toContainText("3개");
  await expect(dialog.getByLabel("문서 이름")).toHaveValue("임시 자료 4");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(button(page,"다음 초안")).toContainText("3개");
  await button(page,"작성 이어가기").click();
  await dialog.getByLabel("본문").fill("용량이 부족해도 유지");
  await page.evaluate(()=>{
    const storage=globalThis.Storage.prototype;
    const save=storage.setItem;
    storage.setItem=function(k,v){
      if(k.startsWith("dock:app-drafts:")) throw new Error("quota");
      return save.call(this,k,v);
    };
  });
  await button(dialog,"탭에 보관").click();
  await expect(dialog.getByRole("alert")).toContainText("저장 공간");
  await expect(dialog.getByLabel("본문")).toHaveValue("용량이 부족해도 유지");
  await page.keyboard.press("Escape");
  await button(page,"작성 이어가기").click();
  await expect(dialog.getByLabel("본문")).toHaveValue("용량이 부족해도 유지");
  await page.keyboard.press("Escape");
  expect((await (await page.request.get(endpoint)).json()).revision).toEqual(before.revision);
  // Simulate expiry without revoking the shared test session.
  await page.route("**/api/auth/status", async route=>{
    const current=await (await route.fetch()).json();
    await route.fulfill({json:{...current,authenticated:false,username:null,role:null}});
  });
  await page.reload();
  await expect(page.locator(".login-page")).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>Object.keys(globalThis.sessionStorage).filter(k=>k.startsWith("dock:app-drafts:")).length)).toBe(0);
});

test("resume · wide music recommendation starts from the chosen song and keeps the following song",async({page})=>{
  await replace(page,"dashboard/bookmarks",{tiles:[]});
  await page.route("https://i.ytimg.com/**",r=>r.abort());
  await page.route("https://www.youtube.com/embed/**",r=>r.fulfill({contentType:"text/html",body:"Video"}));
  await page.route("https://www.youtube.com/iframe_api",r=>r.fulfill({contentType:"application/javascript",body:`window.YT={Player:class{
    constructor(el,{events}){this.events=events;events.onReady({target:this});this.playVideo()}
    playVideo(){this.events.onStateChange({data:1})}
    pauseVideo(){this.events.onStateChange({data:2})}
    getDuration(){return 160} getCurrentTime(){return 10} destroy(){}
  }};window.onYouTubeIframeAPIReady();`}));
  await page.goto("/?app=music");
  const picks=page.locator(".dx-featured-next button");
  await expect(picks).toHaveCount(2);
  const titles=picks.locator("span:not(.control-name)");
  await expect(titles).toHaveCount(2);
  const [second, third]=await titles.allTextContents();
  await expect(picks.first()).toHaveAccessibleName("02 "+second+" 여기부터 모음 재생");
  await expect(picks.last()).toHaveAccessibleName("03 "+third+" 여기부터 모음 재생");
  await picks.first().click();
  const playing=page.locator(".music[data-playing=true] .track-title");
  await expect(playing).toContainText(second);
  await button(page,"다음 곡").first().click();
  await expect(playing).toContainText(third);
  await expect(page.locator("iframe")).toHaveCount(1);
});

test("widget guide · mobile find, preview, cancel, apply and undo with identical bookmark pins", async ({page}, info) => {
  const endpoint = "/api/dashboard/layout";
  const read = async () => (await page.request.get(endpoint)).json();
  const original = await read();
  const names = ["서울 일정","도서관","장보기","지출 내역","독서 기록","연락처","회의록","여행 계획"];
  const bottom = Math.max(0, ...original.widgets.map(w => w.layout.y + w.layout.h));
  const widgets = names.map((title,i) => ({
    title, widget_type:"personal.note", config:{text:"비공개 기록 " + i},
    layout:{x:(i%2)*6,y:bottom+Math.floor(i/2)*4,w:6,h:4},
  }));
  const bookmark = async () => (await page.request.get("/api/dashboard/bookmarks")).json();
  const before = await bookmark();
  const put = await page.request.put(endpoint,{headers,data:{revision:original.revision,widgets:[...original.widgets,...widgets]}});
  expect(put.status(),await put.text()).toBe(200);
  try {
    const seeded = await put.json();
    await page.setViewportSize({width:390,height:844});
    await page.goto("/");
    await button(page,"위젯").click();
    await button(page,"위젯 목록").click();
    const dialog = page.locator(".widget-guide");
    const input = dialog.getByRole("searchbox");
    await expect(dialog).not.toContainText("비공개 기록");
    await input.fill("ㅇㅎㄱㅎ");
    await expect(button(dialog,"여행 계획 위치 보기")).toBeVisible();
    await input.press("Enter");
    const card = page.locator(".dashboard-widget").filter({hasText:"여행 계획"});
    await expect(card).toBeFocused();
    await expect(card).toBeInViewport({ratio:0.9});
    await button(page,"화면 순서 편집").click();
    await button(page,"여행 계획 순서와 크기").click();
    await button(dialog,"맨 앞으로").click();
    await dialog.getByLabel("위젯 너비",{exact:true}).selectOption("8");
    await dialog.getByLabel("위젯 높이").selectOption("5");
    await expect(dialog.locator(".guide-map [data-active=true]")).toHaveText("1");
    await expect(dialog).toBeInViewport({ratio:0.99});
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await page.screenshot({path:info.outputPath("guide-mobile.png")});
    await button(dialog,"원래대로").click();
    await expect(button(dialog,"배치 적용")).toBeDisabled();
    await button(dialog,"한 칸 앞으로").click();
    await page.mouse.click(4,4);
    await expect(dialog).toHaveCount(0);
    expect((await read()).revision).toBe(seeded.revision);
    await button(page,"위젯 배치 정리").click();
    await input.fill("여행");
    await button(dialog,"맨 앞으로").click();
    await dialog.getByLabel("위젯 너비",{exact:true}).selectOption("8");
    await dialog.getByLabel("위젯 높이").selectOption("5");
    await button(dialog,"배치 적용").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".dashboard-widget").first()).toContainText("여행 계획");
    const saved = (await read()).widgets.find(w=>w.title==="여행 계획");
    expect(saved.layout).toEqual({x:0,y:0,w:8,h:5});
    expect(saved.config.text).toBe("비공개 기록 7");
    expect(await bookmark()).toEqual(before);
    await page.setViewportSize({width:1440,height:900});
    await button(page,"위젯 배치 정리").click();
    await expect(dialog.getByLabel("위젯 너비",{exact:true})).toHaveValue("8");
    await page.screenshot({path: info.outputPath("guide-desktop.png")});
    await page.keyboard.press("Escape");
    await button(page,"위젯 변경 취소").click();
    await expect.poll(async () => (await read()).widgets).toEqual(seeded.widgets);
  } finally {
    const current = await read();
    const restored = await page.request.put(endpoint,{headers,data:{revision:current.revision,widgets:original.widgets}});
    expect(restored.status()).toBe(200);
  }
});

test("widget guide · concurrent edits keep remote content and animated moves reveal the destination", async ({page}, info) => {
  await page.emulateMedia({reducedMotion:"no-preference",colorScheme:"dark"});
  const cards = Array.from({length:27}, (_, i) => ({
    id:"mock-"+i, widget_type:"personal.note", title:"프로젝트 기록 "+(i+1),
    layout:{x:(i%3)*4,y:Math.floor(i/3)*4,w:4,h:4}, enabled:true,
    schema_version:1, source_id:null, integration_id:null, config:{text:"내용 "+i},
  }));
  let writes = 0;
  let state = { revision:"original", widgets:cards };
  await page.route("**/api/dashboard/layout", async route => {
    if (route.request().method() === "PUT") {
      const data = route.request().postDataJSON();
      writes++;
      if (writes === 1) {
        state = { revision:"other", widgets:cards.map((w,i)=> i ? w : {...w,title:"다른 창",config:{text:"수정된 내용"}}) };
        return route.fulfill({status:409,json:{detail:"저장 충돌"}});
      }
      expect(data.revision).toBe("other");
      state = {...data,revision:"saved"};
    }
    await route.fulfill({json:state});
  });
  await page.goto("/");
  await button(page,"위젯").click();
  await button(page,"위젯 목록").click();
  const dialog=page.locator(".widget-guide");
  await expect(dialog.getByRole("searchbox")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(dialog.locator(".guide-list [data-active=true]")).toContainText("기록 27");
  await page.keyboard.press("Escape");
  await button(page,"화면 순서 편집").click();
  await button(page,"위젯 배치 정리").click();
  await button(dialog,"한 칸 뒤로").click();
  await button(dialog,"배치 적용").click();
  await expect(button(dialog,"최신 배치 불러오기")).toBeEnabled();
  await expect(button(dialog,"배치 적용")).toBeDisabled();
  await button(dialog,"최신 배치 불러오기").click();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(dialog.locator(".guide-selected")).toContainText("다른 창");
  await dialog.getByLabel("전체 위젯 너비 맞추기").selectOption("2");
  await button(dialog,"맨 뒤로").click();
  await expect(dialog.locator(".guide-map [data-active=true]")).toBeInViewport();
  await page.screenshot({path:info.outputPath("guide-conflict.png")});
  await button(dialog,"배치 적용").click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toBe(2);
  expect(state.widgets.every(w=>w.layout.w===6 && w.layout.h===4)).toBe(true);
  expect(state.widgets[0].config.text).toBe("수정된 내용");
  const card=page.locator("#widget-mock-0");
  await expect(card).toBeFocused();
  await card.evaluate(async el => {
    const {requestAnimationFrame, CSSTransition} = el.ownerDocument.defaultView;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.allSettled(el.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
  });
  await expect(card).toBeInViewport({ratio:0.9});
  await page.screenshot({path:info.outputPath("guide-destination.png")});
});

test("widget guide · small phone, long names, English controls and stable search", async ({page}, info) => {
  await page.setViewportSize({width:320,height:568});
  await page.route("**/api/account/preferences", async route => {
    const original = await (await route.fetch()).json();
    await route.fulfill({json:{...original,effective:{...original.effective,language:"en"}}});
  });
  await replace(page,"dashboard/layout",{widgets:Array.from({length:9},(_,i)=>({
    id:"measure-"+i,title:"여행 ".repeat(24)+i,widget_type:"personal.note",enabled:true,schema_version:1,
    config:{text:"note"},integration_id:null,source_id:null,layout:{x:0,y:i*3,w:12,h:3}
  }))});
  await page.goto("/");
  await button(page,"Widgets").click();
  await button(page,"Widget list").click();
  const dialog=page.locator(".widget-guide");
  const input=dialog.getByRole("searchbox");
  const y=(await input.boundingBox()).y;
  await input.fill("absent");
  await expect(dialog.getByText("No matching widgets.")).toBeVisible();
  expect(Math.abs((await input.boundingBox()).y-y)).toBeLessThan(2);
  await input.fill("여행 3");
  await expect(dialog.locator(".guide-list button")).toHaveCount(1);
  await input.press("Enter");
  await expect(page.locator("#widget-measure-3")).toBeFocused();
  await button(page,"Edit layout").click();
  await button(page,"Arrange widgets").click();
  await dialog.getByLabel("Set widths for all widgets").selectOption("3");
  await expect(dialog.getByLabel("Widget width")).toHaveValue("4");
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy();
  await button(dialog,"Apply layout").scrollIntoViewIfNeeded();
  await expect(button(dialog,"Apply layout")).toBeInViewport();
  await page.screenshot({path:info.outputPath("guide-tiny.png")});
});

test("widget guide · empty app shrinks while a note mentioning missing data keeps its size", async ({page}, info) => {
  const widgets = [
    {id:"note",title:"서버 메모", widget_type:"personal.note",config:{text:"데이터 없음 표시 기준을 확인하세요.",color:"mauve"}},
    {id:"app",title:"습관 현황", widget_type:"personal.app",config:{target_app:"habits",summary_fields:["status"]}},
  ].map((w,i)=>({...w,enabled:true,schema_version:1,source_id:null,integration_id:null,layout:{x:i*6,y:0,w:6,h:4}}));
  await replace(page,"dashboard/layout",{widgets});
  await replace(page,"dashboard/bookmarks",{tiles:widgets.map(w=>({i:"widget-"+w.id,...w.layout}))});
  await replace(page,"workspace/habits",{records:[]});
  await page.setViewportSize({width:360,height:800});
  await page.goto("/");
  const note=page.locator('.home-tile[data-tile="widget-note"]');
  const app=page.locator('.home-tile[data-tile="widget-app"]');
  await expect(note).toContainText("데이터 없음");
  await expect(button(app,"습관 현황 요약 내용 추가")).toBeVisible();
  await expect(button(note,"서버 메모 내용 추가")).toHaveCount(0);
  await expect.poll(async()=> (await note.boundingBox()).height - (await app.boundingBox()).height).toBeGreaterThan(45);
  await page.screenshot({path:info.outputPath("guide-empty.png")});
  const first=await note.boundingBox(), second=await app.boundingBox();
  expect(second.y-first.y-first.height).toBeLessThanOrEqual(10);
  await expect(app).toBeInViewport();
  await expect(app.getByRole("link",{name:"습관 트래커 열기"})).toBeInViewport();
  expect(await app.locator(".tile-content").evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
  for(const tile of [note,app]){
    expect(await tile.locator("header").first().evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

async function withRepeatedLinks(page, run) {
  const portal = async () => (await page.request.get("/api/portal")).json();
  const categories = (await portal()).tabs.flatMap(tab=>tab.categories);
  const items = [];
  const add = async (name, category, url, note) => {
    const res = await page.request.post("/api/bookmarks",{headers,data:{
      name, category_id:categories[category].id, url,
      ...(note && {annotation:{before:{tags:[],note:""},after:{tags:["기획"],note}}}),
    }});
    expect(res.status(),await res.text()).toBe(200);
    items.push(await res.json());
  };
  const visit = i => page.request.post("/api/bookmark-tools/"+items[i].id+"/visit",{headers});
  try {
    const base = "https://desk.example.test";
    await add("문서 보관소",0,base+"/docs");
    await add("기술 문서",1,base+"/docs");
    await add("공용 일정",0,base+"/plan","비공개 설명입니다");
    await add("프로젝트 달력",1,base+"/plan");
    await add("주간 일정",0,base+"/plan");
    await page.request.put("/api/bookmark-tools/"+items[4].id+"/favorite",{headers,data:{favorite:true}});
    await visit(0);
    await run(items,visit,portal);
  } finally {
    const existing = new Set((await portal()).tabs.flatMap(t=>t.categories.flatMap(c=>c.links.map(l=>l.id))));
    const ids=items.map(l=>l.id).filter(id=>existing.has(id));
    if (ids.length) expect((await page.request.post("/api/bookmark-tools/bulk",{headers,data:{ids,action:"delete"}})).status()).toBe(200);
  }
}

test("link review · choose a surviving copy across categories, detect changes and undo",async({page},info)=>{
  await withRepeatedLinks(page, async(items,visit,portal)=>{
    await page.emulateMedia({colorScheme:"dark"});
    await page.goto("/admin/?section=bookmarks&anchor=bulk");
    const editor=page.locator(".bulk-bookmark-editor");
    await button(editor,"중복 URL 찾기").click();
    const dialog=page.locator(".copy-review");
    const box=name=>dialog.getByLabel(name+" 정리 대상으로 선택",{exact:true});
    await expect(box("문서 보관소")).toBeDisabled();
    await expect(box("기술 문서")).toBeChecked();
    await expect(box("프로젝트 달력")).toBeChecked();
    await expect(dialog.getByText("메모 있음")).toBeVisible();
    await expect(dialog.getByText("태그 있음")).toBeVisible();
    await expect(dialog.getByText("즐겨찾기")).toBeVisible();
    await expect(dialog).not.toContainText("비공개 설명입니다");
    await dialog.screenshot({path:info.outputPath("link-review.png")});
    await dialog.getByLabel("위치별로 남기기").selectOption(items[1].category_id);
    await expect(box("문서 보관소")).toBeChecked();
    await expect(box("프로젝트 달력")).not.toBeChecked();
    for (const group of await dialog.locator(".copy-group").all()) await button(group,"추천 선택").click();
    await button(dialog,"기술 문서 남기기").click();
    await expect(box("문서 보관소")).toBeChecked();
    await expect(box("기술 문서")).toBeDisabled();
    await dialog.getByRole("searchbox").fill("ㄱㅅㅁㅅ");
    await expect(dialog.locator(".copy-group")).toHaveCount(1);
    await button(dialog,"검색 밖 선택 해제").click();
    await button(dialog,"정리 대상 확인 · 1").click();
    await visit(1);
    await button(dialog,"1개 휴지통으로 이동").click();
    await expect(button(dialog,"다시 비교")).toBeVisible();
    const ids=async()=> (await portal()).tabs.flatMap(t=>t.categories.flatMap(c=>c.links.map(l=>l.id)));
    expect(await ids()).toContain(items[0].id);
    await button(dialog,"다시 비교").click();
    await expect(box("문서 보관소")).toBeChecked();
    await button(dialog,"검색 밖 선택 해제").click();
    await button(dialog,"정리 대상 확인 · 1").click();
    await button(dialog,"1개 휴지통으로 이동").click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(ids).not.toContain(items[0].id);
    for (const item of items.slice(1)) expect(await ids()).toContain(item.id);
    await button(editor,"일괄 작업 실행 취소").click();
    await expect.poll(ids).toContain(items[0].id);
  });
});

test("link review · narrow main dock compares, closes nested dialogs, deletes and restores", async({page},info)=>{
  await withRepeatedLinks(page, async(items,visit,portal)=>{
    await page.setViewportSize({width:360,height:800});
    await page.goto("/");
    await button(page,"보관함과 서비스 분석").click();
    const sheet=page.locator(".cp-sheet");
    await button(sheet,"북마크 정리").click();
    await button(sheet,"중복 주소").click();
    await button(sheet,"중복 주소 비교").click();
    const dialog=page.locator(".copy-review");
    await expect(dialog.locator(".copy-group")).toHaveCount(2);
    expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({path:info.outputPath("link-mobile.png")});
    await button(dialog,"정리 대상 확인 · 2").click();
    await expect(dialog).toContainText("방문 기록은 복원되지 않습니다");
    await button(dialog,"선택 수정").click();
    await page.mouse.click(2,2);
    await expect(dialog).toHaveCount(0);
    await expect(button(sheet,"중복 주소 비교")).toBeVisible();
    await expect(sheet.locator(".dx-group").filter({hasText:"https://desk.example.test/docs"})).toHaveCount(1);
    await button(sheet,"중복 주소 비교").click();
    await expect(dialog.locator(".copy-group")).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await button(sheet,"중복 주소 비교").click();
    await button(dialog,"정리 대상 확인 · 2").click();
    await button(dialog,"2개 휴지통으로 이동").click();
    await expect(dialog).toHaveCount(0);
    await expect(sheet.locator(".dx-group").filter({hasText:"https://desk.example.test/docs"})).toHaveCount(0);
    const ids=async()=> (await portal()).tabs.flatMap(t=>t.categories.flatMap(c=>c.links.map(l=>l.id)));
    expect(await ids()).not.toContain(items[1].id);
    await button(sheet,"닫기").first().click();
    await page.keyboard.press("Control+z");
    await expect.poll(ids).toContain(items[1].id);
    await expect.poll(ids).toContain(items[3].id);
  });
});

test("link review · selected view tracks hidden rows, shift range and transferred suggestions",async({page})=>{
  await withRepeatedLinks(page, async()=>{
    await page.goto("/admin/?section=bookmarks&anchor=bulk");
    const editor=page.locator(".bulk-bookmark-editor");
    const input=editor.locator('input[type="search"]').first();
    await input.fill("desk.example.test");
    const checkboxes=editor.locator(".bulk-bookmark-list input");
    await expect(checkboxes).toHaveCount(5);
    await checkboxes.first().click();
    await checkboxes.nth(3).click({modifiers:["Shift"]});
    await expect(editor.locator(".bulk-bookmark-list input:checked")).toHaveCount(4);
    await input.fill("기술 문서");
    await expect(editor.locator(".bulk-hidden")).toBeVisible();
    await button(editor,"선택한 항목만 보기").click();
    await expect(checkboxes).toHaveCount(4);
    await button(editor,"검색 결과로 돌아가기").click();
    await expect(checkboxes).toHaveCount(1);
    await button(editor,"모두 선택 해제").click();
    await button(editor,"중복 URL 찾기").click();
    const dialog=page.locator(".copy-review");
    await button(dialog,"일괄 편집으로").click();
    await expect(checkboxes).toHaveCount(2);
    await expect(editor.locator(".bulk-bookmark-list")).toContainText("기술 문서");
    await expect(editor.locator(".bulk-bookmark-list")).toContainText("프로젝트 달력");
  });
});

test("link review · moves skip existing members and confirm hidden rows", async ({page},info)=>{
  await withRepeatedLinks(page,async(items,visit,portal)=>{
    const tab=(await portal()).tabs.find(t=>t.categories.some(c=>c.id===items[0].category_id));
    const dest=tab.categories.find(c=>c.id===items[0].category_id);
    await page.goto("/admin/?section=bookmarks&anchor=bulk");
    const editor=page.locator(".bulk-bookmark-editor");
    await editor.getByLabel("문서 보관소 일괄 편집 선택").check();
    await editor.getByLabel("기술 문서 일괄 편집 선택").check();
    const choose=async (name,label)=>{
      await editor.getByRole("combobox",{name,exact:true}).click();
      await page.getByRole("option",{name:label,exact:true}).click();
    };
    await choose("일괄 이동할 탭",tab.name);
    await choose("일괄 이동할 카테고리",dest.name);
    await expect(editor.locator(".bulk-summary")).toContainText("이미 목적지에 있는 1개 제외");
    await editor.locator('input[type="search"]').first().fill("문서 보관소");
    await button(editor,"선택한 1개에 적용").click();
    await expect(page.locator(".at-confirm")).toContainText("현재 필터 밖의 1개");
    await button(page.locator(".at-confirm"),"취소").click();
    await page.setViewportSize({width:390,height:844});
    await button(editor,"선택한 1개에 적용").scrollIntoViewIfNeeded();
    expect(await editor.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({path:info.outputPath("bulk-summary.png")});
    await button(editor,"선택한 1개에 적용").click();
    const saved=page.waitForRequest(r=>r.url().endsWith("/api/bookmark-tools/bulk"));
    await button(page.locator(".at-confirm"),"확인").click();
    expect((await saved).postDataJSON()).toMatchObject({
      ids:[items[1].id],category_id:dest.id,expected_categories:{[items[1].id]:items[1].category_id},
    });
    await button(editor,"일괄 작업 실행 취소").click();
    await expect(editor).toContainText("일괄 작업을 되돌렸어요");
  });
});

test("link import · quick add keeps the single draft, repairs errors and undoes the whole selection",async({page},info)=>{
  const tabs=async()=> (await (await page.request.get("/api/portal")).json()).tabs;
  const before=await tabs();
  const target=before[1].categories[0];
  await page.addInitScript(()=>globalThis.localStorage.setItem("catppuccindock:theme","mocha"));
  await page.goto("/");
  await button(page,"북마크 빠른 추가").click();
  const dialog=page.locator("dialog.quick-add-dialog");
  const input=dialog.getByLabel("북마크 URL",{exact:true});
  await input.fill("example.test/draft");
  await button(dialog,"여러 링크 추가").click();
  const textarea=dialog.getByRole("textbox",{name:"링크 목록",exact:true});
  const links=[
    "https://guide.example.test/api 팀 문서",
    "- [배포 가이드](<https://guide.example.test/api>)",
    "https://calendar.example.test/ 주간 회의",
    before[0].categories[0].links[0].url+" 기존 링크",
  ].join("\n");
  await textarea.fill(links+"\nbad line");
  await button(dialog,"오류 1 · 5번째 줄 수정").click();
  expect(await textarea.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd))).toBe("bad line");
  await textarea.fill(links);
  await button(dialog,"이전 단계").click();
  await expect(input).toHaveValue("example.test/draft");
  await button(dialog,"여러 링크 추가").click();
  await expect(textarea).toHaveValue(links);
  await button(dialog,"내용 미리 보기").click();
  await expect(dialog.getByLabel("기존 링크 가져오기 선택")).toBeDisabled();
  await dialog.getByLabel("가져올 위치").selectOption(target.id);
  await dialog.getByLabel("배포 가이드 가져오기 선택").check();
  await expect(dialog.getByLabel("팀 문서 가져오기 선택")).not.toBeChecked();
  await dialog.screenshot({path:info.outputPath("import-dock.png")});
  await button(dialog,"선택한 2개 가져오기").click();
  await expect(dialog).toHaveCount(0);
  const notice=page.locator(".quick-add-notice");
  await expect(notice).toContainText("2개 북마크를 추가했습니다.");
  const after=await tabs();
  expect(after).toHaveLength(before.length);
  expect(after[1].categories[0].links.slice(-2).map(l=>l.name)).toEqual(["배포 가이드","주간 회의"]);
  await button(notice,"되돌리기").click();
  await expect.poll(async()=> (await tabs())[1].categories[0].links.length).toBe(target.links.length);
  await expect(notice).toContainText("북마크 가져오기를 취소했습니다.");
});

test("link import · mobile multi-line paste, initials, hidden picks and retries",async({page},info)=>{
  await page.setViewportSize({width:360,height:780});
  await page.goto("/");
  await button(page,"북마크 빠른 추가").click();
  const dialog=page.locator("dialog.quick-add-dialog");
  const draft="https://tools.example.test/ 검색 도구\nhttps://notes.example.test/ 회의 기록\nhttps://dash.example.test/ 서비스 점검";
  await dialog.getByLabel("북마크 URL",{exact:true}).evaluate((el,text)=>{
    const clipboardData=new globalThis.DataTransfer();
    clipboardData.setData("text/plain",text);
    el.dispatchEvent(new globalThis.ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData}));
  },draft);
  await expect(dialog.locator("textarea")).toHaveValue(draft);
  await button(dialog,"내용 미리 보기").click();
  await expect(dialog.locator(".inbox-row")).toHaveCount(3);
  await page.screenshot({path:info.outputPath("import-mobile.png")});
  await dialog.getByLabel("가져올 북마크 검색").fill("ㅎㅇ");
  await expect(dialog.locator(".inbox-row")).toHaveCount(1);
  await expect(dialog.locator(".inbox-hidden")).toContainText("검색 밖 선택 2");
  await button(dialog,"선택한 3개 가져오기").click();
  await button(page.locator(".at-confirm"),"취소").click();
  await button(dialog,"검색 밖 선택 해제").click();
  const save=button(dialog,"선택한 1개 가져오기");
  await page.route("**/api/browser-bookmarks/import",r=>r.fulfill({status:503,json:{detail:"나중에 다시 시도하세요."}}),{times:1});
  await save.click();
  await expect(dialog.locator('[role="alert"]')).toBeVisible();
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".quick-add-notice")).toContainText("1개 북마크를 추가했습니다.");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".quick-add-notice")).toContainText("북마크 가져오기를 취소했습니다.");
});

test("link import · large HTML folder filters, explicit destination and undo in settings",async({page},info)=>{
  const tabs=async()=> (await (await page.request.get("/api/portal")).json()).tabs;
  const before=await tabs(), target=before[0].categories[0];
  await page.goto("/admin/?section=backup&anchor=import");
  await page.getByRole("combobox",{name:"가져올 파일 종류"}).click();
  await page.getByRole("option",{name:"Chrome·Firefox 북마크 HTML"}).click();
  const html='<DL><H3>업무</H3><DL>'+Array.from({length:50},(_,i)=>'<A HREF="https://desk.example.test/manual/'+i+'">문서 '+(i+1)+'</A>').join("")+
    '</DL><H3>개인</H3><DL><A HREF="https://desk.example.test/manual/1">내 문서</A><A HREF="https://home.example.test/day">일정</A></DL></DL>';
  await page.getByLabel("브라우저 북마크 HTML 파일").setInputFiles({name:"bookmarks.html",mimeType:"text/html",buffer:Buffer.from(html)});
  await button(page,"내용 미리 보기").click();
  const picker=page.locator(".link-inbox");
  await expect(picker.locator(".inbox-row")).toHaveCount(40);
  await button(picker,"다음 페이지").click();
  await expect(picker.locator(".inbox-row")).toHaveCount(12);
  await picker.getByLabel("원본 폴더").selectOption({index:2});
  await expect(picker.locator(".inbox-row")).toHaveCount(2);
  await button(picker,"모두 선택 해제").click();
  await button(picker,"결과 선택").click();
  await picker.getByLabel("가져올 위치").selectOption(target.id);
  await expect(picker.getByLabel("내 문서 가져오기 선택")).toBeChecked();
  await picker.screenshot({path:info.outputPath("import-settings.png")});
  await page.setViewportSize({width:360,height:800});
  expect(await picker.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await button(picker,"선택한 2개 가져오기").click();
  await expect(button(page,"가져오기 취소")).toBeVisible();
  const after=await tabs();
  expect(after[0].categories[0].links.slice(-2).map(l=>l.name)).toEqual(["내 문서","일정"]);
  expect(after.length).toBe(before.length);
  await button(page,"가져오기 취소").click();
  await expect.poll(async()=> (await tabs())[0].categories[0].links.length).toBe(target.links.length);
});

test("link import · a stale preview retains only still-eligible selections, including the chosen copy",async({page})=>{
  const tabs=(await (await page.request.get("/api/portal")).json()).tabs;
  const category=tabs[0].categories[0].id;
  const oldUrl="https://import.example.test/plan";
  await page.goto("/admin/?section=backup&anchor=import");
  await page.getByRole("combobox",{name:"가져올 파일 종류"}).click();
  await page.getByRole("option",{name:"링크 목록 붙여넣기"}).click();
  await page.getByLabel("링크 목록",{exact:true}).fill([
    oldUrl+" 일정","- [원본](<https://import.example.test/notes>)",
    "- [내 사본](<https://import.example.test/notes>)","https://import.example.test/later 다음에"].join("\n"));
  await button(page,"내용 미리 보기").click();
  const panel=page.locator(".link-inbox");
  await panel.getByLabel("가져올 위치").selectOption(category);
  await panel.getByLabel("내 사본 가져오기 선택").check();
  await panel.getByLabel("다음에 가져오기 선택").uncheck();
  const response=await page.request.post("/api/bookmarks",{headers,data:{name:"이미 저장",category_id:category,url:oldUrl}});
  expect(response.ok()).toBe(true);
  const created=await response.json();
  try {
    await button(panel,"선택한 2개 가져오기").click();
    await button(panel,"선택 유지하고 다시 비교").click();
    await expect(panel.getByLabel("일정 가져오기 선택")).toBeDisabled();
    await expect(panel.getByLabel("내 사본 가져오기 선택")).toBeChecked();
    await expect(panel.getByLabel("원본 가져오기 선택")).not.toBeChecked();
    await expect(panel.getByLabel("다음에 가져오기 선택")).not.toBeChecked();
    await expect(panel.getByLabel("가져올 위치")).toHaveValue(category);
    await button(panel,"선택한 1개 가져오기").click();
    await button(page,"가져오기 취소").click();
    await expect(page.getByText("북마크 가져오기를 취소했습니다.")).toBeVisible();
  } finally {
    await page.request.delete("/api/bookmarks/"+created.id,{headers});
  }
});

test("link import · JSON backups keep the independent merge and preview flow",async({page})=>{
  const data=await page.request.post("/api/backups/export",{headers,data:{include_images:false}});
  expect(data.ok()).toBe(true);
  await page.goto("/admin/?section=backup&anchor=import");
  await page.getByLabel("백업 JSON 파일").setInputFiles({
    name:"sample.json",mimeType:"application/json",buffer:await data.body(),
  });
  await button(page,"내용 미리 보기").click();
  await expect(page.locator(".link-inbox")).toHaveCount(0);
  await expect(page.locator(".import-entry-list .import-entry").first()).toBeVisible();
  await button(page,"이 백업으로 복원").click();
  await expect(page.getByText(/0개 북마크를 가져왔어요/)).toBeVisible();
});

test("link import · narrow English layout keeps long titles readable and the single draft intact",async({page},info)=>{
  await page.setViewportSize({width:320,height:640});
  await page.route("**/api/account/preferences", async route=>{
    const data=await (await route.fetch()).json();
    await route.fulfill({json:{...data,effective:{...data.effective,language:"en"}}});
  });
  await page.goto("/");
  await button(page,"Quick add").click();
  const dialog=page.locator(".quick-add-dialog");
  const fits=async()=>expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await fits();
  await button(dialog,"Add multiple links").click();
  const url="https://narrow.example.test/"+"long".repeat(27);
  await dialog.getByLabel("List of links",{exact:true}).fill(url+" "+"Title".repeat(23)+"\n"+url+" Short");
  await button(dialog,"Preview contents").click();
  await expect(button(dialog,"Import 1 selected")).toBeVisible();
  await fits();
  await page.screenshot({path:info.outputPath("import-english.png")});
  const row=dialog.locator(".inbox-row").first();
  const height=(await row.boundingBox()).height;
  await button(dialog,"Wrap names and URLs").click();
  expect((await row.boundingBox()).height).toBeGreaterThan(height);
  await fits();
  await button(dialog,"Wrap names and URLs").click();
  expect((await row.boundingBox()).height).toBe(height);
  await page.keyboard.press("Escape");
  await expect(dialog.getByLabel("List of links",{exact:true})).toHaveValue(url+" "+"Title".repeat(23)+"\n"+url+" Short");
  await page.keyboard.press("Escape");
  await expect(button(dialog,"Add multiple links")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("link import · trash can cancel targeted additions after navigation",async({page})=>{
  const address="https://import.example.test/undo";
  const contains=async()=> (await (await page.request.get("/api/portal")).json()).tabs
    .some(t=>t.categories.some(c=>c.links.some(l=>l.url===address)));
  await page.goto("/");
  await button(page,"북마크 빠른 추가").click();
  await button(page,"여러 링크 추가").click();
  await page.getByLabel("링크 목록",{exact:true}).fill(address+" 휴지통 확인");
  await button(page,"내용 미리 보기").click();
  await button(page,"선택한 1개 가져오기").click();
  await expect.poll(contains).toBe(true);
  await page.goto("/admin/?section=trash");
  await page.getByLabel("작업 종류").selectOption("bookmark-import");
  const cancel=button(page,"북마크 1개 가져오기 취소").first();
  await cancel.click();
  await button(page.locator(".at-confirm"),"취소").click();
  expect(await contains()).toBe(true);
  await cancel.click();
  await button(page.locator(".at-confirm"),"확인").click();
  await expect.poll(contains).toBe(false);
});

async function selectionSample(page, run) {
  const portal=async()=> (await (await page.request.get("/api/portal")).json()).tabs;
  const tabs=await portal(), category=tabs[0].categories[0];
  const names=["배포 문서","작업 노트","서비스 현황","서버 설정"];
  const html="<DL>"+Array.from({length:65},(_,i)=>
    '<A HREF="https://search-pick.example.test/guide/'+i+'">자료실 '+(names[i]||"안내 "+i)+'</A>').join("")+"</DL>";
  const preview=await page.request.post("/api/browser-bookmarks/preview",{headers,data:{html}});
  expect(preview.ok()).toBe(true);
  const result=await page.request.post("/api/browser-bookmarks/import",{headers,data:{
    preview_id:(await preview.json()).preview_id,category_id:category.id,
  }});
  const batch=await result.json();
  expect(batch.added).toBe(65);
  try {
    await page.goto("/");
    await button(page,"검색 열기").click();
    const dialog=page.locator("dialog.portal-search");
    const input=dialog.getByRole("combobox",{name:"검색어",exact:true});
    await expect(input).toBeFocused();
    await run({dialog,input,tabs,portal});
  } finally {
    const undo=await page.request.post("/api/trash/"+batch.undo_id+"/restore",{headers});
    expect(undo.ok()).toBe(true);
  }
}

test("search picks · keyboard crosses windows, wraps and locates the actual last hidden link",async({page})=>{
  await selectionSample(page,async({dialog,input})=>{
    await input.fill("!북마크 자료실");
    const active=dialog.locator(".search-bookmark .portal-search-row.active");
    await expect(dialog.locator(".search-bookmark")).toHaveCount(8);
    await input.press("ArrowDown");
    await input.press("PageDown");
    await expect(active).toContainText("안내 8");
    await input.press("PageUp");
    await expect(active).toContainText("배포 문서");
    await input.press("ArrowUp");
    await expect(active).toContainText("안내 64");
    expect(await dialog.locator(".search-bookmark").count()).toBeLessThanOrEqual(44);
    await expect(active).toBeInViewport();
    await input.press("ArrowDown");
    await expect(active).toContainText("배포 문서");
    await input.press("ArrowUp");
    await input.press("Control+Enter");
    await expect(page.locator('.bookmark-browser a[title="자료실 안내 64"]')).toBeFocused();
  });
});

test("search picks · local selections cross searches, export Markdown and HTML, return from the footer",async({page},info)=>{
  await page.addInitScript(()=>{
    globalThis.localStorage.setItem("catppuccindock:theme","mocha");
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{globalThis.lastCopy=text;}}});
  });
  await selectionSample(page, async({dialog,input})=>{
    const calls=[];
    page.on("request",r=>{if(r.url().includes("/search/suggestions")) calls.push(r.postDataJSON().query);});
    await button(dialog,"여러 개 선택").click();
    await input.fill("ㅂㅍ ㅁㅅ");
    await input.press("ArrowDown");
    await input.press("Enter");
    await expect(dialog.getByRole("option",{selected:true})).toContainText("자료실 배포 문서");
    await input.fill("자료실");
    await dialog.getByRole("option").nth(1).click();
    await dialog.getByRole("option").nth(3).click({modifiers:["Shift"]});
    await expect(button(dialog,"선택 확인 · 4")).toBeEnabled();
    await input.fill("서비스 현황");
    await expect(dialog.locator(".pick-hidden")).toContainText("검색 밖 선택 3");
    await dialog.screenshot({path:info.outputPath("search-pick.png")});
    await input.press("Control+Enter");
    await expect(dialog.locator(".pick-list > div")).toHaveCount(4);
    await button(dialog,"자료실 서버 설정 선택 해제").click();
    await dialog.screenshot({path:info.outputPath("search-review.png")});
    await dialog.getByLabel("내보내기 형식").selectOption("md");
    await button(dialog,"복사").click();
    expect(await page.evaluate(()=>globalThis.lastCopy)).toBe([
      "- [자료실 배포 문서](<https://search-pick.example.test/guide/0>)",
      "- [자료실 작업 노트](<https://search-pick.example.test/guide/1>)",
      "- [자료실 서비스 현황](<https://search-pick.example.test/guide/2>)",
    ].join("\n"));
    await dialog.getByLabel("내보내기 형식").selectOption("html");
    const pending=page.waitForEvent("download");
    await button(dialog,"HTML 저장").click();
    expect((await pending).suggestedFilename()).toBe("bookmarks.html");
    await button(dialog,"하단바에 두기").click();
    const tray=page.locator(".hz-tray");
    await expect(tray).toContainText("3개");
    await button(tray,"선택한 북마크 편집").click();
    await expect(dialog.locator(".pick-list > div")).toHaveCount(3);
    await page.keyboard.press("Escape");
    await input.fill("작업 노트");
    await button(dialog,"검색 밖 선택 해제").click();
    await button(dialog,"선택 확인 · 1").click();
    await button(dialog,"하단바에 두기").click();
    await expect(tray).toContainText("1개");
    expect(calls).toEqual([]);
  });
});

test("search picks · mobile results, filtered range and private exit never suggest the private term",async({page},info)=>{
  await page.setViewportSize({width:360,height:780});
  await selectionSample(page,async({dialog,input})=>{
    const leaks=[];
    page.on("request",req=>{
      if ((req.postData()||"").includes("자료실") || req.url().includes(encodeURIComponent("자료실"))) leaks.push(new URL(req.url()).pathname);
    });
    await button(dialog,"북마크 필터").click();
    await input.fill("자료실");
    await input.press("Alt+m");
    await button(dialog,"필터 닫기").click();
    await button(dialog,"결과 전체 선택").click();
    await expect(button(dialog,"선택 확인 · 65")).toBeEnabled();
    await page.screenshot({path:info.outputPath("search-mobile.png")});
    await button(dialog,"선택 확인 · 65").click();
    await expect(dialog.locator(".pick-list > div")).toHaveCount(30);
    await button(dialog,"더보기 · 35").click();
    await expect(dialog.locator(".pick-list > div")).toHaveCount(60);
    expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(input).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog.locator(".search-scopes")).toBeVisible();
    await expect(input).toHaveValue("자료실");
    await page.waitForTimeout(260);
    expect(leaks).toEqual([]);
    await button(dialog,"통합 검색으로").click();
    await expect(input).toHaveValue("");
  });
});

test("search picks · move preview skips bookmarks already there, recovers from failure and supports undo",async({page},info)=>{
  await selectionSample(page,async({dialog,input,tabs,portal})=>{
    await input.press("Alt+m");
    await input.fill("자료실");
    await dialog.getByRole("option").first().click();
    await dialog.getByRole("option").nth(2).click({modifiers:["Shift"]});
    const dest=tabs[1].categories[0], other=dest.links[0];
    await input.fill(other.name);
    await dialog.getByRole("option").first().click();
    await button(dialog,"선택 확인 · 4").click();
    await button(dialog,"이동").click();
    const sheet=page.getByRole("dialog",{name:"북마크 이동"});
    await sheet.getByLabel("이동할 카테고리").selectOption(dest.id);
    await expect(sheet.locator(".batch-summary")).toContainText("변경 없음 1");
    await button(sheet,"자료실 작업 노트 선택 해제").click();
    await sheet.screenshot({path:info.outputPath("search-move.png")});
    await page.route("**/api/bookmark-tools/bulk",r=>r.fulfill({status:503,json:{detail:"저장 실패"}}),{times:1});
    await button(sheet,"2개 이동").click();
    await expect(sheet.getByRole("alert")).toContainText("저장 실패");
    await sheet.getByLabel("작업 후에도 선택 유지").check();
    await button(sheet,"2개 이동").click();
    await expect(sheet).toHaveCount(0);
    await expect(button(page,"선택한 북마크 편집")).toBeVisible();
    await button(page,"태그로 묶기").click();
    const batch=page.getByRole("dialog",{name:"태그로 묶기"});
    await expect(batch.locator(".batch-summary")).toContainText("선택 3");
    await button(batch,"닫기").click();
    const count=async()=> (await portal())[1].categories[0].links.filter(l=>l.name.startsWith("자료실")).length;
    await expect.poll(count).toBe(2);
    await page.keyboard.press("Control+z");
    await expect.poll(count).toBe(0);
  });
});

test("search picks · apply multiple tags once and remove only after confirmation", async({page},info)=>{
  await selectionSample(page,async({dialog,input,tabs})=>{
    const ids=tabs[0].categories[0].links.map(row=>row.id);
    async function tags(){
      const data=(await (await page.request.get("/api/hub")).json()).settings.extra.tags;
      return Object.entries(data).filter(([id])=>!ids.includes(id)).map(([,value])=>value);
    }
    const before=await tags();
    const group=async()=>{
      await button(dialog,"여러 개 선택").click();
      await input.fill("자료실");
      await dialog.getByRole("option").first().click();
      await dialog.getByRole("option").nth(1).click();
      await button(dialog,"선택 확인 · 2").click();
      await button(dialog,"태그").click();
    };
    await group();
    const sheet=page.getByRole("dialog",{name:"태그로 묶기"});
    await sheet.getByLabel("공통 태그").fill("#문서, 진행, 문서");
    await expect(sheet.locator(".batch-list")).toContainText("#문서 #진행");
    await button(sheet,"2개 태그 추가").click();
    await expect(sheet).toHaveCount(0);
    await expect.poll(async()=> (await tags()).length).toBe(before.length+2);
    await button(page,"검색 열기").click();
    await group();
    await sheet.getByLabel("공통 태그").fill("진행");
    await expect(button(sheet,"0개 태그 추가")).toBeDisabled();
    await button(sheet,"태그 해제").click();
    await button(sheet,"#문서 · 2").click();
    await sheet.screenshot({path:info.outputPath("search-tags.png")});
    await button(sheet,"2개 태그 해제").click();
    await button(page.locator(".at-confirm"),"취소").click();
    expect((await tags()).length).toBe(before.length+2);
    await button(sheet,"2개 태그 해제").click();
    await button(page.locator(".at-confirm"),"확인").click();
    await expect(sheet).toHaveCount(0);
    await expect.poll(tags).toEqual(before);
  });
});

test("search picks · review returns to the same window and preserves the active result",async({page})=>{
  await selectionSample(page,async({dialog,input})=>{
    await button(dialog,"여러 개 선택").click();
    await input.fill("자료실");
    await input.press("ArrowUp");
    await input.press("Enter");
    const list=dialog.locator(".portal-search-results");
    const last=dialog.locator(".search-pick-row.active");
    await expect(last).toContainText("안내 64");
    await expect.poll(()=>list.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
    const before=await list.evaluate(el=>el.scrollTop);
    await input.press("Control+Enter");
    await button(dialog,"계속 선택").click();
    await expect(input).toBeFocused();
    await expect(last).toHaveAttribute("aria-selected","true");
    await expect(last).toBeInViewport();
    await expect.poll(()=>list.evaluate(el=>el.scrollTop)).toBe(before);
    await input.press("ArrowDown");
    await expect(last).toContainText("배포 문서");
  });
});

test("search picks · narrow autocomplete is visible above long lists and fills the query without navigating",async({page},info)=>{
  await page.setViewportSize({width:360,height:780});
  await page.route("**/api/search/suggestions",r=>r.fulfill({json:{
    available:true,suggestions:["com example","community tools","computer","comparison"],
  }}));
  await page.goto("/");
  await button(page,"검색 열기").click();
  const field=page.getByRole("combobox",{name:"검색어",exact:true});
  await field.fill("com");
  const dialog=page.locator(".portal-search");
  const opt=dialog.getByRole("option",{name:"com example",exact:true});
  await expect(opt).toBeInViewport();
  expect((await field.boundingBox()).width).toBeGreaterThan(160);
  expect((await opt.boundingBox()).y).toBeLessThan((await dialog.locator(".search-bookmark").first().boundingBox()).y);
  await page.screenshot({path:info.outputPath("search-complete.png")});
  await button(dialog,"com example 검색창에 입력").click();
  await expect(field).toHaveValue("com example");
  await expect(field).toBeFocused();
  await field.fill("!g com");
  await expect(opt).toBeVisible();
  await field.press("Alt+ArrowDown");
  await expect(opt).toHaveAttribute("aria-selected","true");
  await field.press("Tab");
  await expect(field).toHaveValue("!g com example");
  await expect(field).toBeFocused();
  await button(dialog,"북마크 필터").click();
  await expect(dialog.locator(".search-completions")).toHaveCount(0);
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});

async function volumeFixture(page) {
  await page.route("https://www.youtube.com/embed/**",route=>route.fulfill({contentType:"text/html",body:"<body></body>"}));
  await page.route("https://www.youtube.com/iframe_api",route=>route.fulfill({
    contentType:"application/javascript",body:`window.YT={Player:class{
      constructor(el,{events}){
        this.events=events;this.el=el;this.muted=el.src.includes("mute=1");
        window.connect=()=>{events.onReady({target:this});this.playVideo()};
      }
      setVolume(v){this.el.dataset.level=v}
      isMuted(){return this.muted}
      unMute(){this.muted=false;this.el.dataset.unmuted="yes"}
      playVideo(){this.events.onStateChange({data:1})}
      pauseVideo(){this.events.onStateChange({data:2})}
      getDuration(){return 150} getCurrentTime(){return 41} destroy(){delete window.connect}
    }};window.onYouTubeIframeAPIReady();`,
  }));
  await layout(page,true);
}
async function connectPlayer(page){
  await page.waitForFunction(()=>!!globalThis.connect);
  await page.evaluate(()=>globalThis.connect());
}

test("level · player readiness, volume and mute follow the same frame through the rail and reload",async({page},info)=>{
  await volumeFixture(page);
  const tile=page.locator(".home-tile[data-tile=music]");
  const volume=page.getByRole("slider",{name:"음량",exact:true});
  const frame=page.locator(".yt-frame iframe");
  const size=await tile.boundingBox();
  await volume.fill("56");
  await button(tile,"재생").click();
  await frame.waitFor();
  await volume.fill("33");
  await connectPlayer(page);
  await expect(frame).toHaveAttribute("data-level","33");
  await frame.evaluate(node=>node.dataset.player="first");
  await tile.locator(".music-widget").press("ArrowUp");
  await expect(volume).toHaveValue("38");
  await expect(frame).toHaveAttribute("data-level","38");
  await tile.locator(".music-widget").press("ArrowDown");
  await expect(volume).toHaveValue("33");
  await expect(page.getByLabel("재생 위치")).toHaveValue("41");
  expect(await tile.boundingBox()).toEqual(size);
  await tile.screenshot({path:info.outputPath("level-home.png")});
  await button(page,"캘린더").click();
  const rail=page.locator(".player-rail");
  await expect(rail.getByRole("slider",{name:"음량"})).toHaveValue("33");
  await volume.fill("41");
  await expect(frame).toHaveAttribute("data-level","41");
  await rail.locator(".cp-rail-player").screenshot({path:info.outputPath("level-rail.png")});
  await button(rail,"음소거").click();
  await expect(frame).toHaveAttribute("data-level","0");
  await button(page,"북마크").first().click();
  await expect(tile.locator("iframe")).toHaveAttribute("data-player","first");
  await button(tile,"다음 곡").click();
  await expect(frame).toHaveAttribute("src",/mute=1/);
  await connectPlayer(page);
  await expect(frame).toHaveAttribute("data-level","0");
  await page.reload();
  await expect(volume).toHaveValue("0");
  await button(tile,"재생").click();
  await connectPlayer(page);
  await expect(frame).toHaveAttribute("data-level","0");
  await button(tile,"음소거 해제").click();
  await expect(frame).toHaveAttribute("data-unmuted","yes");
  await expect(frame).toHaveAttribute("data-level","41");
  await volume.press("ArrowRight");
  await expect(frame).toHaveAttribute("data-level","42");
  await volume.press("m");
  await expect(frame).toHaveAttribute("data-level","0");
  await volume.fill("50");
  await expect(frame).toHaveAttribute("data-level","50");
  await button(page,"재생 대상과 중복 방지").click();
  const mixer=page.getByRole("dialog",{name:"재생 대상과 중복 방지"});
  await mixer.getByRole("slider",{name:"음량",exact:true}).fill("22");
  await expect(frame).toHaveAttribute("data-level","22");
  await button(mixer,"음소거").click();
  await expect(frame).toHaveAttribute("data-level","0");
  await mixer.locator(".hz-volume").screenshot({path:info.outputPath("level-footer.png")});
  await page.keyboard.press("Escape");
  await expect(mixer).toHaveCount(0);
  await expect(volume).toHaveValue("0");
  await button(tile,"음소거 해제").click();
  await expect(volume).toHaveValue("22");
});

test("level · volume remains reachable in a short widget and a narrow phone without covering video",async({page},info)=>{
  await volumeFixture(page);
  const tile=page.locator(".home-tile[data-tile=music]");
  const volume=tile.getByRole("slider",{name:"음량"});
  await button(tile,"재생").click();
  await connectPlayer(page);
  for(const width of [1280,1024,970,900,650,500,390]){
    await page.setViewportSize({width,height:880});
    await expect(volume).toBeVisible();
    await expect.poll(()=>tile.evaluate(el=>{
      const bounds=el.getBoundingClientRect();
      const nodes=Array.from(el.querySelectorAll("header > button,.music-level > button,.nx-volume,.yt-frame iframe"));
      const video=el.querySelector("iframe")?.getBoundingClientRect();
      return video?.width>=200&&video.height>=200 && nodes.every(node=>{
        const r=node.getBoundingClientRect();
        return r.left>=bounds.left-1&&r.right<=bounds.right+1&&r.top>=bounds.top-1&&r.bottom<=bounds.bottom+1&&
          (node.tagName==="IFRAME"||r.right<=video.left||r.left>=video.right||r.bottom<=video.top||r.top>=video.bottom);
      });
    })).toBe(true);
    await volume.fill(String(width%71+1));
    await expect(tile.locator("iframe")).toHaveAttribute("data-level",String(width%71+1));
  }
  await tile.screenshot({path:info.outputPath("level-compact.png")});
  await button(tile,"음소거").click();
  await expect(volume).toHaveValue("0");
  await volume.press("m");
  await expect(volume).toHaveValue(String(390%71+1));
});

async function openSampleTags(page,dialog,input,count){
  await button(dialog,"여러 개 선택").click();
  await input.fill("자료실");
  for(let i=0;i<count;i++)await dialog.getByRole("option").nth(i).click();
  await button(dialog,"선택 확인 · "+count).click();
  await button(dialog,"태그").click();
  return page.getByRole("dialog",{name:"태그로 묶기"});
}

test("tag batch · retain selection, find by initials and merge with undo and redo",async({page},info)=>{
  await selectionSample(page,async({dialog,input,portal})=>{
    const ids=(await portal())[0].categories[0].links.filter(row=>row.url.includes("search-pick.example.test")).slice(0,2).map(row=>row.id);
    const read=async()=>{
      const {settings}=await (await page.request.get("/api/hub")).json();
      return ids.map(id=>settings.extra.tags[id]||[]);
    };
    const sheet=await openSampleTags(page,dialog,input,2);
    await page.setViewportSize({width:360,height:780});
    const initial=["문서","진행","개발","서버","작업","보안","개인","사진","읽기","보관함","회계"];
    await sheet.getByLabel("공통 태그").fill(initial.join(", "));
    await sheet.getByLabel("작업 후에도 선택 유지").check();
    await button(sheet,"2개 태그 추가").click();
    await expect(sheet).toHaveCount(0);
    await expect.poll(read).toEqual([initial,initial]);
    await expect(button(page,"선택한 북마크 편집")).toBeVisible();
    await button(page,"태그로 묶기").click();
    await button(sheet,"이름 변경·병합").click();
    await sheet.getByLabel("태그 찾기").fill("ㅎㄱ");
    await button(sheet,"#회계 · 2").click();
    await sheet.getByLabel("태그 찾기").fill("ㅂㄱㅎ");
    await button(sheet,"#보관함 · 2").click();
    await sheet.getByLabel("새 태그 이름").fill("문서, 작업");
    await expect(sheet.getByRole("alert")).toContainText("새 이름은 하나만");
    await sheet.getByLabel("새 태그 이름").fill("문서");
    await expect(sheet.locator(".batch-diff del")).toHaveCount(4);
    await sheet.screenshot({path:info.outputPath("tags-merge.png")});
    expect(await sheet.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await button(sheet,"2개 태그 변경").click();
    await button(page.locator(".at-confirm"),"확인").click();
    await expect(sheet).toHaveCount(0);
    const merged=initial.slice(0,-2);
    await expect.poll(read).toEqual([merged,merged]);
    await button(page.locator(".quick-add-notice"),"되돌리기").click();
    await expect.poll(read).toEqual([initial,initial]);
    await button(page.locator(".quick-add-notice"),"다시 실행").click();
    await expect.poll(read).toEqual([merged,merged]);
    await page.keyboard.press("Control+z");
    await expect.poll(read).toEqual([initial,initial]);
    await page.keyboard.press("Control+z");
    await expect.poll(read).toEqual([[],[]]);
    await page.keyboard.press("Control+Shift+z");
    await expect.poll(read).toEqual([initial,initial]);
    await page.keyboard.press("Control+z");
    await expect.poll(read).toEqual([[],[]]);
  });
});

test("tag batch · changes only preview and remote tag updates cannot be overwritten by undo",async({page},info)=>{
  await selectionSample(page,async({dialog,input,portal})=>{
    const ids=(await portal())[0].categories[0].links.filter(row=>row.url.includes("search-pick.example.test")).slice(0,2).map(row=>row.id);
    const get=async()=>await (await page.request.get("/api/hub")).json();
    const edit=async tags=>{
      const {settings,revision}=await get();
      for(const id of ids)delete settings.extra.tags[id];
      Object.assign(settings.extra.tags,tags);
      const res=await page.request.put("/api/hub",{headers,data:{settings,revision}});
      expect(res.ok()).toBe(true);
    };
    try{
      const sheet=await openSampleTags(page,dialog,input,1);
      await sheet.getByLabel("공통 태그").fill("준비, 개발");
      await button(sheet,"1개 태그 추가").click();
      await expect(sheet).toHaveCount(0);
      await button(page,"검색 열기").click();
      await openSampleTags(page,dialog,input,2);
      await button(sheet,"이름 변경·병합").click();
      await button(sheet,"#준비 · 1").click();
      await sheet.getByLabel("새 태그 이름").fill("진행");
      await button(sheet,"변경만 보기").click();
      await expect(sheet.locator(".batch-list > div")).toHaveCount(1);
      await expect(sheet.locator(".batch-diff ins")).toHaveText("#진행");
      await sheet.screenshot({path:info.outputPath("tags-preview.png")});
      await button(sheet,"1개 태그 변경").click();
      await button(page.locator(".at-confirm"),"확인").click();
      await expect(sheet).toHaveCount(0);
      const changed=Object.keys((await get()).settings.extra.tags).find(id=>ids.includes(id));
      expect(changed).toBeTruthy();
      await edit({[changed]:["다른 기기"]});
      // Wait for the same refetch the Hub performs on window focus.
      await page.evaluate(()=>globalThis.document.dispatchEvent(new Event("visibilitychange")));
      await expect.poll(async()=>{
        await page.keyboard.press("Control+z");
        return page.locator(".at-confirm").isVisible();
      },{intervals:[1200]}).toBe(true);
      await expect(page.locator(".at-confirm")).toContainText("태그가 달라져");
      await button(page.locator(".at-confirm"),"확인").click();
      expect((await get()).settings.extra.tags[changed]).toEqual(["다른 기기"]);
    }finally{
      await edit({});
    }
  });
});

test("level · dragging in a bookmark widget changes real audio without moving the dock",async({page},info)=>{
  await page.route("https://i.ytimg.com/**",r=>r.abort());
  await replace(page,"dashboard/bookmarks",{tiles:[{i:"music",x:0,y:0,h:6,w:6}]});
  await page.goto("/?app=music");
  const wave=silentWav();
  await page.getByLabel("음악 추가").setInputFiles({name:"Local audio.wav",mimeType:"audio/wav",buffer:wave});
  const audio=page.locator(".music audio");
  await expect(audio).toHaveAttribute("src",/^blob:/);
  await audio.evaluate(async a=>{await a.play();a.currentTime=7;});
  await button(page,"북마크").first().click();
  const tile=page.locator(".home-tile[data-tile=music]");
  const slider=tile.getByRole("slider",{name:"음량"});
  await expect(slider).toBeVisible();
  for(const width of [1440,1280,390]){
    await page.setViewportSize({width,height:860});
    await expect.poll(()=>slider.evaluate(el=>el.clientWidth)).toBeGreaterThan(40);
    await slider.scrollIntoViewIfNeeded();
    const bounds=await tile.boundingBox();
    const {x,y,width:w,height:h}=await slider.boundingBox();
    await page.mouse.move(x+5,y+h/2);
    await page.mouse.down();
    await page.mouse.move(x+w-7,y+h/2,{steps:6});
    await page.mouse.up();
    await expect.poll(()=>audio.evaluate(el=>el.volume)).toBeGreaterThan(0.82);
    await expect.poll(()=>audio.evaluate(el=>el.currentTime>7&&!el.paused)).toBe(true);
    expect(await tile.boundingBox()).toEqual(bounds);
    await slider.fill("47");
    await expect.poll(()=>audio.evaluate(el=>el.volume)).toBe(0.47);
    if(width===1440)await tile.screenshot({path:info.outputPath("level-local.png")});
  }
});

async function queueWidget(page,count=4) {
  const tracks=Array.from({length:count},(_,i)=>({
    id:"Q"+String(i).padStart(10,"0"), title:["바다 소리","비 오는 밤","여름","산책"][i]||"곡 "+(i+1),
    artist:i%2?"피아노":"기타",
  }));
  await replace(page,"hub/wave/music-shelf",{lists:[{id:"a",name:"카페",tracks}],selected:"a",discover:false});
  await page.route("https://www.youtube.com/embed/**",r=>r.fulfill({contentType:"text/html",body:"<body></body>"}));
  await page.addInitScript(()=>{
    globalThis.YT={Player:class{
      constructor(el,{events}){
        globalThis.testPlayer=this;
        this.at=41;this.events=events;events.onReady({target:this});this.playVideo();
      }
      playVideo(){this.events.onStateChange({data:1})}
      pauseVideo(){this.events.onStateChange({data:2})}
      getDuration(){return 230}
      getCurrentTime(){return this.at}
      seekTo(v){this.at=v}
      destroy(){}
    }};
  });
  await layout(page);
  await expect(page.locator(".track-title strong").first()).toHaveText("바다 소리");
  await button(page,"재생").first().click();
  await expect(page.getByLabel("재생 위치")).toHaveValue("41");
  await button(page,"음악 플레이어 뒷면").click();
  return page.locator(".cp-faces");
}

test("queue face · filtered next, keyboard move, undo and auto-advance stay in the widget",async({page},info)=>{
  const face=await queueWidget(page);
  const filter=face.getByLabel("대기열 검색");
  const rows=face.locator(".qf-song b");
  await expect(rows).toHaveCount(4);
  await face.screenshot({path:info.outputPath("queue-editor.png")});
  await filter.fill("ㅍㅇㄴ");
  await expect(rows).toHaveText(["비 오는 밤","산책"]);
  await button(face,"산책 다음에 재생").click();
  await button(face,"현재 곡으로").click();
  await expect(filter).toHaveValue("");
  await expect(rows).toHaveText(["바다 소리","산책","비 오는 밤","여름"]);
  await expect(button(face,"바다 소리 일시정지")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Alt+End");
  await expect(rows.last()).toHaveText("산책");
  await page.keyboard.press("Control+z");
  await expect(rows.nth(1)).toHaveText("산책");
  await button(face,"비 오는 밤 순서 편집").click();
  await button(face,"비 오는 밤 대기열에서 제거").click();
  await expect(rows).toHaveCount(3);
  await button(face,"되돌리기").click();
  await expect(rows).toHaveCount(4);
  await page.evaluate(()=>globalThis.testPlayer.events.onStateChange({data:0}));
  await expect(button(face,"산책 일시정지")).toBeVisible();
  await button(face,"산책 일시정지").click();
  await expect(button(face,"산책 재생")).toBeVisible();
});

test("queue face · multi-link paste previews duplicates, keeps selected tracks and undoes in one step",async({page},info)=>{
  const face=await queueWidget(page);
  await face.getByLabel("대기열 검색").fill("여름");
  await button(face,"검색").click();
  const input=face.getByLabel("위젯 음악 검색");
  await input.fill("ㅂㅇㄴ");
  await expect(face.locator(".cp-song")).toContainText("비 오는 밤");
  await input.press("ArrowDown");
  await expect(face.locator(".cp-song")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(input).toBeFocused();
  await input.evaluate(el=>{
    const dt=new globalThis.DataTransfer();
    dt.setData("text/plain",["https://youtu.be/Q0000000001","https://youtu.be/ABCDEFGHIJK 봄바람",
      "https://www.youtube.com/watch?v=ABCDEFGHIJK","https://example.org","https://youtu.be/ABCDEFGHIJ2 야경"].join("\n"));
    el.dispatchEvent(new globalThis.ClipboardEvent("paste",{clipboardData:dt,cancelable:true,bubbles:true}));
  });
  const dialog=page.getByRole("dialog",{name:"여러 곡 추가"});
  await expect(dialog).toContainText("중복 1");
  await expect(dialog).toContainText("이미 담김 1");
  await expect(dialog).toContainText("확인할 줄 4");
  await dialog.getByLabel("야경 선택").uncheck();
  await dialog.screenshot({path:info.outputPath("queue-import.png")});
  await button(dialog,"다음에 재생").click();
  const rows=face.locator(".qf-song b");
  await expect(face.getByLabel("대기열 검색")).toHaveValue("");
  await expect(button(face,"봄바람 재생")).toBeFocused();
  await expect(rows).toHaveText(["바다 소리","봄바람","비 오는 밤","여름","산책"]);
  await button(face,"되돌리기").click();
  await expect(rows).toHaveCount(4);
  await button(face,"다시 실행").click();
  await expect(rows.nth(1)).toHaveText("봄바람");
});

test("queue face · memo time stays anchored across tabs, edits and undo, lyrics seek",async({page},info)=>{
  await withSettings(page,async()=>{
    const face=await queueWidget(page);
    await page.evaluate(()=>{
      const owner=Object.keys(localStorage).find(s=>s.startsWith("dock:volume:")).slice("dock:volume:".length);
      localStorage.setItem("dock:lrc:"+owner+":Q0000000000","[00:00]도입부\n[00:11]잔잔한 바다\n[00:44]오후의 햇살");
    });
    await button(face,"메모").click();
    const field=face.getByLabel("재생 시점 메모");
    await field.fill("피아노 시작");
    await page.evaluate(()=>globalThis.testPlayer.at=88);
    await button(face,"대기열").click();
    await button(face,"메모").click();
    await expect(field).toHaveValue("피아노 시작");
    await button(face,"+5초").click();
    await button(face,"0:46 저장").click();
    await button(face,"피아노 시작 메모 수정").click();
    await field.fill("피아노 독주");
    await face.screenshot({path:info.outputPath("queue-note.png")});
    await button(face,"0:46 수정").click();
    await button(face,"피아노 독주 메모 삭제").click();
    await button(face,"되돌리기").click();
    await button(face,"0:46 · 피아노 독주").click();
    await expect.poll(()=>page.evaluate(()=>globalThis.testPlayer.at)).toBe(46);
    await button(face,"가사").click();
    const search=face.getByLabel("가사 검색");
    await search.fill("ㅈㅈㅎ");
    await expect(face.locator(".qf-lines button")).toHaveCount(1);
    await face.locator(".qf-lines button").click();
    await expect(search).toHaveValue("");
    await expect(face.locator(".qf-lines [aria-current=true]")).toContainText("잔잔한 바다");
    await expect.poll(()=>page.evaluate(()=>globalThis.testPlayer.at)).toBe(11);
  });
});

test("queue face · undo batch editing, pause and adjust volume while viewing notes",async({page})=>{
  const face=await queueWidget(page);
  await button(face,"여러 곡 선택").click();
  const dialog=page.getByRole("dialog",{name:"대기열 일괄 편집"});
  await dialog.getByLabel("비 오는 밤 선택").check();
  await dialog.getByLabel("산책 선택").check();
  await button(dialog,"선택 제거").click();
  const rows=face.locator(".qf-song b");
  await expect(rows).toHaveText(["바다 소리","여름"]);
  await button(face,"되돌리기").click();
  await expect(rows).toHaveCount(4);
  await button(face,"메모").click();
  await button(face,"현재 곡 일시정지").click();
  await face.getByRole("slider",{name:"음량"}).fill("26");
  await button(face,"재생 화면으로").click();
  await expect(page.getByRole("slider",{name:"음량",exact:true})).toHaveValue("26");
  await expect(button(page.locator(".music-widget"),"재생")).toBeVisible();
});

test("queue face · long queue capacity, last track navigation and phone controls",async({page},info)=>{
  await page.emulateMedia({colorScheme:"dark"});
  const face=await queueWidget(page,199);
  const rows=face.locator(".qf-song b");
  await expect(rows).toHaveCount(199);
  await button(face,"여러 곡 추가").click();
  const dialog=page.getByRole("dialog",{name:"여러 곡 추가"});
  await dialog.getByLabel("음악 링크 목록").fill("https://youtu.be/ABCDEFGHIJK 새벽\nhttps://youtu.be/ABCDEFGHIJ2 햇빛");
  await expect(button(dialog,"끝에 추가 · 2")).toBeDisabled();
  await button(dialog,"남은 자리만큼 선택").click();
  await button(dialog,"끝에 추가 · 1").click();
  await expect(rows).toHaveCount(200);
  await button(face,"바다 소리 일시정지").press("End");
  await expect(button(face,"새벽 재생")).toBeFocused();
  await button(face,"새벽 다음에 재생").click();
  await expect(rows.nth(1)).toHaveText("새벽");
  await expect(rows.last()).toHaveText("곡 199");
  await expect(button(face,"새벽 재생")).toBeInViewport();
  await button(face,"재생 화면으로").click();
  await button(page,"캘린더").click();
  await button(page.locator(".player-rail"),"대기열 편집").click();
  await page.setViewportSize({width:360,height:780});
  const phone=page.getByRole("dialog",{name:"음악",exact:true});
  await phone.getByLabel("대기열 검색").fill("새벽");
  await expect(phone.locator(".qf-song b")).toHaveText("새벽");
  await button(phone,"새벽 순서 편집").click();
  await expect(button(phone,"전체에서 보기")).toBeInViewport();
  await expect(button(phone,"재생 화면으로")).toBeHidden();
  await phone.screenshot({path:info.outputPath("queue-phone.png")});
  for(const region of [phone,phone.locator(".cp-tabs"),phone.locator(".qf-tools")])
    expect(await region.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await button(phone,"전체에서 보기").click();
  await expect(button(phone,"새벽 재생")).toBeFocused();
  await button(phone,"여러 곡 추가").click();
  await dialog.getByLabel("음악 링크 목록").fill("https://youtu.be/ABCDEFGHIJ2 햇빛");
  await expect(button(dialog,"끝에 추가 · 1")).toBeDisabled();
  await expect(dialog).toContainText("기존 곡은 유지됩니다.");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(rows).toHaveCount(200);
});

test("queue face · music app previews pasted lines without a remote search and restores a cleared queue",async({page})=>{
  await page.route("https://i.ytimg.com/**",r=>r.abort());
  await replace(page,"music/youtube",{connected:true});
  await replace(page,"hub/wave/music-shelf",{lists:[],selected:"",discover:false});
  let calls=0;
  await page.route("**/api/music/search",r=>{calls++;return r.fulfill({json:[]});});
  await page.goto("/?app=music");
  await page.getByLabel("YouTube 음악 검색").evaluate(el=>{
    const dt=new globalThis.DataTransfer();
    dt.setData("text/plain","https://youtu.be/ABCDEFGHIJK 새벽\nhttps://youtu.be/ABCDEFGHIJ2 햇빛");
    el.dispatchEvent(new globalThis.ClipboardEvent("paste",{clipboardData:dt,cancelable:true,bubbles:true}));
  });
  const dialog=page.getByRole("dialog",{name:"여러 곡 추가"});
  await button(dialog,"끝에 추가 · 2").click();
  const songs=page.locator(".music-list .track-copy strong");
  await expect(songs).toHaveText(["새벽","햇빛"]);
  await button(page,"목록 비우기").click();
  await expect(songs).toHaveCount(0);
  await button(page,"되돌리기").click();
  await expect(songs).toHaveText(["새벽","햇빛"]);
  expect(calls).toBe(0);
});

test("queue face · dragging a song reorders the queue without moving the widget or restarting playback",async({page})=>{
  const face=await queueWidget(page);
  const iframe=page.locator(".yt-frame iframe");
  await iframe.evaluate(el=>el.dataset.originalFrame="1");
  const tile=page.locator(".home-tile[data-tile=music]");
  const box=await tile.boundingBox();
  await button(face,"여름 재생").dragTo(button(face,"비 오는 밤 재생"));
  await expect(face.locator(".qf-song b")).toHaveText(["바다 소리","여름","비 오는 밤","산책"]);
  await expect(iframe).toHaveAttribute("data-original-frame","1");
  expect(await tile.boundingBox()).toEqual(box);
  await button(face,"되돌리기").click();
  await expect(face.locator(".qf-song b")).toHaveText(["바다 소리","비 오는 밤","여름","산책"]);
});

test("queue face · failed memo save leaves the text and time available for retry",async({page})=>{
  await withSettings(page,async()=>{
    const face=await queueWidget(page);
    await button(face,"메모").click();
    const field=face.getByLabel("재생 시점 메모");
    await field.fill("다시 저장할 구간");
    let reject=true;
    await page.route("**"+path,route=>{
      if(reject&&["PUT","PATCH"].includes(route.request().method()))
        return route.fulfill({status:503,json:{detail:"일시적으로 저장할 수 없습니다."}});
      return route.continue();
    });
    await button(face,"0:41 저장").click();
    await expect(face.getByRole("alert")).toContainText("다시 시도");
    await expect(field).toHaveValue("다시 저장할 구간");
    reject=false;
    await field.fill("다시 저장할 구간 수정");
    await page.evaluate(()=>globalThis.testPlayer.at=65);
    await button(face,"0:41 저장").click();
    await expect(button(face,"0:41 · 다시 저장할 구간 수정")).toBeVisible();
    await expect(field).toHaveValue("");
    expect(await page.evaluate(()=>Object.keys(sessionStorage).some(k=>k.startsWith("dock:unsaved:")&&k.endsWith(":companion")))).toBe(false);
  });
});

const agendaDay="2032-06-16";
const agendaEvent=(id,title,time,minutes,options={})=>({id,title,time,minutes,day:agendaDay,repeat:"한 번",...options});
const agendaRows=[
  agendaEvent("review","디자인 리뷰","09:00",60,{place:"스튜디오"}),
  agendaEvent("build","배포 점검","09:30",60),
  agendaEvent("sync","팀 회의","10:00",60,{repeat:"매주",exceptions:{
    "2032-06-23":{title:"제품 회의",time:"11:30",minutes:45,place:"강당"},
    "2032-06-30":null,
  }}),
  agendaEvent("qa","테스트 정리","11:00",30),
];
async function agendaFixture(page,records=agendaRows){
  await replace(page,"workspace/calendar",{records});
  await page.goto("/?app=calendar&day="+agendaDay+"&record=review");
  await expect(page.locator(".day-event[data-selected=true]").first()).toContainText("디자인 리뷰");
  const agenda=page.locator(".ds-agenda").first();
  await expect(agenda.locator("nav")).toBeVisible();
  return agenda;
}

test("calendar desk · overlapping meetings, keyboard scheduling, zoom and mobile week fit",async({page},info)=>{
  await page.emulateMedia({colorScheme:"dark"});
  const agenda=await agendaFixture(page);
  await button(agenda,"일간").click();
  const blocks=agenda.locator(".ds-event");
  await expect(blocks).toHaveCount(4);
  await agenda.screenshot({path:info.outputPath("agenda-timeline.png")});
  const sizes=await blocks.evaluateAll(nodes=>nodes.map(el=>({left:el.offsetLeft,width:el.offsetWidth,height:el.offsetHeight})));
  expect(sizes[1].left).toBeGreaterThanOrEqual(sizes[0].width-1);
  expect(sizes[2].left).toEqual(sizes[0].left);
  expect(sizes[3].width).toBeGreaterThan(sizes[2].width);
  await button(agenda,"시간표 확대").click();
  await expect.poll(()=>blocks.first().evaluate(el=>el.offsetHeight)).toBe(120);
  const cursor=agenda.locator(".ag-keyslot");
  await cursor.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const form=page.getByRole("dialog",{name:"일정 추가"});
  await expect(form.getByLabel("시작 시간")).toHaveValue("09:15");
  await expect(form.getByLabel("시작 날짜")).toHaveValue(agendaDay);
  await expect(form.locator(".schedule-preview")).toContainText("디자인 리뷰");
  await button(form,"닫기").click();
  await page.setViewportSize({width:360,height:800});
  await button(agenda,"주간").click();
  await expect(agenda.locator(".ds-day")).toHaveCount(7);
  await expect(agenda.locator(".ds-day>button[aria-pressed=true]")).toBeInViewport();
  await agenda.screenshot({path:info.outputPath("agenda-week-mobile.png")});
  expect(await agenda.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await button(page,"북마크").first().click();
  await button(page,"캘린더").first().click();
  await expect(button(agenda,"주간")).toHaveAttribute("aria-pressed","true");
});

test("calendar desk · search recurring exceptions and skip dates, keyboard jump and narrow layout",async({page},info)=>{
  const agenda=await agendaFixture(page);
  await button(agenda,"월간").click();
  await button(agenda,"일정 찾기").click();
  const dialog=page.getByRole("dialog",{name:"일정 찾기"});
  const query=dialog.getByLabel("일정 및 할 일 검색");
  await expect(query).toBeFocused();
  await dialog.screenshot({path:info.outputPath("agenda-search.png")});
  await query.fill("회의");
  await expect(dialog.locator(".agenda-result")).toHaveCount(2);
  await expect(dialog).not.toContainText("2032-06-30");
  await query.fill("ㅈㅍ 강당");
  await expect(dialog.locator(".agenda-result")).toHaveCount(1);
  await page.setViewportSize({width:360,height:760});
  await dialog.screenshot({path:info.outputPath("agenda-search-mobile.png")});
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await query.press("ArrowDown");
  await expect(dialog.locator(".agenda-result")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(button(agenda,"목록")).toHaveAttribute("aria-pressed","true");
  await expect(page.locator(".day-event[data-selected=true]").first()).toContainText("제품 회의");
});

test("calendar desk · drag a free slot, attach and undo a bookmark, save the selected time once",async({page},info)=>{
  await page.route("**/api/portal",async route=>{
    const data=await (await route.fetch()).json();
    const first=data.tabs[0].categories[0];
    first.links=[{...first.links[0],name:"프로젝트 회의",url:"https://example.org/meet"}];
    return route.fulfill({json:data});
  });
  const endpoint="/api/workspace/calendar";
  await withBook(page,endpoint,async read=>{
    const initial=await read();
    expect((await page.request.put(endpoint,{headers,data:{revision:initial.revision,records:[agendaRows[0]]}})).status()).toBe(200);
    await page.goto("/?app=calendar&day="+agendaDay+"&record=review");
    const agenda=page.locator(".ds-agenda").first();
    await expect(agenda.locator("nav")).toBeVisible();
    await button(agenda,"일간").click();
    await expect(agenda.locator(".ds-event")).toContainText("디자인 리뷰");
    const before=await read();
    const pane=agenda.locator(".ds-time-scroll");
    await pane.scrollIntoViewIfNeeded();
    await pane.evaluate(el=>el.scrollTop=570);
    const rect=await agenda.locator(".ag-track").boundingBox();
    const x=rect.x+rect.width/2;
    await page.mouse.move(x,rect.y+615);
    await page.mouse.down();
    await page.mouse.move(x,rect.y+660,{steps:5});
    await expect(agenda.locator(".ag-selection")).toContainText("10:15 – 11:00");
    await page.mouse.up();
    const form=page.getByRole("dialog",{name:"일정 추가"});
    await expect(form.getByLabel("시작 시간")).toHaveValue("10:15");
    await expect(form.getByLabel("소요 시간")).toHaveValue("45");
    await form.getByLabel("장소",{exact:true}).fill("회의실 B");
    await button(form,"북마크 연결").click();
    const search=form.getByLabel("일정에 연결할 북마크 검색");
    await search.fill("ㅍㄹㅈㅌ");
    await expect(form.locator(".ag-links button")).toHaveCount(1);
    await form.screenshot({path:info.outputPath("agenda-bookmark.png")});
    await search.press("Enter");
    await expect(form.getByLabel("일정 이름")).toHaveValue("프로젝트 회의");
    await expect(form.getByLabel("장소",{exact:true})).toHaveValue("회의실 B https://example.org/meet");
    await form.getByLabel("일정 이름").fill("검토 회의");
    await button(form,"되돌리기").click();
    await expect(form.getByLabel("일정 이름")).toHaveValue("검토 회의");
    await expect(form.getByLabel("장소",{exact:true})).toHaveValue("회의실 B");
    await button(form,"북마크 연결").click();
    await form.locator(".ag-links button").first().click();
    expect((await read()).revision).toBe(before.revision);
    await button(form,"저장").click();
    await expect(form).toBeHidden();
    const {records}=await read();
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({title:"검토 회의",day:agendaDay,place:"회의실 B https://example.org/meet",time:"10:15",minutes:45});
  });
});

test("calendar desk · a midnight continuation opens its source date",async({page})=>{
  const agenda=await agendaFixture(page,[agendaRows[0],agendaEvent("late","야간 점검","23:45",60,{day:"2032-06-15"})]);
  await button(agenda,"일간").click();
  const late=agenda.locator(".ds-event[data-continued=true]");
  await expect(late).toContainText("야간 점검");
  await late.click();
  const form=page.getByRole("dialog",{name:"일정 수정"});
  await expect(form.getByLabel("날짜")).toHaveValue("2032-06-15");
  await expect(form.getByLabel("시작")).toHaveValue("23:45");
  await expect(form.getByLabel("소요 시간")).toHaveValue("60");
});

test("calendar desk · drop a task into a time slot, keep the task and open its search result",async({page})=>{
  await replace(page,"today?reading_version=true",{tasks:[{id:"work530",name:"원고 제출",due:agendaDay,done:false}]});
  const agenda=await agendaFixture(page);
  const task=page.getByRole("checkbox",{name:"원고 제출",exact:true});
  await expect(task).not.toBeChecked();
  await button(agenda,"일간").click();
  const pane=agenda.locator(".ds-time-scroll");
  await pane.evaluate(el=>el.scrollTop=720);
  const data=await page.evaluateHandle(()=>new globalThis.DataTransfer());
  await task.locator("xpath=ancestor::div[contains(@class,'entry task')]").dispatchEvent("dragstart",{dataTransfer:data});
  const target=agenda.locator(".ag-track");
  const rect=await target.boundingBox();
  const drop={dataTransfer:data,clientX:rect.x+70,clientY:rect.y+780};
  await target.dispatchEvent("dragover",drop);
  await expect(agenda.locator(".ag-selection")).toHaveText("13:00 – 14:00");
  await target.dispatchEvent("drop",drop);
  const form=page.getByRole("dialog",{name:"일정 추가",exact:true});
  await expect(form.getByLabel("일정 이름")).toHaveValue("원고 제출");
  await expect(form.getByLabel("시작 시간")).toHaveValue("13:00");
  await button(form,"닫기").click();
  await expect(task).not.toBeChecked();
  await button(agenda,"일정 찾기").click();
  const picker=page.getByRole("dialog",{name:"일정 찾기"});
  await button(picker,"할 일").click();
  await expect(picker.locator(".agenda-result")).toHaveCount(1);
  await picker.locator(".agenda-result").click();
  await expect(page.locator(".today-dialog input[name=name]")).toHaveValue("원고 제출");
  await data.dispose();
});

test("calendar desk · date validation and bookmarked links in a narrow editing window",async({page})=>{
  await page.setViewportSize({width:374,height:784});
  const agenda=await agendaFixture(page);
  await button(agenda,"일정 찾기").click();
  const search=page.getByRole("dialog",{name:"일정 찾기"});
  await search.getByLabel("검색 종료일").fill("2035-06-04");
  await expect(search.getByRole("alert")).toContainText("366");
  await button(search,"7일").click();
  await expect(search.getByRole("alert")).toHaveCount(0);
  await expect(search.locator(".agenda-result")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await button(agenda,"일간").click();
  await agenda.locator(".ds-event").first().click();
  const form=page.getByRole("dialog",{name:"일정 수정"});
  await button(form,"북마크 연결").click();
  const first=form.locator(".ag-links button").first();
  const url=await first.getAttribute("title");
  await first.click();
  await expect(form.getByLabel("장소",{exact:true})).toHaveValue("스튜디오 "+url);
  await button(form,"되돌리기").click();
  await expect(form.getByLabel("장소",{exact:true})).toHaveValue("스튜디오");
  expect(await form.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});

test.describe("calendar desk · touch",()=>{
  test.use({hasTouch:true,viewport:{width:390,height:844}});
  test("tap a blank hour and cancel without creating a record",async({page})=>{
    const agenda=await agendaFixture(page);
    await button(agenda,"일간").tap();
    const pane=agenda.locator(".ds-time-scroll");
    await pane.scrollIntoViewIfNeeded();
    await pane.evaluate(el=>el.scrollTop=720);
    const rect=await agenda.locator(".ag-track").boundingBox();
    await page.touchscreen.tap(rect.x+75,rect.y+780);
    const form=page.getByRole("dialog",{name:"일정 추가",exact:true});
    await expect(form.getByLabel("시작 시간")).toHaveValue("13:00");
    await expect(form.getByLabel("소요 시간")).toHaveValue("60");
    await button(form,"닫기").tap();
    await expect(agenda.locator(".ds-event")).toHaveCount(4);
  });
});

test("reading desk · review search saves only new links then opens the live list",async({page},info)=>{
  await selectionSample(page,async({dialog,input,portal})=>{
    const links=(await portal())[0].categories[0].links.filter(l=>l.url.includes("search-pick.example.test/guide/"));
    const current=async()=> (await page.request.get("/api/today?reading_version=true")).json();
    const before=await current();
    const pending=[];
    page.on("request",r=>{ if (r.url().endsWith("/today/later/save")) pending.push(r.postDataJSON().ids); });
    try {
      await button(dialog,"여러 개 선택").click();
      await input.fill("자료실 배포 문서");
      await dialog.getByRole("option").first().click();
      await input.fill("자료실 작업 노트");
      await dialog.getByRole("option").first().click();
      await button(dialog,"선택 확인 · 2").click();
      await button(dialog,"나중에 보기 · 2").click();
      await expect(button(dialog,"나중에 보기 열기")).toBeEnabled();
      expect(pending).toHaveLength(1);
      const saved=await current();
      expect(saved.saved).toEqual([...pending[0], ...before.saved]);
      await button(dialog,"계속 선택").click();
      await input.fill("자료실 서버 설정");
      await dialog.getByRole("option").first().click();
      await button(dialog,"선택 확인 · 3").click();
      await expect(button(dialog,"나중에 보기 · 1")).toBeEnabled();
      await dialog.screenshot({path:info.outputPath("reader-search.png")});
      await button(dialog,"나중에 보기 · 1").click();
      await button(dialog,"나중에 보기 열기").click();
      const area=page.locator(".today-workspace.single");
      await expect(area.locator(".entry.reading").first()).toContainText("자료실 서버 설정");
      const updated=await current();
      expect(updated.saved).toEqual([...pending[1], ...saved.saved]);
      for(const id of saved.saved) expect(updated.later_saved_at[id]).toEqual(saved.later_saved_at[id]);
      const term=area.getByLabel("나중에 보기 검색");
      await term.press("ArrowDown");
      await expect(area.locator(".reading a").first()).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(area.locator(".reading a").nth(1)).toBeFocused();
      await page.keyboard.press("Control+Enter");
      await expect(page.locator('.bookmark-browser a[title="자료실 배포 문서"]')).toBeFocused();
    } finally {
      for (const id of pending.flat()) if (links.some(l=>l.id===id))
        await page.request.delete("/api/today/later/"+id,{headers});
    }
  });
});

test("reading desk · cross-filter pickup, review, scope guard, Markdown and undo fit mobile",async({page},info)=>{
  await page.addInitScript(()=>{
    globalThis.localStorage.setItem("catppuccindock:theme","mocha");
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{globalThis.lastCopy=text;}}});
  });
  const current=async()=> (await page.request.get("/api/today?reading_version=true")).json();
  const before=await current();
  const {tabs}=await (await page.request.get("/api/portal")).json();
  const choices=tabs.flatMap(t=>t.categories.flatMap(c=>c.links)).filter(l=>!before.saved.includes(l.id));
  const distinct=[...new Map(choices.map(link=>[new URL(link.url).hostname,link])).values()].slice(0,4);
  const [a,b,c,d]=distinct;
  const ids=distinct.map(l=>l.id);
  try {
    await page.goto("/");
    await button(page,"캘린더").click();
    await button(page,"나중에 보기 목록 열기").click();
    const area=page.locator(".today-workspace.single");
    await button(area,"북마크에서 고르기").click();
    const picker=page.locator("dialog.shelf-dialog");
    await button(picker,"여러 개 담기").click();
    for(const link of distinct) {
      await picker.getByRole("searchbox").fill(link.url);
      await button(picker,link.name+" 담기 선택").click();
    }
    await button(picker,"선택만 보기").click();
    await expect(picker.locator(".shelf-candidate")).toHaveCount(4);
    await picker.screenshot({path:info.outputPath("reader-picker.png")});
    await button(picker,"4개 담기").click();
    await expect(picker).toBeHidden();
    const doc=await current();
    expect(doc.saved).toEqual([...ids,...before.saved]);
    const entry=l=>area.locator('.entry.reading[data-bookmark-id="'+l.id+'"]');
    await expect(entry(a).locator("time")).toHaveText("오늘");
    await area.screenshot({path:info.outputPath("reader-saved.png")});
    await button(area,"필터").click();
    await area.getByLabel("저장 기간").selectOption("month");
    await expect(entry(d)).toHaveCount(0);
    await area.getByLabel("저장 기간").selectOption("week");
    await expect(entry(d)).toBeVisible();
    await area.getByLabel("저장한 사이트").selectOption(new URL(b.url).hostname);
    await expect(entry(b)).toBeVisible();
    await expect(entry(c)).toHaveCount(0);
    await button(area,"필터 초기화").click();
    await area.screenshot({path:info.outputPath("reader-list.png")});
    await button(area,"필터").click();
    await button(area,"여러 개 선택").click();
    const search=area.getByLabel("나중에 보기 검색");
    await search.fill(a.url);
    await entry(a).locator("input").check();
    await search.fill(c.url);
    await entry(c).locator("input").check();
    await expect(area).toContainText("검색 밖 선택 1");
    await page.setViewportSize({width:390,height:844});
    await area.screenshot({path:info.outputPath("reader-mobile.png")});
    expect(await area.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy();
    await button(area,"2개 읽음 처리").click();
    await expect(page.locator(".at-confirm")).toContainText("검색 밖 선택 1");
    await button(page.locator(".at-confirm"),"취소").click();
    await button(area,"선택만 보기").click();
    await expect(area.locator(".entry.reading")).toHaveCount(2);
    await button(area,"Markdown 복사").click();
    expect(await page.evaluate(()=>globalThis.lastCopy)).toContain(a.url);
    await button(area,"2개 읽음 처리").click();
    await button(area,"읽음 처리 실행 취소").click();
    await expect.poll(current).toEqual(doc);
    await button(area,"여러 개 선택").click();
    await entry(a).locator("input").check();
    await entry(d).locator("input").click({modifiers:["Shift"]});
    await expect(button(area,"4개 읽음 처리")).toBeEnabled();
    await search.fill(c.url);
    await button(area,"검색 밖 선택 해제").click();
    await expect(button(area,"1개 읽음 처리")).toBeEnabled();
  } finally {
    for (const id of ids) await page.request.delete("/api/today/later/"+id,{headers});
  }
});

test("reading desk · long lists keep actions reachable and search scopes follow membership",async({page},info)=>{
  const {tabs}=await (await page.request.get("/api/portal")).json();
  const doc=await (await page.request.get("/api/today?reading_version=true")).json();
  const links=tabs.flatMap(t=>t.categories.flatMap(c=>c.links)).filter(l=>!doc.saved.includes(l.id)).slice(0,24);
  const ids=links.map(l=>l.id);
  const save=await page.request.post("/api/today/later/save",{headers,data:{ids,revision:doc.later_revision}});
  expect(save.ok()).toBeTruthy();
  try {
    await page.goto("/");
    await button(page,"검색 열기").click();
    await button(page,"북마크 필터").click();
    const dialog=page.locator("dialog.portal-search");
    const scope=dialog.getByLabel("검색 대상",{exact:true});
    await scope.selectOption("later");
    await expect(dialog.locator(".search-bookmark").first()).toContainText(links[0].name);
    await scope.selectOption("unsaved");
    await expect(dialog.locator(".search-bookmark").filter({hasText:links[0].url})).toHaveCount(0);
    await page.keyboard.press("Escape");
    await button(page,"캘린더").click();
    await button(page,"나중에 보기 목록 열기").click();
    const area=page.locator(".today-workspace.single");
    await button(area,"필터").click();
    await button(area,"여러 개 선택").click();
    await button(area,"결과 전체 선택").click();
    const done=area.locator(".queue-done");
    for(const width of [1280,980,390,320]) {
      await page.setViewportSize({width,height:width>500 ? 840 : 700});
      const item=area.locator(".entry.reading").last();
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeInViewport({ratio:.94});
      await expect(done).toBeInViewport({ratio:.98,timeout:2200});
      expect(await area.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
      if(width===390) await page.screenshot({path:info.outputPath("reader-scroll.png")});
    }
  } finally {
    for(const id of ids) await page.request.delete("/api/today/later/"+id,{headers});
  }
});

test("reading desk · batch pickup survives a conflicting save and a saved scope follows later changes",async({page})=>{
  const get=async path=>(await page.request.get("/api/"+path)).json();
  const current=()=>get("today?reading_version=true");
  const {tabs}=await get("portal");
  const before=await current();
  const [a,b,c]=tabs.flatMap(t=>t.categories.flatMap(c=>c.links)).filter(l=>!before.saved.includes(l.id));
  const {prefs}=await get("hub/plus");
  const scopeName="읽을 링크 확인";
  try {
    await page.goto("/");
    await button(page,"캘린더").click();
    await button(page,"북마크에서 고르기").click();
    const picker=page.locator("dialog.shelf-dialog");
    await button(picker,"여러 개 담기").click();
    for(const link of [a,b]) await button(picker,link.name+" 담기 선택").first().click();
    await page.request.put("/api/today/later/"+c.id,{headers,data:{}});
    await button(picker,"2개 담기").click();
    await expect(picker.getByRole("alert")).toContainText("목록이 바뀌었습니다");
    expect((await current()).saved).toEqual([c.id,...before.saved]);
    await button(picker,"선택만 보기").click();
    await expect(picker.locator(".shelf-candidate")).toHaveCount(2);
    await button(picker,"2개 담기").click();
    await expect(picker).toBeHidden();
    expect((await current()).saved).toEqual([a.id,b.id,c.id,...before.saved]);
    await button(page,"검색 열기").click();
    await button(page,"북마크 필터").click();
    const scope=page.locator(".search-scopes");
    await scope.getByLabel("검색 대상",{exact:true}).selectOption("later");
    await button(scope,"필터 저장").click();
    await scope.getByLabel("필터 이름").fill(scopeName);
    await button(scope,"조건 저장").click();
    await expect(scope.getByRole("status")).toContainText("저장했습니다");
    await page.request.delete("/api/today/later/"+a.id,{headers});
    await page.reload();
    await button(page,"검색 열기").click();
    await button(page,"북마크 필터").click();
    await scope.getByLabel("저장한 필터").selectOption({label:scopeName});
    await expect(scope.getByLabel("검색 대상",{exact:true})).toHaveValue("later");
    await expect(page.locator(".search-bookmark").first()).toContainText(b.name);
    await button(scope,"저장한 필터 삭제").click();
    await expect(scope.getByRole("status")).toContainText("삭제했습니다");
  } finally {
    for (const link of [a,b,c]) await page.request.delete("/api/today/later/"+link.id,{headers});
    const live=(await get("hub/plus")).prefs;
    if (Object.values(live.searches).some(s=>s.name===scopeName)) {
      await page.request.put("/api/hub/plus",{headers,data:{...prefs,revision:live.revision}});
    }
  }
});

test("reading desk · large results respect both batch limits and allow a Markdown download",async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:undefined}));
  await page.route("**/api/portal",async route=>{
    const data=await (await route.fetch()).json();
    const category=data.tabs[0].categories[0];
    category.links=Array.from({length:620},(_,i)=>({
      ...category.links[0],id:"read-"+i,name:"참고자료 "+i,url:"https://reading.example.test/"+i,position:i,
    }));
    await route.fulfill({json:data});
  });
  await page.route("**/api/today?reading_version=true",async route=>{
    const saved=Array.from({length:105},(_,i)=>"read-"+i);
    const times=Object.fromEntries(saved.map((id,i)=>[id,Date.now()/1000-(i>=100?35:0)*86400]));
    await route.fulfill({json:{tasks:[],saved,later_revision:"a".repeat(64),later_saved_at:times}});
  });
  await page.goto("/");
  await button(page,"캘린더").click();
  await button(page,"나중에 보기 목록 열기").click();
  const area=page.locator(".today-workspace.single");
  await button(area,"필터").click();
  await area.getByLabel("저장 기간").selectOption("month");
  await expect(area.locator(".entry.reading")).toHaveCount(5);
  await button(area,"필터 초기화").click();
  await button(area,"여러 개 선택").click();
  await button(area,"앞 100개 선택").click();
  await expect(area.locator(".reading input:checked")).toHaveCount(100);
  await expect(button(area,"100개 읽음 처리")).toBeEnabled();
  const downloading=page.waitForEvent("download");
  await button(area,"Markdown 복사").click();
  expect((await downloading).suggestedFilename()).toBe("reading-list.md");
  await button(area,"결과 선택 해제").click();
  await expect(button(area,"0개 읽음 처리")).toBeDisabled();
  await button(area,"취소").click();
  await button(area,"북마크에서 고르기").click();
  const picker=page.locator("dialog.shelf-dialog");
  await button(picker,"여러 개 담기").click();
  await picker.getByRole("searchbox").fill("참고자료");
  await button(picker,"결과 전체 선택").click();
  await expect(button(picker,"500개 담기")).toBeEnabled();
  await expect(picker).toContainText("한 번에 500개까지 선택");
  await button(picker,"결과 선택 해제").click();
  await expect(button(picker,"0개 담기")).toBeDisabled();
});

async function recoveryFixture(page,run) {
  const api=async(method,path,data)=>{
    const response=await page.request.fetch("/api/"+path,{method,headers,data});
    expect(response.ok(),path+" HTTP "+response.status()).toBeTruthy();
    return response.json();
  };
  const tabs=(await api("GET","portal")).tabs;
  const origin=await api("POST","categories",{tab_id:tabs[0].id,name:"복구 자료함",position:91});
  const target=tabs[1].categories[0];
  const names=["네트워크 설계","서버 문서","작업 노트","도서관"];
  const links=[];
  const purge=async id=>{await page.request.delete("/api/trash/"+id,{headers});};
  try {
    for(const [i,name] of names.entries()) links.push(await api("POST","bookmarks",{
      category_id:origin.id,name,position:i,url:"https://docs.example.test/hidden-path/"+i+"?private=never-show",
    }));
    await run({origin,target,api,links,names,purge});
  } finally {
    const live=await api("GET","portal");
    const groups=live.tabs.flatMap(t=>t.categories);
    for(const c of groups) {
      if(c.id===origin.id) await purge((await api("DELETE","categories/"+origin.id)).trash_id);
      else for(const link of c.links) if(links.some(l=>l.id===link.id))
        await purge((await api("DELETE","bookmarks/"+link.id)).trash_id);
    }
    const rows=(await api("GET","trash/links")).rows;
    for(const id of new Set(rows.filter(r=>links.some(l=>l.id===r.id)).map(r=>r.entry))) await purge(id);
  }
}

test("link recovery · dock edit finds nested bookmarks and restores just the selected links elsewhere",async({page},info)=>{
  await page.addInitScript(()=>globalThis.localStorage.setItem("catppuccindock:theme","mocha"));
  await recoveryFixture(page,async({api,origin,target,links,names})=>{
    await api("PUT","today/later/"+links[0].id,{});
    const id=(await api("DELETE","categories/"+origin.id)).trash_id;
    await page.goto("/");
    await button(page,"화면 순서 편집").click();
    await expect(button(page,"북마크 복구")).toBeInViewport();
    await page.setViewportSize({width:390,height:720});
    await expect(button(page,"북마크 복구")).toBeInViewport();
    await page.setViewportSize({width:1440,height:900});
    await button(page,"북마크 복구").click();
    const dialog=page.getByRole("dialog",{name:"북마크 복구",exact:true});
    const term=dialog.getByLabel("복구할 북마크 검색");
    await term.fill("ㅂㄱ ㅈㄹㅎ");
    await expect(dialog.locator(".recovery-link")).toHaveCount(4);
    await expect(dialog).not.toContainText("never-show");
    await dialog.getByLabel(names[0]+" 복구 선택").check();
    await dialog.getByLabel(names[2]+" 복구 선택").check();
    await dialog.screenshot({path:info.outputPath("recovery-find.png")});
    await term.fill("서버");
    await expect(dialog).toContainText("검색 밖 선택 2");
    await button(dialog,"선택 검토 · 2").click();
    await expect(button(dialog,"2개 복원")).toBeDisabled();
    await dialog.getByLabel("복원 위치").selectOption(target.id);
    await dialog.screenshot({path:info.outputPath("recovery-review.png")});
    await button(dialog,"2개 복원").click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("status").filter({hasText:"2개 링크를 복구했습니다."})).toBeVisible();
    await button(page,"위치 보기").click();
    await expect(page.locator(".startpage-content:not([inert]) h1").first()).toHaveText((await api("GET","portal")).tabs[1].name);
    const remaining=(await api("GET","trash/links")).rows.filter(r=>r.entry===id);
    expect(remaining.map(r=>r.name)).toEqual([names[1],names[3]]);
    expect((await api("GET","today")).saved).toContain(links[0].id);
    await api("POST","trash/"+id+"/restore");
    const categories=(await api("GET","portal")).tabs.flatMap(t=>t.categories);
    expect(categories.find(c=>c.id===origin.id).links.map(l=>l.name)).toEqual([names[1],names[3]]);
    expect(categories.find(c=>c.id===target.id).links.map(l=>l.id)).toContain(links[2].id);
  });
});

test("link recovery · settings review is scoped, handles a stale entry and reopens on mobile",async({page},info)=>{
  await recoveryFixture(page,async({api,links,names})=>{
    const first=await api("POST","bookmark-tools/bulk",{action:"delete",ids:links.slice(0,3).map(l=>l.id)});
    const second=await api("DELETE","bookmarks/"+links[3].id);
    await page.setViewportSize({width:360,height:720});
    await page.goto("/admin/?section=trash");
    await button(page,"북마크 3개 삭제 링크 고르기").first().click();
    const dialog=page.locator("dialog.link-recovery");
    await expect(dialog.locator(".recovery-link")).toHaveCount(3);
    await dialog.getByLabel(names[0]+" 복구 선택").check();
    await dialog.getByLabel(names[2]+" 복구 선택").click({modifiers:["Shift"]});
    await expect(button(dialog,"선택 검토 · 3")).toBeEnabled();
    await dialog.screenshot({path:info.outputPath("recovery-mobile.png")});
    expect(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1)).toBeTruthy();
    await button(dialog,"이 기록만").click();
    await dialog.getByLabel(names[3]+" 복구 선택").check();
    await button(dialog,"선택 검토 · 4").click();
    await api("POST","trash/"+second.trash_id+"/restore");
    await button(dialog,"4개 복원").click();
    await expect(dialog.getByRole("alert")).toContainText("다시 불러오세요");
    expect((await api("GET","trash/links")).rows.filter(r=>r.entry===first.undo_id)).toHaveLength(3);
    await button(dialog,"다시 불러오기").click();
    await button(dialog,"선택 검토 · 3").click();
    await button(dialog,"3개 복원").click();
    await expect(dialog).toBeHidden();
    await expect(page.locator(".form-notice")).toContainText("3개 링크를 복구했습니다.");
    await button(page,"북마크 복구").click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(3,3);
    await expect(dialog).toBeHidden();
  });
});

test("link recovery · reverse one move and restore one read without consuming their siblings",async({page},info)=>{
  await recoveryFixture(page,async({api,origin,target,links,names})=>{
    const ids=links.slice(0,3).map(l=>l.id);
    const move=await api("POST","bookmark-tools/bulk",{action:"move",ids,category_id:target.id});
    for (const id of ids) await api("PUT","today/later/"+id,{});
    const revision=(await api("GET","today?reading_version=true")).later_revision;
    const read=await api("POST","today/later/read",{ids,revision});
    await page.goto("/admin/?section=trash");
    const dialog=page.locator("dialog.link-recovery");
    await button(page,"북마크 복구").click();
    await dialog.getByRole("button",{name:/이동 기록/}).click();
    await dialog.getByLabel(names[0]+" 복구 선택").check();
    await button(dialog,"선택 검토 · 1").click();
    await dialog.screenshot({path:info.outputPath("recovery-move.png")});
    await button(dialog,"1개 이동 취소").click();
    await expect(dialog).toBeHidden();
    expect((await api("GET","bookmarks/"+ids[0])).category_id).toBe(origin.id);
    expect((await api("GET","bookmarks/"+ids[1])).category_id).toBe(target.id);
    await button(page,"북마크 복구").click();
    await dialog.getByRole("button",{name:/읽음 처리/}).click();
    await dialog.getByLabel(names[1]+" 복구 선택").check();
    await button(dialog,"선택 검토 · 1").click();
    await button(dialog,"1개 다시 담기").click();
    await expect(dialog).toBeHidden();
    const doc=await api("GET","today");
    expect(doc.saved).toContain(ids[1]);
    expect(doc.saved).not.toContain(ids[0]);
    await api("POST","trash/"+move.undo_id+"/restore");
    await api("POST","trash/"+read.read_undo_id+"/restore");
    expect((await api("GET","today")).saved.slice(0,3)).toEqual([...ids].reverse());
  });
});

test("link recovery · trash filter preserves picks and warns before restoring outside the search",async({page})=>{
  await recoveryFixture(page,async({api,links,names})=>{
    const first=await api("DELETE","bookmarks/"+links[0].id);
    const second=await api("DELETE","bookmarks/"+links[1].id);
    await page.goto("/admin/?section=trash");
    const term=page.getByLabel("휴지통 검색");
    await term.fill(names[0]);
    await page.getByLabel(names[0]+" 복원 선택").check();
    await term.fill(names[1]);
    await page.getByLabel(names[1]+" 복원 선택").check();
    await button(page,"선택 복원 · 2").click();
    const guard=page.locator("dialog.at-confirm");
    await expect(guard).toContainText("검색 밖 선택 1건");
    await button(guard,"취소").click();
    await button(page,"검색 밖 선택 해제 · 1").click();
    await button(page,"선택 복원 · 1").click();
    await button(guard,"확인").click();
    await expect(page.locator(".form-notice")).toContainText("1건 복원 완료");
    const items=(await api("GET","trash")).map(item=>item.id);
    expect(items).toContain(first.trash_id);
    expect(items).not.toContain(second.trash_id);
    await api("POST","trash/"+first.trash_id+"/restore");
  });
});

test("link recovery · long titles, selection limits, dragging and narrow review stay inside the dialog",async({page})=>{
  const now=Date.now()/1000;
  const rows=Array.from({length:130},(_,i)=>({
    id:"restore-"+i,entry:"entry",kind:"category",mode:"deleted",
    name:"도서관"+i+" "+"A".repeat(100),site:"docs.example.test",favorite:i===1,managed:i===2,
    created:now-600,expires:now+86400,original:false,location:"작업 / "+"자료실".repeat(18),
  }));
  await page.route("**/api/trash/links",route=>route.fulfill({json:{rows,targets:[{id:"folder",name:"업무 / "+"링크".repeat(27)}]}}));
  await page.goto("/");
  await button(page,"화면 순서 편집").click();
  await button(page,"북마크 복구").click();
  const dialog=page.locator("dialog.link-recovery");
  await expect(dialog.locator(".recovery-link")).toHaveCount(50);
  const before=await dialog.boundingBox();
  const head=await dialog.locator("h2").boundingBox();
  await page.mouse.move(head.x+8,head.y+8);
  await page.mouse.down();
  await page.mouse.move(head.x+90,head.y+20,{steps:6});
  await page.mouse.up();
  expect((await dialog.boundingBox()).x).toBeGreaterThan(before.x+50);
  await button(dialog,"결과 전체 선택").click();
  await expect(dialog).toContainText("한 번에 100개");
  await button(dialog,"선택 검토 · 100").click();
  await page.setViewportSize({width:320,height:690});
  await dialog.getByLabel("복원 위치").selectOption("folder");
  const commit=button(dialog,"100개 복원");
  await expect(commit).toBeInViewport({ratio:0.99});
  expect(await dialog.evaluate(d=>[d,d.querySelector(".recovery-list")].every(e=>e.scrollWidth<=e.clientWidth+1))).toBeTruthy();
  await button(dialog,"더 보기 · 50").click();
  await expect(dialog.locator(".recovery-link")).toHaveCount(100);
  await expect(commit).toBeInViewport({ratio:0.99});
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("link recovery · dense dock edit controls have separate hit targets on every column width",async({page},info)=>{
  await page.route("**/api/portal",async route=>{
    const data=await (await route.fetch()).json();
    for(const tab of data.tabs) {
      const sample=tab.categories.find(c=>c.links.length) ?? data.tabs.flatMap(t=>t.categories).find(c=>c.links.length);
      tab.categories=Array.from({length:6},(_,i)=>({
        ...sample,id:tab.id+"-group-"+i,position:i,name:"작업 북마크 "+(i+1),
        links:Array.from({length:9},(_,j)=>({...sample.links[0],id:tab.id+"-"+i+"-"+j,
          category_id:tab.id+"-group-"+i,position:j,name:"자료 "+(j+1)})),
      }));
    }
    await route.fulfill({json:data});
  });
  await page.goto("/?edit=1");
  const grid=page.locator(".bookmark-browser");
  const first=grid.locator(".startpage-category:visible").first();
  await first.locator(".wv-views").waitFor();
  for(const width of [320,390,820,980,1440]) {
    await page.setViewportSize({width,height:740});
    await first.scrollIntoViewIfNeeded();
    await expect.poll(()=>grid.evaluate(root=>[...root.querySelectorAll(".startpage-category:not([hidden])")].every(node=>{
      const box=node.getBoundingClientRect();
      const header=node.querySelector(".bookmark-category-heading");
      const link=node.querySelector(".editable-dock-link")?.getBoundingClientRect();
      return link && link.bottom<=box.bottom+1 && [...header.querySelectorAll("button")].every(button=>{
        const rect=button.getBoundingClientRect();
        const hit=button.ownerDocument.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
        return rect.width>=12 && rect.left>=box.left-1 && rect.right<=box.right+1 && button.contains(hit);
      });
    })),{message:"Editable category hit targets at "+width,timeout:3000}).toBeTruthy();
    if(width===320) await grid.screenshot({path:info.outputPath("recovery-controls.png")});
  }
});

async function folderFixture(page, run) {
  await recoveryFixture(page, async ({ api, links, names }) => {
    const read = async () => api("GET","hub");
    const baseline = (await read()).settings.folders;
    const save = async folders => {
      const { settings, revision } = await read();
      await api("PUT","hub",{ revision, settings:{...settings, folders} });
    };
    await page.addInitScript(()=>{
      globalThis.localStorage.setItem("catppuccindock:theme","mocha");
      Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{globalThis.lastCopy=text;}}});
    });
    try {
      await run({ names, links, read, save, layer:page.locator("dialog.hub-center[data-folder=true]") });
    } finally {
      await save(baseline);
    }
  });
}

test("folder desk · create from search, transfer, edit order and ungroup across reloads",async({page},info)=>{
  await folderFixture(page,async({names,links,save,read,layer})=>{
    await save([{name:"자료 조사",ids:[links[3].id]},{name:"공부",ids:[links[2].id]}]);
    await page.goto("/");
    await button(page,"검색 열기").click();
    const dialog=page.locator("dialog.portal-search");
    await button(dialog,"여러 개 선택").click();
    const input=dialog.getByRole("combobox",{name:"검색어",exact:true});
    await input.fill("복구 자료함");
    await expect(dialog.getByRole("option")).toHaveCount(4);
    await dialog.getByRole("option").first().click();
    await dialog.getByRole("option").nth(1).click();
    await input.press("Control+Enter");
    await button(dialog,"폴더에 담기").click();
    const name=dialog.getByLabel("폴더 이름",{exact:true});
    await name.fill("자료 조사");
    await expect(button(dialog,"폴더 만들기")).toBeDisabled();
    await name.fill("오전 업무");
    await dialog.screenshot({path:info.outputPath("folder-search.png")});
    await button(dialog,"폴더 만들기").click();
    await expect(dialog).toContainText("폴더에 담았습니다.");
    await button(dialog,"폴더에 담기").click();
    await dialog.getByLabel("담을 폴더").selectOption("오전 업무");
    await expect(button(dialog,"폴더에 추가")).toBeDisabled();
    await dialog.getByLabel("담을 폴더").selectOption("공부");
    await expect(dialog).toContainText("빈 폴더 해제");
    await button(dialog,"폴더에 추가").click();
    await button(page.locator("dialog.at-confirm"),"취소").click();
    expect((await read()).settings.folders).toHaveLength(3);
    await button(dialog,"폴더에 추가").click();
    await button(page.locator("dialog.at-confirm"),"확인").click();
    await expect(dialog).toContainText("폴더에 담았습니다.");
    await button(dialog,"검색 닫기").click();
    const folder=page.locator(".hub-folder").filter({hasText:"공부"}).first();
    await folder.click();
    await button(layer,"폴더 편집").click();
    await layer.getByLabel("폴더 이름").fill("개발 자료");
    await button(layer,names[1]+" 위로").click();
    await button(layer,"북마크 더 담기").click();
    await layer.getByLabel("폴더 북마크 검색").fill("ㄷㅅㄱ");
    await layer.getByLabel("다른 폴더에 있는 북마크 포함").check();
    await layer.locator(".folder-choices label").filter({hasText:names[3]}).click();
    await layer.screenshot({path:info.outputPath("folder-edit.png")});
    await page.setViewportSize({width:320,height:650});
    await expect.poll(()=>layer.evaluate(node=>Array.from(node.querySelectorAll("fieldset, .folder-editor, .folder-choices, .folder-members, .folder-line")).every(row=>row.scrollWidth<=row.clientWidth+1))).toBe(true);
    await page.setViewportSize({width:1440,height:900});
    await button(layer,"변경 저장").click();
    await button(page.locator("dialog.at-confirm"),"확인").click();
    await expect(layer.locator(".hc-link")).toHaveCount(4);
    const order=[2,1,0,3];
    expect((await read()).settings.folders).toEqual([{name:"개발 자료",ids:order.map(i=>links[i].id)}]);
    await page.reload();
    await button(page,"검색 열기").click();
    await input.fill("!북마크 ㄱㅂ ㅈㄹ");
    await expect(dialog.getByRole("option").filter({hasText:"개발 자료"})).toHaveCount(1);
    await input.press("ArrowDown");
    await input.press("Enter");
    await expect(layer.locator(".hc-link strong")).toHaveText(order.map(i=>names[i]));
    await button(layer,"폴더 편집").click();
    await button(layer,"폴더 해제").click();
    await button(page.locator("dialog.at-confirm"),"확인").click();
    await expect(layer).toHaveCount(0);
    expect((await read()).settings.folders).toEqual([]);
    const portal=await (await page.request.get("/api/portal")).json();
    const all=portal.tabs.flatMap(t=>t.categories.flatMap(c=>c.links.map(l=>l.id)));
    expect(all).toEqual(expect.arrayContaining(links.map(l=>l.id)));
  });
});

test("folder desk · filter, range, blocked tabs, visits and private navigation",async({page},info)=>{
  await folderFixture(page,async({names,links,save,layer})=>{
    await save([{name:"개발 자료",ids:links.map(l=>l.id)}]);
    await page.context().route("https://docs.example.test/**",route=>route.fulfill({contentType:"text/html",body:"<title>Test</title>"}));
    await page.addInitScript(()=>{
      const open=globalThis.open;
      globalThis.allowTabs=1;
      globalThis.open=(...args)=>globalThis.allowTabs-->0 ? open.apply(globalThis,args) : null;
    });
    const visits=[];
    page.on("request",r=>{if(r.url().endsWith("/visit"))visits.push(r.url().split("/").at(-2));});
    await page.goto("/");
    await page.locator(".hub-folder").filter({hasText:"개발 자료"}).first().click();
    const query=layer.getByLabel("폴더 북마크 검색");
    await query.fill("ㅅㅂ ㅁㅅ");
    await expect(layer.locator(".hc-link")).toHaveCount(1);
    await button(layer,"주소 복사").click();
    await expect.poll(()=>page.evaluate(()=>globalThis.lastCopy)).toBe(links[1].url);
    await query.fill("");
    const checks=layer.getByRole("checkbox");
    await checks.first().click();
    await checks.nth(2).click({modifiers:["Shift"]});
    await expect(layer.locator("input:checked")).toHaveCount(3);
    await expect.poll(()=>layer.evaluate(node=>node.clientHeight-node.querySelector(".folder-controls").getBoundingClientRect().bottom+node.getBoundingClientRect().top)).toBeLessThan(50);
    await layer.screenshot({path:info.outputPath("folder-list.png")});
    await page.setViewportSize({width:320,height:650});
    await expect(button(layer,"선택 열기")).toBeInViewport();
    await layer.screenshot({path:info.outputPath("folder-mobile.png")});
    const popup=page.waitForEvent("popup");
    await button(layer,"선택 열기").click();
    const tab=await popup;
    await tab.waitForURL(links[0].url);
    expect(await tab.evaluate(()=>[globalThis.opener===null,globalThis.document.referrer])).toEqual([true,""]);
    await tab.close();
    await expect(layer).toContainText("새 탭이 차단");
    await expect(layer.locator(".hc-link strong")).toHaveText(names.slice(1,3));
    await expect.poll(()=>visits).toEqual([links[0].id]);
    await button(layer,"남은 주소 복사").click();
    await expect.poll(()=>page.evaluate(()=>globalThis.lastCopy)).toBe(links.slice(1,3).map(l=>l.url).join("\n"));
    await button(layer,"다시 열기").click();
    await expect(layer.locator(".hc-link")).toHaveCount(2);
    await layer.screenshot({path:info.outputPath("folder-retry.png")});
    await page.evaluate(()=>globalThis.allowTabs=2);
    await button(layer,"다시 열기").click();
    await expect(layer).toContainText("3 / 3");
    await expect.poll(()=>visits.slice().sort()).toEqual(links.slice(0,3).map(l=>l.id).sort());
    await button(layer,"목록으로").click();
    await expect(layer.locator(".hc-link")).toHaveCount(4);
    await page.keyboard.press("Escape");
    await expect(layer).toHaveCount(0);
  });
});

test("folder desk · smart categories keep their own matches even with a same-named folder",async({page})=>{
  await folderFixture(page,async({names,links,read,layer})=>{
    const original=(await read()).settings.extra.collections;
    const change=async collections=>{
      const {settings,revision}=await read();
      const response=await page.request.put("/api/hub",{headers,data:{revision,settings:{...settings,
        folders:[{name:"공부",ids:[links[1].id]}],extra:{...settings.extra,collections}}}});
      expect(response.ok()).toBeTruthy();
    };
    try {
      await change([{name:"공부",domain:"docs.example.test",state:"",visits:0,tag:""}]);
      await page.goto("/");
      await button(page,"스마트 카테고리").click();
      await button(page.locator("dialog.hub-center"),"공부 · 4").click();
      await expect(layer.locator(".hc-link strong")).toHaveText(names);
      await expect(button(layer,"폴더 편집")).toHaveCount(0);
      await page.keyboard.press("Escape");
      const parent=button(page.locator("dialog.hub-center"),"공부 · 4");
      await expect(parent).toBeVisible();
      await parent.click();
      await expect(layer).toBeVisible();
      await page.mouse.click(5,5);
      await expect(parent).toBeVisible();
      await page.keyboard.press("Escape");
      await page.locator(".hub-folder").filter({hasText:"공부"}).first().click();
      await expect(layer.locator(".hc-link strong")).toHaveText([names[1]]);
      await expect(button(layer,"폴더 편집")).toBeVisible();
    } finally {
      await change(original);
    }
  });
});

test("folder desk · narrow review keeps the draft on capacity and save errors",async({page})=>{
  await page.setViewportSize({width:320,height:650});
  await selectionSample(page,async({dialog,input})=>{
    const writes=[];
    await page.route("**/api/hub",route=>{
      if (route.request().method()!=="PUT") return route.continue();
      writes.push(route.request().postDataJSON().settings.folders.at(-1));
      return route.fulfill({status:409,json:{detail:"다른 기기에서 수정했습니다."}});
    });
    await input.press("Alt+m");
    await input.fill("자료실");
    await button(dialog,"결과 전체 선택").click();
    await button(dialog,"선택 확인 · 65").click();
    const open=button(dialog,"폴더에 담기");
    await expect(open).toBeInViewport();
    await open.click();
    const name=dialog.getByLabel("폴더 이름",{exact:true});
    await name.fill("배포 참고자료");
    const create=button(dialog,"폴더 만들기");
    await expect(dialog).toContainText("64개까지");
    await expect(create).toBeDisabled();
    await button(dialog,"자료실 배포 문서 선택 해제").click();
    await expect(create).toBeEnabled();
    await create.click();
    await expect(dialog.locator(".pick-folder [role=alert]")).toBeVisible();
    expect(writes).toHaveLength(1);
    expect(writes[0].ids).toHaveLength(64);
    await expect(name).toHaveValue("배포 참고자료");
    await expect(create).toBeInViewport();
    expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await name.press("Escape");
    await expect(open).toBeFocused();
    await expect(dialog.locator(".pick-review-head")).toContainText("64");
  });
});

async function favoriteFixture(page,run,withSmart=false) {
  await recoveryFixture(page,async({api,links,names,target})=>{
    const other=await api("POST","bookmarks",{
      category_id:target.id,name:"참고 자료",position:90,url:"https://other.example.test/book",
    });
    links.push(other);
    const read=()=>api("GET","hub");
    const initial=(await read()).settings.extra;
    const save=async (prefs,restore=false)=>{
      const {settings,revision}=await read();
      if (withSmart) settings.extra.collections = restore ? initial.collections :
        [{name:"자료 모음",domain:"docs.example.test",state:"",visits:0,tag:""}];
      settings.extra.favoriteShelf=prefs;
      await api("PUT","hub",{settings,revision});
    };
    const before=initial.favoriteShelf;
    const ids=links.map(row=>row.id);
    const mark=(selected,value)=>api("PUT","bookmark-tools/favorites",{ids:selected,favorite:value});
    const statuses=async()=>{
      const all=(await api("GET","portal")).tabs.flatMap(tab=>tab.categories.flatMap(group=>group.links));
      return ids.map(id=>all.find(row=>row.id===id)?.favorite);
    };
    try {
      await page.addInitScript(()=>globalThis.localStorage.setItem("catppuccindock:theme","mocha"));
      await run({read,save,names,ids,mark,statuses,modal:page.locator("dialog.shelf-dialog"),other});
    } finally {
      await save(before,true);
    }
  });
}

test("favorite shelf · reorder by drag and keyboard, filter without moving other slots, scope by tab",async({page},info)=>{
  await favoriteFixture(page,async({names,ids,modal,mark,read,save,other})=>{
    await mark(ids,true);
    await save({order:[ids[0],ids[4],ids[1],ids[2],ids[3]],current_tab:false});
    await page.goto("/");
    await button(page,"즐겨찾기 관리").click();
    await button(modal,"순서와 표시").click();
    const handles=modal.locator(".favorite-sort-list .reorder-handle");
    const rows=modal.locator(".favorite-sort-name strong");
    await expect(rows.first()).toHaveText(names[0]);
    await button(modal,"현재 탭만").click();
    await expect(rows.nth(1)).toHaveText(names[1]);
    await handles.nth(2).press("Home");
    await expect(rows.first()).toHaveText(names[2]);
    await expect(handles.first()).toBeFocused();
    await button(modal,"실행 취소").click();
    await expect(rows.first()).toHaveText(names[0]);
    const first=await handles.first().boundingBox(),third=await handles.nth(2).boundingBox();
    await page.mouse.move(first.x+12,first.y+12);
    await page.mouse.down();
    await page.mouse.move(first.x+13,first.y+21,{steps:4});
    await page.mouse.move(third.x+14,third.y+third.height-3,{steps:20});
    await expect(modal.locator(".reorder-floating")).toBeVisible();
    await page.mouse.up();
    await expect(rows.nth(2)).toHaveText(names[0]);
    await modal.getByLabel("즐겨찾기 검색").fill("ㅅㅂ");
    await expect(rows.first()).toHaveText(names[1]);
    await modal.getByLabel("즐겨찾기 검색").fill("");
    await modal.screenshot({path:info.outputPath("favorites-order.png")});
    await page.setViewportSize({width:320,height:700});
    await expect(button(modal,"변경 저장")).toBeInViewport();
    expect(await modal.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
    await modal.screenshot({path:info.outputPath("favorites-mobile.png")});
    await button(modal,"변경 저장").click();
    await expect(modal).toHaveCount(0);
    expect((await read()).settings.extra.favoriteShelf).toMatchObject({
      current_tab:true, order:expect.arrayContaining(ids)
    });
    expect((await read()).settings.extra.favoriteShelf.order.slice(0,5)).toEqual([ids[1],ids[4],ids[2],ids[0],ids[3]]);
    await page.setViewportSize({width:1440,height:900});
    await page.reload();
    const shelf=page.locator(".shelf-links");
    await expect(shelf.locator("a").first()).toHaveAttribute("aria-label",names[1]);
    await expect(shelf.getByRole("link",{name:other.name})).toHaveCount(0);
    await page.locator(".statusbar-tabs button").nth(1).click();
    await expect(shelf.getByRole("link",{name:other.name})).toBeVisible();
    await expect(shelf.getByRole("link",{name:names[1]})).toHaveCount(0);
    await button(page,"즐겨찾기 관리").click();
    await button(modal,"순서와 표시").click();
    await button(modal,"모든 탭").click();
    await button(modal,"전체 순서 초기화").click();
    await button(modal,"변경 저장").click();
    await expect(modal).toHaveCount(0);
    expect((await read()).settings.extra.favoriteShelf).toEqual({current_tab:false,order:[]});
  });
});

test("favorite shelf · cross-search selection batch adds, removes and undoes only changed links",async({page},info)=>{
  await favoriteFixture(page,async({ids,modal,mark,statuses})=>{
    await mark([ids[0]],true);
    await page.goto("/");
    await button(page,"즐겨찾기 관리").click();
    const search=modal.getByLabel("북마크 검색");
    await search.fill("복구 자료함");
    await modal.screenshot({path:info.outputPath("favorites-picker.png")});
    await button(modal,"여러 개 선택").click();
    await button(modal,"결과 전체 선택").click();
    await search.fill("참고 자료");
    await expect(modal).toContainText("검색 밖 선택 4");
    await modal.locator(".shelf-candidate").first().click();
    await button(modal,"선택 확인").click();
    await expect(button(modal,"4개 추가")).toBeEnabled();
    await expect(button(modal,"1개 해제")).toBeEnabled();
    await button(modal,"4개 추가").click();
    await expect(button(modal,"실행 취소")).toBeVisible();
    expect(await statuses()).toEqual([true,true,true,true,true]);
    await button(modal,"실행 취소").click();
    await expect(button(modal,"1개 해제")).toBeEnabled();
    expect(await statuses()).toEqual([true,false,false,false,false]);
    await button(modal,"1개 해제").click();
    await button(page.locator("dialog.at-confirm"),"취소").click();
    expect(await statuses()).toEqual([true,false,false,false,false]);
    await button(modal,"1개 해제").click();
    await button(page.locator("dialog.at-confirm"),"확인").click();
    await expect(button(modal,"실행 취소")).toBeVisible();
    expect(await statuses()).toEqual([false,false,false,false,false]);
    await page.setViewportSize({width:360,height:780});
    await modal.screenshot({path:info.outputPath("favorites-batch.png")});
    await page.keyboard.press("Escape");
    await expect(search).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(button(modal,"여러 개 선택")).toBeVisible();
  });
});

test("favorite shelf · search review refreshes a conflicting batch without losing selections",async({page},info)=>{
  await favoriteFixture(page,async({mark,ids,statuses})=>{
    await page.setViewportSize({width:320,height:730});
    await page.goto("/");
    await button(page,"검색 열기").click();
    const search=page.locator("dialog.portal-search");
    await button(search,"여러 개 선택").click();
    await search.getByRole("combobox",{name:"검색어",exact:true}).fill("복구 자료함");
    await button(search,"결과 전체 선택").click();
    await button(search,"선택 확인 · 4").click();
    await search.screenshot({path:info.outputPath("favorites-search.png")});
    await button(search,"즐겨찾기").click();
    await mark([ids[1]],true);
    await button(search,"4개 추가").click();
    await expect(search.locator(".favorite-batch [role=alert]")).toBeVisible();
    expect(await statuses()).toEqual([false,true,false,false,false]);
    await button(search,"다시 불러오기").click();
    await expect(button(search,"3개 추가")).toBeEnabled();
    await button(search,"3개 추가").click();
    await expect(button(search,"실행 취소")).toBeVisible();
    await search.screenshot({path:info.outputPath("favorites-review.png")});
    expect(await statuses()).toEqual([true,true,true,true,false]);
    await button(search,"실행 취소").click();
    await expect(button(search,"3개 추가")).toBeEnabled();
    expect(await statuses()).toEqual([false,true,false,false,false]);
    await button(search,"완료").click();
    await expect(button(search,"폴더에 담기")).toBeEnabled();
    await expect(search.locator(".pick-list > div")).toHaveCount(4);
  });
});

test("favorite shelf · concurrent order changes keep the newer setting and allow reloading",async({page},info)=>{
  await favoriteFixture(page,async({ids,modal,mark,save,read,names})=>{
    await mark(ids,true);
    await save({order:ids,current_tab:false});
    await page.goto("/");
    await page.evaluate(()=>globalThis.document.documentElement.dataset.theme="latte");
    await button(page,"즐겨찾기 관리").click();
    await button(modal,"순서와 표시").click();
    await expect(button(modal,"변경 저장")).toBeDisabled();
    await button(modal,names[1]+" 맨 앞으로").click();
    await expect(modal.locator(".favorite-sort-name strong").first()).toHaveText(names[1]);
    await save({order:ids.slice().reverse(),current_tab:false});
    const commit=button(modal,"변경 저장");
    if (await commit.isEnabled()) await commit.click();
    await expect(button(modal,"최신 순서 불러오기")).toBeEnabled();
    await expect(commit).toBeDisabled();
    await modal.screenshot({path:info.outputPath("favorites-latte.png")});
    await button(modal,"최신 순서 불러오기").click();
    await expect(modal.locator(".favorite-sort-name strong").first()).toHaveText("참고 자료");
    await button(modal,"이름순").click();
    await expect(commit).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(button(modal,"순서와 표시")).toBeFocused();
    expect((await read()).settings.extra.favoriteShelf.order).toEqual(ids.slice().reverse());
    await page.mouse.click(5,5);
    await expect(modal).toHaveCount(0);
  });
});

test.describe("favorite shelf touch",()=>{
  test.use({hasTouch:true,viewport:{width:375,height:720}});
  test("moving a handle with touch keeps the panel on screen and cancel discards the draft",async({page})=>{
    await favoriteFixture(page,async({ids,names,mark,read,save,modal})=>{
      await mark(ids,true);
      await save({order:ids,current_tab:false});
      await page.goto("/");
      const shelf=page.locator(".bookmark-shelf");
      await expect(button(shelf,"스마트 카테고리")).toBeVisible();
      await expect(button(shelf,"다음 즐겨찾기")).toBeEnabled();
      for (const width of [320,375,390,420,540,601,768]) {
        await page.setViewportSize({width,height:720});
        await expect.poll(()=>shelf.evaluate(s=>{
          const doc=s.ownerDocument;
          return s.scrollWidth<=s.clientWidth+1 && [...s.querySelectorAll(".bookmark-shelf-heading button")].every(b=>{
            const r=b.getBoundingClientRect();
            return r.width>=18 && b.contains(doc.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
          });
        }),{message:"Shelf buttons at "+width,timeout:2000}).toBeTruthy();
      }
      await page.setViewportSize({width:375,height:720});
      await button(shelf,"다음 즐겨찾기").tap();
      await expect(button(shelf,"이전 즐겨찾기")).toBeEnabled();
      await button(shelf,"즐겨찾기·최근 사용 접기").tap();
      await expect(button(shelf,"즐겨찾기 관리")).toBeInViewport();
      await button(shelf,"즐겨찾기·최근 사용 펼치기").tap();
      await button(page,"즐겨찾기 관리").tap();
      await button(modal,"순서와 표시").tap();
      const grips=modal.locator(".favorite-sort-list .reorder-handle");
      const first=await grips.first().boundingBox(),third=await grips.nth(2).boundingBox();
      const cdp=await page.context().newCDPSession(page);
      const touch=(type,y)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:y?[{x:first.x+first.width/2,y}]:[]});
      await touch("touchStart",first.y+15);
      await expect(modal.locator(".reorder-chosen")).toBeVisible();
      for(let y=first.y+24;y<=third.y+third.height;y+=8) await touch("touchMove",y);
      await touch("touchEnd");
      await expect(modal.locator(".favorite-sort-name strong").nth(2)).toHaveText(names[0]);
      await expect(button(modal,"변경 저장")).toBeInViewport();
      await button(modal,"취소").tap();
      await expect(button(modal,"순서와 표시")).toBeVisible();
      expect((await read()).settings.extra.favoriteShelf.order).toEqual(ids);
    }, true);
  });
});

async function meetingFixture(page,run,blocked=false) {
  await recoveryFixture(page,async({api,links,names})=>{
    const read=async()=> (await api("GET","hub/desk")).prefs;
    const before=await read();
    const save=async patch=>api("PUT","hub/desk",{...await read(),...patch});
    const task=(await api("POST","today/tasks",{name:"검수표 작성"})).tasks.find(t=>t.name==="검수표 작성");
    let prerequisite;
    const entry={notes:"운영 검토",links:[links[1].id],tasks:[task.id],documents:["guide"]};
    try {
      await page.addInitScript(()=>{
        globalThis.localStorage.setItem("catppuccindock:theme","mocha");
        Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{globalThis.copied=text;}}});
      });
      if (blocked) {
        const pre=(await api("POST","today/tasks",{name:"검수표 요청"})).tasks.find(t=>t.name==="검수표 요청");
        prerequisite=pre.id;
        entry.tasks.push(pre.id);
        entry.links.push("missing-link");
        entry.documents.push("missing-document");
      }
      await save({meetings:{sync:entry},...(blocked?{plans:{[task.id]:{after:[prerequisite]}}}:{})});
      await replace(page,"workspace/wiki",{records:[
        {id:"guide",title:"작업 기준서",section:"개발",body:"테스트 비공개 본문",aliases:[],versions:[]},
      ]});
      const agenda=await agendaFixture(page,agendaRows.map(row=>row.id==="review"?{
        ...row,place:"스튜디오 https://meet.example.test/room?session=private-part",
      }:row));
      const panel=page.locator("dialog.dk-sheet:has(.meeting-body)");
      await run({read,save,task,links,names,entry,agenda,panel,api});
    } finally {
      await api("PUT","hub/desk",{...before,revision:(await read()).revision});
      await api("DELETE","today/tasks/"+task.id);
      if(prerequisite) await api("DELETE","today/tasks/"+prerequisite);
    }
  });
}

test("meeting prep · keyboard choice across sources, copy, detach and persist only the note",async({page},info)=>{
  await meetingFixture(page,async({read,links,panel,task,api})=>{
    const event=page.locator(".day-event").filter({hasText:"디자인 리뷰"}).first();
    await expect(event).not.toContainText("private-part");
    await expect(event.getByRole("link",{name:/meet.example.test/})).toHaveAttribute("href",/room\?session=private-part/);
    await button(event,"디자인 리뷰 회의 준비").click();
    await panel.getByLabel("회의 메모").fill("모바일 화면과 접근성 점검");
    await button(panel,"북마크 선택 · 0").click();
    const search=panel.getByLabel("준비 자료 검색");
    await search.fill("복구 자료함");
    await search.press("Enter");
    await panel.locator(".meeting-choices input").nth(2).click({modifiers:["Shift"]});
    await expect(panel.locator(".meeting-choices input:checked")).toHaveCount(3);
    await panel.screenshot({path:info.outputPath("meeting-pick.png")});
    await search.press("Escape");
    await expect(panel).toBeVisible();
    await button(panel,"할 일 선택 · 0").click();
    await search.fill("ㄱㅅㅍ");
    await search.press("ArrowDown");
    await page.keyboard.press("Space");
    await expect(button(panel,"할 일 선택 · 1")).toBeVisible();
    await button(panel,"위키 문서 선택 · 0").click();
    await expect(panel.locator(".meeting-choices label")).toHaveCount(1);
    await panel.locator(".meeting-choices input").first().check();
    await button(panel,"선택 완료").click();
    await expect(panel.locator(".meeting-linked a")).toHaveCount(4);
    await expect(panel).not.toContainText("private-part");
    await button(panel,"검수표 작성 완료").click();
    await expect(button(panel,"검수표 작성 완료 취소")).toBeEnabled();
    expect((await api("GET","today")).tasks.find(t=>t.id===task.id).done).toBe(true);
    await button(panel,"준비 요약 복사").click();
    const summary=await page.evaluate(()=>globalThis.copied);
    expect(summary).toContain("[x] 검수표 작성");
    expect(summary).toContain("작업 기준서");
    expect(summary).not.toMatch(/https|private-part|비공개 본문|never-show/);
    await panel.screenshot({path:info.outputPath("meeting-ready.png")});
    await button(panel,"준비 내용 저장").click();
    await expect(panel).toHaveCount(0);
    expect((await read()).meetings.review).toMatchObject({
      notes:"모바일 화면과 접근성 점검",links:links.slice(0,3).map(item=>item.id),tasks:[task.id],documents:["guide"],
    });
    await expect(event.locator(".meeting-summary")).toContainText("할 일 1/1");
    const days=page.locator(".day-events").first();
    await days.screenshot({path:info.outputPath("meeting-days.png")});
    for(const width of [320,360,430,1440]){
      await page.setViewportSize({width,height:900});
      await expect(event.locator(".meeting-summary")).toBeVisible();
      expect(await event.evaluate(node=>[node,node.parentElement,...node.querySelectorAll(".meeting-quick")].every(e=>e.scrollWidth<=e.clientWidth+1))).toBe(true);
      if(width===360) await days.screenshot({path:info.outputPath("meeting-days-mobile.png")});
    }
    await button(event,"디자인 리뷰 회의 준비").click();
    await button(panel,"연결 전체 해제").click();
    await expect(panel.getByLabel("회의 메모")).toHaveValue("모바일 화면과 접근성 점검");
    await button(panel,"연결 해제 취소").click();
    await expect(panel.locator(".meeting-linked a")).toHaveCount(4);
    await button(panel,"연결 전체 해제").click();
    await button(panel,"준비 내용 저장").click();
    await expect(panel).toHaveCount(0);
    expect((await read()).meetings.review).toEqual({notes:"모바일 화면과 접근성 점검",links:[],documents:[],tasks:[]});
  });
});

test("meeting prep · return to a filtered recurring event search and protect drafts on mobile",async({page},info)=>{
  await meetingFixture(page,async({agenda,panel,read})=>{
    await page.setViewportSize({width:360,height:740});
    await button(agenda,"일정 찾기").click();
    const finder=page.getByRole("dialog",{name:"일정 찾기",exact:true});
    await button(finder,"회의 준비").click();
    const query=finder.getByLabel("일정 및 할 일 검색");
    await query.fill("ㅇㅇ ㄱㅌ");
    await expect(finder.locator(".agenda-result")).toHaveCount(2);
    await query.fill("작업 기준서");
    await expect(finder.locator(".agenda-result")).toHaveCount(2);
    await query.fill("서버 문서");
    await expect(finder.locator(".agenda-result")).toHaveCount(2);
    await expect(finder).not.toContainText("운영 검토");
    await finder.screenshot({path:info.outputPath("meeting-find.png")});
    await finder.locator(".agenda-result").nth(1).click();
    await expect(panel).toContainText("제품 회의");
    await expect(panel).toContainText("2032-06-23 · 11:30");
    await expect(panel).toContainText("반복 일정 전체에 적용");
    await expect(panel.locator(".meeting-linked a")).toHaveCount(2);
    for(const width of [320,360,430]){
      await page.setViewportSize({width,height:740});
      expect(await panel.evaluate(node=>[node,...node.querySelectorAll(".meeting-body,.dk-body,.meeting-linked,.meeting-tabs")].every(e=>e.scrollWidth<=e.clientWidth+1))).toBe(true);
    }
    await page.setViewportSize({width:360,height:740});
    await panel.screenshot({path:info.outputPath("meeting-mobile.png")});
    await panel.getByLabel("회의 메모").fill("변경 초안");
    await page.mouse.click(4,4);
    await button(page.locator("dialog.at-confirm"),"취소").click();
    await expect(panel.getByLabel("회의 메모")).toHaveValue("변경 초안");
    await page.mouse.click(4,4);
    await button(page.locator("dialog.at-confirm"),"확인").click();
    await expect(panel).toHaveCount(0);
    await expect(query).toHaveValue("서버 문서");
    expect((await read()).meetings.sync.notes).toBe("운영 검토");
    await finder.locator(".agenda-result").first().click();
    await button(panel,"준비 내용 삭제").click();
    await button(page.locator("dialog.at-confirm"),"확인").click();
    await expect(panel).toHaveCount(0);
    expect((await read()).meetings.sync).toBeUndefined();
    await expect(finder.locator(".agenda-result")).toHaveCount(0);
  });
});

test("meeting prep · a changed meeting cannot be overwritten by a stale draft",async({page})=>{
  await meetingFixture(page,async({panel,entry,save,read})=>{
    await button(page,"팀 회의 회의 준비").click();
    await panel.getByLabel("회의 메모").fill("내 초안");
    await save({meetings:{sync:{...entry,notes:"다른 창의 기록"}}});
    await button(panel,"준비 내용 저장").click();
    await expect(button(panel,"최신 내용 불러오기")).toBeEnabled();
    await expect(panel.getByLabel("회의 메모")).toHaveValue("내 초안");
    await expect(button(panel,"준비 내용 저장")).toBeDisabled();
    await button(panel,"최신 내용 불러오기").click();
    await button(page.locator("dialog.at-confirm"),"확인").click();
    await expect(panel.getByLabel("회의 메모")).toHaveValue("다른 창의 기록");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    expect((await read()).meetings.sync.notes).toBe("다른 창의 기록");
  });
});

test("meeting prep · pending dependencies and explicit cleanup of unavailable resources",async({page})=>{
  await meetingFixture(page,async({panel,read,entry})=>{
    await button(page,"팀 회의 회의 준비").first().click();
    await expect(button(panel,"검수표 작성 완료")).toBeDisabled();
    await expect(panel).toContainText("선행 작업 대기");
    await expect(panel).toContainText("확인할 수 없는 연결 · 2");
    await expect(button(panel,"준비 요약 복사")).toBeDisabled();
    await button(panel,"검수표 요청 완료").click();
    await expect(button(panel,"검수표 작성 완료")).toBeEnabled();
    await button(panel,"없는 연결 정리").click();
    await expect(button(panel,"준비 요약 복사")).toBeEnabled();
    expect((await read()).meetings.sync).toEqual(entry);
    await button(panel,"준비 내용 저장").click();
    await expect(panel).toHaveCount(0);
    expect((await read()).meetings.sync).toEqual({...entry,links:entry.links.slice(0,1),documents:["guide"]});
  },true);
});


test("controls · time zones follow keyboard selection, local drafts and the portal default",async({page},info)=>{
  await page.goto("/admin/?section=preferences&anchor=personal-timezone");
  const zone=page.getByRole("combobox",{name:"내 시간대",exact:true});
  await expect(zone).toBeFocused();
  const initial=await zone.inputValue();
  await zone.fill("서울");
  await expect(page.getByRole("option",{name:/Asia\/Seoul/})).toBeVisible();
  await zone.press("Enter");
  await expect(zone).toHaveValue("Asia/Seoul");
  await expect(page.locator(".zone-clock")).toContainText("GMT+9");
  await zone.fill("ㄴㅇ");
  await expect(page.getByRole("listbox",{name:"시간대 목록"}).getByRole("option").first()).toContainText("New_York");
  await zone.press("Escape");
  await expect(zone).toHaveValue("Asia/Seoul");
  await zone.fill("new york");
  await zone.press("Enter");
  await expect(zone).toHaveValue("America/New_York");
  await button(page.locator(".personal-actions"),"취소").click();
  await expect(zone).toHaveValue(initial);
  await page.setViewportSize({width:360,height:740});
  await zone.fill("Europe/");
  const menu=page.getByRole("listbox",{name:"시간대 목록"});
  await expect(menu).toBeInViewport({ratio:1});
  await page.screenshot({path:info.outputPath("zone-options.png")});
  await zone.press("ArrowDown");
  await zone.press("Enter");
  await expect(menu).toBeHidden();
  await button(page,"시간대 지우기").click();
  await expect(zone).toHaveValue("");
  await page.goto("/admin/?section=settings&anchor=timezone");
  const common=page.getByRole("combobox",{name:"시간대",exact:true});
  await expect(common).toBeFocused();
  await common.fill("런던");
  await page.getByRole("option",{name:/Europe\/London/}).click();
  await expect(common).toHaveValue("Europe/London");
  await expect(common).toBeFocused();
  await expect(page.locator(".zone-clock")).toContainText("GMT");
});

test("controls · compare, undo a single draft and save the others with Ctrl+S",async({page},info)=>{
  const defaults={timezone:"Asia/Seoul",language:"ko",clock_format:"24h",weather_location:"서울",temperature_scale:"C",animation_mode:"system",search_engine:"g"};
  let overrides={weather_location:"런던"};
  const saves=[];
  await page.route("**/api/account/preferences",async route=>{
    if(route.request().method()==="PUT"){
      const body=route.request().postDataJSON();
      saves.push(body);
      overrides=Object.fromEntries(Object.entries(body).filter(([,v])=>v!=null));
    }
    await route.fulfill({json:{defaults,overrides,effective:{...defaults,...overrides}}});
  });
  await page.setViewportSize({width:320,height:740});
  await page.goto("/admin/?section=preferences");
  const zone=page.getByRole("combobox",{name:"내 시간대",exact:true});
  const location=page.locator('[data-settings-anchor="personal-weather"] input');
  await zone.fill("뉴욕");
  await zone.press("Enter");
  await location.fill("  서울  ");
  const changes=page.locator(".preference-changes");
  await expect(changes.locator("summary")).toHaveText("저장 전 변경 사항 · 2");
  await changes.locator("summary").click();
  await expect(changes).toContainText("런던 → 서울");
  await expect(changes).toContainText("America/New_York");
  await changes.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("review-draft.png")});
  await button(changes,"내 시간대 되돌리기").click();
  await expect(zone).toHaveValue("");
  await expect(changes.locator("li")).toHaveCount(1);
  expect(saves).toEqual([]);
  await location.press("Control+s");
  await expect(changes).toHaveCount(0);
  expect(saves).toHaveLength(1);
  expect(saves[0]).toMatchObject({timezone:null,weather_location:"서울"});
  await expect(location).toHaveValue("서울");
});

test("controls · mapped fields, local preview and cancellation within an editor",async({page},info)=>{
  await page.emulateMedia({colorScheme:"dark"});
  await page.setViewportSize({width:360,height:780});
  await page.goto("/admin/?section=mapped");
  await button(page,"연결 추가").click();
  const editor=page.locator(".service-editor");
  const sample=editor.getByLabel(/응답 예시/);
  await sample.fill("{");
  await expect(editor.getByText("JSON 형식을 확인하세요.")).toBeVisible();
  await sample.fill(JSON.stringify({data:{cpu:18,memory:20},room:[{temp:19}],센서:{습도:55},status:"ok",power:1,disk:4}));
  await button(editor,"data.cpu").click();
  await button(editor,"data.memory").click();
  await expect(button(editor,"data.memory")).toBeDisabled();
  const filter=editor.getByLabel("경로 검색");
  await filter.fill("ㅅㄷ");
  await filter.press("Enter");
  await expect(editor.locator("input[name=scope]")).toHaveValue("bearer|data.cpu|data.memory|센서.습도");
  await filter.press("Escape");
  await expect(editor).toBeVisible();
  await button(editor,"경로 삭제 2").click();
  await expect(editor.locator("input[name=scope]")).toHaveValue("bearer|data.cpu|센서.습도");
  await editor.locator(".api-caption").scrollIntoViewIfNeeded();
  expect(await editor.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({path:info.outputPath("mapped-paths-phone.png")});
  await button(editor,"취소").click();
  const ask=page.getByRole("dialog",{name:"변경 확인"});
  await expect(button(ask,"취소")).toBeFocused();
  await page.screenshot({path:info.outputPath("discard-phone.png")});
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  await expect(editor).toBeVisible();
  await button(editor,"취소").click();
  await button(ask,"확인").click();
  await expect(editor).toHaveCount(0);
});

test("controls · suggestions stay local, support initials and keep free text", async({page},info)=>{
  await page.route("**/api/hub/plan",async route=>{
    const data=await (await route.fetch()).json();
    data.estimates={a:{kind:"계약 검토",planned:20,spent:0},b:{kind:"서버 검토",planned:15,spent:0}};
    await route.fulfill({json:data});
  });
  await page.goto("/");
  await button(page,"할 일").click();
  const form=page.locator(".today-dialog");
  await form.locator(".task-estimate summary").click();
  const type=form.getByRole("combobox",{name:"작업 유형"});
  await type.fill("ㄱㅌ");
  const list=form.getByRole("listbox",{name:"입력 제안"});
  await expect(list.getByRole("option")).toHaveCount(2);
  await type.press("ArrowDown");
  await type.press("ArrowDown");
  await type.press("Enter");
  await expect(type).toHaveValue("서버 검토");
  await expect(list).toBeHidden();
  await type.fill("검토");
  await list.getByText("계약 검토").click();
  await expect(type).toHaveValue("계약 검토");
  await expect(form.locator("[name=estimate-json]")).toHaveValue(/계약 검토/);
  await type.click();
  await page.screenshot({path:info.outputPath("task-hints.png")});
  await type.press("Escape");
  await expect(list).toBeHidden();
  await type.fill("새 유형");
  await expect(type).toHaveValue("새 유형");
  await expect(form).toBeVisible();
});

test("controls · compact music settings stay with search and the source row stays intact",async({page},info)=>{
  await page.route("https://i.ytimg.com/**",route=>route.abort());
  await page.setViewportSize({width:320,height:700});
  await page.goto("/?app=music");
  const toolbar=page.locator(".music-top:visible");
  const options=button(toolbar,"YouTube 검색 설정");
  const search=toolbar.getByLabel("YouTube 음악 검색",{exact:true});
  const files=button(toolbar,"내 파일 열기");
  const mode=toolbar.getByLabel("YouTube 영상 표시");
  await expect(options).toBeVisible();
  const center=async element=>{
    const r=await element.boundingBox();
    return r.y+r.height/2;
  };
  for (const width of [320,340,360,390]) {
    await page.setViewportSize({width,height:700});
    await expect.poll(async()=>Math.abs(await center(files)-await center(mode))).toBeLessThan(4);
    const settings=await center(options);
    expect(Math.min(Math.abs(settings-await center(search)),Math.abs(settings-await center(mode)))).toBeLessThan(4);
    if(width===320) await page.screenshot({path:info.outputPath("compact-music.png")});
  }
});

test("controls · empty journal starts with a mood, counts distinct days and clears a failed search",async({page},info)=>{
  const records=[];
  await page.route("**/api/workspace/journal",route=>route.fulfill({json:{records,revision:""}}));
  await page.emulateMedia({colorScheme:"dark"});
  await page.setViewportSize({width:320,height:710});
  await page.goto("/?app=journal");
  const start=page.locator(".journal-start");
  await expect(start).toBeVisible();
  await page.screenshot({path:info.outputPath("journal-start.png")});
  await button(start,"좋음").click();
  const modal=page.locator("dialog[open]");
  await expect(modal.locator('[name=mood]')).toHaveValue("4");
  const day=await modal.locator('[name=day]').inputValue();
  await page.keyboard.press("Escape");
  for(let i=0;i<25;i++)records.push({id:"day"+i,day,title:"일기 "+i,mood:4,body:"내용"});
  await page.reload();
  await expect(page.locator(".ws-feature")).toContainText("기록한 날 1일");
  await expect(page.locator(".ws-chart a")).toHaveCount(25);
  expect(await page.locator(".ws-chart").evaluate(node=>node.scrollWidth>node.clientWidth)).toBe(true);
  const find=page.locator(".ws-find input").first();
  await find.fill("없는 기록");
  await expect(start).toHaveCount(0);
  await button(page.locator(".ws-empty"),"검색어 지우기").click();
  await expect(find).toHaveValue("");
  await expect(page.locator(".ws-chart")).toBeVisible();
});

test("center review · scoped search, keyboard, session history and a narrow screen",async({page},info)=>{
  await page.emulateMedia({colorScheme:"dark"});
  await page.goto("/");
  await button(page,"독 센터").click();
  const dialog=page.locator("dialog.hub-center");
  await dialog.press("Control+k");
  const input=dialog.getByLabel("독 센터 기능 찾기");
  await expect(input).toBeFocused();
  await expect(dialog.locator(".or-scopes button")).toHaveCount(20);
  await dialog.screenshot({path:info.outputPath("finder-sections.png")});
  await button(dialog,"운영 기능만 보기").click();
  const rows=dialog.locator(".or-found>div");
  await expect(rows.first().locator("small")).toHaveText("운영");
  await input.press("PageDown");
  await expect(rows.first()).toHaveAttribute("data-active","false");
  await input.press("PageUp");
  await expect(rows.first()).toHaveAttribute("data-active","true");
  await input.fill("없는기능999");
  await button(dialog,"전체 기능 보기").click();
  await expect(input).toHaveValue("");
  await input.fill("전기요금 실측");
  await expect(rows.first()).toContainText("실측 전력과 전기요금");
  await input.press("Enter");
  await expect(dialog.locator("details[open]>summary").filter({hasText:"실측 전력과 전기요금"})).toBeVisible();
  await page.setViewportSize({width:320,height:670});
  await button(dialog,"독 센터 기능 검색").click();
  await button(dialog,"기능 분류 선택").click();
  await expect(button(dialog,"최근 사용 기능만 보기")).toBeVisible();
  await page.screenshot({path:info.outputPath("finder-phone.png")});
  await page.keyboard.press("Escape");
  await expect(input).toBeFocused();
  await button(dialog,"기능 분류 선택").click();
  await button(dialog,"최근 사용 기능만 보기").click();
  await expect(rows.first()).toContainText("실측 전력과 전기요금");
  await button(dialog,"기록 지우기").click();
  await expect(rows).toHaveCount(0);
  await expect(dialog.locator(".or-nothing")).toContainText("최근에 연 기능이 없습니다.");
  await button(dialog,"전체 기능 보기").click();
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});

test("center review · typed approval needs an exact match and stays inside the parent",async({page},info)=>{
  const approvals=[];
  const job={id:"mock-review",name:"주간 점검",state:"pending",done:0,steps:[{id:"demo",name:"example"}],history:[]};
  await page.route("**/api/hub/wave/jobs",r=>r.fulfill({json:{items:[job]}}));
  await page.route("**/api/hub/wave/jobs/mock-review",r=>{
    approvals.push(r.request().postDataJSON());
    return r.fulfill({json:{}});
  });
  await page.emulateMedia({colorScheme:"dark"});
  await page.goto("/");
  await button(page,"독 센터").click();
  const hub=page.locator("dialog.hub-center");
  await button(hub,"독 센터 기능 검색").click();
  const search=hub.getByLabel("독 센터 기능 찾기");
  await search.fill("작업과 변경 승인");
  await search.press("Enter");
  await hub.locator("summary").filter({hasText:job.name}).first().click();
  const start=button(hub,"검토 후 승인").first();
  await start.click();
  const dialog=page.getByRole("dialog",{name:"입력 확인"});
  const input=dialog.locator("input");
  await expect(input).toBeFocused();
  await input.fill(job.name+" ");
  await expect(button(dialog,"확인")).toBeDisabled();
  await input.press("Enter");
  await expect(input).toBeVisible();
  await input.press("Escape");
  await expect(start).toBeFocused();
  await start.click();
  await input.fill(job.name);
  await page.mouse.click(3,3);
  await expect(dialog).toHaveCount(0);
  await expect(hub).toBeVisible();
  expect(approvals).toEqual([]);
  await start.click();
  await input.fill(job.name);
  await dialog.screenshot({path:info.outputPath("approval.png")});
  await button(dialog,"확인").click();
  await expect.poll(()=>approvals).toEqual([{action:"approve",confirm:job.name}]);
});

test("center review · retry a failed save, keep filters, and never replay a stale change",async({page}, info)=>{
  await page.setViewportSize({width:360,height:780});
  await page.emulateMedia({colorScheme:"dark"});
  let doc={revision:"first",records:[{id:"a",title:"우유",shop:"마트",quantity:"1개",done:false}]};
  const sent=[];
  await page.route("**/api/workspace/shopping",route=>{
    if(route.request().method()==="GET")return route.fulfill({json:doc});
    const payload=route.request().postDataJSON();
    sent.push(payload);
    if(sent.length===1)return route.fulfill({status:503,json:{detail:"일시적인 저장 오류"}});
    if(sent.length===2){
      doc={...payload,revision:"second"};
      return route.fulfill({json:doc});
    }
    doc={revision:"third",records:doc.records.map(r=>({...r,title:"우유 2병"}))};
    return route.fulfill({status:409,json:{detail:"다른 화면에서 기록이 변경되었습니다."}});
  });
  await page.goto("/?app=shopping");
  const ws=page.locator('.ws[data-tool="shopping"]');
  const input=ws.locator(".ws-find input").first();
  await input.fill("우유");
  await button(ws,"구매").click();
  const notice=ws.locator(".ws-notice");
  await expect(notice).toContainText("일시적인 저장 오류");
  await expect(button(notice,"저장 재시도")).toBeInViewport({ratio:1});
  await page.screenshot({path:info.outputPath("save-retry.png")});
  await button(notice,"저장 재시도").click();
  await expect(button(ws,"구매함")).toBeVisible();
  expect(sent[1]).toEqual(sent[0]);
  await button(ws,"구매함").click();
  await expect(notice).toContainText("다른 화면에서");
  await expect(button(notice,"저장 재시도")).toHaveCount(0);
  await button(notice,"최신 기록 불러오기").click();
  await expect(ws.locator(".ws-card")).toContainText("우유 2병");
  await expect(input).toHaveValue("우유");
  await expect(button(notice,"입력 파일 저장")).toBeVisible();
  await expect(button(notice,"저장 재시도")).toHaveCount(0);
  expect(sent).toHaveLength(3);
  const download=page.waitForEvent("download");
  await button(notice,"입력 파일 저장").click();
  const path=await (await download).path();
  const {readFile}=await import("node:fs/promises");
  const backup=JSON.parse(await readFile(path,"utf8"));
  expect(backup.records).toEqual(sent[2].records);
});

test("center review · expanded dock center panels keep phone controls inside their cards",async({page})=>{
  await page.setViewportSize({width:320,height:715});
  await page.goto("/");
  await button(page,"독 센터").click();
  const dialog=page.locator("dialog.hub-center");
  const menu=dialog.locator(".hc-menu");
  await menu.waitFor();
  const names=await menu.getByRole("button").evaluateAll(nodes=>nodes.map(el=>el.getAttribute("aria-label")));
  expect(names.length).toBeGreaterThanOrEqual(16);
  for(const name of names) await test.step(name,async()=>{
    const tab=button(menu,name);
    await tab.click();
    await expect(tab).toHaveAttribute("aria-pressed","true");
    const panel=dialog.locator(".hc-content");
    await expect(panel).toBeVisible();
    const issues=await panel.evaluate(async root=>{
      const view=root.ownerDocument.defaultView;
      for(let pass=0;pass<2;pass++){
        for(const detail of root.querySelectorAll("details"))if(detail.clientWidth)detail.open=true;
        await new Promise(resolve=>view.setTimeout(resolve,160));
      }
      const problems=[];
      if (root.scrollWidth-root.clientWidth>3)problems.push("horizontal overflow");
      for(const el of root.querySelectorAll("button,summary,textarea,input,select")){
        if(!el.clientHeight || !el.clientWidth || el.closest("[hidden],[inert]"))continue;
        const style=view.getComputedStyle(el);
        if(style.visibility==="hidden" || style.opacity==="0")continue;
        const rect=el.getBoundingClientRect();
        if(el.matches(".dock-date > input") && rect.width<({time:112,date:130,month:142,"datetime-local":192}[el.type] || 0))
          problems.push("narrow "+el.type+" "+(el.ariaLabel || el.labels?.[0]?.textContent));
        if(rect.right>view.innerWidth+1 || rect.left< -1) problems.push("outside "+el.tagName+" "+el.textContent.slice(0,24));
        if(el.matches("input,textarea")&&!el.title&&!el.ariaLabel&&!el.placeholder&&!el.labels?.length&&!el.getAttribute("aria-labelledby"))
          problems.push("unnamed "+el.tagName+" "+el.type);
      }
      return problems;
    });
    expect.soft(issues,name).toEqual([]);
  });
});

test("entry review · calendar follows keyboard, pointer, focus and per-field reset",async({page},info)=>{
  await page.setViewportSize({width:360,height:670});
  await page.goto("/?app=calendar");
  await button(page,"일정 추가").click();
  const editor=page.locator("dialog.ws-entry[open]");
  const title=editor.locator("input[name=title]");
  await expect(title).toBeFocused();
  await title.fill("팀 회의");
  const day=editor.locator("input[name=day]");
  const initial=await day.inputValue();
  await day.fill("2028-02-28");
  await day.press("Alt+ArrowDown");
  const panel=editor.locator(".dock-date-panel");
  await expect(button(panel,"2028-02-28")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(button(panel,"2028-02-29")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(day).toHaveValue("2028-02-28");
  const open=button(editor,"시작 날짜 달력 열기");
  await expect(open).toBeFocused();
  await open.click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(day).toHaveValue("2028-02-29");
  await open.click();
  await expect(button(panel,"내일")).toBeInViewport({ratio:1});
  await expect(button(panel,"지우기")).toHaveCount(0);
  await page.screenshot({path:info.outputPath("entry-calendar.png")});
  await editor.locator("h2").click();
  await expect(panel).toHaveCount(0);
  await button(editor,"시작 날짜 되돌리기").click();
  await expect(day).toHaveValue(initial);
  await expect(title).toHaveValue("팀 회의");
  await page.setViewportSize({width:740,height:360});
  await open.click();
  await expect(button(panel,"오늘")).toBeInViewport({ratio:1});
  await button(panel,"내일").click();
  await expect(day).not.toHaveValue(initial);
  await expect(button(editor,"저장")).toBeInViewport({ratio:1});
});

test("entry review · validate, expand and restore without losing edits, then save once",async({page},info)=>{
  const writes=[];
  await page.route("**/api/workspace/meetings",async route=>{
    if(route.request().method()==="PUT") writes.push(route.request().postDataJSON());
    await route.fulfill({json:{records:[],...writes.at(-1),revision:writes.length?"second":"first"}});
  });
  await page.setViewportSize({width:360,height:655});
  await page.goto("/?app=meetings");
  await button(page,"회의 기록").click();
  const editor=page.locator("dialog.ws-entry[open]");
  const title=editor.locator("input[name=title]");
  await title.fill("  ");
  await button(editor,"저장").click();
  await expect(title).toHaveAttribute("aria-invalid","true");
  await expect(title).toBeFocused();
  await expect(title).toHaveAccessibleDescription("필수 항목을 입력하세요.");
  await title.fill("주간 회의");
  await expect(title).not.toHaveAttribute("aria-invalid","true");
  await editor.locator('[name=people]').fill("민호, 예진");
  await editor.locator('[name=actions]').fill("일정 확인");
  const body=editor.locator('textarea[name=body]');
  const tools=editor.locator(".entry-field:has(textarea[name=body])");
  const text="업데이트 논의와 다음 배포 계획\n".repeat(30);
  await body.fill(text);
  await tools.getByRole("button",{name:/넓게 쓰기/}).click();
  await expect(body).toBeFocused();
  await expect(title).toBeHidden();
  await expect(button(editor,"저장")).toBeInViewport({ratio:1});
  await page.screenshot({path:info.outputPath("entry-writing.png")});
  await page.keyboard.press("Escape");
  await expect(title).toBeVisible();
  await expect(body).toHaveValue(text);
  await tools.getByRole("button",{name:/되돌리기/}).click();
  await expect(body).toHaveValue("");
  await expect(title).toHaveValue("주간 회의");
  await body.fill("서비스 점검");
  await body.press("Control+s");
  await expect(editor).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0].records[0]).toMatchObject({title:"주간 회의",body:"서비스 점검",actions:"일정 확인"});
});

test("entry review · time rejects invalid hours and commits only on Apply",async({page},info)=>{
  await page.emulateMedia({colorScheme:"dark"});
  await page.goto("/?app=calendar");
  await button(page,"일정 추가").click();
  const editor=page.locator("dialog.ws-entry[open]");
  const time=editor.locator('[name=time]');
  await button(editor,"시작 시간 시각 선택").click();
  const panel=editor.locator(".dock-date-panel");
  const hours=panel.getByLabel("시간 (24시간제)");
  const minutes=panel.getByLabel("분 입력");
  await hours.fill("25");
  await expect(button(panel,"적용")).toBeDisabled();
  await hours.fill("16");
  await minutes.fill("25");
  await minutes.press("Shift+ArrowUp");
  await expect(minutes).toHaveValue("30");
  await expect(time).toHaveValue("09:00");
  await page.screenshot({path:info.outputPath("entry-time.png")});
  await button(panel,"적용").click();
  await expect(time).toHaveValue("16:30");
  await button(editor,"시작 시간 되돌리기").click();
  await expect(time).toHaveValue("09:00");
});

test("entry review · listening months honor the configured limits and preserve keyboard access",async({page},info)=>{
  await page.setViewportSize({width:360,height:740});
  await page.goto("/?app=music");
  await button(page,"보관함").click();
  await page.getByText(/감상 통계 ·/).click();
  const field=page.locator('input[aria-label="감상 월"]');
  await button(page,"감상 월 연월 선택").click();
  const panel=page.locator(".month-picker");
  const year=panel.getByLabel("연도",{exact:true});
  await expect(button(panel,"다음 연도")).toBeDisabled();
  await year.fill("1999");
  await expect(button(panel,"1월")).toBeDisabled();
  await year.fill("2000");
  await expect(button(panel,"이전 연도")).toBeDisabled();
  await page.screenshot({path:info.outputPath("entry-month.png")});
  await button(panel,"2월").click();
  await expect(field).toHaveValue("2000-02");
});

test("entry review · date and time apply together, keeping seconds and the local time",async({page},info)=>{
  await replace(page,"hub/feed",{services:[{id:"prom",name:"CPU",provider:"prometheus",metrics:{cpu:42},at:Date.now()/1000,error:false}]});
  await page.setViewportSize({width:360,height:760});
  await page.goto("/");
  const sheet=await jump(page,"서비스 분석");
  await button(sheet,"배포 영향").click();
  const field=sheet.getByLabel("배포 시각");
  // Exercise the same control with the precision used for index source timestamps.
  await field.evaluate(el=>el.step="1");
  await field.fill("2026-05-14T12:15:16");
  await field.press("Alt+ArrowDown");
  const panel=page.locator(".dock-date-panel");
  await button(panel,"2026-05-15").click();
  await panel.getByLabel("초 입력").fill("42");
  await expect(field).toHaveValue("2026-05-14T12:15:16");
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("2026-05-14T12:15:16");
  await field.press("Alt+ArrowDown");
  await button(panel,"2026-05-15").click();
  await panel.getByLabel("초 입력").fill("42");
  await page.screenshot({path:info.outputPath("entry-combined.png")});
  await button(panel,"적용").click();
  await expect(field).toHaveValue("2026-05-15T12:15:42");
});

test("entry review · actions and clock stay inside a simulated software keyboard viewport",async({page},info)=>{
  await page.setViewportSize({width:360,height:784});
  await page.goto("/?app=calendar");
  await button(page,"일정 추가").click();
  const editor=page.locator("dialog.ws-entry[open]");
  const trigger=button(editor,"시작 시간 시각 선택");
  await trigger.click();
  const picker=editor.locator(".dock-date-panel");
  await picker.getByLabel("시간 (24시간제)").focus();
  await page.evaluate(()=>{
    const view=globalThis.visualViewport;
    Object.defineProperties(view,{
      height:{configurable:true,value:378},
      offsetTop:{configurable:true,value:48},
    });
    view.dispatchEvent(new globalThis.Event("resize"));
  });
  for(const item of [editor,picker]){
    await expect.poll(()=>item.evaluate(el=>{
      const {top,bottom}=el.getBoundingClientRect();
      return top>=48 && bottom<=426;
    })).toBe(true);
  }
  await page.screenshot({path:info.outputPath("entry-keyboard.png")});
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  await expect(picker).toHaveCount(0);
  await page.evaluate(()=>{
    const view=globalThis.visualViewport;
    delete view.height;
    delete view.offsetTop;
    view.dispatchEvent(new globalThis.Event("resize"));
  });
  await expect.poll(()=>editor.evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThan(400);
});

async function sampleRecords(page,app,records) {
  await page.route("**/api/workspace/"+app,route=>route.fulfill({json:{revision:"sample",records}}));
  await page.goto("/?app="+app);
  const ws=page.locator('.ws[data-compact=false][data-tool="'+app+'"]');
  await expect(ws.locator(".ws-main")).toBeVisible();
  return ws;
}

test("record list · keep the original order, pin only ids and jump with initials inside filters",async({page},info)=>{
  await page.setViewportSize({width:360,height:759});
  await page.emulateMedia({colorScheme:"dark"});
  const contacts=Array.from({length:31},(_,i)=>({
    id:"p"+i,title:i===28?"서지윤":"동료 "+(i+1),company:i===28?"기획팀":"개발팀",
    phone:"010-1234-"+String(5000+i),email:"",history:[],birthday:"",
  }));
  const ws=await sampleRecords(page,"contacts",contacts);
  const open=button(ws,"기록으로 이동");
  await button(ws,"간단히 보기").click();
  await expect(ws.locator(".record-summary")).toHaveCount(31);
  await open.click();
  const panel=page.getByRole("dialog",{name:"기록으로 이동"});
  const input=panel.getByRole("searchbox");
  await expect(input).toBeFocused();
  await input.fill("ㅅㅈㅇ");
  await expect(panel.locator(".record-link")).toHaveCount(1);
  await button(panel,"서지윤 목록에 고정").click();
  await input.press("Escape");
  await expect(open).toBeFocused();
  await page.reload();
  await expect(button(ws,"간단히 보기")).toHaveAttribute("aria-pressed","true");
  await open.click();
  await expect(panel.locator(".record-link").first()).toContainText("서지윤");
  const stored=await page.evaluate(()=>Object.entries(globalThis.localStorage).filter(([k])=>k.startsWith("dock:record-view:")));
  expect(stored).toHaveLength(1);
  expect(JSON.parse(stored[0][1])).toEqual({compact:true,pins:["p28"]});
  await expect(panel).toBeInViewport({ratio:1});
  await page.screenshot({path:info.outputPath("record-jump.png")});
  await input.press("ArrowDown");
  await input.press("ArrowUp");
  await input.press("Enter");
  const picked=ws.locator('[data-row=p28]');
  await expect(picked).toBeFocused();
  await expect(picked.locator(".ws-card")).toBeInViewport();
  await expect(picked.locator(".record-summary")).toHaveAttribute("aria-expanded","true");
  await expect(ws.locator(".record-summary").first()).toContainText("동료 1");
  await page.screenshot({path:info.outputPath("record-summary.png")});
  await button(picked,"목록으로").click();
  await expect(open).toBeFocused();
  await expect(open).toBeInViewport();
  await expect.poll(()=>ws.locator(".record-summary").first().evaluate(el=>
    Math.abs(el.clientWidth-el.parentElement.clientWidth))).toBeLessThan(4);
  await ws.getByLabel("소속",{exact:true}).selectOption("개발팀");
  await open.click();
  await button(panel,"고정만 보기").click();
  await expect(panel.locator(".record-link")).toHaveCount(0);
  await button(panel,"모두 보기").click();
  await expect(panel.locator(".record-link")).toHaveCount(30);
  await page.mouse.click(4,4);
  await expect(panel).toHaveCount(0);
});

test("record list · compact view preserves unsaved inputs, long text expands and collapses",async({page},info)=>{
  const long="긴 내용도 바로 확인할 수 있습니다.\n".repeat(100);
  await page.setViewportSize({width:320,height:650});
  await page.emulateMedia({reducedMotion:"reduce"});
  const books=["읽고 싶은 책","도서관".repeat(28)].map((title,i)=>({id:"b"+i,title,page:2,total:230,author:"작가",quotes:i?"":long}));
  const ws=await sampleRecords(page,"library",books);
  const row=ws.locator("[data-row=b0]");
  const other=ws.locator("[data-row=b1]");
  await button(other,"제목 펼치기").click();
  await button(other,"제목 접기").click();
  const body=row.locator(".record-text p");
  await expect(row.getByRole("button",{name:"더보기"})).toBeVisible();
  expect(await body.evaluate(el=>el.clientHeight)).toBeLessThan(140);
  await row.getByRole("button",{name:"더보기"}).click();
  expect(await body.evaluate(el=>el.clientHeight)).toBeGreaterThan(1200);
  await button(row,"접기").click();
  await expect(body).toBeInViewport();
  const note=row.getByLabel("문장 수집",{exact:true});
  await note.fill("작성하던 문장");
  await button(ws,"간단히 보기").click();
  await expect(note).toBeHidden();
  await row.locator(".record-summary").click();
  await expect(note).toHaveValue("작성하던 문장");
  await button(ws,"카드 보기").click();
  await expect(note).toHaveValue("작성하던 문장");
  await page.screenshot({path:info.outputPath("record-expand.png")});
});

test("record list · distinguish no matches from an empty app and clear all active filters",async({page},info)=>{
  await page.setViewportSize({width:320,height:675});
  await page.emulateMedia({colorScheme:"dark"});
  const doc=[{id:"s1",title:"우유",shop:"마트",quantity:"2개",done:true},
    {id:"s2",title:"사과",shop:"시장",quantity:"1개",done:false}];
  const ws=await sampleRecords(page,"shopping",doc);
  await button(ws,"남은 품목만").click();
  await ws.getByLabel("장보기 목록",{exact:true}).selectOption("마트");
  await expect(ws.locator(".ws-empty")).toContainText("남은 품목이 없습니다.");
  await ws.getByLabel("항목 검색").fill("감자");
  await expect(ws.locator(".ws-meter")).toHaveCount(0);
  await expect(ws.locator(".ws-empty")).toContainText("조건에 맞는 기록이 없습니다.");
  await page.screenshot({path:info.outputPath("record-filter.png")});
  await button(ws,"필터 초기화").click();
  await expect(ws.getByLabel("항목 검색")).toBeFocused();
  await expect(ws.getByLabel("장보기 목록",{exact:true})).toHaveValue("");
  await expect(button(ws,"남은 품목만")).toHaveAttribute("aria-pressed","false");
  await expect(ws.locator(".ws-card")).toHaveCount(2);
  const other=await sampleRecords(page,"goals",[]);
  await expect(other.locator(".ws-empty")).toContainText("아직 기록이 없습니다.");
  await expect(button(other,"필터 초기화")).toHaveCount(0);
});

test("record list · refresh failures keep cached records visible and can be retried",async({page},info)=>{
  let failed=false, title="장보기 기록";
  await page.route("**/api/workspace/shopping",route=>{
    if(failed)return route.fulfill({status:503,json:{detail:"Test failure"}});
    return route.fulfill({json:{revision:"a",records:[{id:"first",title,shop:"마트",quantity:"1개",done:false}]}});
  });
  await page.setViewportSize({width:360,height:755});
  await page.goto("/?app=shopping");
  const ws=page.locator('.ws[data-compact=false][data-tool="shopping"]');
  await expect(ws.locator(".ws-card")).toContainText(title);
  await button(page,"전체 앱으로 돌아가기").click();
  await expect(page.locator(".tool-directory")).toBeVisible();
  await expect(ws).toHaveCount(0);
  failed=true;
  await page.goBack();
  const status=ws.locator(".ws-stale");
  await expect(status).toContainText("최신 기록을 확인하지 못했습니다.");
  await expect(ws.locator(".ws-card")).toContainText(title);
  await page.screenshot({path:info.outputPath("record-refresh.png")});
  title="업데이트된 장보기";
  failed=false;
  await button(status,"다시 시도").click();
  await expect(status).toHaveCount(0);
  await expect(ws.locator(".ws-card")).toContainText(title);
});

test("record list · title and controls share a row and journal dates open a compact entry",async({page})=>{
  await page.setViewportSize({width:320,height:675});
  const day=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"}).format(new Date());
  const entries=[1,2,3].map(i=>({id:"t"+i,title:"일기 "+i,day,mood:3,body:"긴 하루 "+i}));
  const ws=await sampleRecords(page,"journal",entries);
  const heading=page.locator(".startpage-heading:visible").first();
  const title=await heading.locator("h1").boundingBox();
  const search=await button(heading,"검색 열기").boundingBox();
  expect(Math.abs(title.y+title.height/2 - search.y-search.height/2)).toBeLessThan(4);
  await button(ws,"간단히 보기").click();
  await ws.locator(".ws-chart a").first().click();
  await expect(ws.locator("#entry-t1")).toBeFocused();
  await expect(ws.locator("#entry-t1 .ws-card")).toContainText("긴 하루 1");
  await expect(ws.locator("#entry-t1 .ws-card")).toBeInViewport();
});

test("record list · a thousand items stay navigable with keyboard, preview and reset",async({page},info)=>{
  await page.emulateMedia({colorScheme:"dark",reducedMotion:"reduce"});
  const records=Array.from({length:1000},(_,i)=>({
    id:"row"+i,title:i===999?"회의실 프로젝터":"비품 "+(i+1),location:"작업실",
    quantity:1,minimum:0,warranty:"",history:[],
  }));
  const ws=await sampleRecords(page,"assets",records);
  await button(ws,"간단히 보기").click();
  await page.reload();
  await expect(ws.locator(".record-summary")).toHaveCount(1000);
  await expect(ws.locator(".ws-card")).toHaveCount(0);
  const scroll=()=>ws.evaluate(el=>el.closest(".startpage-main").scrollTop);
  const previous=await scroll();
  const open=button(ws,"기록으로 이동");
  await open.click();
  const panel=page.getByRole("dialog",{name:"기록으로 이동"});
  const input=panel.getByRole("searchbox");
  await input.press("ArrowUp");
  await expect(panel.locator('[aria-current=true]')).toContainText("회의실 프로젝터");
  await input.fill("ㅎㅇㅅ ㅍㄹㅈㅌ");
  await expect(panel.locator(".record-link")).toHaveCount(1);
  await input.press("Enter");
  const row=ws.locator("[data-row=row999]");
  await expect(row.locator(".ws-card")).toBeInViewport();
  await expect(ws.locator(".ws-card")).toHaveCount(1);
  await row.press("Escape");
  await expect(open).toBeInViewport();
  await expect.poll(scroll).toBe(previous);
  await page.screenshot({path:info.outputPath("record-thousand.png")});
});

test("record list · long board entries fit phones and empty search resets the project too",async({page})=>{
  await page.setViewportSize({width:320,height:655});
  const body="회의 내용과 결정 사항을 정리합니다.\n".repeat(185);
  const ws=await sampleRecords(page,"kanban",[{id:"task",title:"일정 확인",stage:"진행",project:"문서",body,due:""}]);
  const card=ws.locator(".ws-card");
  expect(await card.evaluate(el=>el.offsetHeight)).toBeLessThan(300);
  await button(card,"더보기").click();
  await expect(button(card,"접기")).toHaveAttribute("aria-expanded","true");
  await button(card,"접기").click();
  await expect.poll(()=>card.evaluate(el=>el.offsetHeight)).toBeLessThan(300);
  await ws.getByLabel("프로젝트",{exact:true}).selectOption("문서");
  await ws.getByLabel("항목 검색").fill("검색되지 않는 문장");
  await expect(ws.locator(".ws-board")).toBeHidden();
  await button(ws,"필터 초기화").click();
  await expect(ws.getByLabel("프로젝트",{exact:true})).toHaveValue("");
  await expect(card).toBeVisible();
});

async function miniFixture(page,app,records,width=390){
  await page.setViewportSize({width,height:804});
  await page.emulateMedia({colorScheme:"dark",reducedMotion:"reduce"});
  await replace(page,"dashboard/bookmarks",{tiles:[{i:app,x:0,y:0,w:12,h:4,footer:false}]});
  if(records)await page.route("**/api/workspace/"+app,r=>r.fulfill({json:{revision:"1",records}}));
  await page.goto("/");
  const tile=page.locator('.home-tile[data-tile="'+app+'"]');
  await expect(tile.locator(".ws[data-compact=true] .ws-main")).toBeVisible();
  return tile;
}

test("compact apps · choose, pin and resume a book by id with keyboard and Korean search",async({page},info)=>{
  const records=Array.from({length:19},(_,i)=>({id:"b"+i,title:i===15?"여름 산책":"도서 "+(i+1),
    author:i===15?"김별":"홍길동",total:275,page:i+1}));
  const tile=await miniFixture(page,"library",records);
  const trigger=button(tile,"읽는 책");
  const initial=await tile.boundingBox();
  await trigger.click();
  const popup=page.getByRole("dialog",{name:"기록으로 이동"});
  const search=popup.getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("ㄱㅂ");
  await expect(popup.locator(".record-link")).toHaveCount(1);
  await button(popup,"여름 산책 목록에 고정").click();
  await search.press("Enter");
  await expect(trigger).toBeFocused();
  await expect(trigger).toContainText("여름 산책");
  await expect(tile).toContainText("16/275");
  await button(tile,"이전 기록").click();
  await expect(trigger).toContainText("도서 15");
  await trigger.press("ArrowRight");
  await page.reload();
  await expect(trigger).toContainText("여름 산책");
  await trigger.press("ArrowDown");
  await expect(popup.locator(".record-link").first()).toContainText("여름 산책");
  await expect(popup).toBeInViewport({ratio:1});
  await button(popup,"고정만 보기").click();
  await expect(popup.locator(".record-link")).toHaveCount(1);
  await page.screenshot({path:info.outputPath("mini-choose.png")});
  await search.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.mouse.click(6,6);
  await expect(popup).toHaveCount(0);
  expect((await tile.boundingBox()).height).toBe(initial.height);
  const state=await page.evaluate(()=>Object.entries(globalThis.localStorage).filter(([k])=>k.startsWith("dock:mini-selection:")).map(([,v])=>v));
  expect(state).toEqual(["b15"]);
  records.splice(15,1);
  await page.reload();
  await expect(trigger).toContainText("도서 1");
});

test("compact apps · no cutoff after twelve contacts, find by number, clear and collapse",async({page})=>{
  const list=Array.from({length:21},(_,i)=>({id:"c"+i,title:"동료 "+(i+1),phone:"010-0000-"+(5000+i),email:"",company:""}));
  const tile=await miniFixture(page,"contacts",list,320);
  const rows=tile.locator(".mini-result");
  await expect(rows).toHaveCount(8);
  await tile.locator(".mini-more").click();
  await tile.locator(".mini-more").click();
  await expect(rows).toHaveCount(21);
  await button(tile,"접기").click();
  const input=tile.getByRole("searchbox");
  await expect(input).toBeFocused();
  await input.fill("5020");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("동료 21");
  await input.fill("없는 사람");
  await expect(tile).toContainText("검색 결과가 없습니다.");
  await input.press("Escape");
  await expect(rows).toHaveCount(8);
});


function miniWrites(page,app,records,{fail=false}={}){
  let rev=1;
  return page.route("**/api/workspace/"+app,route=>{
    if(route.request().method()==="PUT"){
      if(fail){
        fail=false;
        return route.fulfill({status:503,json:{detail:"저장하지 못했습니다. "+"Emergency".repeat(8)}});
      }
      const body=route.request().postDataJSON();
      expect(body.revision).toBe(String(rev));
      records.splice(0,records.length,...body.records);
      rev++;
    }
    return route.fulfill({json:{revision:String(rev),records}});
  });
}

test("compact apps · checklist filters, retry inside the tile, undo and add another habit",async({page},info)=>{
  const records=Array.from({length:23},(_,i)=>({id:"h"+i,title:i?"걷기 "+i:"일찍 일어나기",days:[],target:7}));
  await miniWrites(page,"habits",records,{fail:true});
  const tile=await miniFixture(page,"habits",null,320);
  const list=tile.getByRole("checkbox");
  const filter=button(tile,"남은 항목만 보기");
  await filter.click();
  await list.first().click();
  const alert=tile.getByRole("alert");
  await expect(alert).toContainText("저장하지 못했습니다.");
  expect(await tile.locator(".tile-content").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await button(alert,"저장 재시도").click();
  await expect(alert).toHaveCount(0);
  await expect(list).toHaveCount(22);
  await expect(filter).toHaveAttribute("aria-pressed","true");
  await expect(button(tile,"실행 취소")).toBeInViewport();
  await button(tile,"실행 취소").click();
  await expect(list).toHaveCount(23);
  await tile.getByLabel("새 습관",{exact:true}).fill("물 마시기");
  await button(tile,"새 습관 저장").click();
  await expect(list).toHaveCount(24);
  await expect(tile.getByLabel("새 습관",{exact:true})).toHaveValue("");
  await page.setViewportSize({width:1366,height:900});
  await tile.scrollIntoViewIfNeeded();
  await tile.screenshot({path:info.outputPath("mini-checks.png")});
});

test("compact apps · edit the current page, reject out of range values and undo",async({page})=>{
  const records=[{id:"a",title:"도서관",author:"김도윤",total:341,page:17}];
  await miniWrites(page,"library",records);
  const tile=await miniFixture(page,"library",null,320);
  await button(tile,"쪽수 변경").click();
  const pageInput=tile.getByLabel("읽은 쪽수",{exact:true});
  await pageInput.fill("342");
  await button(tile,"쪽수 저장").click();
  await expect(pageInput).toBeVisible();
  expect(records[0].page).toBe(17);
  await pageInput.fill("89");
  await pageInput.press("Enter");
  await expect(button(tile,"쪽수 변경")).toContainText("89/341");
  await button(tile,"실행 취소").click();
  await expect(button(tile,"쪽수 변경")).toContainText("17/341");
});

test("compact apps · per-record drafts and recipe portions stay with the intended record",async({page})=>{
  const records=[{id:"a",title:"서버 오류",severity:"낮음",history:[]},{id:"b",title:"정전",severity:"높음",history:[]}];
  const tile=await miniFixture(page,"incidents",records);
  const input=tile.getByLabel("대응 내용",{exact:true});
  await input.fill("서버 재시작");
  await button(tile,"다음 기록").click();
  await expect(input).toHaveValue("");
  await input.fill("전원 점검");
  await button(tile,"이전 기록").click();
  await expect(input).toHaveValue("서버 재시작");
  const recipes=await miniFixture(page,"recipes",[
    {id:"r1",title:"달걀말이",servings:1,ingredients:"달걀 | 2 | 개"},
    {id:"r2",title:"쿠키",servings:4,ingredients:"밀가루 | 300 | g"}
  ]);
  await button(recipes,"인분 늘리기").click();
  await expect(recipes).toContainText("2인분");
  await button(recipes,"다음 기록").click();
  await expect(recipes).toContainText("4인분");
  await button(recipes,"이전 기록").click();
  await expect(recipes).toContainText("2인분");
});

test("compact apps · kanban honors the same limits and entry date as the main board",async({page})=>{
  const records=[{id:"1",title:"점검",stage:"대기",entered:"2020-02-01"},{id:"2",title:"진단",stage:"검토"}];
  await miniWrites(page,"kanban",records);
  await replace(page,"hub/plan",{limits:{"검토":{count:1}}});
  const tile=await miniFixture(page,"kanban",null,320);
  const stage=tile.locator('select[aria-label="점검 단계"]');
  await expect(stage.locator('option[value="검토"]')).toBeDisabled();
  await stage.selectOption("진행");
  await expect(stage).toHaveValue("진행");
  expect(records[0].entered).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(records[0].entered).not.toBe("2020-02-01");
});

test("compact apps · local files can be replaced, cleared and reopened on the narrowest tile",async({page},info)=>{
  const table=await miniFixture(page,"data",[],320);
  const picker=table.getByLabel("표 파일",{exact:true});
  const sample={name:"주간집계".repeat(10)+".csv",mimeType:"text/csv",buffer:Buffer.from("요일,방문\n월,1\n화,1")};
  await picker.setInputFiles(sample);
  await expect(table.locator(".mini-data")).toContainText("고유 값 2개");
  await table.getByLabel("통계 열").selectOption("1");
  await expect(table.locator(".mini-data")).toContainText("고유 값 1개");
  await picker.setInputFiles({name:"invalid.csv",mimeType:"text/csv",buffer:Buffer.from([0])});
  await expect(table.getByRole("alert")).toBeVisible();
  await expect(table.locator(".mini-file")).toContainText(sample.name);
  await expect(table.locator(".mini-data")).toContainText("고유 값 1개");
  await button(table,"파일 지우기").click();
  await expect(table.getByRole("alert")).toHaveCount(0);
  await expect(table.locator(".mini-data")).toHaveCount(0);
  await picker.setInputFiles(sample);
  await expect(table.locator(".mini-data")).toContainText("고유 값 2개");
  await table.screenshot({path:info.outputPath("mini-table.png")});
  const image=await miniFixture(page,"images",[],320);
  await image.getByLabel("이미지 파일",{exact:true}).setInputFiles({
    name:"변환할이미지".repeat(8)+".png",mimeType:"image/png",
    buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64"),
  });
  await image.getByLabel("이미지 너비").fill("100");
  await image.getByLabel("이미지 형식").selectOption("image/webp");
  const download=page.waitForEvent("download");
  await button(image,"저장").click();
  expect((await download).suggestedFilename()).toBe("image.webp");
  await image.screenshot({path:info.outputPath("mini-image.png")});
  expect(await image.locator(".tile-content").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await button(image,"파일 지우기").click();
  await expect(image.locator("canvas")).toHaveCount(0);
});

test("compact apps · long labels and narrow tile headers leave the controls accessible",async({page})=>{
  const title="다음 일정"+"DailyReview".repeat(10);
  const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"}).format(new Date());
  const samples={
    time:[{id:"a",title,day:today,seconds:3600,start:0}],
    journal:[{id:"b",title,day:today,body:"",mood:3}],
    calendar:[],subscriptions:[{id:"c",title,first:today,amount:1234567890,cycle:"월간"}],
    feeds:[{id:"d",title,url:"https://example.test/",read:[]}],music:[]
  };
  await page.route("**/api/workspace/feeds/*/refresh",r=>r.fulfill({status:503,json:{detail:title}}));
  for(const [id,records] of Object.entries(samples))await page.route("**/api/workspace/"+id,r=>r.fulfill({json:{revision:"1",records}}));
  await replace(page,"dashboard/bookmarks",{tiles:Object.keys(samples).map((i,n)=>({i,x:0,y:n*4,w:12,h:4,footer:false}))});
  await page.route("https://**/*",route=>route.abort());
  await page.setViewportSize({width:320,height:750});
  await page.goto("/");
  await expect(page.locator(".home-tile .ws-main")).toHaveCount(5);
  await expect(page.locator(".mini-feed [role=alert]")).toBeVisible();
  // The date field has its own calendar opener above the navigation row.
  const row=el=>new Set(Array.from(el.querySelectorAll(":scope > button"),b=>b.offsetTop)).size;
  for(const width of [320,390,1366]){
    await page.setViewportSize({width,height:780});
    await expect.poll(()=>page.locator(".mini-mood").evaluate(row)).toBe(1);
    await expect.poll(()=>page.locator(".mini-calendar").evaluate(row)).toBe(1);
    await expect.poll(()=>page.locator(".home-tile > header,.home-tile .tile-content").evaluateAll(nodes=>
      nodes.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.closest(".home-tile").dataset.tile))).toEqual([]);
  }
});

async function bookmarkScopeFixture(page){
  await page.setViewportSize({width:360,height:710});
  await page.emulateMedia({reducedMotion:"reduce",colorScheme:"dark"});
  const data=await (await page.request.get("/api/portal")).json();
  const links=[], tags={};
  const now=Date.parse("2026-12-20T16:30:00Z")/1000;
  const source=data.tabs[0].categories[0].links[0];
  data.clock.timezone="Asia/Seoul";
  data.tabs=data.tabs.slice(0,2);
  for(const [n,tab] of data.tabs.entries()){
    tab.name=n?"개인":"업무";
    tab.categories=tab.categories.slice(0,1);
    const category=tab.categories[0];
    category.name="문서";
    category.links=Array.from({length:36},(_,j)=>{
      const id="scope-"+n+"-"+j;
      const site=j%2?"notes":"guide";
      const name=j<2?"사용 안내":"배포 계획 "+j;
      const link={...source,id,name,category_id:category.id,position:j,favorite:j===5,
        url:"https://"+site+".example.test/guide/"+j+"?internal=ignored"};
      links.push(link);
      tags[id]=j%3===0?["설계"]:["작업"];
      return link;
    });
  }
  await page.route("**/api/hub",async r=>{
    const hub=await(await r.fetch()).json();
    hub.settings.extra.tags=tags;
    await r.fulfill({json:hub});
  });
  data.recentBookmarks=links.slice(0,12).map(l=>l.id);
  await page.route("**/api/portal",r=>r.fulfill({json:data}));
  const visits=links.map((l,i)=>({id:l.id,count:i+1,at:now-i*86400}));
  await page.route("**/api/bookmark-tools/recent",r=>r.fulfill({json:{items:visits,as_of:now}}));
  return {tabs:data.tabs,visits,links};
}

test("bookmark filters · distinguish identical paths and hosts, preserve picks and restore empty searches",async({page},info)=>{
  const {tabs}=await bookmarkScopeFixture(page);
  await page.goto("/");
  await button(page,"즐겨찾기 관리").click();
  const dialog=page.locator("dialog.shelf-dialog");
  const rows=dialog.locator(".shelf-candidate");
  const filter=button(dialog,"북마크 필터");
  const criteria=page.locator(".scope-dialog");
  await expect(rows.first()).toContainText("guide.example.test");
  await expect(rows.nth(1)).toContainText("notes.example.test");
  await expect(rows.first()).not.toContainText("internal");
  await rows.first().press("End");
  await expect(rows).toHaveCount(72);
  await expect(rows.last()).toBeFocused();
  await rows.last().press("Home");
  await expect(rows.first()).toBeFocused();
  await filter.click();
  await expect(criteria.getByRole("combobox",{name:"태그",exact:true})).toBeVisible();
  await criteria.getByRole("combobox",{name:"카테고리",exact:true}).selectOption(tabs[1].categories[0].id);
  await criteria.getByRole("combobox",{name:"탭",exact:true}).selectOption(tabs[0].id);
  await expect(criteria.getByRole("combobox",{name:"카테고리",exact:true})).toHaveValue("");
  await criteria.getByRole("combobox",{name:"사이트",exact:true}).selectOption("guide.example.test");
  await criteria.getByRole("combobox",{name:"태그",exact:true}).selectOption("설계");
  await expect(criteria.locator(".primary-button")).toContainText("6");
  await criteria.locator(".primary-button").click();
  await expect(rows).toHaveCount(6);
  await expect(filter).toBeFocused();
  await dialog.screenshot({path:info.outputPath("shelf-filtered.png")});
  await filter.click();
  await criteria.getByRole("combobox",{name:"탭",exact:true}).selectOption(tabs[1].id);
  await page.keyboard.press("Escape");
  await expect(criteria).toHaveCount(0);
  await expect(rows.first()).toContainText("업무 / 문서");
  await button(dialog,"여러 개 선택").click();
  await rows.first().click();
  await filter.click();
  await criteria.getByRole("combobox",{name:"탭",exact:true}).selectOption(tabs[1].id);
  await criteria.locator(".primary-button").click();
  await rows.first().click();
  await expect(dialog).toContainText("검색 밖 선택 1");
  await button(dialog,"선택 확인").click();
  await expect(rows).toHaveCount(2);
  await button(dialog,"계속 선택").click();
  await button(dialog,"취소").click();
  await dialog.getByRole("searchbox").fill("없는제목");
  await button(dialog,"검색 초기화").click();
  await expect(rows).toHaveCount(60);
  await expect(dialog.getByRole("searchbox")).toBeFocused();
});

test("bookmark filters · visit dates use the dock timezone and review never deletes an unseen pick",async({page},info)=>{
  const {visits}=await bookmarkScopeFixture(page);
  const removed=[];
  await page.route("**/api/bookmark-tools/recent/remove",route=>{
    removed.push(route.request().postDataJSON().visits);
    return route.fulfill({json:{items:[]}});
  });
  await page.goto("/");
  await button(page,"최근 사용").click();
  await button(page,"기록 지우기").click();
  const panel=page.locator(".visit-history");
  const criteria=page.locator(".scope-dialog");
  await button(panel,"북마크 필터").click();
  await criteria.getByLabel("시작일",{exact:true}).fill("2026-12-18");
  await criteria.getByLabel("종료일",{exact:true}).fill("2026-12-17");
  await expect(criteria.getByRole("alert")).toBeVisible();
  await expect(criteria.locator(".primary-button")).toBeDisabled();
  await criteria.getByLabel("종료일",{exact:true}).fill("2026-12-21");
  await expect(criteria.locator(".primary-button")).toContainText("4");
  await criteria.screenshot({path:info.outputPath("visit-period.png")});
  await criteria.locator(".primary-button").click();
  const rows=panel.locator(".visit-row");
  const boxes=panel.getByRole("checkbox");
  await expect(rows).toHaveCount(4);
  await boxes.first().click();
  await boxes.nth(2).click({modifiers:["Shift"]});
  await expect(panel.locator("input:checked")).toHaveCount(3);
  await panel.getByRole("searchbox").fill("notes.example.test");
  await expect(boxes).toHaveCount(2);
  await button(panel,"선택 지우기").click();
  await expect(rows).toHaveCount(3);
  await expect(button(panel,"목록으로")).toBeFocused();
  await panel.screenshot({path:info.outputPath("visit-review.png")});
  await page.keyboard.press("Escape");
  await expect(boxes).toHaveCount(2);
  expect(removed).toHaveLength(0);
  await button(panel,"숨은 선택 해제 · 2").click();
  await button(panel,"선택 지우기").click();
  await expect(rows).toHaveCount(1);
  await button(panel,"삭제 확정").click();
  await expect(panel).toHaveCount(0);
  expect(removed).toEqual([{[visits[1].id]:visits[1].at}]);
});

test("bookmark filters · cancel a child filter, pick by site in Read later and keep calendar edits",async({page})=>{
  await bookmarkScopeFixture(page);
  await page.goto("/");
  await button(page,"캘린더").click();
  await button(page,"나중에 보기 목록 열기").click();
  await button(page.locator(".today-workspace.single"),"북마크에서 고르기").click();
  const picker=page.locator("dialog.shelf-dialog"), criteria=page.locator(".scope-dialog");
  await button(picker,"여러 개 담기").click();
  await button(picker,"북마크 필터").click();
  await criteria.getByRole("combobox",{name:"사이트"}).selectOption("guide.example.test");
  await page.mouse.click(2,2);
  await expect(criteria).toHaveCount(0);
  await expect(picker).toBeVisible();
  await expect(picker.locator(".scope-summary")).toHaveCount(0);
  await button(picker,"북마크 필터").click();
  await criteria.getByRole("combobox",{name:"사이트"}).selectOption("notes.example.test");
  await criteria.locator(".primary-button").click();
  await expect(picker.locator(".shelf-candidate")).toHaveCount(36);
  await picker.locator(".shelf-candidate").first().click();
  await button(picker,"북마크 필터 해제").click();
  await expect(picker.locator(".shelf-candidate[aria-pressed=true]")).toHaveCount(1);
  await button(picker,"나중에 보기 닫기").click();
  const agenda=await agendaFixture(page);
  await button(agenda,"일간").click();
  await agenda.locator(".ds-event").first().click();
  const form=page.getByRole("dialog",{name:"일정 수정"});
  await button(form,"북마크 연결").click();
  await button(form,"북마크 필터").click();
  await criteria.getByRole("combobox",{name:"태그",exact:true}).selectOption("설계");
  await criteria.getByRole("combobox",{name:"사이트"}).selectOption("notes.example.test");
  await criteria.locator(".primary-button").click();
  await expect(form).toBeVisible();
  await expect(form.locator(".ag-links button").first()).toHaveAttribute("title",/notes\.example\.test\/guide\/3\?/);
  await form.locator(".ag-links button").first().click();
  await expect(form.getByLabel("장소",{exact:true})).toHaveValue(/스튜디오 https:\/\/notes\.example\.test/);
});

test("bookmark filters · narrow and landscape screens keep visit actions reachable in both themes",async({page})=>{
  await bookmarkScopeFixture(page);
  await page.goto("/");
  await button(page,"최근 사용").click();
  await button(page,"기록 지우기").click();
  const panel=page.locator(".visit-history");
  await panel.getByRole("checkbox").first().check();
  await panel.getByRole("searchbox").fill("notes.example.test");
  await button(panel,"북마크 필터").click();
  const filter=page.locator(".scope-dialog");
  await filter.getByRole("combobox",{name:"태그",exact:true}).selectOption("작업");
  await button(filter,"시작일 달력 열기").click();
  const dates=filter.getByRole("group",{name:"날짜 선택",exact:true});
  await expect(dates).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dates).toHaveCount(0);
  await expect(filter).toBeVisible();
  const fits=node=>node.scrollWidth<=node.clientWidth+1 && node.scrollHeight<=node.clientHeight+1;
  for(const [width,height] of [[720,370],[320,568],[1366,820]]){
    await page.setViewportSize({width,height});
    await expect.poll(()=>filter.evaluate(fits)).toBe(true);
    await expect(filter.locator(".primary-button")).toBeInViewport({ratio:1});
  }
  await filter.locator(".primary-button").click();
  for(const [width,height] of [[320,568],[720,370],[1366,820]]){
    await page.emulateMedia({colorScheme:width===320?"light":"dark"});
    await page.setViewportSize({width,height});
    await expect.poll(()=>panel.evaluate(fits)).toBe(true);
    await expect(button(panel,"선택 지우기")).toBeInViewport({ratio:1});
  }
  await button(panel,"선택 지우기").click();
  await expect(panel.locator(".visit-row")).toHaveCount(1);
  await expect(panel.getByRole("checkbox")).toBeChecked();
  await panel.getByRole("checkbox").click();
  await expect(button(panel,"삭제 확정")).toHaveCount(0);
  await expect(panel.getByRole("searchbox")).toHaveValue("notes.example.test");
  await expect(panel.getByRole("checkbox",{checked:true})).toHaveCount(0);
  await expect(button(panel,"선택 지우기")).toBeDisabled();
});

test("list actions · range, review, copy, download, sort and pin only the selected records",async({page},info)=>{
  await page.setViewportSize({width:320,height:640});
  await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{globalThis.copied=text;}}}));
  const people=["이유진","박동현","유하늘","김지민","한준"].map((title,i)=>({
    id:"p"+i,title,company:i%2?"디자인팀":"개발팀",phone:"",email:"",history:[],
    birthday:i===0?"1999-03-20":i===1?"1997-11-13":"",
  }));
  const ws=await sampleRecords(page,"contacts",people);
  const order=button(ws,"목록 정렬과 고정");
  const open=button(ws,"여러 기록 선택");
  const rows=ws.locator(".record-row:visible");
  const menu=page.locator(".record-order");
  const dialog=page.locator("dialog.record-select");
  const box=dialog.getByRole("searchbox");
  await order.click();
  await expect(button(menu,"앱 기본 순서")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(order).toBeFocused();
  await expect(rows.first()).toHaveAttribute("data-row","p3");
  await order.click();
  await button(menu,"생일 · 빠른 순").click();
  await expect(rows.first()).toHaveAttribute("data-row","p1");
  await open.click();
  await expect(box).toBeFocused();
  await box.fill("ㄱㅂㅌ");
  await button(dialog,"결과 선택").click();
  await box.fill("박동현");
  await box.press("ArrowDown");
  await page.keyboard.press("Space");
  await button(dialog,"선택 확인 · 4").click();
  await expect(button(dialog,"목록으로")).toBeFocused();
  await dialog.getByLabel("이유진").click();
  await expect(dialog.getByRole("checkbox")).toHaveCount(3);
  await button(dialog,"제목 복사").click();
  await expect.poll(()=>page.evaluate(()=>globalThis.copied)).toBe("박동현\n유하늘\n한준");
  const download=page.waitForEvent("download");
  await button(dialog,"JSON 저장").click();
  const file=await download;
  expect(file.suggestedFilename()).toBe("dock-contacts-selection.json");
  const doc=JSON.parse(await (await import("node:fs/promises")).readFile(await file.path(),"utf8"));
  expect(doc.records).toEqual([people[1],people[2],people[4]]);
  await button(dialog,"고정").click();
  await expect(button(dialog,"고정 해제")).toBeVisible();
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  await page.screenshot({path:info.outputPath("review-phone.png")});
  await page.keyboard.press("Escape");
  await expect(box).toHaveValue("박동현");
  await page.keyboard.press("Escape");
  await expect(box).toHaveValue("");
  await button(dialog,"선택 초기화").click();
  await dialog.getByLabel("박동현").click();
  await dialog.getByLabel("유하늘").click({modifiers:["Shift"]});
  await expect(button(dialog,"선택 확인 · 3")).toBeEnabled();
  await page.mouse.click(1,1);
  await expect(dialog).toHaveCount(0);
  await order.click();
  await button(menu,"고정한 기록 먼저").click();
  await button(menu,"고정만 보기").click();
  await expect(rows).toHaveCount(3);
  await open.click();
  await expect(dialog.getByRole("checkbox")).toHaveCount(3);
  await button(dialog,"닫기").click();
  await button(ws,"고정 필터 해제").click();
  await page.reload();
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(3)).toHaveAttribute("data-row","p0");
  await page.setViewportSize({width:730,height:370});
  await open.click();
  await button(dialog,"결과 선택").click();
  await button(dialog,"선택 확인 · 5").click();
  await expect(button(dialog,"JSON 저장")).toBeInViewport();
  await expect(dialog.getByRole("checkbox").first()).toBeInViewport();
});

test("list actions · calendar week stepping and phone preference preserve the selected day",async({page},info)=>{
  await page.setViewportSize({width:320,height:640});
  await page.goto("/?app=calendar");
  const month=page.locator(".dock-month");
  const active=month.locator('.month-days button[aria-pressed="true"]');
  const days=month.locator(".month-days button:visible");
  await expect(days).toHaveCount(7);
  const initial=(await active.getAttribute("aria-label")).slice(0,10);
  const next=new Date(Date.parse(initial)+7*86400000).toISOString().slice(0,10);
  await button(month,"달력 다음 주").click();
  await expect(active).toHaveAttribute("aria-label",new RegExp("^"+next));
  await expect(active).toBeVisible();
  await button(month,"달력 이전 주").click();
  await expect(active).toHaveAttribute("aria-label",new RegExp("^"+initial));
  await page.screenshot({path:info.outputPath("week-phone.png")});
  await button(month,"달력 한 달 펼치기").click();
  await expect(days).toHaveCount(42);
  await expect(active).toHaveAttribute("aria-label",new RegExp("^"+initial));
  await page.reload();
  await expect(days).toHaveCount(42);
  await button(month,"달력 한 주로 접기").click();
  await expect(days).toHaveCount(7);
  await page.setViewportSize({width:1366,height:850});
  await expect(days).toHaveCount(42);
  await expect(button(month,"달력 한 달 펼치기")).toBeHidden();
  await page.setViewportSize({width:360,height:740});
  await expect(days).toHaveCount(7);
});

test("list actions · drop, replace, retry, edit and clear local files without losing the last good input",async({page},info)=>{
  await page.setViewportSize({width:320,height:720});
  await page.emulateMedia({colorScheme:"dark"});
  await page.goto("/?app=data");
  const ws=page.locator('.ws[data-compact=false]');
  const input=ws.getByLabel("표 파일",{exact:true});
  const editor=ws.getByLabel("CSV 원문");
  const clear=button(ws,"파일 지우기");
  const name="시트-"+("열".repeat(65))+".tsv";
  const tsv="제품\t금액\n우유\t3000";
  const payload={name,mimeType:"text/tab-separated-values",buffer:Buffer.from(tsv)};
  await input.setInputFiles(payload);
  await expect(editor).toHaveValue(tsv);
  await expect(ws.locator(".mini-file label")).toHaveAttribute("title",name);
  await expect(input).toHaveValue("");
  await expect(clear).toBeInViewport();
  expect(await ws.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  await button(ws,"표 분석").click();
  await expect(ws.getByRole("cell",{name:"우유",exact:true})).toBeVisible();
  await input.setInputFiles({name:"invalid.txt",mimeType:"text/plain",buffer:Buffer.from([0])});
  await expect(ws.getByRole("alert")).toContainText("UTF-8");
  await expect(editor).toHaveValue(tsv);
  await expect(ws.locator(".mini-file label")).toHaveAttribute("title",name);
  await editor.fill("직접 편집 중");
  await expect(clear).toHaveCount(0);
  await input.setInputFiles(payload);
  await expect(editor).toHaveValue(tsv);
  await clear.click();
  await expect(editor).toHaveValue("");
  await expect(button(ws,"표 분석")).toBeDisabled();
  await page.goto("/?app=diff");
  for(const label of ["원본","수정본"]) {
    const picker=ws.getByLabel(label+" 파일",{exact:true});
    await picker.setInputFiles({name:label+".txt",mimeType:"text/plain",buffer:Buffer.from(label)});
    await expect(ws.getByRole("textbox",{name:label,exact:true})).toHaveValue(label);
  }
  await clear.first().click();
  await expect(ws.getByRole("textbox",{name:"원본",exact:true})).toHaveValue("");
  await expect(ws.getByRole("textbox",{name:"수정본",exact:true})).toHaveValue("수정본");
  await page.goto("/?app=logs");
  const area=ws.locator(".mini-file");
  async function drop(count) {
    const dataTransfer=await page.evaluateHandle(size=>{
      const dt=new globalThis.DataTransfer();
      for(let i=0;i<size;i++)dt.items.add(new File(["WARN trial "+i],"trace.log",{type:"text/plain"}));
      return dt;
    },count);
    await area.dispatchEvent("dragover",{dataTransfer});
    await expect(area).toHaveAttribute("data-drag","true");
    await area.dispatchEvent("drop",{dataTransfer});
    await dataTransfer.dispose();
  }
  await drop(1);
  await expect(ws.getByLabel("로그 원문")).toHaveValue("WARN trial 0");
  await drop(2);
  await expect(ws.getByRole("alert")).toContainText("하나씩");
  await expect(ws.getByLabel("로그 원문")).toHaveValue("WARN trial 0");
  await clear.click();
  await expect(ws.getByLabel("로그 원문")).toHaveValue("");
  await page.goto("/?app=images");
  await expect(ws.locator('.mini-file[data-empty-image=true]')).toBeVisible();
  await page.screenshot({path:info.outputPath("drop-image.png")});
});

test("review surfaces · searchable year list stays inside a small calendar and Escape closes one layer",async({page},info)=>{
  await page.setViewportSize({width:360,height:690});
  await page.emulateMedia({colorScheme:"dark",reducedMotion:"reduce"});
  await page.goto("/");
  await page.getByRole("button",{name:/^시계 · 달력 열기 · /}).click();
  const calendar=page.getByRole("dialog",{name:"달력",exact:true});
  const year=calendar.getByRole("combobox",{name:"달력 연도"});
  await expect(calendar.getByRole("option")).toHaveCount(0);
  await year.click();
  const search=calendar.getByRole("searchbox",{name:"달력 연도 항목 검색"});
  await expect(search).toBeFocused();
  const menu=calendar.locator(".theme-select-menu");
  await expect(menu.getByRole("option")).toHaveCount(301);
  const chosen=menu.locator('[aria-selected="true"]');
  await expect(chosen).toBeInViewport();
  await expect(menu).toBeInViewport({ratio:0.99});
  await search.fill("209");
  await page.screenshot({path:info.outputPath("year-menu.png")});
  await search.press("ArrowDown");
  await search.press("Enter");
  await expect(year).toHaveText("2091년");
  await expect(year).toBeFocused();
  await year.click();
  await search.fill("9999");
  await expect(menu).toContainText("검색 결과가 없습니다.");
  await search.press("Enter");
  await expect(menu).toBeVisible();
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await search.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(year).toHaveText("2091년");
  await year.press("ArrowDown");
  await page.setViewportSize({width:620,height:340});
  await expect(menu).toBeInViewport({ratio:0.99});
  await page.keyboard.press("Escape");
  await expect(calendar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(calendar).toBeHidden();
});

test("review surfaces · recipe stock has a full date field on narrow screens",async({page},info)=>{
  await page.setViewportSize({width:320,height:730});
  await page.goto("/?app=recipes");
  const pantry=page.locator(".hz-plan").filter({hasText:"냉장고 재료와 인분별 식단"}).first();
  await pantry.locator("summary").first().click();
  await expect(pantry.getByLabel("재료 이름",{exact:true})).toBeVisible();
  const field=pantry.locator(".pantry-quantity .dock-date");
  await expect(field).toBeVisible();
  expect((await field.boundingBox()).width).toBeGreaterThan(140);
  expect(await pantry.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  await page.screenshot({path:info.outputPath("pantry.png")});
  await field.locator("button").click();
  await button(page,"내일").click();
  await expect(pantry.getByLabel("사용 기한",{exact:true})).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
});

test("review surfaces · trash keeps cross-page selections and restores only reviewed parents and children",async({page},info)=>{
  const now=Date.now()/1000;
  const items=Array.from({length:26},(_,i)=>({
    id:"r"+i,label:i===0?"작업 북마크":i===25?"프로젝트 탭":"문서 "+i,
    kind:i===25?"tab":"bookmark",created_at:now-i*3600,expires_at:now+(26-i)*86400,
  }));
  const calls=[];
  await page.route("**/api/trash",route=>route.fulfill({json:items}));
  await page.route("**/api/trash/*/restore",route=>{
    const id=route.request().url().split("/").at(-2);
    items.splice(items.findIndex(x=>x.id===id),1);
    calls.push(id);
    return route.fulfill({json:{ok:true}});
  });
  await page.setViewportSize({width:360,height:760});
  await page.goto("/admin/?section=trash");
  const list=page.locator(".trash-list");
  await expect(list.locator("article")).toHaveCount(12);
  await list.getByLabel("작업 북마크 복원 선택").check();
  const nav=list.getByRole("navigation",{name:"휴지통 페이지",exact:true});
  await button(nav,"다음 페이지").click();
  await button(nav,"다음 페이지").click();
  await expect(list.locator("article")).toHaveCount(2);
  await list.getByLabel("프로젝트 탭 복원 선택").check();
  await list.getByLabel("문서 24 복원 선택").check();
  await list.getByLabel("휴지통 검색").fill("ㅍㄹㅈㅌ");
  await button(list,"선택 검토").click();
  await expect(list.locator("article").first()).toContainText("프로젝트 탭");
  await expect(list.getByText("검색 범위 밖")).toHaveCount(2);
  await expect(list.locator(".danger")).toHaveCount(0);
  await list.getByLabel("문서 24 복원 선택").click();
  await expect(list.locator("article")).toHaveCount(2);
  await list.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("restore-review.png")});
  await button(list,"목록으로").click();
  await expect(list.getByLabel("휴지통 검색")).toHaveValue("ㅍㄹㅈㅌ");
  await button(list,"필터 초기화").click();
  await list.getByLabel("휴지통 정렬").selectOption("expiry");
  await list.getByLabel(/7일 내 만료/).check();
  await expect(list.locator("article")).toHaveCount(7);
  await expect(list.locator("article").first()).toContainText("프로젝트 탭");
  await button(list,"선택 복원 · 2").click();
  const dialog=page.locator("dialog.at-confirm");
  await expect(dialog).toContainText("검색 밖 선택 1건");
  await button(dialog,"확인").click();
  await expect(page.locator(".form-notice")).toContainText("2건 복원 완료");
  expect(calls).toEqual(["r25","r0"]);
});

test("review surfaces · preview scopes, initials and file reset never change the backup plan",async({page},info)=>{
  const entries=Array.from({length:42},(_,i)=>({id:i,name:i===41?"긴급 연락망":"자료 "+i,url:"https://example.test/document-"+i,path:"보관함",
    existing:i===39,restricted:i===41}));
  const calls=[];
  await page.route("**/api/backups/import-preview",route=>route.fulfill({json:{
    entries,preview_id:"test-file",tabs:1,categories:1,bookmarks:42,images:0,duplicates:1,restricted:1,skipped:0,
  }}));
  await page.route("**/api/backups/import",route=>{calls.push(route.request().postDataJSON());return route.fulfill({json:{added:40,duplicates:1,restricted:1}});});
  await page.setViewportSize({width:320,height:768});
  await page.goto("/admin/?section=backup&anchor=import");
  const input=page.getByLabel("백업 JSON 파일");
  const data={name:"backup.json",mimeType:"application/json",buffer:Buffer.from('{"format":"test"}')};
  await input.setInputFiles(data);
  await button(page,"내용 미리 보기").click();
  const box=page.locator(".backup-entries");
  await expect(box.locator(".import-entry")).toHaveCount(20);
  await button(box,"다음 페이지").click();
  await expect(box.locator(".import-entry").first()).toContainText("자료 20");
  await box.getByRole("searchbox").fill("ㄱㄱ ㅇㄹㅁ");
  await expect(box.locator(".import-entry")).toHaveCount(1);
  await expect(box).toContainText("긴급 연락망");
  await box.getByRole("searchbox").fill("");
  await button(box,"중복 1").click();
  await expect(box.locator(".import-entry")).toHaveCount(1);
  await expect(box.locator(".import-entry")).toContainText("자료 39");
  await box.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("backup-preview.png")});
  await button(page,"파일 지우기").click();
  await expect(box).toHaveCount(0);
  await expect(button(page,"내용 미리 보기")).toBeDisabled();
  await input.setInputFiles(data);
  await button(page,"내용 미리 보기").click();
  await button(box,"공유 권한 없음 1").click();
  expect(calls).toHaveLength(0);
  await button(page,"이 백업으로 복원").click();
  await expect.poll(()=>calls.length).toBe(1);
  expect(calls[0]).toEqual({preview_id:"test-file",mode:"merge",apply_settings:false,apply_apps:false,sections:[],sections_only:false});
});

test("review surfaces · tab overview finds nested categories, initials and domains without losing tab indices",async({page},info)=>{
  await page.route("**/api/portal",async route=>{
    const json=await (await route.fetch()).json();
    const tab=json.tabs[1];
    const sample=json.tabs.flatMap(t=>t.categories).find(c=>c.links.length);
    tab.name="연구실 프로젝트 자료실";
    tab.categories=[{...sample, id:"lab-group",name:"실험 목록",links:[
      {...sample.links[0],id:"sample-link",name:"측정 기록",url:"https://archive.example.test/data",category_id:"lab-group"},
    ]}];
    await route.fulfill({json});
  });
  await page.setViewportSize({width:1360,height:840});
  await page.emulateMedia({colorScheme:"dark",reducedMotion:"reduce"});
  await page.goto("/");
  const art=page.locator(".startpage-art").first();
  const launch=button(page,"전체 탭 펼쳐보기");
  await expect(launch).toBeVisible();
  const before=await art.boundingBox();
  await launch.click();
  const search=page.getByRole("searchbox",{name:"전체 탭 검색"});
  const pane=page.locator(".pd-pane");
  await expect(search).toBeFocused();
  for(const term of ["ㅇㄱㅅ","실험","archive.example","ㅊㅈ ㄱㄹ"]) {
    await search.fill(term);
    await expect(pane.locator(".pd-mini")).toHaveCount(1);
    await expect(pane.locator("kbd")).toHaveText("2");
  }
  expect(await art.boundingBox()).toEqual(before);
  await expect(pane).toContainText("실험 목록 › 측정 기록");
  await page.screenshot({path:info.outputPath("tab-find.png")});
  await search.fill("nothing-matched");
  await expect(pane.locator(".pd-mini")).toHaveCount(0);
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await search.fill("archive.example");
  await search.press("ArrowDown");
  await expect(pane.locator(".pd-mini")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".statusbar-tabs .active")).toHaveText("연구실 프로젝트 자료실");
  await page.setViewportSize({width:320,height:680});
  await launch.click();
  await search.fill("ㅅㅎ ㅁㄹ");
  await expect(pane.locator(".pd-mini")).toBeInViewport();
  expect(await pane.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  await page.screenshot({path:info.outputPath("tab-mobile.png")});
  await search.press("Enter");
  await expect(pane).toHaveCount(0);
});

test("review surfaces · nested picker filters Korean initials, cancels and respects composition",async({page},info)=>{
  await page.setViewportSize({width:360,height:690});
  await page.route("**/api/portal",async route=>{
    const json=await (await route.fetch()).json();
    const category=json.tabs.flatMap(t=>t.categories)[0];
    for (const tab of json.tabs) tab.categories=Array.from({length:21},(_,i)=>({
      ...category,links:[],id:tab.id+"-cate-"+i,position:i,name:i===20?"프로젝트 도구":"모니터링 "+(i+1),
    }));
    await route.fulfill({json});
  });
  await page.goto("/");
  await button(page,"북마크 빠른 추가").click();
  const dialog=page.locator("dialog.quick-add-dialog");
  const destination=dialog.getByRole("combobox",{name:"빠른 추가 카테고리",exact:true});
  await destination.click();
  const input=dialog.getByRole("searchbox",{name:"빠른 추가 카테고리 항목 검색"});
  await input.fill("ㅍㄹㅈㅌ");
  await expect(dialog.getByRole("option")).toHaveCount(1);
  await input.dispatchEvent("keydown",{key:"Enter",isComposing:true,bubbles:true});
  await expect(input).toBeVisible();
  await page.screenshot({path:info.outputPath("category-choice.png")});
  await dialog.getByRole("option",{name:"프로젝트 도구"}).click();
  await expect(destination).toHaveText("프로젝트 도구");
  await expect(destination).toBeFocused();
  await destination.click();
  await input.fill("모니터링");
  await dialog.locator("h2").first().click();
  await expect(input).toBeHidden();
  await expect(destination).toHaveText("프로젝트 도구");
  await expect(dialog).toBeVisible();
});

test("review surfaces · recent activity and a task stay in two footer rows with default phone spacing",async({page},info)=>{
  await page.setViewportSize({width:320,height:735});
  await page.route("**/api/today?*",r=>r.fulfill({json:{tasks:[{id:"a",name:"점검",done:false}],saved:[]}}));
  await page.route("**/api/weather**",r=>r.fulfill({json:{available:false}}));
  await page.goto("/");
  const footer=page.locator(".startpage-statusbar");
  // The activity switcher first mounts when the account's footer settings arrive.
  await expect(footer.locator('[data-sort-id="recent"]')).toHaveCount(1);
  await footer.locator(".statusbar-tabs button:not(.active)").first().click();
  await page.mouse.move(0,0);
  await expect(footer.locator('[data-sort-id="recent"] button').first()).toBeVisible();
  await expect(footer.locator('[data-sort-id="tasks"]')).toBeVisible();
  for(const width of [320,340,360,366,375,390,414]){
    await page.setViewportSize({width,height:735});
    await expect.poll(()=>footer.evaluate(root=>{
      const rect=key=>root.querySelector('[data-sort-id="'+key+'"]').getBoundingClientRect();
      return Math.abs(rect("edit").top-rect("weather").top)<5 &&
        Math.abs(rect("tabs").top-rect("recent").top)<5 && root.scrollWidth<=root.clientWidth+1;
    })).toBe(true);
    if(width===375)await page.screenshot({path:info.outputPath("footer-compact.png")});
  }
});

test("search round trip · keep private criteria, IME text and a pending selection local",async({page})=>{
  const outbound=[];
  await page.route("**/api/search/suggestions",route=>{
    outbound.push(route.request().postData());
    return route.fulfill({json:{available:true,suggestions:[]}});
  });
  await page.goto("/");
  await button(page,"검색 열기").click();
  const portal=page.locator("dialog.portal-search:not(.launcher)"),search=portal.getByRole("combobox",{name:"검색어",exact:true});
  const launch=page.locator("dialog.launcher"),field=launch.getByRole("combobox");
  await button(portal,"북마크 필터").click();
  const order=portal.getByLabel("검색 결과 순서");
  await order.selectOption("name");
  await search.fill("개인 메모");
  await search.press("Control+k");
  await expect(field).toHaveValue("개인 메모");
  await expect(button(launch,"북마크")).toHaveAttribute("aria-pressed","true");
  await field.fill("다른 제목");
  await field.press("Control+k");
  await expect(search).toHaveValue("개인 메모");
  await expect(order).toHaveValue("name");
  await search.press("Escape");
  await page.keyboard.press("Control+k");
  await expect(field).toHaveValue("");
  await field.fill("!음악 가족일정");
  await field.dispatchEvent("compositionstart");
  await field.press("Control+k");
  await expect(field).toBeVisible();
  await field.dispatchEvent("compositionend");
  await button(launch,"북마크에서 검색").click();
  await expect(search).toHaveValue("!음악 가족일정");
  await expect(order).toBeVisible();
  await search.fill("기밀 문서");
  await search.press("Alt+m");
  await search.press("Control+k");
  await expect(portal).toHaveAttribute("data-picking","true");
  await page.waitForTimeout(350);
  expect(outbound).toEqual([]);
});

test("search round trip · editing from launcher, cancel and locate across tabs on a phone",async({page},info)=>{
  await page.setViewportSize({width:360,height:760});
  await page.route("**/api/portal",async route=>{
    const data=await (await route.fetch()).json();
    // Another creation flow can end with an empty tab. Keep the target on a different tab.
    const category=data.tabs.slice(1).reverse().flatMap(tab=>tab.categories).find(group=>group.links.length);
    expect(category).toBeDefined();
    const link=category.links[0];
    link.name="내 작업 공간";
    link.url="https://example.org/archive?code=hidden";
    await route.fulfill({json:data});
  });
  await page.goto("/");
  await expect(page.locator(".startpage-panel")).toBeVisible();
  await page.keyboard.press("Control+k");
  const launch=page.locator(".launcher"),field=launch.getByRole("combobox");
  await field.press("Alt+3");
  await expect(button(launch,"북마크")).toHaveAttribute("aria-pressed","true");
  await field.fill("ㅈㅇㄱㄱ");
  const option=launch.getByRole("option",{selected:true});
  await expect(option).toContainText("example.org");
  await expect(launch).not.toContainText("code=hidden");
  await launch.screenshot({path:info.outputPath("launch-link.png")});
  await button(launch,"내 작업 공간 북마크 수정").click();
  const editor=page.locator("dialog.quick-add-dialog");
  await expect(editor).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(editor).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(field).toHaveValue("ㅈㅇㄱㄱ");
  await field.press("Alt+Enter");
  await expect(launch).toHaveCount(0);
  await expect(page.locator('.startpage-link[data-page-label="내 작업 공간"]')).toBeInViewport();
  expect(page.context().pages()).toHaveLength(1);
});


test("catalog keyboard · matrix navigation, matching metric, editor and back restore focus",async({page},info)=>{
  await page.setViewportSize({width:1180,height:820});
  await page.goto("/?edit=1");
  await button(page.getByRole("navigation",{name:"상단 메뉴"}),"위젯 추가").click();
  const dialog=page.getByRole("dialog",{name:"위젯 추가"});
  const search=dialog.getByRole("searchbox",{name:"위젯 검색"});
  const results=dialog.locator(".widget-catalog");
  const cards=results.locator(":scope > button");
  await expect(search).toBeFocused();
  await search.press("ArrowDown");
  await expect(cards.first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(cards.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(cards.nth(3)).toBeFocused();
  await page.keyboard.press("End");
  await expect(cards.last()).toBeFocused();
  await expect.poll(()=>results.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  await expect(search).toBeFocused();
  await search.fill("CPU");
  const provider=dialog.getByRole("button",{name:/Proxmox VE/});
  await expect(provider).toHaveCount(1);
  await expect(provider).toContainText("CPU 사용량");
  const prometheus=dialog.getByRole("button",{name:/Prometheus/});
  await expect(prometheus).toContainText("종합 위젯");
  await search.press("ArrowDown");
  await provider.press("Enter");
  const cpu=button(dialog,"CPU 사용량");
  await expect(cpu).toBeFocused();
  await cpu.press("Enter");
  await expect(dialog.getByLabel("연동 서버")).toBeVisible();
  await button(dialog,"목록").click();
  await expect(cpu).toBeFocused();
  await cpu.press("Escape");
  await expect(provider).toBeFocused();
  await expect(search).toHaveValue("CPU");
  await button(dialog,"검색어 지우기").click();
  await expect(search).toBeFocused();
  await page.setViewportSize({width:680,height:320});
  await expect.poll(()=>dialog.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
  await provider.click();
  await expect.poll(()=>dialog.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
  await dialog.screenshot({path:info.outputPath("catalog-landscape.png")});
  await button(dialog,"전체 목록 보기").click();
  await expect(provider).toBeFocused();
  await expect(provider).toBeInViewport();
});

test("catalog reuse · find active widgets and place the existing ID only once",async({page},info)=>{
  const writes=[];
  const widgets=["여행 계획","공유 회의록","보관된 카드"].map((title,i)=>({
    id:"reuse-"+i,widget_type:"personal.note",title,enabled:i!==2,schema_version:1,source_id:null,integration_id:null,
    config:{text:"사적인 메모 본문",color:"mauve"},layout:{x:0,y:i*4,w:6,h:4}
  }));
  await replace(page,"dashboard/layout",{widgets});
  let tiles=[{i:"widget-reuse-1",x:0,y:0,h:4,w:6}];
  await page.route("**/api/dashboard/bookmarks",async route=>{
    if(route.request().method()==="PUT"){
      const body=route.request().postDataJSON();
      writes.push(body);tiles=body.tiles;
    }
    await route.fulfill({json:{revision:"a".repeat(64),tiles,dashboard:null}});
  });
  await page.setViewportSize({width:320,height:680});
  await page.emulateMedia({colorScheme:"light"});
  const dialog=page.getByRole("dialog",{name:"위젯 추가"});
  async function open() {
    await page.goto("/?edit=1");
    await button(page.getByRole("navigation",{name:"상단 메뉴"}),"위젯 추가").click();
    await button(dialog,"사용 중").click();
  }
  await open();
  await expect(dialog).not.toContainText("보관된 카드");
  await expect(dialog).not.toContainText("사적인 메모 본문");
  await expect(button(dialog,"북마크 열기")).toBeEnabled();
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await dialog.screenshot({path:info.outputPath("catalog-existing.png")});
  await dialog.getByLabel("위젯 검색").fill("ㅇㅎㄱㅎ");
  await expect(dialog).not.toContainText("공유 회의록");
  await button(dialog,"북마크에 배치").click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0].create).toBeUndefined();
  expect(tiles.map(tile=>tile.i)).toEqual(["widget-reuse-1","widget-reuse-0"]);
  await open();
  await button(dialog.getByRole("group",{name:"여행 계획"}),"북마크 열기").click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);
  await open();
  await button(dialog.getByRole("group",{name:"공유 회의록"}),"위젯에서 보기").click();
  await expect(page.locator("#widget-reuse-1")).toBeFocused();
  await expect(page.locator("#widget-reuse-1")).toBeInViewport();
});

async function openQuickBookmark(page) {
  await page.goto("/");
  await page.locator(".statusbar-tabs").waitFor();
  await page.keyboard.press("n");
  const form=page.locator(".quick-add-dialog");
  await expect(form).toBeVisible();
  return form;
}

test("icon library · keyboard browsing never submits the bookmark, even with IME and nested pages",async({page},info)=>{
  let saves=0;
  await page.route("**/api/bookmarks",route=>{
    if(route.request().method()!=="POST")return route.continue();
    saves++;
    return route.fulfill({status:422,json:{detail:"Unexpected save"}});
  });
  await page.route("**/api/bookmark-tools/preview",route=>route.fulfill({json:{name:"자료실",icon:"world"}}));
  const form=await openQuickBookmark(page);
  await form.getByLabel("북마크 URL",{exact:true}).fill("https://example.test/kb-icons");
  await form.getByLabel("북마크 이름").fill("자료실");
  const trigger=form.locator(".icon-picker-current");
  await trigger.click();
  const library=page.locator("dialog.icon-browser");
  const query=library.getByLabel("아이콘 검색",{exact:true});
  const choices=library.locator(".icon-choice");
  await expect(choices).toHaveCount(48);
  await query.press("PageDown");
  await expect(library.locator(".page-jump b")).toHaveText("2");
  await library.locator(".page-jump").click();
  await expect(library.locator(".page-menu-heading")).toContainText("49–96");
  await page.keyboard.press("Escape");
  await expect(library).toBeVisible();
  await query.dispatchEvent("compositionstart");
  await query.fill("서");
  await query.dispatchEvent("keydown",{key:"Enter",isComposing:true});
  await expect(query).toBeFocused();
  await query.fill("서버");
  await query.dispatchEvent("compositionend",{data:"서버"});
  await expect(choices.first()).toHaveAttribute("title","server");
  await expect(library.locator(".icon-group")).toHaveCount(3);
  await library.locator(".icon-sources button").filter({hasText:"MDI"}).click();
  await expect(choices.first()).toHaveAttribute("aria-label",/mdi:/);
  await library.locator(".icon-sources button").filter({hasText:"전체"}).click();
  await query.press("Enter");
  await expect(choices.first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(choices.nth(1)).toBeFocused();
  await page.keyboard.press("Home");
  await page.screenshot({path:info.outputPath("icons.png")});
  await page.keyboard.press("Enter");
  await expect(library).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toContainText("server");
  expect(saves).toBe(0);
  await trigger.click();
  await page.mouse.click(3,3);
  await expect(library).toHaveCount(0);
  await expect(form).toBeVisible();
  await expect(trigger).toContainText("server");
});

test("icon library · drop a real image, search by initials and remove it in a narrow viewport",async({page})=>{
  await page.setViewportSize({width:320,height:640});
  const form=await openQuickBookmark(page);
  await button(form,"내 아이콘·업로드").click();
  const library=page.locator(".icon-browser");
  const drop=library.locator(".icon-drop");
  await expect(drop.locator("button")).toBeEnabled();
  const files=await page.evaluateHandle(async()=>{
    const canvas=globalThis.document.createElement("canvas");
    canvas.width=canvas.height=32;
    const ctx=canvas.getContext("2d");
    ctx.fillStyle="#89b4fa";ctx.fillRect(0,0,32,32);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve));
    const data=new globalThis.DataTransfer();
    data.items.add(new File([blob],"서버준비.png",{type:"image/png"}));
    return data;
  });
  const two=await page.evaluateHandle(transfer=>{
    const data=new globalThis.DataTransfer();
    data.items.add(transfer.files[0]);data.items.add(transfer.files[0]);
    return data;
  },files);
  await drop.dispatchEvent("drop",{dataTransfer:two});
  await expect(library.getByRole("alert")).toContainText("한 번에 하나씩");
  await drop.dispatchEvent("drop",{dataTransfer:files});
  await expect(library).toHaveCount(0);
  await expect(form.locator(".icon-picker-current")).toContainText("서버준비");
  await expect(form.getByLabel("아이콘 색상 직접 지정")).toHaveCount(0);
  await button(form,"내 아이콘·업로드").click();
  const search=library.getByLabel("내 업로드 아이콘 검색");
  await search.fill("ㄴㄴㄴ");
  await expect(library.locator(".uploaded-icon-tile")).toHaveCount(0);
  await search.fill("ㅅㅂㅈㅂ");
  await expect(library.locator(".uploaded-icon-tile")).toHaveCount(1);
  await library.locator(".uploaded-icon-delete").click();
  expect(await library.evaluate(d=>d.scrollWidth-d.clientWidth)).toBeLessThanOrEqual(1);
  await button(library,"아이콘 삭제 확인").click();
  await expect(library).toHaveCount(0);
  await expect(form.locator(".icon-picker-current")).toContainText("world");
  await expect(button(form,"북마크 저장")).toBeEnabled();
});

test("quick drafts · restore the destination, annotations, template and custom color without another preview",async({page},info)=>{
  let previews=0;
  await page.route("**/api/bookmark-tools/preview",route=>{
    previews++;
    return route.fulfill({json:{name:"첫 이름",icon:"world"}});
  });
  const form=await openQuickBookmark(page);
  const url=form.getByLabel("북마크 URL",{exact:true});
  const title=form.getByLabel("북마크 이름");
  await url.fill("https://example.test/quick-draft");
  await expect(title).toHaveValue("첫 이름");
  await title.fill("두 번째 이름");
  await form.locator(".dk-body summary").click();
  const template=form.getByLabel("입력 주소",{exact:true});
  await template.fill("https://example.test/{value}");
  await form.locator(".quick-annotation-toggle").click();
  await form.locator("#quick-tags").fill("개발");
  await form.locator("#quick-tags").press("Enter");
  await form.locator("#quick-tags").fill("추가중");
  await form.getByLabel("관련 메모").fill("검토 예정");
  await form.getByLabel("아이콘 색상 직접 지정").check();
  const code=form.getByLabel("아이콘 색상 코드");
  await code.fill("x");
  await expect(code).toHaveAttribute("aria-invalid","true");
  await button(form,"북마크 저장").click();
  await expect(code).toBeFocused();
  await code.press("Escape");
  await expect(code).toHaveAttribute("aria-invalid","false");
  await code.fill("AbC");
  await code.press("Enter");
  await expect(code).toHaveValue("#aabbcc");
  const target=await form.locator(".quick-destination-name").innerText();
  await page.mouse.click(3,3);
  await expect(form).toHaveCount(0);
  await page.keyboard.press("n");
  await button(form,"이어서 작성").click();
  await expect(title).toHaveValue("두 번째 이름");
  await expect(template).toBeVisible();
  await expect(template).toHaveValue("https://example.test/{value}");
  await expect(form.locator("#quick-tags")).toHaveValue("추가중");
  await expect(button(form,"개발 태그 제거")).toBeVisible();
  await expect(form.getByLabel("관련 메모")).toHaveValue("검토 예정");
  await expect(code).toHaveValue("#aabbcc");
  await expect(form.locator(".quick-destination-name")).toHaveText(target);
  await page.waitForTimeout(800);
  expect(previews).toBe(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("n");
  await page.screenshot({path:info.outputPath("quick-draft.png")});
  await button(form,"초안 삭제").click();
  await expect(form.locator(".quick-draft")).toHaveCount(0);
  await expect(url).toHaveValue("");
});

test("quick drafts · multi-line content stays in memory until the main page reloads",async({page})=>{
  await page.setViewportSize({width:710,height:340});
  const form=await openQuickBookmark(page);
  await button(form,"여러 링크 추가").click();
  const list=form.getByLabel("링크 목록",{exact:true});
  const content="https://example.test/first\nhttps://example.test/second";
  await list.fill(content);
  await list.press("Escape");
  await expect(button(form,"여러 링크 추가")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("n");
  await button(form,"이어서 작성").click();
  await expect(list).toHaveValue(content);
  await page.mouse.click(2,2);
  await expect(form).toHaveCount(0);
  await page.reload();
  await page.locator(".statusbar-tabs").waitFor();
  await page.keyboard.press("n");
  await expect(form).toBeVisible();
  await expect(form.locator(".quick-draft")).toHaveCount(0);
});

test("icon library · recover from a collection load failure and switch sources on a small screen",async({page})=>{
  await page.setViewportSize({width:320,height:640});
  let offline=true;
  await page.route("**/api/icons/collections",route=>offline
    ?route.fulfill({status:503,json:{detail:"Offline"}}):route.continue());
  await page.route("**/api/account/preferences",async route=>{
    const data=await (await route.fetch()).json();
    await route.fulfill({json:{...data,effective:{...data.effective,language:"en"}}});
  });
  await page.goto("/");
  await button(page,"Quick add").click();
  await page.locator(".quick-add-dialog .icon-picker-current").click();
  const library=page.locator(".icon-browser");
  const fits=async()=>expect(await library.evaluate(d=>d.scrollWidth-d.clientWidth)).toBeLessThanOrEqual(1);
  await expect(library.locator(".icon-retry")).toBeVisible();
  await expect(library.locator(".icon-choice").first()).toBeVisible();
  await fits();
  offline=false;
  await library.locator(".icon-retry button").click();
  await expect(library.locator(".icon-retry")).toHaveCount(0);
  await library.getByLabel("Search icons",{exact:true}).fill("server");
  await expect(library.locator(".icon-group")).toHaveCount(3);
  await fits();
  await button(library,"My icons").click();
  await expect(library.getByLabel("Search uploaded icons")).toBeFocused();
  await fits();
  await button(library,"Library").click();
  await expect(library.getByLabel("Search icons",{exact:true})).toHaveValue("server");
  await expect(library.getByLabel("Search icons",{exact:true})).toBeFocused();
});

async function sharingDirectory(page,section) {
  const many=(n,make)=>Array.from({length:n},(_,i)=>make(i));
  const users=many(72,i=>({
    id:i+1, username:i===0?"admin":i===1?"owner-"+"dashboard".repeat(6):"member-"+String(i+1).padStart(2,"0"),
    role:i===0?"admin":"member",active:i!==2,totp_enabled:i===0,has_password:true,
    identities:i===1?[{id:1,issuer:"https://accounts.example.test",subject:"subject-id"}]:[],
  }));
  const groups=many(23,i=>({id:"g-"+i,name:i===0?"운영 팀":"개발팀 "+i,user_ids:i===0?[1,2,3,4]:[]}));
  const links=many(41,i=>({
    id:"l-"+i,name:i===0?"문서 자료실":"서버 "+i,url:"https://example.test/"+i,source_name:"클라우드",
    icon:"world",icon_color:"auto",published:true,added:i===1,access_mode:"restricted",user_ids:[2],group_ids:["g-0"],
  }));
  for (const [path,items] of Object.entries({"admin/users":users,"admin/groups":groups,"admin/library":links,library:links}))
    await page.route("**/api/"+path,route=>route.fulfill({json:items}));
  await page.goto("/admin/?section="+section);
  const panel=page.locator("#settings-section-panel");
  await expect(panel.locator(".roster-list > article")).toHaveCount(10);
  return {panel,users,groups,links};
}

test("sharing directory · account filters, long names and group changes keep hidden selections",async({page},info)=>{
  await page.setViewportSize({width:320,height:710});
  const {panel,users}=await sharingDirectory(page,"users");
  await panel.getByRole("combobox",{name:"계정 필터"}).click();
  const list=panel.getByRole("listbox",{name:"계정 필터"});
  expect(await list.evaluate(node=>node.scrollHeight-node.clientHeight)).toBeLessThanOrEqual(1);
  await page.keyboard.press("PageDown");
  await expect(list.locator(".highlighted")).toContainText("2FA 미설정");
  await page.keyboard.press("PageUp");
  await expect(list.locator(".highlighted")).toContainText("전체 사용자");
  await panel.getByRole("option",{name:/비활성/}).click();
  await expect(panel.locator(".roster-row")).toHaveCount(1);
  await expect(panel.locator(".roster-row")).toContainText(users[2].username);
  await panel.getByRole("combobox",{name:"계정 필터"}).click();
  await panel.getByRole("option",{name:/전체 사용자/}).click();
  await panel.getByLabel("사용자 검색",{exact:true}).fill("accounts.example");
  await panel.locator(".roster-details summary").click();
  await expect(panel.locator(".identity-row")).toContainText("subject-id");
  await page.goto("/admin/?section=groups");
  await panel.getByLabel("그룹 검색",{exact:true}).fill("member-04");
  await expect(panel.locator(".roster-row")).toHaveCount(1);
  const saves=[];
  await page.route("**/api/admin/groups/g-0",route=>{
    saves.push(route.request().postDataJSON());
    return route.fulfill({json:{id:"g-0"}});
  });
  await button(panel,"운영 팀 그룹 수정").click();
  const dialog=page.locator("dialog.roster-dialog");
  const search=dialog.getByLabel("사용자 검색",{exact:true});
  expect(await dialog.locator(".member-list").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await search.fill("member-62");
  await search.press("Enter");
  await expect(dialog.locator(".member-filter")).toContainText("숨은 선택 4");
  await dialog.getByRole("checkbox",{name:"member-62"}).check();
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await dialog.getByRole("button",{name:/선택만 보기/}).click();
  await expect(dialog.locator(".member-row")).toHaveCount(5);
  await dialog.getByRole("checkbox",{name:"member-03"}).press("Space");
  await expect(dialog.getByRole("checkbox",{name:"member-03"})).toHaveCount(0);
  await expect(dialog.getByRole("checkbox",{name:"member-04"})).toBeFocused();
  await expect(dialog.locator(".roster-diff")).toHaveText("+1−1");
  await dialog.screenshot({path:info.outputPath("group-320.png")});
  expect(saves).toHaveLength(0);
  await button(dialog,"그룹 저장").click();
  await expect(dialog).not.toBeVisible();
  expect(saves).toEqual([{name:"운영 팀",user_ids:[1,2,4,62]}]);
});

test("sharing directory · restricted audience preview handles overlapping people and groups and nested icons",async({page},info)=>{
  const {panel}=await sharingDirectory(page,"shared");
  await panel.getByLabel("공개 링크 검색",{exact:true}).fill("ㅁㅅ ㅈㄹㅅ");
  await expect(panel.locator(".roster-list > article")).toHaveCount(1);
  await button(panel,"문서 자료실 공개 설정").click();
  const dialog=page.locator("dialog.roster-dialog");
  await dialog.locator(".roster-icon-options summary").click();
  await dialog.locator(".icon-picker-current").click();
  await page.locator(".icon-browser .icon-choice").first().click();
  await expect(dialog.getByLabel("링크 이름")).toHaveValue("문서 자료실");
  await dialog.locator(".roster-icon-options summary").click();
  await expect(dialog.locator(".audience-summary")).toContainText("공개 예상 3명");
  await dialog.locator(".audience-summary").click();
  await expect(dialog.locator(".audience-person")).toHaveCount(3);
  await expect(dialog.locator(".audience-person").nth(1)).toContainText("직접 지정 · 운영 팀");
  await dialog.locator(".audience-summary").click();
  await button(dialog,"그룹 · 1").click();
  await dialog.getByRole("checkbox",{name:"운영 팀"}).uncheck();
  await expect(dialog.locator(".audience-summary")).toContainText("공개 예상 2명");
  await expect(dialog.locator(".roster-diff")).toHaveText("−1");
  for (const [width,height] of [[360,740],[710,340],[320,640]]){
    await page.setViewportSize({width,height});
    const rect=await dialog.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y+rect.height).toBeLessThanOrEqual(height);
    expect(await dialog.evaluate(el=>Math.max(el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight))).toBeLessThanOrEqual(1);
    await expect(button(dialog,"공개 설정 저장")).toBeInViewport();
  }
  await dialog.screenshot({path:info.outputPath("audience-320.png")});
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
});

test("sharing directory · paging, filtering, cancelling a review and excluding one link from a batch",async({page},info)=>{
  await page.setViewportSize({width:360,height:740});
  const {panel}=await sharingDirectory(page,"library");
  const saved=[];
  await page.route("**/api/library/add",route=>{
    saved.push(route.request().postDataJSON());
    return route.fulfill({json:{added:1,duplicates:0}});
  });
  await expect(panel.getByRole("checkbox",{name:"서버 1 선택",exact:true})).toBeDisabled();
  await panel.getByRole("checkbox",{name:"문서 자료실 선택"}).check();
  await panel.locator(".roster-bottom .page-selector > button:last-child").click();
  await expect(panel.locator(".roster-meta .page-jump b")).toHaveText("2");
  await expect(panel.locator(".roster-meta .page-jump")).toBeInViewport();
  await panel.getByRole("checkbox",{name:"서버 15 선택",exact:true}).check();
  await button(panel,"선택한 링크 검토").click();
  const dialog=page.locator("dialog.roster-dialog");
  await expect(dialog.locator(".review-links > div")).toHaveCount(2);
  await page.keyboard.press("Escape");
  const search=panel.getByLabel("공개 링크 검색",{exact:true});
  await search.fill("없음");
  await expect(panel.locator(".library-actions")).toContainText("검색 밖 선택 2개");
  await button(panel,"2개 선택 · 위치 선택").click();
  await expect(button(dialog,"메인에 추가")).toBeDisabled();
  await button(dialog,"서버 15 추가에서 제외").click();
  await dialog.getByRole("combobox",{name:"추가할 위치"}).click();
  await dialog.getByRole("option").first().click();
  await dialog.screenshot({path:info.outputPath("selected-review.png")});
  await button(dialog,"메인에 추가").click();
  await expect(dialog).not.toBeVisible();
  expect(saved).toEqual([{category_id:expect.any(String),link_ids:["l-0"]}]);
  await expect(panel.locator(".library-actions")).toContainText("검색 밖 선택 1개");
  await button(panel,"필터 초기화").click();
  await panel.getByRole("combobox",{name:"추가 상태"}).click();
  await panel.getByRole("option",{name:/선택만 보기/}).click();
  await expect(panel.locator(".roster-list > article")).toHaveCount(1);
  await expect(panel.locator(".roster-list")).toContainText("서버 15");
});

test("sharing directory · refresh recovers from errors and keeps only available selections",async({page})=>{
  let state="offline";
  await page.route("**/api/library",route=>{
    if(state==="offline")return route.fulfill({status:503,json:{detail:"Offline"}});
    const items=[1,2,3].map(id=>({id:"doc-"+id,name:"자료 "+id,url:"https://example.test/doc/"+id,
      source_name:"공유",icon:"world",icon_color:"auto",published:true,added:state==="refresh"&&id===2}));
    return route.fulfill({json:state==="refresh"?items.slice(1):items});
  });
  await page.goto("/admin/?section=library");
  const panel=page.locator("#settings-section-panel");
  await expect(panel.getByRole("alert")).toBeVisible();
  state="online";
  await button(panel,"새로고침").click();
  await button(panel,"결과 선택 · 3").click();
  state="refresh";
  await button(panel,"새로고침").click();
  await expect(button(panel,"1개 선택 · 위치 선택")).toBeVisible();
  await expect(panel.getByRole("checkbox",{name:"자료 3 선택"})).toBeChecked();
  await expect(panel.getByRole("checkbox",{name:"자료 2 선택"})).toBeDisabled();
  await expect(panel.getByRole("alert")).toHaveCount(0);
});

test("sharing directory · collection and portal pickers fit short and narrow screens",async({page})=>{
  await page.setViewportSize({width:320,height:640});
  const {panel}=await sharingDirectory(page,"shared");
  const family=panel.locator(".hz-family").last();
  await family.locator("summary").first().click();
  await family.getByRole("combobox",{name:"공용 모음"}).click();
  await expect(family.getByRole("option",{name:"새 모음"})).toBeVisible();
  await page.keyboard.press("Escape");
  await family.getByRole("searchbox",{name:"모음에 넣을 링크 검색"}).fill("ㅁㅅ");
  await family.getByRole("checkbox",{name:"문서 자료실"}).check();
  await expect(family.locator(".member-row")).toHaveCount(1);
  const portal=panel.locator(".hz-family").first();
  await portal.locator("summary").first().click();
  await button(portal,"공용 영역 추가").click();
  const card=portal.locator(".hz-box").last();
  for(const item of await card.locator("details > summary").all())await item.click();
  const users=card.getByRole("searchbox",{name:"수신 회원 검색"});
  await users.fill("member-45");
  await card.getByRole("checkbox",{name:"member-45"}).check();
  await card.getByRole("searchbox",{name:"영역에 넣을 링크 검색"}).fill("ㅁㅅ");
  await card.getByRole("checkbox",{name:"문서 자료실"}).check();
  for(const width of [320,710,1280]){
    await page.setViewportSize({width,height:width===710?340:720});
    for(const node of [portal,family,card])expect(await node.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test("sharing directory · ownership selector stays in the editor and never transfers while browsing",async({page})=>{
  await page.setViewportSize({width:320,height:680});
  let writes=0;
  const editors=Array.from({length:16},(_,i)=>({uid:i+2,name:"담당자 "+i}));
  await page.route("**/api/hub/steward/departure/*",route=>{
    if(route.request().method()!=="GET")writes++;
    return route.fulfill({json:{flows:2,pending:0,public:[],shared:[{kind:"room",id:"room-id",
      rev:"rev",name:"긴 이름 ".repeat(15),editors}]}});
  });
  const {panel}=await sharingDirectory(page,"users");
  await button(panel,"admin 수정").click();
  const dialog=page.locator(".roster-dialog[open]");
  await dialog.locator(".roster-audit summary").click();
  const owner=dialog.getByRole("combobox",{name:"새 담당자"});
  await owner.click();
  const search=dialog.locator(".theme-select-find input");
  await search.fill("ㄷㄷㅈ 15");
  await search.press("Enter");
  await expect(owner).toContainText("담당자 15");
  await expect(button(dialog,"소유권 이전")).toBeEnabled();
  expect(await dialog.locator(".roster-body").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  expect(writes).toBe(0);
});

test.describe("proxy review · bulk link and monitor checks",()=>{
  const entries=Array.from({length:25},(_,i)=>({
    id:String(i),name:(i%2?"음악 서버 ":"문서 자료 ")+(i+1),url:"https://web-"+(i+1)+".example.test/",
    existing:i===0,published:i===1,
  }));
  const path="**/api/admin/proxy-sources";
  const combo=(page,name)=>page.getByRole("combobox",{name,exact:true});
  async function choose(page,name,label) {
    await combo(page,name).click();
    await page.getByRole("option",{name:label}).click();
  }
  async function sources(page) {
    await page.route(path,r=>r.fulfill({json:[
      {id:"one",provider:"npm",base_url:"https://web.example.test",name:"집",has_token:true,verify_tls:true},
      {id:"two",provider:"zoraxy",base_url:"https://shop.example.test",name:"사무실",has_token:true,verify_tls:true},
    ]}));
  }
  const okWidth=async (page,selector)=>{
    const excess=await page.locator(selector).evaluateAll(nodes=>nodes.map(el=>el.scrollWidth-el.clientWidth));
    expect(excess.length).toBeGreaterThan(0);
    expect(Math.max(...excess)).toBeLessThanOrEqual(1);
  };
  test("private and public selections stay separate across pages and review sends only deliberate picks",async({page})=>{
    await sources(page);
    await page.route(path+"/one/preview",r=>r.fulfill({json:{entries,skipped:3,preview_id:"p1"}}));
    const writes=[];
    await page.route(path+"/one/import",r=>{
      writes.push(r.request().postDataJSON());
      return r.fulfill({json:{added:1,duplicates:0}});
    });
    await page.goto("/admin/?section=import");
    await button(page,"링크 미리 보기").click();
    const review=page.locator(".proxy-review");
    const action=review.locator(".proxy-choices .primary-button").first();
    await expect(review.locator(".proxy-item")).toHaveCount(10);
    await expect(action).toBeDisabled();
    await expect(page.getByLabel(entries[0].url)).toBeDisabled();
    await page.getByLabel(entries[1].url).check();
    await button(review,"다음 페이지").first().click();
    await page.getByLabel(entries[12].url).check();
    await choose(page,"가져온 링크 사용 방식","공개 링크에 등록");
    await expect(action).toBeDisabled();
    const find=page.getByRole("searchbox",{name:"링크 검색"});
    await find.fill("ㅁㅅ ㅈㄹ");
    await review.locator(".proxy-toggles button").first().click();
    await expect(action).toContainText("13");
    await action.click();
    const dialog=page.getByRole("dialog",{name:/선택한 링크 검토/});
    await expect(dialog.locator(".proxy-item")).toHaveCount(8);
    await button(dialog,"다음 페이지").click();
    await expect(dialog).toContainText(entries[24].name);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(writes).toEqual([]);
    await button(review,"모두 해제").click();
    await page.getByLabel(entries[0].url).check();
    await find.fill("음악");
    await expect(review.getByText("필터 밖 선택 1").first()).toBeVisible();
    await choose(page,"가져온 링크 사용 방식","내 북마크에 저장");
    await expect(action).toContainText("2");
    await choose(page,"가져온 링크 사용 방식","공개 링크에 등록");
    await expect(action).toContainText("1");
    await action.click();
    await expect(dialog).toContainText(entries[0].url);
    await button(dialog,"링크 공개").click();
    await expect(review).toHaveCount(0);
    expect(writes).toEqual([{destination:"library",category_id:null,entry_ids:["0"],preview_id:"p1"}]);
  });
  test("expired preview refreshes by URL and name and invalidates on source, port and scheme changes",async({page})=>{
    await sources(page);
    let calls=0;
    const reordered=[{...entries[2],id:"0"}, {...entries[1],id:"1",name:"새 이름"}, {...entries[0],id:"2"}];
    await page.route(path+"/one/preview",r=>r.fulfill({json:{
      entries:calls++ ? reordered : entries,preview_id:"p"+calls,skipped:0,
    }}));
    let writes=0;
    await page.route(path+"/one/import",r=>{writes++;return r.fulfill({status:409,json:{detail:"만료"}});});
    await page.goto("/admin/?section=import");
    await button(page,"링크 미리 보기").click();
    await page.getByLabel(entries[1].url).check();
    await page.getByLabel(entries[2].url).check();
    const review=page.locator(".proxy-review");
    const action=review.locator(".proxy-choices .primary-button").first();
    await action.click();
    const dialog=page.getByRole("dialog",{name:/선택한 링크 검토/});
    await button(dialog,"링크 가져오기").click();
    await expect(button(dialog,"링크 가져오기")).toBeDisabled();
    await button(dialog,"돌아가기").click();
    await button(review,"새로고침").click();
    await expect(action).toContainText("1");
    await expect(page.getByLabel(entries[2].url)).toBeChecked();
    await expect(page.getByLabel(entries[1].url)).not.toBeChecked();
    expect(writes).toBe(1);
    await page.getByRole("spinbutton").fill("8443");
    await expect(review).toHaveCount(0);
    await button(page,"링크 미리 보기").click();
    await expect(action).toBeDisabled();
    await choose(page,"가져올 링크 프로토콜","HTTPS");
    await expect(review).toHaveCount(0);
    await choose(page,"연결 서비스",/사무실/);
    await expect(page.getByRole("spinbutton")).toHaveValue("");
  });
  test("sync protects unsaved edits, keeps identical picks on refresh and prevents stale approval",async({page})=>{
    await sources(page);
    const changes=entries.map((row,i)=>({...row,kind:["added","changed","removed"][i%3],previous_name:"이전 이름 "+i}));
    const config={enabled:true,scheme:"auto",interval:900,public_port:null,revision:"rev1",changes,checked_at:Date.now()/1000-50};
    const writes=[];
    await page.route(path+"/one/sync",r=>r.fulfill({json:config}));
    await page.route(path+"/one/sync/review",r=>{
      writes.push(r.request().postDataJSON());
      if(writes.length===1) return r.fulfill({status:409,json:{detail:"목록이 변경되었습니다."}});
      return r.fulfill({json:{...config,changes:[],applied:0,reviewed:1,revision:"rev3"}});
    });
    await page.goto("/admin/?section=sync");
    await page.getByLabel("확인 간격 (초)").fill("3600");
    await expect(combo(page,"변경 감지 서비스")).toBeDisabled();
    await expect(button(page,"지금 변경 확인")).toHaveCount(0);
    await button(page,"되돌리기").click();
    await expect(page.getByLabel("확인 간격 (초)")).toHaveValue("900");
    const report=page.locator(".proxy-review");
    await choose(page,"링크 상태",/이름 변경/);
    await page.getByLabel("링크 검색",{exact:true}).fill("ㅇㅈ ㅇㄹ 1");
    await page.getByLabel(entries[1].url).check();
    await page.getByLabel(entries[10].url).check();
    await report.locator(".proxy-choices .primary-button").first().click();
    const dialog=page.getByRole("dialog",{name:/선택한 링크 검토/});
    await expect(dialog).toContainText("이전 이름 10");
    await button(dialog,"선택한 변경 승인").click();
    // The button is also disabled during the request. Check the actual 409 state.
    await expect(dialog.getByRole("alert")).toHaveText("목록이 변경되었습니다.");
    await expect(button(dialog,"선택한 변경 승인")).toBeDisabled();
    await expect(button(dialog,"닫기")).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    config.revision="rev2";
    config.changes[10].name="다른 서비스";
    await button(report,"새로고침").click();
    await expect(report.locator(".proxy-choices .primary-button").first()).toContainText("1");
    await button(report,"반영 없이 확인").click();
    await button(dialog,"반영 없이 확인 처리").click();
    await expect(page.getByText("새로운 변경이 없습니다.")).toBeVisible();
    expect(writes).toEqual([
      {revision:"rev1",change_ids:["1","10"],action:"apply"},
      {revision:"rev2",change_ids:["1"],action:"ignore"},
    ]);
  });

  test("approving a subset closes review and the next choice needs fresh confirmation",async({page})=>{
    await sources(page);
    const changes=entries.slice(0,3).map(row=>({...row,kind:"added"}));
    const config={enabled:false,scheme:"auto",interval:900,public_port:null,revision:"r1",changes,checked_at:Date.now()/1000-80};
    let writes=0;
    await page.route(path+"/one/sync",r=>r.fulfill({json:config}));
    await page.route(path+"/one/sync/review",r=>{
      writes++;
      return r.fulfill({json:{...config,changes:changes.slice(1),revision:"r2",applied:1,reviewed:1}});
    });
    await page.goto("/admin/?section=sync");
    await page.getByLabel(entries[0].url).check();
    await button(page,"선택 검토 · 1").click();
    const dialog=page.locator(".proxy-confirm");
    await button(dialog,"선택한 변경 승인").click();
    await expect(page.locator(".proxy-review .proxy-item")).toHaveCount(2);
    await page.getByLabel(entries[1].url).check();
    await expect(dialog).toHaveCount(0);
    await button(page,"반영 없이 확인").click();
    await expect(dialog).toContainText(entries[1].url);
    await page.mouse.click(1,1);
    await expect(dialog).toHaveCount(0);
    expect(writes).toBe(1);
  });
  test("new Zoraxy connection saves before checking and never offers auto protocol",async({page})=>{
    await sources(page);
    const config={enabled:false,scheme:"auto",interval:900,public_port:null,revision:"",changes:[],checked_at:null};
    await page.route(path+"/one/sync",r=>r.fulfill({json:config}));
    const calls=[];
    await page.route(path+"/two/sync",r=>{
      if(r.request().method()==="PUT") calls.push(r.request().postDataJSON());
      return r.fulfill({json:{...config,scheme:"https",revision:calls.length?"rev1":""}});
    });
    await page.route(path+"/two/sync/check",r=>r.fulfill({json:{...config,scheme:"https",revision:"rev2",checked_at:Date.now()/1000}}));
    await page.goto("/admin/?section=sync");
    await choose(page,"변경 감지 서비스","사무실");
    await combo(page,"변경 감지 프로토콜").click();
    await expect(page.getByRole("option")).toHaveCount(2);
    await page.keyboard.press("Escape");
    await button(page,"변경 감지 설정 저장").click();
    await button(page,"지금 변경 확인").click();
    await expect(page.getByText("새로운 변경이 없습니다.")).toBeVisible();
    await expect(page.getByRole("button",{name:/지금 변경 확인/})).toBeDisabled();
    expect(calls).toEqual([{enabled:false,scheme:"https",interval:900,public_port:null}]);
  });
  test("compact editor, 1,000-row preview and confirmation work on a narrow phone",async({page})=>{
    await page.setViewportSize({width:320,height:540});
    await sources(page);
    const links=Array.from({length:1000},(_,i)=>({id:String(i),name:"서버"+i,url:"https://example.test/"+"x".repeat(160)+i}));
    await page.route(path+"/one/preview",r=>r.fulfill({json:{entries:links,preview_id:"p",skipped:0}}));
    await page.goto("/admin/?section=import");
    await button(page,"서비스 등록").click();
    const editor=page.locator(".proxy-editor");
    await combo(editor,"API 인증 방식").click();
    await page.getByRole("option",{name:"API 키 헤더"}).click();
    await editor.locator("input[type=password]").fill("temporary-draft");
    await okWidth(page,".proxy-editor .roster-body");
    await expect(button(editor,"연결 정보 저장")).toBeInViewport();
    await expect(button(editor,"닫기")).toBeInViewport();
    await page.mouse.click(2,2);
    await expect(editor).not.toBeVisible();
    await button(page,"서비스 등록").click();
    await expect(editor.locator("input[type=password]")).toHaveValue("");
    await page.keyboard.press("Escape");
    await button(page,"링크 미리 보기").click();
    const report=page.locator(".proxy-review");
    await expect(report.locator(".proxy-item")).toHaveCount(10);
    await report.locator(".proxy-toggles button").first().click();
    await report.locator(".proxy-choices .primary-button").first().click();
    const modal=page.locator(".proxy-confirm");
    await expect(modal.locator("h2")).toContainText("1000");
    await okWidth(page,"html,.proxy-confirm .roster-body,.proxy-review,.proxy-item");
    await expect(button(modal,"링크 가져오기")).toBeInViewport();
  });

  test("monitor signals narrow the list, export every match, and keep the editor usable on mobile",async({page})=>{
    const down={ms:400,state:"down",code:503}, up={ms:80,state:"up",code:200};
    const items=entries.map((row,i)=>({...row,link_url:row.url,check_url:row.url,enabled:true,interval:300,
      state:i<12?"down":"up",history:(i<12?[down,down]:i===12?[down,up]:[up,up,up,{...up,ms:410}]).map((h,at)=>({...h,at}))}));
    await page.route("**/api/admin/monitors",r=>r.fulfill({json:items}));
    await page.goto("/admin/?section=monitoring");
    const list=page.locator(".monitor-list");
    await expect(list.locator(".editable-link")).toHaveCount(10);
    await button(page,"연속 실패 · 12").click();
    await button(list,"다음 페이지").first().click();
    await expect(list.locator(".editable-link")).toHaveCount(2);
    await expect(button(page,"CSV 저장 (12)")).toBeEnabled();
    await button(page,"최근 복구 · 1").click();
    await expect(list.locator(".editable-link")).toHaveCount(1);
    await button(page,"응답 지연 · 12").click();
    await expect(list.locator(".editable-link")).toHaveCount(10);
    await expect(list.locator(".monitor-label").first()).toContainText("80 → 410 ms");
    await page.getByRole("searchbox",{name:"대상 검색"}).fill("없음");
    await button(list,"필터 초기화").click();
    await page.setViewportSize({width:320,height:580});
    await list.locator("summary").first().click();
    await okWidth(page,"html,.monitor-list,.monitor-filters,.check-history");
    await button(page,"상태 확인 대상 추가").click();
    const dialog=page.getByRole("dialog",{name:"서비스 상태 확인 설정"});
    await expect(button(dialog,"상태 확인 설정 저장")).toBeInViewport();
    await expect(button(dialog,"닫기")).toBeInViewport();
  });
  test("bulk monitoring remembers the matching bookmark ID across filters and avoids an Enter submission",async({page})=>{
    const portal=await (await page.request.get("/api/portal")).json();
    const category=portal.tabs[0].categories[0];
    category.links=entries.map(row=>({...category.links[0],...row,id:"link"+row.id}));
    portal.tabs[0].categories=[category];
    portal.tabs=[portal.tabs[0]];
    await page.route("**/api/portal",r=>r.fulfill({json:portal}));
    await page.route("**/api/admin/monitors",r=>r.fulfill({json:[{enabled:false,link_url:entries[0].url}]}));
    const writes=[];
    await page.route("**/api/admin/monitors/bulk",r=>{
      writes.push(r.request().postDataJSON());
      return r.fulfill({json:{added:2,duplicates:0}});
    });
    await page.setViewportSize({width:320,height:650});
    await page.goto("/admin/?section=monitoring");
    await button(page,"북마크 일괄 등록").click();
    const dialog=page.locator(".monitor-bulk-dialog");
    await expect(dialog.locator(".import-entry")).toHaveCount(10);
    await expect(dialog.getByLabel("문서 자료 1 상태 확인 선택")).toBeDisabled();
    await dialog.getByLabel("음악 서버 2 상태 확인 선택").check();
    const search=dialog.getByRole("searchbox",{name:"북마크 검색"});
    await search.fill("ㅁㅅ ㅈㄹ 23");
    await search.press("Enter");
    await expect(dialog.locator(".import-entry")).toHaveCount(1);
    await dialog.getByLabel("문서 자료 23 상태 확인 선택").check();
    await expect(dialog).toContainText("필터 밖 선택 1");
    await button(dialog,"선택만 보기").click();
    await expect(dialog.locator(".import-entry")).toHaveCount(2);
    await okWidth(page,".monitor-bulk-dialog .roster-body,.monitor-bulk-list,.monitor-bulk-list .import-entry");
    expect(writes).toEqual([]);
    await button(dialog,"선택한 2개 상태 확인 등록").click();
    await expect(dialog).toBeHidden();
    expect(writes).toEqual([{bookmark_ids:["link1","link22"],interval:300,allow_private:false}]);
  });
});

test("proxy storage · custom source and disabled checks survive a real settings round trip",async({page})=>{
  const name="프록시 시험 "+Date.now();
  const base_url="https://review.example.invalid";
  const list=async()=>await (await page.request.get("/api/admin/proxy-sources")).json();
  const existing=await list();
  let id;
  try {
    await page.goto("/admin/?section=import");
    await button(page,"서비스 등록").click();
    const editor=page.locator(".proxy-editor");
    await editor.getByLabel("앱 / 서비스 이름").fill(name);
    await editor.locator("input[type=url]").fill(base_url);
    await editor.getByRole("combobox",{name:"API 인증 방식"}).click();
    await editor.getByRole("option",{name:"인증 없음"}).click();
    const saved=page.waitForResponse(r=>r.url().endsWith("/api/admin/proxy-sources") && r.request().method()==="POST");
    await button(editor,"연결 정보 저장").click();
    const response=await saved;
    expect(response.ok()).toBeTruthy();
    id=(await response.json()).id;
    await expect(editor).toBeHidden();
    await expect(page.getByRole("combobox",{name:"연결 서비스"})).toContainText(name);
    await button(page,"서비스 수정").click();
    await expect(editor.getByRole("combobox",{name:"API 인증 방식"})).toContainText("인증 없음");
    await expect(editor.locator("input[type=password]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.goto("/admin/?section=sync");
    const select=page.getByRole("combobox",{name:"변경 감지 서비스"});
    await select.click();
    await page.getByRole("option",{name,exact:true}).click();
    const interval=page.getByLabel("확인 간격 (초)");
    await expect(interval).toHaveValue("900");
    await interval.fill("1234");
    await expect(page.getByLabel("주기적 변경 감지 사용")).not.toBeChecked();
    await button(page,"변경 감지 설정 저장").click();
    await expect(button(page,"지금 변경 확인")).toBeEnabled();
    const stored=await (await page.request.get("/api/admin/proxy-sources/"+id+"/sync")).json();
    expect(stored).toMatchObject({interval:1234,enabled:false,checked_at:null});
  } finally {
    if(id && !existing.some(source=>source.id===id)) {
      expect((await page.request.delete("/api/admin/proxy-sources/"+id,{headers})).ok()).toBeTruthy();
    }
  }
});

test.describe("footer review · personal and shared controls",()=>{
  const base=["fastlink","tabs","weather","clock","theme","settings","logout","edit"];
  const readings=()=>Array.from({length:17},(_,i)=>({
    id:"s"+i,name:i===0?"응답 시간":i===1?"외부 서비스":i===2?"긴 이름".repeat(12):"서비스 메모리 "+(i+1),
    provider:i%3===1?"kuma":"prometheus",display:i%3===1?"status":"sparkline",audience:i%3===1?"all":"admin",
    base_url:"https://example.invalid/",query:"sum(up)",unit:i===0?"ms":"%",enabled:i%4!==3,interval:90,window:3600,
    has_token:true,checked_at:Math.floor(Date.now()/1000)-20,
    result:{available:true,value:40,state:i===1?"down":"up",points:[21,30,null,15,32,40]},
  }));
  const order=[...base,...readings().map(m=>"metric:"+m.id)];
  const widths=async(page,selector)=>{
    const result=await page.locator(selector).evaluateAll(nodes=>nodes.filter(e=>e.clientWidth>0).map(e=>e.scrollWidth-e.clientWidth));
    expect(result.length).toBeGreaterThan(0);
    expect(Math.max(...result)).toBeLessThanOrEqual(2);
  };
  test("recent activity off leaves valid drag slots and reversible account saves",async({page})=>{
    const original=await (await page.request.get("/api/footer")).json();
    const wave=await (await page.request.get("/api/hub/wave/dock")).json();
    const writes=[];
    await page.route("**/api/footer/order",async r=>{
      if(r.request().method()==="PUT")writes.push(r.request().postDataJSON());
      await r.continue();
    });
    try {
      await page.goto("/");
      const bar=page.locator(".startpage-statusbar");
      await button(bar,"화면 순서 편집").click();
      if(wave.switcher) await button(bar,"최근 작업 하단바에서 삭제").click();
      await expect(button(bar,"최근 작업 하단바에 추가")).toBeEnabled();
      await button(bar,"시계 하단바에서 삭제").click();
      await expect(button(bar,"시계 하단바에 추가")).toBeEnabled();
      const grip=button(bar,"테마 순서 변경 · 좌우 방향키");
      await grip.press("Home");
      await expect.poll(()=>writes.length).toBe(2);
      await expect(button(bar,"하단바 실행 취소")).toBeEnabled();
      expect(writes[1].order[0]).toBe("theme");
      expect(writes[1].order).toContain("recent");
      expect(writes[1].order.every(Boolean)).toBeTruthy();
      expect(writes[1].hidden).toContain("clock");
      await button(bar,"하단바 실행 취소").click();
      await expect(button(bar,"하단바 다시 실행")).toBeEnabled();
      expect(writes[2]).toEqual(writes[0]);
      await button(bar,"하단바 다시 실행").click();
      await expect(button(bar,"하단바 실행 취소")).toBeEnabled();
      expect(writes[3]).toEqual(writes[1]);
      await page.reload();
      await expect(bar.locator(".footer-item").first()).toHaveAttribute("data-sort-id","theme");
      await expect(bar.locator(".clock-widget")).toHaveCount(0);
    } finally {
      await page.request.put("/api/footer/order",{headers,data:{order:original.order,hidden:original.personal_hidden}});
      const current=await (await page.request.get("/api/hub/wave/dock")).json();
      await page.request.put("/api/hub/wave/dock",{headers,data:{...current,switcher:wave.switcher}});
    }
  });

  test("grouped readings show gaps, filters and stats and keep all edit handles on phones",async({page})=>{
    await page.setViewportSize({width:360,height:740});
    await page.route("**/api/footer",r=>r.fulfill({json:{metrics:readings(),order,hidden:[],personal_hidden:[],customizable:order.slice(8)}}));
    await page.goto("/");
    const bar=page.locator(".startpage-statusbar");
    const toggle=bar.locator(".metric-group-open");
    await toggle.click();
    const panel=bar.getByRole("dialog",{name:"모니터링 지표 모아 보기"});
    await expect(panel.locator(".footer-metric-row")).toHaveCount(17);
    const search=panel.getByRole("searchbox");
    await search.fill("ㅇㄷ ㅅㄱ");
    await expect(panel.locator(".footer-metric-row")).toHaveCount(1);
    await panel.locator(".footer-metric-row > button").click();
    await expect(panel.locator(".metric-stats")).toContainText("15ms");
    await expect(panel).toContainText("누락 1");
    await expect(panel.locator(".metric-history polyline")).toHaveCount(2);
    await widths(page,".footer-metrics .widget-panel,.footer-metric-row,.metric-stats");
    await search.press("Escape");
    await expect(search).toHaveValue("");
    await button(panel,"점검 필요 · 1").click();
    await expect(panel.locator(".footer-metric-row")).toHaveCount(1);
    await expect(panel).toContainText("외부 서비스");
    await page.keyboard.press("Escape");
    await expect(panel).not.toBeVisible();
    await toggle.click();
    await panel.locator(".footer-metric-row > button").last().click();
    await expect(panel.locator(".footer-metric-row:last-child .metric-history")).toBeInViewport();
    await page.setViewportSize({width:730,height:340});
    await expect(button(panel,"닫기")).toBeInViewport({ratio:.99});
    await button(panel,"닫기").click();
    await expect(toggle).toBeFocused();
    await expect(panel).toBeHidden();
    await page.setViewportSize({width:360,height:740});
    await button(bar,"화면 순서 편집").click();
    await expect(bar.locator('[data-sort-id^="metric:"] .footer-grip')).toHaveCount(17);
    await bar.getByLabel("하단바 지표 표시").selectOption("개별 표시");
    await button(bar,"하단바 미리보기").click();
    await expect(bar.locator(".metric-widget")).toHaveCount(17);
    await expect(bar.locator(".home-edit-toolbar")).toHaveCount(0);
    await button(bar,"편집으로 돌아가기").click();
    await bar.getByLabel("하단바 지표 표시").selectOption("모아 보기");
    await button(bar,"화면 편집 완료").click();
    await page.setViewportSize({width:1440,height:830});
    await page.reload();
    await expect(toggle).toBeVisible();
  });
  test("shared footer previews access, keeps a draft across checks, duplicate and undo",async({page})=>{
    await page.emulateMedia({colorScheme:"light", reducedMotion:"reduce"});
    const metrics=readings();
    let config={order,metrics:metrics.map((m,i)=>i===4?{...m,checked_at:1}:m),hidden:[]};
    const saved=[];
    await page.route("**/api/admin/footer",r=>{
      if(r.request().method()==="PUT"){saved.push(r.request().postDataJSON());return r.fulfill({json:{ok:true}});}
      return r.fulfill({json:config});
    });
    await page.route("**/api/admin/footer/metrics/s0/check",r=>r.fulfill({json:{...metrics[0],result:{...metrics[0].result,value:78}}}));
    let created;
    await page.route("**/api/admin/footer/metrics",r=>{
      created=r.request().postDataJSON();
      config={...config,order:[...order,"metric:copy"],metrics:[...metrics,{...created,id:"copy",result:{}}]};
      return r.fulfill({json:created});
    });
    await page.goto("/admin/?section=footer");
    const layout=page.locator(".footer-layout");
    const sample=layout.locator(".footer-sample");
    await expect(sample).toContainText("응답 시간");
    await expect(page.locator(".metric-row [data-status=stale]")).toBeVisible();
    expect(await page.locator("html").evaluate(controlContrast)).toEqual([]);
    await button(layout,"일반 사용자").click();
    await expect(sample).not.toContainText("응답 시간");
    await expect(sample).toContainText("외부 서비스");
    await layout.getByRole("button",{name:/^날씨 \d+ · 배치 편집$/}).click();
    const grip=button(layout,"날씨 기본 순서 변경 · 위아래 방향키");
    await expect(grip).toBeFocused();
    await grip.press("Home");
    await expect(sample.locator("button").first()).toHaveAccessibleName("날씨 1 · 배치 편집");
    await layout.getByLabel("날씨 표시",{exact:true}).uncheck();
    await button(page,"응답 시간 위젯 지금 확인").click();
    await expect(page.locator(".metric-row").first()).toContainText("78ms");
    await expect(sample).not.toContainText("날씨");
    await button(page,"응답 시간 위젯 복제").click();
    const editor=page.locator(".metric-editor");
    await expect(editor.getByLabel("위젯 공개 대상")).toContainText("관리자만");
    await expect(editor.locator("input[type=password]")).toHaveValue("");
    await expect(editor.getByLabel("주기적 조회 사용")).not.toBeChecked();
    await button(editor,"모니터링 위젯 저장").click();
    await expect(editor).toBeHidden();
    await expect(layout.locator(".footer-sort article")).toHaveCount(26);
    expect(created).toMatchObject({enabled:false,audience:"admin",token:null,unit:"ms"});
    await button(layout,"기본 배치 실행 취소").click();
    await expect(sample.locator("button").first()).toHaveAccessibleName("날씨 1 · 배치 편집");
    await button(layout,"기본 배치 다시 실행").click();
    await button(layout,"하단바 구성 저장").click();
    // The save button is also disabled during the preflight GET, before the PUT.
    await expect(page.getByText("하단바 구성을 저장했어요. 메인 화면을 새로 열면 적용됩니다.", {exact:true})).toBeVisible();
    await expect(button(layout,"하단바 구성 저장")).toBeDisabled();
    expect(saved).toEqual([{order:["weather",...order.filter(k=>k!=="weather"),"metric:copy"],hidden:["weather"]}]);
  });

  test("new shared layouts never silently overwrite another admin's newer order",async({page})=>{
    let writes=0;
    let config={order:base,metrics:[],hidden:[]};
    await page.route("**/api/admin/footer",r=>{
      if(r.request().method()==="PUT") writes++;
      return r.fulfill({json:config});
    });
    await page.goto("/admin/?section=footer");
    await page.getByRole("button",{name:/^날씨 \d+ · 배치 편집$/}).click();
    const layout=page.locator(".footer-layout");
    await layout.getByLabel("날씨 표시",{exact:true}).uncheck();
    config={...config,hidden:["clock"]};
    await button(layout,"하단바 구성 저장").click();
    await expect(layout.getByRole("alert")).toBeVisible();
    await button(page,"새로고침").click();
    await expect(button(layout,"하단바 구성 저장")).toBeDisabled();
    await expect(layout.getByRole("alert")).toBeVisible();
    await button(layout,"최신 배치로 교체").click();
    await expect(layout.getByLabel("날씨 표시",{exact:true})).toBeChecked();
    await expect(layout.getByLabel("시계 · 달력 표시",{exact:true})).not.toBeChecked();
    expect(writes).toBe(0);
  });

  test("compact widget dialog shows query examples, units and actions without overflow",async({page})=>{
    await page.setViewportSize({width:320,height:570});
    await page.route("**/api/admin/footer",r=>r.fulfill({json:{metrics:readings(),order,hidden:[]}}));
    await page.goto("/admin/?section=footer");
    await page.getByRole("searchbox",{name:"모니터링 위젯 검색"}).fill("ㅇㄷ ㅅㄱ");
    await expect(page.locator(".metric-row")).toHaveCount(1);
    await widths(page,"html,.metric-row,.metric-row .metric-reading strong");
    await button(page,"모니터링 위젯 추가").click();
    const editor=page.locator(".metric-editor");
    await button(editor,"메모리 사용률").click();
    await expect(editor.locator("textarea")).toHaveValue(/node_memory/);
    await expect(editor.getByLabel("위젯 이름")).toHaveValue("메모리 사용률");
    await expect(editor.locator(".metric-demo")).toContainText("42%");
    await expect(button(editor,"모니터링 위젯 저장")).toBeInViewport();
    await expect(button(editor,"닫기")).toBeInViewport();
    await widths(page,".metric-editor .roster-body,.metric-demo,.metric-demo strong");
    await page.mouse.click(2,2);
    await expect(editor).not.toBeVisible();
    await expect(page.locator(".metric-row")).toHaveCount(1);
  });
});
test("footer review · leap days and the visible date follow a single keyboard stop",async({page})=>{
  await page.setViewportSize({width:320,height:640});
  await page.goto("/");
  const trigger=page.getByRole("button",{name:/^시계 · 달력 열기 · /});
  await trigger.click();
  const panel=page.getByRole("dialog",{name:"달력",exact:true});
  await panel.getByRole("combobox",{name:"달력 연도"}).click();
  const search=panel.getByRole("searchbox");
  await search.fill("2028");
  await search.press("Enter");
  await panel.getByRole("combobox",{name:"달력 월"}).click();
  await panel.getByRole("option",{name:"1월",exact:true}).click();
  await button(panel,"2028년 1월 31일").click();
  await page.keyboard.press("PageDown");
  const leap=button(panel,"2028년 2월 29일");
  await expect(leap).toBeFocused();
  await expect(leap).toHaveAttribute("aria-pressed","true");
  await expect(panel.locator('.calendar-grid [tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press("Shift+PageDown");
  await expect(button(panel,"2029년 2월 28일")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(button(panel,"2029년 3월 1일")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(panel,"오늘로 돌아가기")).toBeFocused();
  await button(panel,"오늘로 돌아가기").click();
  await expect(panel.locator('[aria-current="date"]')).toHaveAttribute("aria-pressed","true");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(panel).toBeHidden();
  await expect(page.locator(".ds-hint")).toHaveCount(0);
});

test("footer review · custom timer validates, cancels, restores and expires in place",async({page})=>{
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({colorScheme:"light", reducedMotion:"reduce"});
  await replace(page,"footer",{order:["tabs","clock","timer","settings","logout","edit"],hidden:[],personal_hidden:[]});
  await page.goto("/");
  const trigger=button(page,"타이머 시간");
  await trigger.click();
  const panel=page.getByRole("dialog",{name:"타이머 시간"});
  await expect(panel).toBeVisible();
  expect(await page.locator("html").evaluate(controlContrast)).toEqual([]);
  const input=panel.getByRole("spinbutton");
  for(const value of ["0","181","1.5",""]){
    await input.fill(value);
    await expect(button(panel,"적용")).toBeDisabled();
  }
  await input.fill("17");
  await input.press("Escape");
  await expect(trigger).toHaveText("25:00");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await input.fill("17");
  await input.press("Enter");
  await expect(trigger).toHaveText("17:00");
  await expect(panel).toBeHidden();
  await page.reload();
  await expect(trigger).toHaveText("17:00");
  await button(page,"타이머 시작").click();
  await expect(button(page,"타이머 일시 정지")).toBeVisible();
  await page.evaluate(()=>{
    const key=Object.keys(localStorage).find(k=>k.startsWith("dock:focus:"));
    localStorage.setItem(key, JSON.stringify({...JSON.parse(localStorage.getItem(key)),end:Date.now()-10}));
  });
  await page.reload();
  await expect(trigger).toHaveText("완료");
  await button(page,"타이머 초기화").click();
  await expect(trigger).toHaveText("17:00");
  await button(page,"화면 순서 편집").click();
  await button(page,"하단바 설정").click();
  await expect(page.locator(".dock-footer-controls")).toBeVisible();
  expect(await page.locator("html").evaluate(controlContrast)).toEqual([]);
});
test("footer review · real disabled metric and its token-free copy survive reload and can be removed",async({page})=>{
  const endpoint="/api/admin/footer";
  const name="테스트 지표 "+Date.now();
  const read=async()=> (await (await page.request.get(endpoint)).json()).metrics.filter(m=>m.name.startsWith(name));
  try {
    await page.goto("/admin/?section=footer");
    await button(page,"모니터링 위젯 추가").click();
    const editor=page.locator(".metric-editor");
    await editor.getByLabel("위젯 이름").fill(name);
    await editor.locator("input[type=url]").fill("https://example.invalid/");
    await editor.locator("input[type=password]").fill("fixture-value");
    await button(editor,"메모리 사용률").click();
    await editor.getByLabel("주기적 조회 사용").uncheck();
    await button(editor,"모니터링 위젯 저장").click();
    await expect(editor).toBeHidden();
    await button(page,name+" 위젯 복제").click();
    await button(editor,"모니터링 위젯 저장").click();
    await expect(editor).toBeHidden();
    await page.reload();
    const source=button(page,name+" 위젯 수정"),copy=button(page,name+" 사본 위젯 수정");
    await expect(source).toBeVisible();
    await expect(copy).toBeVisible();
    const records=await read();
    expect(records).toHaveLength(2);
    expect(records.find(m=>m.name===name)).toMatchObject({has_token:true,enabled:false,unit:"%"});
    expect(records.find(m=>m.name!==name)).toMatchObject({has_token:false,enabled:false,unit:"%",audience:"admin"});
    await copy.click();
    await expect(editor.locator("textarea")).toHaveValue(/node_memory_MemAvailable_bytes/);
    await button(editor,"취소").click();
    await button(page,name+" 사본 위젯 삭제").click();
    await button(page.locator("dialog.at-confirm"),"확인").click();
    await expect(copy).toHaveCount(0);
    await expect(source).toBeVisible();
  } finally {
    for (const row of await read())
      expect((await page.request.delete(endpoint+"/metrics/"+row.id,{headers})).ok()).toBeTruthy();
  }
});
test.describe("search directory · quick launch and settings",()=>{
  const navigation=["bookmarks","preferences","grafana","prometheus","kubernetes","security"];
  const servers=Array.from({length:42},(_,i)=>({name:"운영 서버 "+String(i+1).padStart(2,"0"),
    id:"ops-"+i,provider:"grafana",state:i%2?"ok":"error"}));
  async function fixture(page){
    await page.route("**/api/navigation",route=>route.fulfill({json:{order:navigation}}));
    await page.route("**/api/navigation/connections",route=>route.fulfill({json:servers}));
  }
  test("settings, aliases and service scope work without sending queries to autocomplete",async({page})=>{
    await fixture(page);
    const sent=[];
    await page.route("**/api/search/suggestions",route=>{
      sent.push(route.request().postData());return route.fulfill({json:{available:true,suggestions:[]}});
    });
    await page.setViewportSize({width:320,height:640});
    await page.goto("/");
    await button(page,"검색 열기").click();
    const search=page.getByRole("combobox",{name:"검색어",exact:true});
    await search.fill("!서비스 운영");
    const panel=page.locator(".portal-search");
    const all=panel.getByRole("button",{name:/빠른 실행에서 모두 보기/});
    await expect(all).toHaveText(/42/);
    await all.click();
    const quick=page.locator("dialog.launcher"),input=quick.getByRole("combobox");
    await expect(input).toHaveValue("운영");
    await expect(button(quick,"설정")).toHaveAttribute("aria-pressed","true");
    await expect(button(quick,"설정")).toBeInViewport({ratio:.96});
    await expect(quick.getByRole("option")).toHaveCount(32);
    await input.press("Control+k");
    await expect(search).toHaveValue("!서비스 운영");
    await search.fill("!서비스 k8s");
    await expect(panel.getByRole("option")).toHaveCount(1);
    await expect(panel.getByRole("option")).toContainText("Kubernetes");
    await search.press("Enter");
    await expect(page).toHaveURL(/admin\/.+section=kubernetes/);
    expect(sent).toEqual([]);
  });
  test("quick launch preserves a query across a blank scope and can reveal a long title safely",async({page})=>{
    await fixture(page);
    await page.route("**/api/portal",async r=>{
      const data=await (await r.fetch()).json();
      Object.assign(data.tabs[0].categories[0].links[0],{name:"오래 보관한 자료".repeat(6),url:"https://example.test/?code=secret"});
      await r.fulfill({json:data});
    });
    await page.setViewportSize({width:320,height:570});
    await page.goto("/");
    await expect(button(page,"검색 열기")).toBeVisible();
    await page.keyboard.press("Control+k");
    const quick=page.locator("dialog.launcher"),input=quick.getByRole("combobox");
    await button(quick,"앱").click();
    await input.fill("오래 보관한");
    await button(quick,"전체에서 찾기").click();
    await expect(input).toHaveValue("오래 보관한");
    await button(quick,"전체 이름과 위치 표시").click();
    const name=quick.locator(".search-bookmark strong");
    await expect(name).toBeVisible();
    expect(await name.evaluate(e=>e.clientHeight>24 && e.scrollWidth<=e.clientWidth+1)).toBeTruthy();
    await expect(quick).not.toContainText("code=secret");
    await input.press("Alt+9");
    await input.fill("그라파나 ㅇㅇ ㅅㅂ 32");
    await expect(quick.getByRole("option")).toHaveCount(1);
    await input.press("Enter");
    await expect(page).toHaveURL(/section=grafana&anchor=connection-ops-31/);
    expect(page.url()).not.toContain("32");
  });
  test("settings results keep their filter, page and focus through return and browser back",async({page})=>{
    await fixture(page);
    await page.setViewportSize({width:320,height:700});
    await page.goto("/admin/?section=preferences");
    const input=page.getByRole("searchbox",{name:"설정 기능 검색"});
    await input.fill("운영");
    const results=page.locator(".settings-search-results");
    await button(results,"저장한 연결").click();
    await expect(results.locator(".settings-search-result")).toHaveCount(10);
    await input.press("ArrowDown");
    await page.keyboard.press("PageDown");
    const item=results.getByRole("button",{name:/운영 서버 11/});
    await expect(item).toBeFocused();
    expect(await results.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    await item.click();
    await expect(page).toHaveURL(/anchor=connection-ops-10/);
    await button(page,"검색 결과로 돌아가기").click();
    await expect(item).toBeFocused();
    await expect(button(results,"저장한 연결")).toHaveAttribute("aria-pressed","true");
    await page.keyboard.press("End");
    const last=results.getByRole("button",{name:/운영 서버 42/});
    await last.click();
    await page.goBack();
    await expect(input).toHaveValue("운영");
    await expect(last).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(input).toHaveValue("");
  });
});

test("search directory · English scopes, active tab alignment and passkey destination",async({page})=>{
  await page.route("**/api/account/preferences",async route=>{
    const data=await (await route.fetch()).json();
    await route.fulfill({json:{...data,effective:{...data.effective,language:"en"}}});
  });
  await page.setViewportSize({width:1440,height:850});
  await page.goto("/?app=kanban");
  const tabs=page.locator(".dock-topbar .dock-views");
  await expect(tabs.locator("button[aria-pressed=true]")).toHaveText("Apps");
  await page.setViewportSize({width:720,height:360});
  await expect.poll(()=>tabs.evaluate(el=>{
    const button=el.querySelector("[aria-pressed=true]");
    const view=el.ownerDocument.defaultView;
    const rule=view.getComputedStyle(el,"::after");
    return Math.abs(new view.DOMMatrix(rule.transform).m41+parseFloat(rule.width)/2-button.offsetLeft-button.offsetWidth/2);
  })).toBeLessThan(2);
  await page.setViewportSize({width:320,height:640});
  await page.keyboard.press("Control+k");
  const launcher=page.locator("dialog.launcher");
  await expect(launcher.getByRole("option").first()).toContainText(/bookmark/i);
  await launcher.getByRole("combobox").press("Escape");
  await page.keyboard.press("s");
  const input=page.locator(".portal-search input[role=combobox]");
  await input.press("Alt+5");
  await expect(input).toHaveValue("!services ");
  await expect(page.locator(".cx-search [aria-pressed=true]")).toBeInViewport({ratio:0.96});
  await input.fill("!settings WebAuthn");
  await expect(page.locator(".portal-search")).toContainText(/passkey/i);
  await expect(page.locator(".search-result-heading small")).toHaveText("1 item");
  await expect(page.locator(".portal-search-section").filter({hasText:"Settings"})).toHaveCount(1);
  await input.press("Enter");
  await expect(page).toHaveURL(/section=security&anchor=passkeys/);
  await expect(page.locator('[data-settings-anchor="passkeys"]')).toBeInViewport();
});

test("search directory · loading a connection keeps Enter on the chosen service",async({page})=>{
  let release;
  const ready=new Promise(resolve=>{release=resolve;});
  await page.route("**/api/navigation/connections",async route=>{
    await ready;
    await route.fulfill({json:[{id:"primary",name:"Grafana cluster",provider:"grafana",state:"ok"}]});
  });
  try {
    await page.goto("/");
    await button(page,"검색 열기").click();
    const input=page.getByRole("combobox",{name:"검색어",exact:true});
    await input.fill("!서비스 graf");
    const panel=page.locator("dialog.portal-search");
    const setup=panel.getByRole("option").filter({hasText:"연동 설정"}).filter({hasText:"Grafana"}).first();
    await expect(setup).toBeVisible();
    await input.press("ArrowDown");
    await expect(setup).toHaveAttribute("aria-selected","true");
    release();
    await expect(panel.getByText("Grafana cluster",{exact:true})).toBeVisible();
    await expect(setup).toHaveAttribute("aria-selected","true");
    await input.press("Enter");
    await expect(page).toHaveURL(/section=grafana$/);
  }finally{release();}
});

test("favorite shelf · default management buttons share the available touch area",async({page})=>{
  await page.goto("/");
  const heading=page.locator(".bookmark-shelf-heading");
  const actions=heading.locator(".shelf-actions .shelf-manage");
  await expect(actions.first()).toBeVisible();
  for(const width of [1440,720,390,320]){
    await page.setViewportSize({width,height:width===720?360:800});
    const box=await actions.evaluateAll(buttons=>buttons.map(el=>{
      const {width,height,left,top}=el.getBoundingClientRect();
      const target=el.ownerDocument.elementFromPoint(left+width/2,top+height/2);
      return {width,height,clickable:el.contains(target)};
    }));
    for(const button of box){
      expect(button.width).toBeGreaterThanOrEqual(width===1440?28:24);
      expect(button.height).toBeGreaterThanOrEqual(24);
      expect(button.clickable).toBeTruthy();
    }
    expect(await heading.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  }
});

test.describe("app directory ·",()=>{
  test("pinned order follows keyboard, drag and reload without losing hidden positions",async({page})=>{
    await page.goto("/?app=all");
    const list=page.locator(".tool-directory"),bar=page.locator(".dock-pins");
    const names=["칸반 보드","음악 플레이어","목표 관리"];
    for(const name of names)await button(list,name+" 고정").click();
    await page.locator(".tool-aside").getByRole("button",{name:/고정한 앱/}).click();
    await expect(list.locator(".tool-entry a")).toHaveText(names);
    const search=page.getByRole("searchbox",{name:"앱 검색",exact:true});
    await search.fill("계획과 실천");
    await button(list,"목표 관리 고정 순서 변경").press("ArrowUp");
    const swapped=[names[2],names[1],names[0]];
    await expect(bar.locator("a span")).toHaveText(swapped);
    await button(page,"앱 검색어 지우기").click();
    const from=await button(list,"목표 관리 고정 순서 변경").boundingBox();
    const to=await button(list,"칸반 보드 고정 순서 변경").boundingBox();
    await page.mouse.move(from.x+10,from.y+10);
    await page.mouse.down();
    await page.mouse.move(to.x+10,to.y+to.height-2,{steps:18});
    await page.mouse.up();
    await expect(bar.locator("a span")).toHaveText([names[1],names[0],names[2]]);
    await page.reload();
    await expect(bar.locator("a span")).toHaveText([names[1],names[0],names[2]]);
    await bar.locator("a").first().press("End");
    await expect(bar.locator("a").last()).toBeFocused();
  });
  test("mobile search broadens without losing text, returns to the result and can resume after retry",async({page})=>{
    let unavailable=true;
    await page.route("**/api/workspace",r=>unavailable?r.fulfill({status:503,json:{}}):
      r.fulfill({json:{shopping:{count:5,updated:5},kanban:{count:1,updated:30}}}));
    await page.setViewportSize({width:320,height:640});
    await page.goto("/?app=all");
    const list=page.locator(".tool-directory");
    await expect(list.locator(".tool-entry")).toHaveCount(30);
    unavailable=false;
    await button(page.locator(".tool-index-error"),"다시 시도").click();
    const filters=page.getByRole("group",{name:"앱 분류"});
    await button(filters,"기록이 있는 앱").click();
    await expect(list.locator(".tool-entry a")).toHaveText(["칸반 보드","장보기"]);
    await button(filters,"고정").click();
    await button(page,"앱 설명 표시").click();
    const search=page.getByRole("searchbox",{name:"앱 검색",exact:true});
    await search.fill("ㅈㅂㄱ");
    await button(page,"전체에서 찾기").click();
    await expect(search).toHaveValue("ㅈㅂㄱ");
    const first=list.getByRole("link",{name:"장보기",exact:true});
    await expect(first).toContainText("구매 진행률");
    await search.press("ArrowDown");
    await expect(first).toBeFocused();
    await first.press("Enter");
    await button(page,"전체 앱으로 돌아가기").click();
    await expect(first).toBeFocused();
    await expect(search).toHaveValue("ㅈㅂㄱ");
    await search.press("Escape");
    await expect(search).toHaveValue("");
    await page.reload();
    await expect(button(page,"앱 설명 표시")).toHaveAttribute("aria-pressed","true");
    expect(await list.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  });
});

test.describe("visitor screens ·",()=>{
  test("temporary failures can be retried and revoked links never retain content",async({page})=>{
    let failure=true;
    await page.route("**/api/hub/stay/guest",route=>{
      const key=route.request().headers()["x-dock-guest"];
      return key==="revoked"?route.fulfill({status:410,json:{}}):failure?route.fulfill({status:503,json:{}}):
        route.fulfill({json:{room:"손님 안내",guide:"드레스룸",devices:[{name:"테이블",id:"demo",actions:["turn_on","turn_off"]}],expires:Date.now()/1000+3600}});
    });
    await page.setViewportSize({width:320,height:570});
    await page.goto("/#guest=room");
    await expect(page.getByRole("alert")).toContainText("불러오지 못했습니다");
    failure=false;
    await button(page,"다시 시도").click();
    await expect(button(page,"조명 켜기")).toBeVisible();
    await page.goto("/#guest=revoked");
    await expect(page.getByRole("alert")).toContainText("종료된 안내입니다.");
    await expect(button(page,"다시 시도")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("드레스룸");
  });
  test("switching links discards old answers and receipts, with manual copy fallback",async({page})=>{
    await page.setViewportSize({width:320,height:620});
    await page.addInitScript(()=>Object.defineProperty(globalThis.navigator,"clipboard",{value:undefined}));
    await page.route("**/api/hub/forms/send",r=>r.request().method()==="POST"?
      r.fulfill({json:{number:"R-TEST42",token:"tracking-sample"}}):
      r.fulfill({json:{title:"현장 등록 "+r.request().headers()["x-dock-form"],expires:Date.now()/1000+5000,
        fields:[{id:"name",name:"장비 이름",type:"text",required:true}]}}));
    await page.goto("/#form=first");
    const field=page.getByLabel("장비 이름");
    await field.fill("이전 값");
    await page.goto("/#form=second");
    await expect(page.getByRole("heading")).toHaveText("현장 등록 second");
    await expect(field).toHaveValue("");
    await expect(button(page,"응답 제출")).toBeDisabled();
    await field.fill("새 장치");
    await expect(page.locator(".public-form-meta")).toContainText("1 / 1");
    await button(page,"응답 제출").click();
    await button(page,"링크 복사").click();
    const link=page.getByLabel("내 요청 조회 링크");
    await expect(link).toBeFocused();
    expect(await link.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd))).toMatch(/#ticket=tracking-sample$/);
    expect(await page.locator(".public-panel").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    await page.goto("/#form=third");
    await expect(field).toHaveValue("");
    await expect(link).toHaveCount(0);
  });
});

test("checklist · quick note restores color, accepts Enter and keeps the save action visible on mobile",async({page})=>{
  await page.setViewportSize({width:320,height:610});
  await page.goto("/");
  await button(page,"메모 작성").click();
  const editor=page.locator("dialog.note-editor");
  const input=editor.getByLabel("메모 내용");
  await input.fill("- [x] 첫 번째");
  await input.press("Enter");
  await expect(input).toHaveValue("- [x] 첫 번째\n- [ ] ");
  await input.press("Enter");
  await expect(input).toHaveValue("- [x] 첫 번째\n");
  await editor.getByLabel("강조색").selectOption("green");
  await editor.getByLabel("북마크에도 표시").check();
  await expect(button(editor,"메모 저장")).toBeInViewport({ratio:1});
  await button(editor,"취소").click();
  await button(page,"메모 작성").click();
  await button(editor,"작성하던 메모 복원").click();
  await expect(editor.getByLabel("강조색")).toHaveValue("green");
  await expect(input).toHaveValue("- [x] 첫 번째\n");
  await expect(editor.getByLabel("북마크에도 표시")).not.toBeChecked();
});

test("checklist · conflict recovery, hide completed, filtered selection and single task",async({page})=>{
  const item={id:"cff6a99a-adf3-4ef5-bf67-277a5913fda4",title:"검토용 체크리스트",widget_type:"personal.note",
    schema_version:1,enabled:true,source_id:null,integration_id:null,layout:{x:0,y:0,w:6,h:4},
    config:{color:"green",text:"준비 사항\n- [x] 검토 완료\n- [ ] 초안 제출\n- [ ] 서류 확인\n- [ ] 자료 검토\n- [ ] 예매하기\n- [ ] 물 사기\n- [ ] 꽃 사기\n- [ ] 산책"}};
  let state={revision:"one",widgets:[item]};
  let first=true;
  await page.route("**/api/dashboard/layout",async route=>{
    if(route.request().method()==="PUT"){
      if(first){
        first=false;
        state={revision:"two",widgets:[{...item,config:{...item.config,text:item.config.text+"\n새 설명"}}]};
        return route.fulfill({status:409,json:{detail:"다른 곳에서 변경했습니다."}});
      }
      const payload=route.request().postDataJSON();
      expect(payload.revision).toBe("two");
      state={revision:"three",widgets:payload.widgets};
    }
    return route.fulfill({json:state});
  });
  await page.goto("/");
  await button(page,"위젯").first().click();
  const open=button(page,item.title+" 상세 보기");
  await open.click();
  const panel=page.locator(".widget-detail-panel[data-pinned=true]");
  const line=panel.getByRole("checkbox",{name:"초안 제출"});
  await line.click();
  await expect(panel.getByRole("alert")).toContainText("다른 곳");
  await expect(panel).toContainText("새 설명");
  await expect(line).not.toBeChecked();
  await line.press("Space");
  await expect(line).toBeChecked();
  expect(state.widgets[0].config.text).toBe(item.config.text.replace("[ ] 초안","[x] 초안")+"\n새 설명");
  await button(panel,"완료 숨기기").click();
  await expect(line).toBeHidden();
  await button(panel,"모두 보기").click();
  await expect(line).toBeVisible();
  await button(panel,"할 일로 추가").click();
  await expect(page.getByLabel("할 일 내용")).toHaveValue("서류 확인");
  await page.keyboard.press("Escape");
  await open.click();
  await button(panel,"여러 줄 선택").click();
  const select=page.locator(".note-task-dialog");
  await expect(select.locator(".note-task-rows label")).toHaveCount(6);
  await select.getByRole("searchbox").fill("사기");
  await expect(select.locator(".note-task-rows label")).toHaveCount(2);
  await select.getByLabel("검색 결과 전체 선택").uncheck();
  await select.getByRole("searchbox").clear();
  await expect(select.getByLabel("물 사기")).not.toBeChecked();
  await expect(select.getByLabel("서류 확인")).toBeChecked();
  await button(select,"모든 줄").click();
  await expect(select.locator(".note-task-rows label")).toHaveCount(8);
});

test("checklist · long titles and English task controls fit a short landscape viewport",async({page})=>{
  await page.emulateMedia({colorScheme:"light",reducedMotion:"reduce"});
  await page.setViewportSize({width:720,height:360});
  const title="Weekly planning ".repeat(5).trim();
  await page.route("**/api/account/preferences",async route=>{
    const data=await (await route.fetch()).json();
    await route.fulfill({json:{...data,effective:{...data.effective,language:"en"}}});
  });
  const text=["Planning","- [X] Booked",...Array.from({length:45},(_,i)=>"- [ ] Review item "+i)].join("\n");
  await page.route("**/api/dashboard/layout",route=>route.fulfill({json:{revision:"revision",widgets:[{
    id:"db5ca26a-2ac4-47e8-8533-bbd1b22214ee",title,widget_type:"personal.note",enabled:true,
    source_id:null,integration_id:null,schema_version:1,layout:{x:0,y:0,w:4,h:3},config:{color:"green",text},
  }]}}));
  await page.goto("/");
  await page.locator(".dock-views button").nth(2).click();
  await page.locator(".dashboard-widget .widget-trigger").click();
  const detail=page.locator(".widget-detail-panel[data-pinned=true]");
  await expect(detail.locator("h3")).toHaveAttribute("title",title);
  await expect(button(detail,"Edit note")).toBeInViewport({ratio:1});
  await button(detail,"Select lines").click();
  const dialog=page.locator(".note-task-dialog");
  const submit=dialog.locator("button.primary-button");
  await expect(submit).toBeInViewport({ratio:1});
  await expect(dialog.getByRole("searchbox")).toBeInViewport({ratio:1});
  await expect(dialog.locator(".note-task-rows")).toBeInViewport({ratio:1});
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1)).toBe(true);
  await page.setViewportSize({width:320,height:640});
  await expect(submit).toBeInViewport({ratio:1});
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
});

test("selection review · find in all pages, keep matches and undo in original order",async({page})=>{
  await selectionSample(page,async({dialog,input})=>{
    const sent=[];
    page.on("request",req=>{if(req.url().includes("/search/suggestions"))sent.push(req.url());});
    await input.press("Alt+m");
    await input.fill("자료실");
    await button(dialog,"결과 전체 선택").click();
    await button(dialog,"선택 확인 · 65").click();
    const find=dialog.getByRole("searchbox",{name:"선택 안에서 검색"});
    await page.keyboard.press("Control+f");
    await expect(find).toBeFocused();
    await find.fill("ㅇㄴ 64");
    await expect(dialog.locator(".pick-list > div")).toHaveCount(1);
    await expect(dialog.locator(".pick-entry")).toContainText("안내 64");
    await expect(button(dialog,"이동")).toHaveCount(0);
    await button(dialog,"결과만 남기기").click();
    await expect(dialog.locator(".pick-list > div")).toHaveCount(1);
    await button(dialog,"선택 복원").focus();
    await page.keyboard.press("Control+z");
    await expect(dialog.locator(".pick-review-head")).toContainText("65");
    await expect(dialog.locator(".pick-entry").first()).toContainText("배포 문서");
    await find.fill("배포");
    await button(dialog,"결과 제외").click();
    await expect(dialog.locator(".pick-entry").first()).toContainText("작업 노트");
    await button(dialog,"선택 복원").click();
    await page.setViewportSize({width:720,height:360});
    await expect(button(dialog,"하단바에 두기")).toBeInViewport({ratio:1});
    await find.fill("검색어가없음");
    await expect(dialog.locator(".pick-list")).toContainText("검색 결과가 없습니다.");
    await find.press("Escape");
    await expect(find).toHaveValue("");
    expect(sent).toEqual([]);
  });
});

test("selection review · aliases, explicit keep, destination conflicts and checkbox dimensions",async({page})=>{
  const source=await (await page.request.get("/api/portal")).json();
  const first=source.tabs[0].categories[0], other=source.tabs[1].categories[0];
  const address="https://aliases.example.test/bookmark";
  const names=["자료실 별칭 1","자료실 별칭 2","자료실 노트","자료실 달력"];
  first.links=names.map((name,i)=>({...first.links[0],id:"aaf6a99a-adf3-4ef5-bf67-277a5913fda"+i,
    name,url:i<2 ? address : address+"?id="+i}));
  other.links[0].url=address;
  await page.route("**/api/portal",route=>route.fulfill({json:source}));
  await page.setViewportSize({width:320,height:610});
  await page.goto("/");
  await button(page,"검색 열기").click();
  const search=page.locator("dialog.portal-search"),input=search.getByRole("combobox",{name:"검색어"});
  await input.press("Alt+m");
  await input.fill("자료실");
  await button(search,"결과 전체 선택").click();
  await button(search,"선택 확인 · 4").click();
  await button(search,"중복 주소 · 1").click();
  await expect(search.locator(".pick-list > div")).toHaveCount(2);
  await search.locator(".pick-entry").last().click();
  await button(search,"이 항목만 유지").click();
  await expect(search.locator(".pick-entry").first()).toContainText(names[1]);
  await button(search,"선택 복원").click();
  await button(search,"중복 주소 · 1").click();
  await button(search,"중복 선택 해제 · 1").click();
  await expect(search.locator(".pick-entry").first()).toContainText(names[0]);
  await button(search,"이동").click();
  const move=page.getByRole("dialog",{name:"북마크 이동"});
  await move.getByLabel("이동할 카테고리").selectOption(other.id);
  const skip=move.getByLabel(/중복 주소는 원래 위치/);
  for(const checkbox of [skip,move.getByLabel("작업 후에도 선택 유지")]){
    for(const checked of [true,false]){
      await checkbox.setChecked(checked);
      const box=await checkbox.boundingBox();
      expect(box.width).toBeGreaterThanOrEqual(15);
      expect(box.width).toBe(box.height);
    }
  }
  await skip.check();
  await expect(button(move,"2개 이동")).toBeEnabled();
  await button(move,names[2]+" 선택 해제").click();
  await expect(button(move,"1개 이동")).toBeEnabled();
  await button(move,"선택 복원").click();
  await expect(button(move,"2개 이동")).toBeEnabled();
  await page.setViewportSize({width:720,height:360});
  await expect(button(move,"2개 이동")).toBeInViewport({ratio:1});
  let body;
  await page.route("**/api/bookmark-tools/bulk",route=>{
    body=route.request().postDataJSON();
    return route.fulfill({status:409,json:{detail:"다른 창에서 변경했습니다."}});
  });
  await button(move,"2개 이동").click();
  await expect(move.getByRole("alert")).toBeVisible();
  expect(body.ids).toEqual(first.links.slice(2).map(row=>row.id));
  await expect(skip).toBeChecked();
});

test("trash progress · partial page, stop after current, retry selected failures only",async({page})=>{
  const now=Date.now()/1000;
  const items=Array.from({length:15},(_,i)=>({
    id:"p"+i,label:"작업 "+i,kind:i===0?"tab":i===1?"category":"bookmark",
    created_at:now-i,expires_at:now+86400,
  }));
  const calls=[];
  let proceed;
  const blocked=new Promise(resolve=>{proceed=resolve;});
  await page.route("**/api/trash",route=>route.fulfill({json:items}));
  await page.route("**/api/trash/*/restore",async route=>{
    const id=route.request().url().split("/").at(-2);
    calls.push(id);
    if(calls.length===1)return route.fulfill({status:409,json:{detail:"복원 위치를 확인하세요."}});
    if(calls.length===2)await blocked;
    items.splice(items.findIndex(row=>row.id===id),1);
    await route.fulfill({json:{ok:true}});
  });
  await page.setViewportSize({width:320,height:650});
  await page.goto("/admin/?section=trash");
  const list=page.locator(".trash-list");
  const check=list.getByLabel(/이 페이지 선택/);
  await list.getByLabel("작업 0 복원 선택").check();
  expect(await check.evaluate(el=>el.indeterminate)).toBe(true);
  await check.check();
  await expect(button(list,"선택 복원 · 12")).toBeEnabled();
  await button(list,"선택 복원 · 12").click();
  await button(page.getByRole("dialog"),"확인").click();
  const progress=page.locator(".trash-progress");
  try {
    await expect(progress).toContainText("2 / 12");
    await button(progress,"여기까지 복원").click();
    await expect(progress).toContainText("현재 항목 처리 후 중단");
  } finally {proceed();}
  await expect(page.locator(".form-notice")).toContainText("10건 미처리");
  expect(calls).toEqual(["p0","p1"]);
  await expect(list.getByLabel("작업 0 복원 선택")).toBeChecked();
  await button(page,"선택한 실패 항목 재시도 · 1").click();
  await button(page.getByRole("dialog"),"확인").click();
  await expect(button(list,"선택 복원 · 10")).toBeEnabled();
  await expect(page.locator(".trash-retry")).toHaveCount(0);
  expect(calls).toEqual(["p0","p1","p0"]);
  expect(await list.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});

test("task board · combine initials, clear safely and export only the filtered results",async({page})=>{
  const tasks=[
    {id:"prep",name:"회의 준비",due:"2028-02-29",important:true,done:true},
    {id:"notes",name:"회의 정리",due:null,done:false},
    {id:"other",name:"보고서 작성",due:"2028-03-05",done:true},
  ];
  const deletes=[];
  await page.route("**/api/today?reading_version=true",r=>r.fulfill({json:{tasks,saved:[]}}));
  await page.route("**/api/today/tasks",r=>{deletes.push(r.request().method());return r.abort();});
  await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{globalThis.taskCopy=text;}}}));
  await page.goto("/");
  await button(page,"캘린더").click();
  await button(page,"할 일 목록 열기").click();
  const list=page.locator(".task-board");
  const query=list.getByRole("searchbox");
  await page.keyboard.press("Control+f");
  await expect(query).toBeFocused();
  await query.fill("ㅎㅇ ㅈㅂ");
  await expect(list.locator(".entry.task")).toHaveCount(1);
  await expect(button(list,"완료 항목 정리")).toBeDisabled();
  await button(list,"할 일 목록 복사").click();
  await expect.poll(()=>page.evaluate(()=>globalThis.taskCopy)).toBe("- [x] ★ 회의 준비 (2028-02-29)");
  await query.press("Escape");
  await expect(query).toHaveValue("");
  await list.getByRole("combobox",{name:"기한 필터"}).click();
  await page.getByRole("option",{name:"기한 없음",exact:true}).click();
  await expect(list.locator(".entry.task")).toHaveText(/회의 정리/);
  await expect(button(list,"캘린더 저장")).toBeDisabled();
  await button(list,"전체 보기").click();
  await expect(list.locator(".entry.task")).toHaveCount(3);
  await button(list,"완료 항목 정리").click();
  await expect(page.locator("dialog.at-confirm")).toContainText("2개");
  await page.keyboard.press("Escape");
  expect(deletes).toEqual([]);
});

test("task board · preserve a chosen day, restore an unsaved draft, retry after a failed save",async({page})=>{
  const tasks=[];
  const writes=[];
  const state=()=>({tasks,saved:[],later_revision:"task-test"});
  await page.route("**/api/today?reading_version=true",r=>r.fulfill({json:state()}));
  await page.route("**/api/today/tasks",r=>{
    writes.push(r.request().postDataJSON());
    if(writes.length===1) return r.fulfill({status:503,json:{detail:"잠시 후 다시 시도하세요."}});
    tasks.push({...writes.at(-1),done:false,id:"test"});
    return r.fulfill({json:state()});
  });
  await page.goto("/");
  await button(page,"캘린더").click();
  const day=page.locator(".month-days button:not(.other-month)").nth(10);
  const selected=(await day.getAttribute("aria-label")).slice(0,10);
  await day.click();
  await button(page,"할 일 목록 열기").click();
  await expect(page.getByRole("combobox",{name:"기한 필터"})).toHaveText(selected);
  await page.setViewportSize({width:320,height:640});
  await button(page,"할 일 추가").click();
  const modal=page.locator("dialog.today-dialog");
  const title=modal.getByLabel("할 일 내용");
  await expect(button(modal,"추가")).toBeDisabled();
  await title.fill("  ");
  await expect(button(modal,"추가")).toBeDisabled();
  await title.fill("초안에서 복원");
  await modal.getByLabel("중요").check();
  await modal.locator(".task-estimate summary").click();
  await modal.locator(".task-estimate input:not([type=number],[type=hidden])").first().fill("회의");
  await modal.locator(".task-estimate input[type=number]").first().fill("45");
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await button(page,"할 일 추가").click();
  await button(modal,"작성하던 할 일 복원").click();
  await expect(title).toHaveValue("초안에서 복원");
  await expect(modal.getByLabel("기한 (선택)")).toHaveValue(selected);
  await expect(modal.getByLabel("중요")).toBeChecked();
  await expect(modal.locator(".task-estimate summary")).toContainText("회의 · 45");
  expect(writes).toHaveLength(0);
  await title.press("Control+Enter");
  await expect(modal.getByRole("alert")).toBeVisible();
  await expect(title).toHaveValue("초안에서 복원");
  await button(modal,"추가").click();
  await expect(modal).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toMatchObject({name:"초안에서 복원",due:selected,important:true,estimate:{kind:"회의",planned:45}});
  await button(page,"할 일 추가").click();
  await expect(button(modal,"작성하던 할 일 복원")).toHaveCount(0);
});

test("task board · change just the deadline, dismiss with Escape or outside click, fit long names",async({page})=>{
  const task={id:"one",name:"일정".repeat(80),done:false,important:true,due:null};
  const state=()=>({tasks:[task],saved:[],later_revision:"task-test"});
  const writes=[];
  await page.route("**/api/today?reading_version=true",r=>r.fulfill({json:state()}));
  await page.route("**/api/today/tasks/one",r=>{
    writes.push(r.request().postDataJSON());
    Object.assign(task,writes.at(-1));
    return r.fulfill({json:state()});
  });
  await page.goto("/");
  await button(page,"캘린더").click();
  await button(page,"할 일 목록 열기").click();
  const list=page.locator(".task-board");
  for(const [width,height] of [[1440,860],[720,360],[390,844],[320,640]]){
    await page.setViewportSize({width,height});
    expect(await list.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await expect.poll(()=>list.locator(".theme-select-trigger > span").evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+1))).toBe(true);
  }
  const trigger=list.locator(".task-deadline");
  const panel=list.locator(".task-dates");
  await trigger.click();
  await expect(panel).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.mouse.click(4,4);
  await expect(panel).toHaveCount(0);
  await trigger.click();
  await button(panel,"내일").click();
  await expect(trigger).toContainText("내일");
  const date=await trigger.locator("time").getAttribute("datetime");
  expect(writes).toEqual([{name:task.name,important:true,due:date}]);
  await trigger.click();
  await button(panel,"기한 없음").click();
  await expect(trigger).toContainText("기한 없음");
  expect(writes.at(-1).due).toBeNull();
});

test("task board · find and click the last of 200 tasks after scrolling",async({page})=>{
  const tasks=Array.from({length:200},(_,i)=>({name:"업무 "+(i+1),id:String(i+1),due:null,done:false}));
  const state=()=>({tasks,saved:[],later_revision:"task-test"});
  await page.route("**/api/today?reading_version=true",r=>r.fulfill({json:state()}));
  await page.route("**/api/today/tasks/200",r=>{
    Object.assign(tasks[199],r.request().postDataJSON());
    return r.fulfill({json:state()});
  });
  await page.goto("/");
  await button(page,"캘린더").click();
  await button(page,"할 일 목록 열기").click();
  const list=page.locator(".task-board");
  const last=list.getByRole("checkbox",{name:"업무 200",exact:true});
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await expect(last).toBeChecked();
  await expect(list.getByRole("searchbox")).toBeInViewport();
  await list.getByRole("searchbox").fill("ㅇㅁ 199");
  await expect(list.locator(".entry.task")).toHaveCount(1);
  await expect(list.getByRole("checkbox",{name:"업무 199",exact:true})).toBeInViewport();
  await list.getByRole("searchbox").press("ArrowDown");
  await expect(list.getByRole("checkbox",{name:"업무 199",exact:true})).toBeFocused();
});

async function openReadingFixture(page,count=4) {
  const links=Array.from({length:count},(_,i)=>({
    id:"queued-"+i,name:i===3?"긴 북마크 이름 ".repeat(19):"할인 소식 "+(i+1),
    url:"https://news.example.test/"+i,position:i,
  }));
  let now=100;
  const saved=Object.fromEntries(links.map(link=>[link.id,50]));
  const state=()=>({saved:links.map(l=>l.id).filter(id=>Object.hasOwn(saved,id)),tasks:[],later_revision:String(now),later_saved_at:{...saved}});
  const writes=[];
  await page.route("**/api/portal",async r=>{
    const data=await (await r.fetch()).json();
    const category=data.tabs[0].categories[0];
    category.links=links.map(link=>({...category.links[0],...link}));
    await r.fulfill({json:data});
  });
  await page.route("**/api/today?reading_version=true",r=>r.fulfill({json:state()}));
  await page.route("**/api/today/later/read",r=>{
    const {ids,revision}=r.request().postDataJSON();
    writes.push({ids,revision});
    if (revision!==String(now)) return r.fulfill({status:409,json:{detail:"목록이 바뀌었습니다."}});
    for (const key of ids) delete saved[key];
    now++;
    return r.fulfill({json:{...state(),read_undo_id:"saved-"+now,read_count:ids.length}});
  });
  await page.goto("/");
  await button(page,"캘린더").click();
  await button(page,"나중에 보기 목록 열기").click();
  const area=page.locator(".today-workspace.single");
  await expect(area.locator(".entry.reading")).toHaveCount(count);
  return {area,links,saved,writes,changed:()=>{now++;}};
}

test("saved links · step through filtered results, mark only on request and undo in place",async({page})=>{
  const {area,writes,saved,changed}=await openReadingFixture(page);
  await page.route("**/api/trash/saved-101/restore",r=>{
    saved["queued-1"]=50;
    changed();
    return r.fulfill({json:{ok:true}});
  });
  await page.setViewportSize({width:320,height:640});
  await page.keyboard.press("Control+f");
  await expect(area.getByRole("searchbox")).toBeFocused();
  await area.getByRole("searchbox").fill("ㅎㅇ ㅅㅅ");
  await button(area,"한 개씩 보기").click();
  const view=page.getByRole("dialog",{name:"한 개씩 보기"});
  const address=view.getByLabel("북마크 주소");
  await expect(view.locator("h3")).toHaveText("할인 소식 1");
  await expect(view.locator(".reading-preview-nav")).toHaveText("1 / 3");
  await page.keyboard.press("End");
  await expect(address).toHaveValue("https://news.example.test/2");
  await page.keyboard.press("ArrowLeft");
  await expect(address).toHaveValue("https://news.example.test/1");
  expect(writes).toEqual([]);
  await button(view,"읽음 처리").click();
  await expect(address).toHaveValue("https://news.example.test/2");
  expect(writes).toEqual([{ids:["queued-1"],revision:"100"}]);
  await button(view,"실행 취소").click();
  await expect(view.locator(".reading-preview-nav")).toHaveText("2 / 3");
  await expect(address).toHaveValue("https://news.example.test/1");
  await page.keyboard.press("Escape");
  await expect(view).toHaveCount(0);
  await expect(area.getByRole("searchbox")).toHaveValue("ㅎㅇ ㅅㅅ");
  await expect(area.locator(".entry.reading")).toHaveCount(3);
  await button(area,"검색어 지우기").click();
  await button(area,"한 개씩 보기").click();
  await page.keyboard.press("End");
  for(const [width,height] of [[320,568],[720,360],[390,844]]) {
    await page.setViewportSize({width,height});
    await expect(view.locator("h3")).toHaveText(/긴 북마크 이름/);
    expect(await view.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  }
  await page.mouse.click(3,3);
  await expect(view).toHaveCount(0);
});

test("saved links · reject a stale write and offer only the unchanged selection for explicit review",async({page})=>{
  const {area,saved,writes,changed}=await openReadingFixture(page);
  await button(area,"여러 개 선택").click();
  await button(area,"결과 전체 선택").click();
  delete saved["queued-1"];
  saved["queued-2"]=99;
  changed();
  await button(area,"4개 읽음 처리").click();
  await expect(button(area,"0개 읽음 처리")).toBeDisabled();
  await button(area,"유지된 선택 확인 · 2개").click();
  await expect(area.locator(".entry.reading")).toHaveCount(2);
  await expect(area.locator(".entry.reading").first()).toHaveAttribute("data-bookmark-id","queued-0");
  await expect(area.locator(".entry.reading").last()).toHaveAttribute("data-bookmark-id","queued-3");
  await button(area,"한 개씩 보기").click();
  await expect(page.locator(".reading-preview-nav")).toHaveText("1 / 2");
  await page.keyboard.press("Escape");
  expect(writes).toHaveLength(1);
  await button(area,"2개 읽음 처리").click();
  await expect(area.locator(".entry.reading")).toHaveCount(1);
  expect(writes[1]).toEqual({ids:["queued-0","queued-3"],revision:"101"});
  expect(saved).toEqual({"queued-2":99});
});

test("saved links · request history on demand, distinguish a failed lookup and refresh after visiting",async({page})=>{
  let reads=0;
  const visits=[{id:"queued-0",at:49,count:2},{id:"queued-1",at:51,count:1}];
  await page.route("**/api/bookmark-tools/recent",r=>{
    if (++reads===1) return r.fulfill({status:503,json:{detail:"다시 시도하세요."}});
    return r.fulfill({json:{items:visits}});
  });
  await page.route("**/api/bookmark-tools/queued-0/visit",async r=>{
    await new Promise(resolve=>setTimeout(resolve,100));
    visits[0].at=150;
    await r.fulfill({json:{ok:true}});
  });
  await page.context().route("https://news.example.test/**",r=>r.fulfill({body:"Mock article"}));
  const {area,writes}=await openReadingFixture(page);
  await button(area,"필터").click();
  const mode=area.getByLabel("저장 후 방문 기록");
  expect(reads).toBe(0);
  await mode.selectOption("unseen");
  await expect(area.getByRole("alert")).toContainText("방문 기록을 불러오지 못했습니다");
  const rows=area.locator(".entry.reading");
  await expect(rows).toHaveCount(0);
  await button(area,"다시 시도").click();
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toHaveAttribute("data-bookmark-id","queued-0");
  const popup=page.waitForEvent("popup");
  await rows.first().locator("a").click();
  await (await popup).close();
  await expect(rows).toHaveCount(2);
  await mode.selectOption("opened");
  await expect(rows.first()).toHaveAttribute("data-bookmark-id","queued-0");
  await expect(rows.last()).toHaveAttribute("data-bookmark-id","queued-1");
  await button(area,"필터").click();
  await expect(area.locator(".queue-active")).toContainText("저장 후 열어 봄");
  await button(area,"필터 초기화").click();
  await expect(rows).toHaveCount(4);
  expect(writes).toHaveLength(0);
});

test("saved links · live read and undo preserve bookmark identity, saved times and order",async({page})=>{
  const current=async()=> (await page.request.get("/api/today?reading_version=true")).json();
  const initial=await current();
  const {tabs}=await (await page.request.get("/api/portal")).json();
  const links=tabs.flatMap(tab=>tab.categories.flatMap(group=>group.links))
    .filter(link=>!initial.saved.includes(link.id)).slice(0,2);
  const ids=links.map(link=>link.id);
  expect(ids).toHaveLength(2);
  const save=await page.request.post("/api/today/later/save",{headers,data:{ids,revision:initial.later_revision}});
  expect(save.ok()).toBe(true);
  try {
    const baseline=await current();
    await page.goto("/");
    await button(page,"캘린더").click();
    await button(page,"나중에 보기 목록 열기").click();
    await button(page,"한 개씩 보기").click();
    const dialog=page.getByRole("dialog",{name:"한 개씩 보기"});
    await expect(dialog.locator("h3")).toHaveText(links[0].name);
    await button(dialog,"읽음 처리").click();
    await expect(dialog.locator("h3")).toHaveText(links[1].name);
    expect((await current()).saved).toEqual([ids[1],...initial.saved]);
    await button(dialog,"실행 취소").click();
    await expect(dialog.locator("h3")).toHaveText(links[0].name);
    const restored=await current();
    expect(restored.saved).toEqual(baseline.saved);
    expect(restored.later_saved_at).toEqual(baseline.later_saved_at);
  } finally {
    for (const id of ids) await page.request.delete("/api/today/later/"+id,{headers});
  }
});

async function openServiceReview(page) {
  const portal=await (await page.request.get("/api/portal")).json();
  const links=portal.tabs.flatMap(t=>t.categories.flatMap(c=>c.links)).slice(0,5);
  const now=Date.parse("2026-10-10T18:00:00Z")/1000;
  portal.clock={...portal.clock,timezone:"Asia/Seoul",format:"24h"};
  const signals=[
    {state:"up",change:"slow",elapsed_ms:752,median_ms:91},
    {state:"down",detail:"응답 시간 초과"},
    {state:"up",change:"recovered",elapsed_ms:52},
    {state:"auth",elapsed_ms:105},
    {state:"pending",checked_at:null},
  ];
  const statuses=Object.fromEntries(links.map((link,i)=>{
    link.name=["음악 서버","아주 긴 이름의 서비스".repeat(9),"사진 백업","노트","문서"][i];
    link.url="https://lab"+i+".example.test/?token=private";
    return [link.id,{checked_at:now,detail:"internal",...signals[i]}];
  }));
  await page.route("**/api/portal",r=>r.fulfill({json:portal}));
  await page.route("**/api/bookmark-status",r=>r.fulfill({json:statuses}));
  await page.route("**/api/bookmark-status/refresh",r=>r.fulfill({json:{statuses,refreshing:false}}));
  await page.route("**/api/today?reading_version=true",r=>r.fulfill({json:{
    tasks:[{id:"t1",name:"음악 서버 연결 확인하기",done:false},{id:"t2",name:"다른 할 일",done:false}],saved:[],
  }}));
  await page.goto("/");
  await button(page,"캘린더").click();
  await page.locator(".today-workspace .signal[data-alert=true]").click();
  const list=page.locator(".service-list");
  await expect(list.locator(".entry")).toHaveCount(5);
  return list;
}

test("service review · filter, sort, copy safely and jump to the matching task",async({page})=>{
  let requests=0;
  await page.route("**/api/bookmark-status/*/history",r=>{
    requests++;
    return r.fulfill({json:{interval:300,samples:[]}});
  });
  await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{globalThis.statusCopy=text;}}}));
  const list=await openServiceReview(page);
  await expect(list.locator(".entry").first()).toHaveAttribute("data-health","down");
  await list.getByRole("combobox").click();
  await page.getByRole("option",{name:"느린 순"}).click();
  await expect(list.locator(".entry").first()).toHaveAttribute("data-health","slow");
  const query=list.getByRole("searchbox");
  await page.keyboard.press("Control+f");
  await expect(query).toBeFocused();
  await query.fill("ㅇㅇ lab0");
  await expect(list.locator(".entry")).toHaveCount(1);
  await list.locator(".health-filters [data-health=down]").click();
  await button(list,"필터 초기화").click();
  await list.locator(".health-filters [data-health=slow]").click();
  await button(list,"결과 요약 복사").click();
  await expect.poll(()=>page.evaluate(()=>globalThis.statusCopy)).toBe("음악 서버 · 응답 지연 · 752 ms · 2026-10-11 03:00");
  expect(requests).toBe(0);
  await query.press("ArrowDown");
  await expect(list.locator(".entry")).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog=page.getByRole("dialog",{name:"서비스 상태"});
  await expect(dialog).toContainText("아직 검사 기록이 없습니다.");
  expect(requests).toBe(1);
  await button(dialog,"할 일에서 보기").click();
  await expect(page.locator(".task-board").getByRole("searchbox")).toHaveValue("음악 서버 연결 확인하기");
  await expect(page.locator(".task-board .entry.task")).toHaveCount(1);
});

test("service review · inspect history on a narrow screen, retry an error and return to the bookmark",async({page})=>{
  await page.setViewportSize({width:320,height:580});
  let requests=0;
  await page.route("**/api/bookmark-status/*/history",r=>{
    if(++requests===1) return r.fulfill({status:503,json:{detail:"temporarily unavailable"}});
    return r.fulfill({json:{interval:300,samples:Array.from({length:30},(_,i)=>({
      at:1700000000+300*i, state:i===28?"down":"up",code:i===28?503:200,ms:93+i,
    }))}});
  });
  const list=await openServiceReview(page);
  for (const theme of ["latte","mocha"]) {
    await page.evaluate(name=>globalThis.document.documentElement.dataset.theme=name,theme);
    expect(await list.evaluate(controlContrast)).toEqual([]);
  }
  const first=list.locator(".entry").first();
  expect(await first.locator(".health-badge").evaluate(el=>el.clientHeight)).toBeLessThan(26);
  await first.click();
  const dialog=page.getByRole("dialog",{name:"서비스 상태"});
  await expect(dialog).toContainText("응답 시간 초과");
  await button(dialog,"검사 기록 다시 불러오기").click();
  const plot=dialog.locator(".health-plot");
  await expect(plot.getByRole("button")).toHaveCount(30);
  await button(dialog,"이전 검사").click();
  await expect(dialog.locator(".health-observation")).toContainText("503");
  await plot.getByRole("button",{pressed:true}).press("ArrowRight");
  await expect(dialog.locator(".health-observation")).toContainText("122 ms");
  await expect(button(dialog,"다음 검사")).toBeDisabled();
  for(const root of [list,dialog,plot]) expect(await root.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await button(dialog,"북마크 위치 보기").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".startpage-categories")).toBeVisible();
});
