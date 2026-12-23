import { test, expect } from '@playwright/test';
import { headers, usePortalFixture } from './portalFixtures.js';

const { freshDock } = usePortalFixture();

// These cases only change visit rows. Reuse a dedicated test account to avoid
// spending the per-client login budget on each desktop and mobile scenario.
let visitCookies;
async function visitDock({page}) {
  if (!visitCookies) {
    await freshDock({page});
    visitCookies = await page.context().cookies();
  } else {
    await page.context().addCookies(visitCookies);
    expect((await page.request.delete("/api/bookmark-tools/recent", {headers})).ok()).toBeTruthy();
  }
}
test.describe("bookmark visit manager", () => {
  const path = "/api/bookmark-tools/";
  const button = (root, name) => root.getByRole("button", { name, exact: true });
  const visits = async page => (await (await page.request.get(path + "recent")).json()).items;
  const links = async page => (await (await page.request.get("/api/portal")).json()).tabs
    .flatMap(t=>t.categories.flatMap(c=>c.links));
  const record = async (page,id) => expect((await page.request.post(path+id+"/visit",{headers})).ok()).toBeTruthy();
  test.beforeEach(visitDock);

  test("finds older links, sorts by count, cleans only selected visits and backfills the shelf",async({page},info)=>{
    const all=(await links(page)).slice(0,13);
    expect(all).toHaveLength(13);
    for(const link of all) await record(page,link.id);
    await record(page,all[12].id);
    await page.setViewportSize({width:360,height:760});
    await page.goto("/");
    await button(page,"최근 사용").click();
    const shelf=page.locator(".shelf-links");
    await expect(shelf.locator("a")).toHaveCount(12);
    await button(page,"기록 지우기").click();
    const panel=page.getByRole("dialog",{name:"최근 사용 기록 지우기"});
    const input=panel.getByLabel("방문 기록 검색");
    await expect(panel.locator(".visit-row")).toHaveCount(13);
    await panel.getByLabel("방문 기록 정렬").selectOption("often");
    await expect(panel.locator(".visit-row").first()).toContainText("2회");
    expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await page.screenshot({path:info.outputPath("history.png")});
    await panel.getByLabel("방문 기록 조건").selectOption("once");
    await expect(panel.locator(".visit-row")).toHaveCount(12);
    await input.fill("기록에없는검색");
    await expect(button(panel,"모두 지우기")).toHaveCount(0);
    await button(panel,"검색 초기화").click();
    await input.fill(all[12].name);
    await panel.getByRole("checkbox").first().check();
    await input.clear();
    await button(panel,"선택 지우기").click();
    expect(await visits(page)).toHaveLength(13);
    await button(panel,"삭제 확정").click();
    await expect.poll(async()=> (await visits(page)).length).toBe(12);
    await expect(panel).toHaveCount(0);
    await expect(shelf.locator("a")).toHaveCount(12);
    await expect(shelf.locator('[data-bookmark-id="'+all[0].id+'"]')).toHaveCount(1);
    await expect(shelf.locator('[data-bookmark-id="'+all[12].id+'"]')).toHaveCount(0);
    await shelf.focus();
    await page.keyboard.press("End");
    await expect(shelf.locator("a").last()).toBeFocused();
    await expect(shelf.locator("a").last()).toBeInViewport({ratio:0.95});
    await page.keyboard.press("ArrowLeft");
    await expect(shelf.locator("a").nth(10)).toBeFocused();
    await page.keyboard.press("Home");
    await expect(shelf.locator("a").first()).toBeFocused();
    await page.reload();
    await expect(shelf.locator("a")).toHaveCount(12);
    expect((await links(page)).slice(0,13)).toEqual(all);
  });

  test("pause is limited to the tab, survives reload and skips the visit event",async({page})=>{
    const first=(await links(page))[0];
    await page.goto("/");
    await button(page,"최근 사용").click();
    await button(page,"최근 사용 관리").click();
    await button(page,"기록 일시중지").click();
    await page.reload();
    await button(page,"최근 사용 관리").click();
    await expect(button(page,"기록 재개")).toBeVisible();
    await page.mouse.click(3,3);
    const link=page.locator('.bookmark-browser a[data-bookmark-id="'+first.id+'"]').first();
    const requests=[];
    page.on("request",r=>{if(r.url().endsWith("/visit"))requests.push(r.url());});
    const activate=()=>link.evaluate(el=>{
      el.addEventListener("click",e=>e.preventDefault(),{once:true});
      el.click();
    });
    await activate();
    expect(requests).toHaveLength(0);
    await expect(page.locator(".shelf-links a")).toHaveCount(0);
    await button(page,"최근 사용 관리").click();
    await button(page,"기록 재개").click();
    await page.keyboard.press("Escape");
    await activate();
    await expect.poll(async()=> (await visits(page)).map(v=>v.id)).toEqual([first.id]);
    await expect(page.locator(".shelf-links a")).toHaveCount(1);
    expect(requests).toHaveLength(1);
  });

  test("stale requests never remove a newer visit, retried actions keep their scope",async({page})=>{
    const [a,b]=await links(page);
    for(const l of [a,b]) await record(page,l.id);
    await page.goto("/");
    await button(page,"최근 사용").click();
    await button(page,"기록 지우기").click();
    const panel=page.getByRole("dialog",{name:"최근 사용 기록 지우기"});
    await button(panel,"결과 선택").click();
    await record(page,a.id);
    await button(panel,"선택 지우기").click();
    await button(panel,"삭제 확정").click();
    await expect(panel.getByRole("alert")).toContainText("변경");
    await expect(panel.locator("input:checked")).toHaveCount(0);
    expect(await visits(page)).toHaveLength(2);
    await panel.getByRole("checkbox").last().check();
    await page.route("**/api/bookmark-tools/recent/remove",r=>r.fulfill({status:503,json:{detail:"다시 시도하세요."}}),{times:1});
    await button(panel,"선택 지우기").click();
    await button(panel,"삭제 확정").click();
    await expect(panel.getByRole("alert")).toContainText("다시");
    await expect(panel.locator("input:checked")).toHaveCount(1);
    await button(panel,"삭제 확정").click();
    await expect.poll(async()=> (await visits(page)).map(v=>v.id)).toEqual([a.id]);
  });
});

test("bookmark visit manager · jumps to a different tab, changes favorites, guards whole-list deletion", async ({page},info) => {
  await visitDock({page});
  const {tabs}=await (await page.request.get("/api/portal")).json();
  const link=tabs[1].categories[0].links[0];
  const path="/api/bookmark-tools/"+link.id+"/visit";
  const visit=async()=>expect((await page.request.post(path,{headers})).ok()).toBeTruthy();
  await visit();
  await page.setViewportSize({width:390,height:810});
  await page.addInitScript(()=>globalThis.localStorage.setItem("catppuccindock:theme","mocha"));
  await page.goto("/");
  const button=name=>page.getByRole("button",{name,exact:true});
  await button("최근 사용").click();
  await button("기록 지우기").click();
  const panel=page.getByRole("dialog",{name:"최근 사용 기록 지우기"});
  await expect(button("모두 지우기")).toBeEnabled();
  await visit();
  await button("모두 지우기").click();
  await button("삭제 확정").click();
  await expect(panel.getByRole("alert")).toContainText("새 방문 기록");
  await expect(button("모두 지우기")).toHaveCount(0);
  await expect(panel.locator(".visit-count")).toContainText("2회");
  await page.keyboard.press("Escape");
  await button("기록 지우기").click();
  const action=link.favorite ? "즐겨찾기 해제":"즐겨찾기 추가";
  const done=link.favorite ? "즐겨찾기 추가":"즐겨찾기 해제";
  await panel.getByRole("button",{name:link.name+" "+action,exact:true}).click();
  await expect(panel.getByRole("button",{name:link.name+" "+done,exact:true})).toBeEnabled();
  await page.screenshot({path:info.outputPath("history-dark.png")});
  await panel.getByRole("button",{name:link.name+" 위치 보기",exact:true}).click();
  await expect(panel).toHaveCount(0);
  await expect(button(tabs[1].name+" 탭")).toHaveAttribute("aria-current","page");
  await expect(page.locator('.bookmark-browser [data-bookmark-id="'+link.id+'"]').first()).toBeVisible();
  expect((await (await page.request.get("/api/bookmarks/"+link.id)).json()).favorite).toEqual(!link.favorite);
});

test.describe("bookmark quick panel",()=>{
  test.beforeEach(freshDock);
  const button=(root,name)=>root.getByRole("button",{name,exact:true});
  const url="https://docs.example.test/guide?lang=ko&utm_source=mail&gclid=sample#start";
  async function prepare(page,{meeting=false,alias=false}={}){
    const api=async(method,path,data)=>{
      const response=await page.request.fetch("/api/"+path,{headers,method,data});
      expect(response.ok(),path+" HTTP "+response.status()).toBeTruthy();
      return response.json();
    };
    const [tab]= (await api("GET","portal")).tabs;
    const [first,second]=tab.categories;
    const {id,position,icon}=first.links[0];
    await api("PUT","bookmarks/"+id,{category_id:first.id,position,icon,url,name:"서버 운영 가이드"});
    if(alias) await api("POST","bookmarks/"+id+"/aliases",{category_id:second.id});
    if(meeting){
      const {revision}=await api("GET","workspace/calendar");
      await api("PUT","workspace/calendar",{revision,records:[{
        id:"planning",title:"서비스 운영 회의",day:"2035-03-01",time:"09:00",minutes:40,repeat:"매주",
        place:"3층 회의실",exceptions:{"2035-03-01":null,"2035-03-08":{title:"운영 점검 회의",time:"11:30",minutes:30,place:"1층"}},
      }]});
      const {prefs}=await api("GET","hub/desk");
      await api("PUT","hub/desk",{...prefs,meetings:{planning:{notes:"배포 전 확인",links:[id],tasks:[],documents:[]}}});
    }
    await page.addInitScript(()=>{
      globalThis.localStorage.setItem("catppuccindock:theme","mocha");
      Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{globalThis.copied=text;}}});
    });
    await page.goto("/");
    const anchor=page.locator('.startpage-category a[data-bookmark-id="'+id+'"]');
    const menu=page.getByRole("dialog",{name:"북마크 빠른 메뉴",exact:true});
    await expect(anchor).toHaveAttribute("href",url);
    await expect(button(page,"독 센터")).toBeVisible();
    return {id,api,anchor,menu,tab,first,second};
  }

  test("keyboard, later list, safe copy options, and return to the trigger",async({page},info)=>{
    const {id,api,anchor,menu}=await prepare(page);
    const open=async()=>{
      await anchor.focus();
      await page.keyboard.press("Shift+F10");
      await expect(menu).toBeVisible();
    };
    await open();
    await expect(menu).toContainText("docs.example.test");
    await expect(menu).not.toContainText("utm_source");
    await page.keyboard.press("End");
    await expect(button(menu,"삭제")).toBeFocused();
    await page.keyboard.press("Home");
    await expect(button(menu,"닫기")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(button(menu,"독에서 위치 보기")).toBeFocused();
    await button(menu,"나중에 보기에 저장").click();
    await expect(menu).toHaveCount(0);
    await expect(anchor).toBeFocused();
    expect((await api("GET","today")).saved).toContain(id);
    await open();
    await expect(button(menu,"나중에 보기에서 빼기")).toHaveAttribute("aria-pressed","true");
    await button(menu,"복사 옵션").click();
    await menu.screenshot({path:info.outputPath("quickdock-copy.png")});
    await page.keyboard.press("Escape");
    await expect(button(menu,"복사 옵션")).toBeFocused();
    await button(menu,"복사 옵션").click();
    await menu.getByRole("button",{name:/추적 항목 제외하고 복사/}).click();
    await expect(menu).toHaveCount(0);
    expect(await page.evaluate(()=>globalThis.copied)).toBe("https://docs.example.test/guide?lang=ko#start");
    await open();
    await button(menu,"복사 옵션").click();
    await button(menu,"Markdown 링크 복사").click();
    expect(await page.evaluate(()=>globalThis.copied)).toBe("[서버 운영 가이드](<"+url+">)");
    await open();
    await button(menu,"주소 복사").click();
    expect(await page.evaluate(()=>globalThis.copied)).toBe(url);
    await open();
    await button(menu,"나중에 보기에서 빼기").click();
    await expect(menu).toHaveCount(0);
    expect((await api("GET","today")).saved).not.toContain(id);
    await open();
    await page.keyboard.press("Escape");
    await expect(anchor).toBeFocused();
  });

  test("find existing aliases and move to another category by initials",async({page},info)=>{
    const {tab,second,api,menu,anchor,id}=await prepare(page,{alias:true});
    const category=await api("POST","categories",{tab_id:tab.id,name:"통합 운영 자료",position:88});
    await page.reload();
    await anchor.click({button:"right"});
    await button(menu,"저장 위치").click();
    await expect(menu.getByRole("button",{name:/별칭 · 서버 운영 가이드/})).toHaveCount(1);
    await button(menu,"뒤로").click();
    await button(menu,"다른 위치에 별칭 만들기").click();
    await expect(menu.locator('input[type=radio][value="'+second.id+'"]')).toHaveJSProperty("disabled",true);
    await button(menu,"뒤로").click();
    await button(menu,"다른 카테고리로 이동").click();
    const input=menu.getByRole("searchbox");
    await input.fill("없는 카테고리");
    await expect(button(menu,"여기로 이동")).toBeDisabled();
    await input.fill("ㅌㅎ ㅇㅇ");
    await expect(menu.getByRole("radio",{checked:true})).toHaveValue(category.id);
    await input.press("ArrowDown");
    await expect(menu.getByRole("radio",{checked:true})).toBeFocused();
    await menu.screenshot({path:info.outputPath("quickdock-move.png")});
    await button(menu,"여기로 이동").click();
    await expect(menu).toHaveCount(0);
    const destination=page.locator('.startpage-category[data-sort-id="'+category.id+'"]');
    await expect(destination.locator("a")).toContainText("서버 운영 가이드");
    await anchor.click({button:"right"});
    await button(menu,"저장 위치").click();
    await menu.getByRole("button",{name:/별칭 · 서버 운영 가이드/}).click();
    await expect(menu).toHaveCount(0);
    await expect(page.locator('.startpage-category[data-sort-id="'+second.id+'"]')).toBeVisible();
    const result=(await api("GET","portal")).tabs[0].categories.find(row=>row.id===category.id);
    expect(result.links[0].id).toBe(id);
  });

  test("open the next active meeting from a bookmark and keep the menu after editing",async({page},info)=>{
    const {api,menu,anchor}=await prepare(page,{meeting:true});
    await anchor.click({button:"right"});
    const related=menu.getByRole("button",{name:/관련 회의 준비/});
    await expect(related).toBeVisible();
    await menu.screenshot({path:info.outputPath("quickdock-main.png")});
    await related.click();
    await menu.getByRole("button",{name:/운영 점검 회의.*2035-03-08/}).click();
    const panel=page.locator("dialog.dk-sheet");
    await expect(panel.getByLabel("회의 메모")).toHaveValue("배포 전 확인");
    await panel.getByLabel("회의 메모").fill("점검 목록 준비");
    await button(panel,"준비 내용 저장").click();
    await expect(panel).toHaveCount(0);
    expect((await api("GET","hub/desk")).prefs.meetings.planning.notes).toBe("점검 목록 준비");
    await expect(menu).toBeVisible();
    await page.mouse.click(3,3);
    await expect(menu).toHaveCount(0);
  });

  test.describe("touch",()=>{
    test.use({hasTouch:true});
    test("touch opens near the bottom, survives a clipboard error, and fits after rotation",async({page},info)=>{
      const {menu,anchor,api,id}=await prepare(page);
      await page.setViewportSize({width:360,height:740});
      await anchor.scrollIntoViewIfNeeded();
      const touch=await page.context().newCDPSession(page);
      const box=await anchor.boundingBox();
      const point={x:box.x+box.width/2,y:box.y+box.height/2};
      await touch.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[point]});
      await expect(menu).toBeVisible();
      await touch.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      await expect(menu).toBeVisible();
      expect(page.context().pages()).toHaveLength(1);
      expect((await api("GET","today")).saved).not.toContain(id);
      await button(menu,"복사 옵션").tap();
      await expect(button(menu,"Markdown 링크 복사")).toBeVisible();
      await button(menu,"뒤로").tap();
      await page.evaluate(()=>{globalThis.document.documentElement.dataset.theme="latte";});
      await menu.screenshot({path:info.outputPath("quickdock-touch.png")});
      for (const [width,height] of [[360,740],[320,568],[780,360]]){
        await page.setViewportSize({width,height});
        await expect.poll(()=>menu.evaluate(el=>{
          const {top,bottom,left,right}=el.getBoundingClientRect();
          return el.scrollWidth<=el.clientWidth+1&&top>=0&&left>=0&&right<=globalThis.innerWidth+1&&bottom<=globalThis.innerHeight+1;
        })).toBe(true);
        await expect(button(menu,"수정")).toBeVisible();
      }
      await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error("Denied")};});
      await button(menu,"주소 복사").click();
      await expect(menu.getByRole("alert")).toHaveText("클립보드 권한을 확인하세요.");
      await expect(menu.getByRole("alert")).toBeInViewport();
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
    });
  });
});

test.describe("dock search and reuse",()=>{
  test.beforeEach(freshDock);
  const button=(root,name)=>root.getByRole("button",{name,exact:true});

  test("pin a saved note, reload and reopen it without duplicating the widget",async({page})=>{
    const dashboard=async()=>(await page.request.get("/api/dashboard/layout")).json();
    const grid=async()=>(await page.request.get("/api/dashboard/bookmarks")).json();
    const original=await dashboard();
    const response=await page.request.put("/api/dashboard/layout",{headers,data:{
      revision:original.revision, widgets:[{title:"회의 준비",widget_type:"personal.note",
        config:{text:"서류 확인"},layout:{x:0,y:0,w:6,h:4}}]
    }});
    expect(response.ok(),await response.text()).toBeTruthy();
    const saved=await response.json();
    const id=saved.widgets[0].id;
    const dialog=page.getByRole("dialog",{name:"위젯 추가"});
    async function open(){
      await page.goto("/?edit=1");
      await button(page.getByRole("navigation",{name:"상단 메뉴"}),"위젯 추가").click();
      await button(dialog,"사용 중").click();
      await expect(dialog).toContainText("회의 준비");
    }
    await open();
    await button(dialog,"북마크에 배치").click();
    await expect(dialog).toHaveCount(0);
    const first=await grid();
    expect(first.tiles.map(t=>t.i)).toContain("widget-"+id);
    await open();
    await button(dialog,"북마크 열기").click();
    await expect(dialog).toHaveCount(0);
    expect(await grid()).toEqual(first);
    expect(await dashboard()).toEqual(saved);
  });

  test("save a renamed result in the launcher and check the stored name after reloading",async({page})=>{
    await page.goto("/");
    await expect(page.locator(".startpage-panel")).toBeVisible();
    await page.keyboard.press("Control+k");
    const dialog=page.locator("dialog.launcher");
    await button(dialog,"북마크").click();
    await dialog.getByRole("button",{name:/북마크 수정$/}).first().click();
    const form=page.locator(".quick-add-dialog");
    await form.getByLabel("북마크 이름").fill("책상 위의 자료");
    await button(form,"변경 저장").click();
    await expect(form).toHaveCount(0);
    await expect(dialog).toContainText("책상 위의 자료");
    await page.reload();
    await expect(page.locator(".startpage-panel")).toBeVisible();
    await page.keyboard.press("Control+k");
    await dialog.getByRole("combobox").fill("책상 위의 자료");
    await expect(dialog.getByRole("option")).toHaveCount(1);
    await button(dialog,"책상 위의 자료 독에서 보기").click();
    await expect(page.locator('.startpage-link[data-page-label="책상 위의 자료"]')).toBeInViewport();
  });
});
