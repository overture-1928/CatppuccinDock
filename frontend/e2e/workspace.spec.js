import { test, expect } from "@playwright/test";

let cookies, errors;
const headers = { "X-CatppuccinDock": "1" };
test.beforeAll(async ({ request }) => {
  const state = await (await request.get("/api/auth/status")).json();
  const account = { username: process.env.E2E_USERNAME, password: process.env.E2E_PASSWORD };
  const res = await request.post(state.setup_required ? "/api/auth/setup" : "/api/auth/login", {
    headers,
    data: state.setup_required ? { ...account, setup_code: process.env.E2E_SETUP_CODE } : account,
  });
  expect(res.status()).toBe(200);
  cookies = (await request.storageState()).cookies;
});
test.beforeEach(async ({ page }) => {
  errors = [];
  await page.context().addCookies(cookies);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/weather**", (route) => route.fulfill({ json: { available: false } }));
  await page.route("**/api/workspace/feeds/*/refresh", (route) =>
    route.fulfill({ json: [{ id: "a", title: "새 글", date: "2026", url: "https://example.test" }] }),
  );
});
test.afterEach(() => expect(errors).toEqual([]));
const button = (page, name) => page.getByRole("button", { name, exact: true });
const storage = (page, id) => page.request.get("/api/workspace/" + id).then((r) => r.json());
const fit = async (page) =>
  expect(
    await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth),
  ).toBeLessThanOrEqual(0);
const write = (page, id) =>
  page.waitForResponse((r) => r.url().endsWith("/workspace/" + id) && r.request().method() === "PUT");

test("all 30 tools stay in the dock with per-browser pins and initial search", async ({ page }) => {
  await page.goto("/");
  await button(page, "앱").click();
  await expect(page.locator(".tool-directory .tool-entry")).toHaveCount(30);
  await button(page, "서비스 지도 고정").click();
  await page.reload();
  await expect(button(page, "서비스 지도 고정")).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("앱 검색").fill("ㅅㅂㅅㅈㄷ");
  await page.locator(".tool-directory .tool-entry a").click();
  await expect(page.locator(".startpage-heading h1")).toHaveText("서비스 지도");
  await expect(page.locator(".startpage-panel .ws-main")).toBeVisible();
  await expect(page.locator(".startpage-statusbar")).toBeVisible();
  await button(page, "독 넓게 보기").click();
  await expect(page.locator(".tool-aside")).not.toBeVisible();
  await page.goBack();
  await expect(page.locator(".tool-directory")).toBeVisible();
  await button(page, "북마크").click();
  await page.getByRole("link", { name: "서비스 지도 바로 열기" }).click();
  await expect(page.locator(".startpage-heading h1")).toHaveText("서비스 지도");
  await button(page, "dev 탭").click();
  await expect(page.locator(".startpage-heading h1")).toHaveText("dev");
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "독에서 찾기" }).fill("칸반");
  await page.keyboard.press("Enter");
  await expect(page.locator(".startpage-heading h1")).toHaveText("칸반 보드");
});

const samples = {
  kanban: ["카드 추가", "백업 정책 정리", { stage: "진행", body: "보관 주기 검토" }],
  calendar: ["일정 추가", "주간 동기화", { repeat: "매주" }],
  habits: ["습관 추가", "산책하기", {}],
  time: ["기록 추가", "리팩터링", { seconds: "1800" }],
  goals: ["목표 추가", "책 읽기", { unit: "권", target: "24" }],
  wiki: ["문서 추가", "서버 구성", { body: "# 네트워크\n[[서버 구성]]" }],
  journal: ["일기 쓰기", "일요일의 기억", { body: "서재 정리", mood: "4" }],
  cards: ["암기 카드 추가", "SSR이란?", { answer: "서버 렌더링" }],
  library: ["책 등록", "운영의 기술", { page: "20" }],
  feeds: ["구독 추가", "개발 소식", { url: "https://example.test/rss" }],
  recipes: [
    "레시피 추가",
    "토마토 파스타",
    { ingredients: "면 | 200 | g\n토마토 | 4 | 개", body: "면 삶기\n볶기" },
  ],
  shopping: ["품목 추가", "샴푸", {}],
  travel: ["여정 추가", "공원 방문", { city: "부산", packing: "지도\n선크림" }],
  contacts: ["연락처 추가", "홍길동", { company: "독서 모임", phone: "000-0000" }],
  assets: ["물품 등록", "예비 디스크", { location: "서버실" }],
  ledger: ["거래 입력", "점심 식사", { amount: "15000" }],
  subscriptions: ["정기 결제 추가", "서버 호스팅", {}],
  split: ["공동 지출 추가", "점심", { paid: "가", people: "가, 나" }],
  meetings: ["회의 기록", "운영 회의", { people: "민호, 예진", body: "업데이트 논의", actions: "일정 확인" }],
  decisions: ["비교표 만들기", "스토리지 선택", { options: "NAS A\nNAS B", criteria: "가격 | 3\n성능 | 5" }],
  map: ["서비스 배치", "프록시", {}],
  runs: ["점검 절차 추가", "백업 점검", { steps: "남은 용량 확인\n복원 확인" }],
  incidents: ["장애 등록", "미디어 서버 지연", {}],
  snippets: ["코드 추가", "인사말", { body: "hello {{name}}" }],
};
test("entry layout · all editor actions remain reachable across phone and desktop sizes", async ({page})=>{
  test.setTimeout(150000);
  await page.emulateMedia({reducedMotion:"reduce"});
  for (const [app,[label]] of Object.entries(samples)) {
    await page.setViewportSize({width:1366,height:850});
    await page.goto("/?app="+app);
    await button(page,label).click();
    const editor=page.locator("dialog.ws-entry[open]");
    await expect(editor.locator('[name="title"]'),app).toBeFocused();
    for(const [width,height] of [[1366,850],[360,728],[320,525],[740,360]]){
      await page.setViewportSize({width,height});
      await expect.poll(()=>editor.evaluate(dialog=>{
        const body=dialog.querySelector(".entry-body");
        body.scrollTop=body.scrollHeight;
        const actions=dialog.querySelectorAll("header button, .entry-footer button");
        const visible=[...actions].every(el=>{
          const {left,top,width,height}=el.getBoundingClientRect();
          return el.contains(dialog.ownerDocument.elementFromPoint(left+width/2,top+height/2));
        });
        return actions.length>=3 && visible && dialog.scrollWidth<=dialog.clientWidth+1 &&
          body.scrollWidth<=body.clientWidth+1;
      }),{message:app+" at "+width}).toBe(true);
    }
  }
});

async function createSample(page, id) {
  const [name, label, fields] = samples[id];
  await button(page, name).click();
  const modal = page.locator("dialog.ws-entry[open]");
  for (const [key, value] of Object.entries({ title: label, ...fields })) {
    const el = modal.locator('[name="' + key + '"]');
    if (await el.evaluate((node) => node.tagName === "SELECT")) await el.selectOption(value);
    else await el.fill(value);
  }
  const result = write(page, id);
  await button(modal, "저장").click();
  expect((await result).status()).toBe(200);
  await expect(modal).toHaveCount(0);
}

for (const [id, [, label]] of Object.entries(samples))
  test("persist and reopen " + id, async ({ page }) => {
    await page.goto("/?app=" + id);
    await createSample(page, id);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.reload();
    await expect(page.locator(".ws-main")).toBeVisible();
    await button(page, "화면 순서 편집").click();
    await expect(page.locator(".ws-meta")).toBeVisible();
    await expect(page.locator(".ws-meta")).toContainText("1개");
    await button(page, "화면 편집 완료").click();
    await expect(page.getByRole("dialog", { name: "날씨 정보" })).not.toBeVisible();
    expect((await storage(page, id)).records[0].title).toBe(label);
    await fit(page);
    if (id === "habits") {
      const cell = page.locator(".ws-days button").last();
      await cell.click();
      await expect(cell).toHaveAttribute("aria-pressed", "true");
      await button(page, "실행 취소").click();
      await expect(cell).toHaveAttribute("aria-pressed", "false");
    }
    if (id === "recipes") {
      await button(page, "+").click();
      await expect(page.locator(".ws-main")).toContainText("300g");
    }
    if (id === "cards") {
      await button(page, "정답 보기").click();
      await button(page, "기억남 · 2일 후").click();
      await expect(page.locator(".ws-feature")).toContainText("복습을 마쳤어요");
    }
    if (id === "feeds") {
      await expect(page.locator(".ws-main")).toContainText("새 글");
      await button(page, "모두 읽음").click();
      await expect(button(page, "읽지 않음 0")).toBeVisible();
    }
    if (id === "split") await expect(page.locator(".ws-feature")).toContainText("5,000원");
    if (id === "snippets") {
      await page.getByLabel("name").fill("world");
      await expect(page.locator("pre")).toHaveText("hello world");
    }
  });
test("whiteboard saves vector strokes and downloads SVG", async ({ page }) => {
  await page.goto("/?app=whiteboard");
  await page.getByLabel("보드 이름").fill("구성도");
  await button(page, "보드 만들기").click();
  const canvas = page.locator(".ws-board-canvas");
  await canvas.waitFor();
  const b = await canvas.boundingBox();
  await page.mouse.move(b.x + 10, b.y + 10);
  const response = write(page, "whiteboard");
  await page.mouse.down();
  await page.mouse.move(b.x + 200, b.y + 80, { steps: 10 });
  await page.mouse.up();
  expect((await response).status()).toBe(200);
  await page.reload();
  await expect(canvas.locator("polyline")).toHaveCount(1);
  const download = page.waitForEvent("download");
  await button(page, "SVG 저장").click();
  expect((await download).suggestedFilename()).toMatch(/\.svg$/);
});
test("local log, spreadsheet and merge tools", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto("/?app=logs");
  await page.getByLabel("로그 원문").fill("ERROR sync 12\nINFO ping\nERROR sync 13");
  await page.getByLabel("로그 수준").selectOption("ERROR");
  await expect(button(page, "2줄 저장")).toBeEnabled();
  await fit(page);
  await page.goto("/?app=data");
  await page.getByLabel("CSV 원문").fill("종류,금액\n책,20\n책,5");
  await button(page, "표 분석").click();
  await page.getByLabel("계산").selectOption("합계");
  await expect(page.locator(".ws-bars")).toContainText("25");
  await fit(page);
  await page.goto("/?app=diff");
  await page.getByLabel("원본", { exact: true }).fill("a\nb");
  await page.getByLabel("수정본", { exact: true }).fill("a\nc");
  await button(page, "문서 비교").click();
  await button(page, "수정본 적용").click();
  await expect(page.getByLabel("병합 결과")).toHaveValue("a\nc");
  await fit(page);
});
test("process image and audio in the browser without upload", async ({ page }) => {
  const uploads = [];
  page.on("request", (r) => {
    if (["POST", "PUT"].includes(r.method())) uploads.push(r.url());
  });
  await page.goto("/?app=images");
  await page.getByLabel("이미지 파일").setInputFiles({
    name: "sample.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await button(page, "90° 회전").click();
  const download = page.waitForEvent("download");
  await button(page, "이미지 저장").click();
  expect((await download).suggestedFilename()).toBe("image.png");
  await page.goto("/?app=music");
  const wav = Buffer.alloc(8044, 128);
  Buffer.from(
    "52494646641f000057415645666d74201000000001000100401f0000401f00000100080064617461401f0000",
    "hex",
  ).copy(wav);
  await page
    .getByLabel("음악 추가")
    .setInputFiles(["one.wav", "two.wav"].map((name) => ({ name, mimeType: "audio/wav", buffer: wav })));
  await button(page, "다음 곡").click();
  await expect(page.locator(".music-now .track-copy strong")).toHaveText("two.wav");
  await expect(page.locator("audio")).toHaveAttribute("src", /^blob:/);
  await expect(page.locator(".hub-footer")).toContainText("two.wav");
  await button(page, "하단바 이전 곡").click();
  await expect(page.locator(".music-now .track-copy strong")).toHaveText("one.wav");
  expect(uploads).toEqual([]);
});

test("recipe quantities reach the grocery list and meeting actions reach the calendar", async ({ page }) => {
  await page.goto("/?app=recipes");
  if (!(await storage(page, "recipes")).records.length) await createSample(page, "recipes");
  await button(page, "+").click();
  const response = write(page, "shopping");
  await button(page, "장보기에 담기").click();
  expect((await response).status()).toBe(200);
  await page.getByRole("link", { name: "장보기 열기" }).click();
  await expect(page.locator(".ws-main")).toContainText("300g");
  await page.goto("/?app=meetings");
  if (!(await storage(page, "meetings")).records.length) await createSample(page, "meetings");
  const result = page.waitForResponse(
    (r) => r.url().endsWith("/api/today/tasks") && r.request().method() === "POST",
  );
  await button(page, "할 일에 추가").click();
  expect((await result).status()).toBe(200);
  await button(page, "캘린더").click();
  await expect(button(page, "일정 확인 수정")).toBeVisible();
});

test("tool widget selects one tool and opens it from the detail layer", async ({ page }) => {
  await page.goto("/");
  await button(page, "화면 순서 편집").click();
  await button(page, "위젯 추가").click();
  const dialog = page.getByRole("dialog", { name: "위젯 추가" });
  await dialog.getByRole("button", { name: /앱 위젯/ }).click();
  await dialog.getByLabel("위젯 제목").fill("자주 쓰는 앱");
  const app = dialog.getByLabel("연결할 앱");
  await expect(app.locator("option")).toHaveCount(30);
  await app.selectOption("habits");
  await dialog.getByLabel("추가 정보", { exact: true }).selectOption("count");
  await button(dialog, "위젯 추가").click();
  await expect(dialog).toHaveCount(0);
  await button(page, "화면 편집 완료").click();
  await button(page, "자주 쓰는 앱 상세 보기").click();
  await expect(page.locator(".widget-detail-panel")).toContainText("오늘 실천 0 / 1");
  await page.getByRole("link", { name: "습관 트래커 열기" }).click();
  await expect(page.locator(".startpage-heading h1")).toHaveText("습관 트래커");
});

test("the footer date opens the same calendar for tasks and events", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^시계 · 달력 열기 · / }).click();
  const popup = page.getByRole("dialog", { name: "달력" });
  await popup.locator(".calendar-grid button:not(.other-month)").nth(13).click();
  await button(popup, "선택한 날 일정 보기").click();
  await expect(popup).not.toBeVisible();
  const active = page.locator('.month-days [aria-pressed="true"]');
  await expect(active).toHaveText("14");
  const day = (await active.getAttribute("aria-label")).slice(0, 10);
  await button(page, "일정 추가").click();
  await expect(page.locator("dialog[open] input[name=day]")).toHaveValue(day);
  await button(page, "닫기").click();
  await button(page, "할 일 추가").click();
  await expect(page.getByLabel("기한 (선택)")).toHaveValue(day);
  await page.getByLabel("할 일 내용").fill("기한 연동 확인");
  await button(page, "추가").click();
  const task = page.getByRole("checkbox", { name: "기한 연동 확인" });
  await expect(task).toBeVisible();
  await page.locator(".month-days button").filter({ hasText: /^15$/ }).click();
  await expect(task).toHaveCount(0);
  await button(page, "전체 할 일").click();
  await expect(task).toBeVisible();
  await button(page, "기한 연동 확인 삭제").click();
  await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
  await expect(task).toHaveCount(0);
});

test("a tool can become a live widget directly in edit mode", async ({ page }) => {
  await page.goto("/?app=kanban");
  await button(page, "화면 순서 편집").click();
  await button(page, "위젯 추가").click();
  const dialog = page.getByRole("dialog", { name: "위젯 추가" });
  await expect(dialog.getByLabel("연결할 앱")).toHaveValue("kanban");
  await expect(dialog.getByLabel("대표 정보", { exact: true })).toHaveValue("status");
  await button(dialog, "위젯 추가").click();
  await expect(page.locator(".dashboard-grid")).toContainText("진행 1 · 검토 0");
  await button(page, "화면 편집 완료").click();
  await button(page, "칸반 보드 상세 보기").click();
  await page.getByRole("link", { name: "칸반 보드 열기" }).click();
  await expect(page.locator(".startpage-panel .ws-board")).toBeVisible();
});

test("dock transitions move both panels and respect reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await button(page, "캘린더").waitFor();
  await page.evaluate(() => {
    const doc = globalThis.document;
    const original = doc.startViewTransition.bind(doc);
    globalThis.shifts = [];
    doc.startViewTransition = (fn) => {
      const t = original(fn);
      t.ready.then(() => {
        const animations = doc.getAnimations();
        const frames = (name) => animations.find((a) => a.animationName === name)?.effect.getKeyframes();
        globalThis.shifts.push([
          frames("dock-enter")?.at(0).transform,
          frames("dock-exit")?.at(-1).transform,
        ]);
      });
      return t;
    };
  });
  for (const label of ["캘린더", "위젯", "앱", "북마크"]) {
    await button(page, label).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-dock-shift", /./);
  }
  const next = ["translateX(100%)", "translateX(-100%)"];
  expect(await page.evaluate(() => globalThis.shifts)).toEqual([next, next, next, [...next].reverse()]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await button(page, "캘린더").click();
  await expect(page.locator(".dock-month")).toBeVisible();
  expect(await page.evaluate(() => globalThis.shifts.length)).toBe(4);
});

async function drag(page, handle, x, y) {
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 14 });
  await page.mouse.up();
}

test("app sidebar resizes, folds, restores and opens on small screens", async ({ page }) => {
  await page.goto("/?app=wiki");
  const divider = page.getByRole("separator", { name: "왼쪽 패널 너비" });
  const aside = page.locator(".tool-aside");
  const collapse = button(aside, "왼쪽 패널 접기");
  const expand = button(page.locator(".tool-title"), "왼쪽 패널 펼치기");
  async function expectTopLeft(toggle) {
    await expect(toggle).toBeVisible();
    const panel = await page.locator(".startpage-panel").boundingBox();
    const box = await toggle.boundingBox();
    expect(box.x - panel.x).toBeLessThan(24);
    expect(box.y - panel.y).toBeLessThan(24);
  }
  await divider.waitFor();
  await expectTopLeft(collapse);
  const box = await divider.boundingBox();
  // The app can share its width with the independent widget column.
  const area = await divider.evaluate(el => {
    const {left,width} = el.parentElement.getBoundingClientRect();
    return {left,width};
  });
  await drag(page, divider, area.left + area.width * 0.36, box.y + 50);
  await expect(divider).toHaveAttribute("aria-valuenow", "36");
  await divider.press("ArrowLeft");
  await expect(divider).toHaveAttribute("aria-valuenow", "34");
  await collapse.click();
  await expect(aside).not.toBeVisible();
  await expectTopLeft(expand);
  await expect(expand).toBeFocused();
  await page.reload();
  await expand.click();
  await expect(collapse).toBeFocused();
  await expect(divider).toHaveAttribute("aria-valuenow", "34");
  await divider.dblclick();
  await expect(divider).toHaveAttribute("aria-valuenow", "27");
  await page.setViewportSize({ width: 375, height: 800 });
  await expectTopLeft(expand);
  await expand.click();
  await expectTopLeft(collapse);
  await expect(aside).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(aside).not.toBeVisible();
  await expect(expand).toBeFocused();
  await fit(page);
  await button(page, "전체 앱으로 돌아가기").click();
  await expect(page.locator(".tool-directory")).toBeVisible();
  await expectTopLeft(expand);
  await expand.click();
  await expectTopLeft(collapse);
  await collapse.click();
  await expectTopLeft(expand);
});

test("an account can configure and clear its YouTube key without exposing it to the browser again", async ({
  page,
}) => {
  await page.route("https://i.ytimg.com/**", (route) => route.abort());
  await page.goto("/?app=music");
  await button(page, "YouTube 검색 설정").click();
  const key = "test-only-key-never-sent-to-google";
  await page.getByLabel("API 키", { exact: true }).fill(key);
  await button(page, "저장").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await (await page.request.get("/api/music/youtube")).json()).toEqual({ connected: true });
  expect(await page.evaluate(() => JSON.stringify(globalThis.localStorage))).not.toContain(key);
  await page.reload();
  await button(page, "YouTube 검색 설정").click();
  await expect(page.getByLabel("새 API 키로 교체")).toHaveValue("");
  await button(page, "키 삭제").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await (await page.request.get("/api/music/youtube")).json()).toEqual({ connected: false });
});

async function checkBookmarkPanel(art, original, grows = false) {
  const bounds = await art.boundingBox();
  expect(bounds.x).toBeCloseTo(original.x, 1);
  expect(bounds.width).toBeCloseTo(original.width, 1);
  if (grows) expect(bounds.height).toBeGreaterThan(original.height);
  const main = art.locator("+ .startpage-main");
  const pane = await main.boundingBox();
  expect(pane.height).toBeCloseTo(bounds.height, 1);
  expect(await main.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
}

test("legacy layouts preserve the original artwork and all 30 apps have compact views", async ({ page }) => {
  await page.route("https://i.ytimg.com/**", (route) => route.abort());
  const account = { username: "migrate-" + Date.now(), password: process.env.E2E_PASSWORD };
  expect((await page.request.post("/api/admin/users", { headers, data: account })).ok()).toBeTruthy();
  await page.context().clearCookies();
  expect((await page.request.post("/api/auth/login", { headers, data: account })).ok()).toBeTruthy();
  const status = await (await page.request.get("/api/auth/status")).json();
  const key = "dock:home-grid:" + JSON.stringify([status.username, status.role]);
  await page.goto("/");
  await button(page, "북마크").waitFor();
  const art = page.locator(".startpage-art");
  const original = await art.boundingBox();
  const ids = [...Object.keys(samples), "whiteboard", "logs", "data", "diff", "images", "music"];
  await page.evaluate(
    ({ key, ids }) => {
      const storage = globalThis.localStorage;
      storage.setItem(
        key,
        JSON.stringify(["bookmarks", ...ids].map((i, n) => ({ i, x: 0, y: n * 5, w: 12, h: 5 }))),
      );
    },
    { key, ids },
  );
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/dashboard/bookmarks") && r.request().method() === "PUT",
  );
  await page.reload();
  expect((await saved).ok()).toBeTruthy();
  const tiles = page.locator(".home-tile");
  await expect(tiles).toHaveCount(30);
  await expect(tiles.locator('.ws[data-compact="true"] .ws-main, .music[data-compact="true"]')).toHaveCount(
    30,
  );
  await expect(tiles.locator('[role="alert"]')).toHaveCount(0);
  await checkBookmarkPanel(art, original, true);
  expect(await tiles.evaluateAll((els) => els.map((el) => el.dataset.tile))).toEqual(ids);
  await button(page, "북마크 위젯 접기").click();
  await expect(tiles.first()).not.toBeVisible();
  await expect(page.locator(".startpage-categories")).toBeVisible();
  expect(await art.boundingBox()).toEqual(original);
  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = await art.boundingBox();
  await button(page, "북마크 위젯 펼치기").click();
  await expect(tiles.first()).toBeVisible();
  await checkBookmarkPanel(art, mobile, true);
  await fit(page);
});

test.describe("bookmark grid", () => {
  test.beforeEach(async ({ page }) => {
    const path = "/api/dashboard/bookmarks";
    const previous = await (await page.request.get(path)).json();
    if (previous.tiles.length) {
      const res = await page.request.put(path, { headers, data: { revision: previous.revision, tiles: [] } });
      expect(res.ok()).toBeTruthy();
    }
  });

  async function crowdedBookmarks(page, animationMode = "system") {
    await page.route("**/api/dashboard/bookmarks", async (route) => {
      const data = await (await route.fetch()).json();
      data.tiles = [{ i: "shopping", x: 0, y: 0, w: 6, h: 3 }];
      await route.fulfill({ json: data });
    });
    await page.route("**/api/portal", async (route) => {
      const data = await (await route.fetch()).json();
      data.animationMode = animationMode;
      data.tabs = data.tabs.slice(0, 3);
      const source = data.tabs[0].categories[0];
      data.tabs[0].categories = Array.from({ length: 9 }, (_, i) => ({
        ...source,
        id: "group-" + i,
        name: "분류 " + i,
        links: Array.from({ length: i === 0 ? 32 : 1 }, (_, j) => ({
          ...source.links[0],
          id: "link-" + i + "-" + j,
          name: "북마크 " + i + " - " + j,
        })),
      }));
      data.tabs[1].name = "탭 이름이 길어도 독의 높이는 동일하게 유지됩니다";
      data.tabs[1].categories = [];
      await route.fulfill({ json: data });
    });
    await page.goto("/");
    await expect(page.locator('[data-tile="shopping"]')).toBeVisible();
  }

  test("bookmark shelf height stays fixed for empty, filled and overflowing lists", async ({ page }) => {
    await page.route("**/api/bookmark-tools/*/favorite", (route) =>
      route.fulfill({ json: { favorite: true } }),
    );
    await crowdedBookmarks(page);
    const geometry = () =>
      page
        .locator(".startpage-panel, .bookmark-shelf, .bookmark-browser, .startpage-statusbar")
        .evaluateAll((elements) => elements.map((el) => [el.offsetTop, el.offsetHeight]));
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 840 });
      await page.reload();
      await expect(page.locator('[data-tile="shopping"]')).toBeVisible();
      await page.evaluate(() => globalThis.document.fonts.ready);
      await expect(page.locator(".shelf-empty")).toBeVisible();
      const before = await geometry();
      await button(page, "즐겨찾기 관리").click();
      const dialog = page.getByRole("dialog", { name: "즐겨찾기 관리" });
      for (let i = 0; i < 10; i++) {
        const candidate = dialog.locator(".shelf-candidate").nth(i);
        await candidate.click();
        await expect(candidate).toHaveAttribute("aria-pressed", "true");
        if (!i) expect(await geometry()).toEqual(before);
      }
      await button(page, "즐겨찾기 관리 닫기").click();
      await expect(button(page, "다음 즐겨찾기")).toBeEnabled();
      expect(await geometry()).toEqual(before);
      await button(page, "최근 사용").click();
      expect(await geometry()).toEqual(before);
      await button(page, "즐겨찾기").click();
      await fit(page);
    }
  });

  test("main dock folds categories directly and remembers them outside edit mode", async ({ page }) => {
    await crowdedBookmarks(page);
    const group = page.locator('.startpage-category[data-sort-id="group-1"]');
    const link = group.locator(".startpage-link");
    const toggle = group.locator(".category-toggle");
    const bounds = () =>
      page
        .locator(".startpage-panel, .startpage-statusbar")
        .evaluateAll((items) => items.map((el) => [el.offsetWidth, el.offsetHeight, el.offsetTop]));
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const initial = await bounds();
      await expect(link).toBeVisible();
      await group.getByText("분류 1", { exact: true }).click();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(toggle).toContainText("1개");
      await expect(link).toBeHidden();
      await expect(
        page.locator(".startpage-category").first().locator(".startpage-link").first(),
      ).toBeVisible();
      await toggle.press("Enter");
      await expect(link).toBeVisible();
      await page.locator(".category-more:visible").first().click();
      await button(page, "다음 북마크 페이지").click();
      await button(page, "북마크 접기").click();
      await expect(page.locator(".startpage-links:visible")).toHaveCount(0);
      await expect(page.locator(".category-toggle:visible")).toHaveCount(width > 760 ? 4 : 3);
      await expect(page.locator('[data-tile="shopping"]')).toBeVisible();
      expect(await bounds()).toEqual(initial);
      await button(page, "다음 카테고리 페이지").click();
      await expect(page.locator(".startpage-links:visible")).toHaveCount(0);
      await button(page, "이전 카테고리 페이지").click();
      await button(page, "북마크 펼치기").click();
      await expect(link).toBeVisible();
      expect(await bounds()).toEqual(initial);
      await fit(page);
    }
    const more = page.locator(".startpage-category").first().locator(".category-more");
    await more.click();
    await button(page, "분류 0 카테고리 접기").click();
    await expect(more).toBeHidden();
    await expect(link).toBeVisible();
    await button(page, "분류 0 카테고리 펼치기").click();
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await button(page, "분류 1 카테고리 접기").click();
    await page.reload();
    await expect(button(page, "분류 1 카테고리 펼치기")).toBeVisible();
    await expect(link).toBeHidden();
    await button(page, "화면 순서 편집").click();
    await expect(link).toBeVisible();
    await button(page, "화면 편집 완료").click();
    await expect(link).toBeHidden();
    await button(page, "분류 1 카테고리 펼치기").click();
    await expect(link).toBeVisible();
  });

  test("main dock jumps to pages and keeps the category in view when changing tabs", async ({ page },info) => {
    await crowdedBookmarks(page);
    await page.setViewportSize({ width: 360, height: 810 });
    const groups = page.getByRole("button", { name: /^카테고리 페이지 선택 · / });
    const links = page.getByRole("button", { name: /^북마크 페이지 선택 · / });
    const menu = page.locator(".page-menu");
    await groups.click();
    await button(menu,"3").hover();
    await expect(menu.locator(".page-preview")).toContainText("분류 6");
    await expect(button(page, "분류 6 카테고리 접기")).toBeHidden();
    await page.screenshot({path:info.outputPath("category-pages-phone.png")});
    await button(menu,"3").click();
    await expect(button(page, "분류 6 카테고리 접기")).toBeVisible();
    await button(page, "다음 메뉴").click();
    await button(page, "이전 메뉴").click();
    await expect(groups).toHaveText("3 / 3");
    await groups.press("ArrowDown");
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await page.locator(".category-more:visible").first().click();
    await links.click();
    await page.keyboard.press("End");
    await expect(menu.locator(".page-preview")).not.toBeEmpty();
    await page.keyboard.press("Escape");
    await expect(links).toBeFocused();
    await expect(menu).toHaveCount(0);
    await links.press("Enter");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-bookmark-id="link-0-31"]').first()).toBeVisible();
    await button(page, "분류 0 접기").click();
    await expect(groups).toHaveText("1 / 3");
    await fit(page);
  });

  test("stable bookmark dock with a widget across tabs, category pages and edits", async ({ page }) => {
    await crowdedBookmarks(page);
    const bounds = () =>
      page
        .locator(".startpage-panel, .startpage-statusbar")
        .evaluateAll((items) => items.map((el) => [el.offsetWidth, el.offsetHeight, el.offsetTop]));
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: width > 760 ? 900 : 844 });
      for (const edit of [false, true]) {
        if (edit) await button(page, "화면 순서 편집").click();
        const initial = await bounds();
        for (const label of [
          "다음 카테고리 페이지",
          "이전 카테고리 페이지",
          "다음 메뉴",
          "다음 메뉴",
          "다음 메뉴",
        ]) {
          await button(page, label).click();
          expect(await bounds()).toEqual(initial);
        }
        await expect(page.locator(".startpage-category:visible")).toHaveCount(width > 760 ? 4 : 3);
        const more = page.locator(".category-more:visible").first();
        await more.click();
        await expect(page.locator(".startpage-category:visible")).toHaveCount(1);
        expect(await bounds()).toEqual(initial);
        await more.click();
        expect(await bounds()).toEqual(initial);
        await fit(page);
        if (edit) await button(page, "화면 편집 완료").click();
      }
    }
  });

  test("bookmark folds animate in both directions and respect motion settings", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await crowdedBookmarks(page);
    const cycle = async (animate) => {
      for (const [selector, control] of [
        [".bookmark-browser", ".category-more:visible"],
        [".bookmark-browser", ".category-toggle:visible"],
        [".bookmark-browser", ".bookmark-fold"],
        [".bookmark-shelf", ".shelf-fold-button"],
        [".home-layout", ".widget-fold"],
      ]) {
        const root = page.locator(selector);
        const toggle = page.locator(control).first();
        const initial = await root.evaluate((el) => el.offsetHeight);
        for (let i = 0; i < 2; i++) {
          await toggle.click();
          const frames = await root.evaluate((el) => el.getAnimations().map((a) => a.effect.getKeyframes()));
          expect(frames.length > 0).toBe(animate);
          if (animate && selector !== ".bookmark-browser") {
            expect(frames[0][0].height).not.toBe(frames[0][1].height);
          }
          await root.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
        }
        expect(await root.evaluate((el) => el.offsetHeight)).toBe(initial);
      }
    };
    await cycle(true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await cycle(false);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await crowdedBookmarks(page, "off");
    await cycle(false);
  });

  test("long categories preview complete rows and expand inside the same dock", async ({ page }) => {
    const count = 48;
    await page.route("**/api/portal", async (route) => {
      const data = await (await route.fetch()).json();
      const group = data.tabs[0].categories[0];
      group.links = Array.from({ length: count }, (_, i) => ({
        ...group.links[0],
        id: "extra-" + i,
        name: "긴 북마크 " + (i + 1),
      }));
      await route.fulfill({ json: data });
    });
    await page.goto("/");
    const group = page.locator(".startpage-category").first();
    const more = group.locator(".category-more");
    const links = group.locator(".startpage-links > *");
    const visibleRows = () =>
      group
        .locator(".startpage-links > :not([inert])")
        .evaluateAll((items) => new Set(items.map((i) => i.offsetTop)).size);
    await expect(more).toHaveAttribute("aria-expanded", "false");
    const initial = await page.locator(".startpage-art").boundingBox();
    expect([1, 2]).toContain(await visibleRows());
    await expect(links.last()).toBeHidden();
    await more.click();
    const next = button(page, "다음 북마크 페이지");
    await expect(next).toBeEnabled();
    const seen = [];
    for (let i = 0; i < count; i++) {
      seen.push(
        ...(await group
          .locator(".startpage-links > :not([inert]) a")
          .evaluateAll((links) => links.map((link) => link.title))),
      );
      if (!(await next.isEnabled())) break;
      await next.click();
    }
    expect(seen).toEqual(Array.from({ length: count }, (_, i) => "긴 북마크 " + (i + 1)));
    await expect(links.last()).toBeVisible();
    await checkBookmarkPanel(page.locator(".startpage-art"), initial);
    expect(await page.locator(".startpage-art").boundingBox()).toEqual(initial);
    await more.click();
    await expect(links.last()).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    const checkRows = () =>
      group.locator(".category-preview").evaluate((el) => {
        const items = [...el.querySelectorAll(".startpage-links > *")];
        return items.every((item) => {
          const outside = item.offsetTop + item.offsetHeight > el.clientHeight;
          return item.inert === outside;
        });
      });
    await expect.poll(checkRows).toBe(true);
    expect([1, 2]).toContain(await visibleRows());
    await button(page, "화면 순서 편집").click();
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect(links.last()).toBeHidden();
    await expect.poll(checkRows).toBe(true);
    await more.click();
    await expect(next).toBeEnabled();
    await more.press("Escape");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await button(page, "북마크에 배치").click();
    const dialog = page.locator("dialog.app-picker");
    await button(dialog, "서비스 연동").click();
    await dialog.getByRole("combobox", { name: "세부 분류" }).selectOption("모니터링");
    await expect(button(dialog, "Prometheus 배치")).toBeVisible();
    await expect(button(dialog, "Proxmox VE 배치")).toHaveCount(0);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });

  test("place a real app by dragging, edit it from bookmarks, resize, persist and detach", async ({
    page,
  }) => {
    await page.goto("/?edit=1");
    await button(page, "북마크에 배치").click();
    const picker = page.getByRole("dialog", { name: "북마크에 배치" });
    await expect(picker.locator('button[data-source="app"]')).toHaveCount(30);
    await expect(picker.getByLabel("하단바에도 표시")).not.toBeChecked();
    await button(picker, "앱 위젯").click();
    await button(picker, "일상 관리").click();
    await expect(picker.locator('button[data-source="app"]')).toHaveCount(5);
    await picker.getByLabel("하단바에도 표시").check();
    await picker.getByLabel("배치할 앱과 위젯 찾기").fill("장보기");
    const art = page.locator(".startpage-art");
    const bounds = await art.boundingBox();
    const panel = await page.locator(".startpage-main").boundingBox();
    await drag(page, picker.locator(".place-handle"), panel.x + panel.width - 120, panel.y + 220);
    const tile = page.locator('[data-tile="shopping"]');
    await expect(tile).toBeVisible();
    await checkBookmarkPanel(art, bounds);
    const width = (await tile.boundingBox()).width;
    await expect.poll(async () => (await tile.boundingBox()).x).toBeGreaterThan(panel.x + panel.width / 2);
    await button(page, "장보기 위치 변경").press("ArrowLeft");
    await expect.poll(async () => (await tile.boundingBox()).x).toBeLessThan(panel.x + 38);
    const handle = tile.locator(".react-resizable-handle");
    const b = await handle.boundingBox();
    await drag(page, handle, b.x - 170, b.y - 80);
    await expect.poll(async () => (await tile.boundingBox()).width).toBeLessThan(width - 25);
    await button(page, "화면 편집 완료").click();
    const normal = await art.boundingBox();
    await page.getByLabel("살 물건", { exact: true }).fill("위젯에서 추가");
    const add = write(page, "shopping");
    await button(page, "살 물건 저장").click();
    expect((await add).ok()).toBeTruthy();
    const purchase = write(page, "shopping");
    await tile.getByRole("checkbox", { name: "위젯에서 추가" }).first().click();
    expect((await purchase).ok()).toBeTruthy();
    await button(page, "장보기 확대").click();
    await expect(tile).toHaveAttribute("data-full", "true");
    expect((await art.boundingBox()).width).toBeCloseTo(normal.width, 1);
    await button(page, "품목 추가").click();
    await page.locator("dialog[open] [name=title]").fill("홈에서 추가");
    const pending = write(page, "shopping");
    await button(page, "저장").click();
    expect((await pending).ok()).toBeTruthy();
    await button(page, "장보기 축소").click();
    await page.reload();
    await expect(tile).toContainText("홈에서 추가");
    const shortcut = page.getByRole("link", { name: "장보기 하단바 바로가기" });
    await expect(shortcut).toHaveAttribute("href", /app=shopping/);
    await expect.poll(async () => (await tile.boundingBox()).width).toBeLessThan(width - 25);
    await button(page, "화면 순서 편집").click();
    await button(page, "장보기 하단바에서 숨기기").click();
    await expect(button(page, "장보기 하단바에 표시")).toHaveAttribute("aria-pressed", "false");
    await button(page, "화면 편집 완료").click();
    await expect(shortcut).toHaveCount(0);
    await expect(tile).toBeVisible();
    await button(page, "화면 순서 편집").click();
    await button(page, "장보기 배치 해제").click();
    await expect(tile).toHaveCount(0);
    expect(await art.boundingBox()).toEqual(bounds);
    expect((await storage(page, "shopping")).records.some((t) => t.title === "홈에서 추가")).toBe(true);
  });

  test("music video stays inside the saved tile and ignores old mini window settings", async ({ page }) => {
    await page.addInitScript(() => {
      const read = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        return key.startsWith("dock:youtube-view:") ? "mini" : read.call(this, key);
      };
    });
    await page.route("https://i.ytimg.com/**", route => route.abort());
    await page.route("https://www.youtube.com/embed/**", route => route.fulfill({ body: "player" }));
    await page.route("https://www.youtube.com/iframe_api", route => route.fulfill({
      contentType: "application/javascript",
      body: `window.YT={Player:class {
        constructor(el,{events}){this.events=events;events.onReady({target:this});this.playVideo()}
        playVideo(){this.events.onStateChange({data:1})}
        pauseVideo(){this.events.onStateChange({data:2})}
        getDuration(){return 180}
        getCurrentTime(){return 8}
        destroy(){}
      }};window.onYouTubeIframeAPIReady();`,
    }));
    const url = "/api/dashboard/bookmarks";
    let board = await (await page.request.get(url)).json();
    const place = async (h, w) => {
      const tiles = [{ i: "music", x: 0, y: 0, w, h }, { i: "shopping", x: 0, y: h, w: 12, h: 3 }];
      const res = await page.request.put(url, {headers, data: { revision: board.revision, tiles }});
      expect(res.ok()).toBeTruthy();
      board = await res.json();
      await page.goto("/");
      await expect(button(page, "재생")).toBeVisible();
    };
    const tile = page.locator('[data-tile="music"]');
    const position = () => page.locator(".home-tile").evaluateAll(tiles => tiles.map(tile => {
      const {x,y,width,height} = tile.getBoundingClientRect();
      return [x,y,width,height];
    }));
    for (const [h,w] of [[5,12],[6,6],[8,12],[3,12]]) {
      await place(h, w);
      const before = await position();
      await expect(tile.getByRole("button", { name: "음악 플레이어 새 창" })).toHaveCount(0);
      await expect(tile.locator(".song-time")).toHaveCount(0);
      if (h >= 5) await expect(tile.locator(".music-sleeve")).toBeVisible();
      const artwork = h >= 5 ? await tile.locator(".music-sleeve").boundingBox() : null;
      const play = await tile.locator(".music-play").boundingBox();
      await button(page, "재생").click();
      if (h < 5) {
        await expect(tile.getByRole("status")).toContainText("200");
        await expect(page.locator(".yt-frame iframe")).toHaveCount(0);
      } else {
        const frame = tile.locator(".yt-frame iframe");
        await expect(frame).toBeVisible();
        await expect(button(page, "일시정지")).toBeVisible();
        await expect(tile.locator(".music-sleeve")).toHaveCount(0);
        await expect(tile.getByRole("button", { name: /작은 창|영상 닫기/ })).toHaveCount(0);
        if (w === 12) {
          expect(await tile.locator(".music-play").boundingBox()).toEqual(play);
          const media = await frame.boundingBox();
          expect(media.x).toBeCloseTo(artwork.x);
          expect(media.y).toBeCloseTo(artwork.y);
          const upcoming = tile.locator(".music-lineup > button:visible");
          await expect(upcoming).toHaveCount(h === 8 ? 3 : 1);
          const title = await upcoming.last().locator("strong").textContent();
          await upcoming.last().click();
          await expect(tile.locator(".track-title strong")).toHaveText(title);
        }
        await button(page, "다음 곡").click();
        await expect(frame).toBeVisible();
        expect(await frame.evaluate(el => {
          const frame = el.getBoundingClientRect();
          const parent = el.closest(".tile-content");
          const slot = parent.getBoundingClientRect();
          return frame.width === 200 && frame.height === 200 && frame.left >= slot.left - 1 &&
            frame.top >= slot.top - 1 && frame.right <= slot.right + 1 && frame.bottom <= slot.bottom + 1 &&
            parent.scrollHeight <= parent.clientHeight && parent.scrollWidth <= parent.clientWidth;
        })).toBe(true);
      }
      if (h >= 5 && w === 12) {
        await button(page, "재생 종료").click();
        await expect(tile.locator(".music-sleeve")).toBeVisible();
        await expect(tile.locator("iframe")).toHaveCount(0);
      }
      await expect(page.locator(".yt-detached")).toBeHidden();
      await expect(page.locator(".cp-rail-player")).toBeHidden();
      expect(await position()).toEqual(before);
      expect((await (await page.request.get(url)).json()).revision).toBe(board.revision);
    }
    await button(page, "영상용 높이로 변경").click();
    await expect(button(page, "재생")).toBeVisible();
    await button(page, "재생").click();
    await expect(tile.locator(".yt-frame iframe")).toBeVisible();
  });

  test("YouTube library, search and player inside the shared bookmark layout", async ({ page }) => {
    const calls = [];
    await page.route("**/api/music/youtube", (route) => route.fulfill({ json: { connected: true } }));
    await page.route("**/api/music/search", (route) => {
      calls.push(route.request().postDataJSON());
      return route.fulfill({ json: [{ id: "abc123_-456", artist: "Artist", title: "한글 테스트" }] });
    });
    await page.route("https://i.ytimg.com/**", (route) => route.abort());
    await page.route("https://www.youtube.com/embed/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<p>player</p>" }),
    );
    await page.route("https://www.youtube.com/iframe_api", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `
    window.YT={Player:class {
      constructor(el,{events}){
        this.events=events;
        events.onReady({target:this});
        this.playVideo();
      }
      playVideo(){this.events.onStateChange({data:1})}
      pauseVideo(){this.events.onStateChange({data:2})}
      getDuration(){return 190}
      getCurrentTime(){return window.seconds??3}
      seekTo(n){window.seconds=n}
      destroy(){}
    }};
    window.onYouTubeIframeAPIReady();
  `,
      }),
    );
    await page.goto("/?edit=1");
    await button(page, "북마크에 배치").click();
    await button(page, "음악 플레이어 배치").click();
    await button(page, "화면 편집 완료").click();
    const input = page.getByLabel("YouTube 음악 검색");
    await expect(input).toHaveCount(0);
    await expect(page.locator(".hub-footer [aria-label='하단바 재생']")).toHaveCount(0);
    const restingHeight = await page.locator(".startpage-panel").evaluate(node => node.offsetHeight);
    await button(page, "음악 플레이어 확대").click();
    await input.fill("테스트");
    expect(calls).toEqual([]);
    await input.press("Enter");
    await button(page, "한글 테스트 좋아요").click();
    await page.getByRole("button", { name: /^재생 · 한글 테스트(?: · |$)/ }).click();
    const frame = page.locator(".yt-frame iframe");
    await expect(frame).toHaveAttribute("src", /embed\/abc123_-456\?/);
    await frame.evaluate((el) => (el.dataset.mounted = "yes"));
    await button(page, "음악 플레이어 축소").click();
    await expect(input).toHaveCount(0);
    await expect(page.locator(".track-title")).toContainText("한글 테스트");
    await expect.poll(() => page.locator(".startpage-panel").evaluate(node => node.offsetHeight)).toBe(restingHeight);
    await expect.poll(() => frame.evaluate(node => node.offsetHeight)).toBe(200);
    const progress = page.getByLabel("재생 위치");
    await expect(progress).toHaveValue("3");
    await button(page, "캘린더").click();
    await expect(page.locator(".player-rail .yt-frame iframe")).toHaveAttribute("data-mounted", "yes");
    await expect(page.locator(".player-rail")).toBeVisible();
    await expect(button(page, "일시정지")).toBeVisible();
    expect(await page.locator(".player-rail").evaluate(rail=>{
      const content=rail.parentElement.querySelector(".startpage-content").getBoundingClientRect();
      const box=rail.getBoundingClientRect();
      return content.right<=box.left+1 && globalThis.getComputedStyle(rail).position!=="fixed";
    })).toBe(true);
    await button(page, "북마크").click();
    await expect(page.locator(".home-tile .yt-frame iframe")).toHaveAttribute("data-mounted", "yes");
    await expect(button(page, "일시정지")).toBeVisible();
    await progress.press("ArrowRight");
    expect(await page.evaluate(() => globalThis.seconds)).toBe(3.1);
    await button(page, "북마크 위젯 접기").click();
    await expect(frame).not.toBeVisible();
    await button(page, "북마크 위젯 펼치기").click();
    await expect(frame).toHaveAttribute("data-mounted", "yes");
    await button(page, "재생").click();
    await button(page, "dev 탭").click();
    await expect(frame).toHaveAttribute("data-mounted", "yes");
    await button(page, "일시정지").click();
    await button(page, "재생").click();
    await button(page, "음악 플레이어 확대").click();
    await input.fill("https://music.youtube.com/watch?v=K4DyBUG242c&list=xyz");
    await input.press("Enter");
    await expect(frame).toHaveAttribute("src", /embed\/K4DyBUG242c\?/);
    await button(page, "음악 플레이어 축소").click();
    await button(page, "다음 곡").click();
    await expect(frame).toHaveAttribute("src", /embed\/abc123_-456\?/);
    await button(page, "이전 곡").click();
    await expect(frame).toHaveAttribute("src", /embed\/K4DyBUG242c\?/);
    expect(calls).toEqual([{ query: "테스트" }]);
    await page.setViewportSize({ width: 375, height: 820 });
    await fit(page);
    await page.reload();
    await expect(frame).toHaveCount(0);
    await button(page, "음악 플레이어 확대").click();
    await button(page, "좋아요한 곡").click();
    await expect(page.getByRole("button", { name: /^재생 · 한글 테스트(?: · |$)/ })).toBeVisible();
  });

  test("an open app places its compact controls directly into bookmarks only once", async ({ page }) => {
    await page.goto("/?app=shopping");
    await button(page, "화면 순서 편집").click();
    await page.getByLabel("하단바에도 표시").check();
    await button(page, "북마크에 배치").click();
    const widget = page.locator('[data-tile="shopping"]');
    await expect(widget).toHaveCount(1);
    await button(page, "화면 편집 완료").click();
    await expect(widget.getByLabel("살 물건", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "장보기 하단바 바로가기" })).toBeVisible();
    await page.goto("/?app=shopping");
    await button(page, "화면 순서 편집").click();
    await button(page, "북마크에 배치").click();
    await expect(widget).toHaveCount(1);
    await expect(page.locator(".startpage-art")).toBeVisible();
  });

  test("multiple apps and a saved widget share the bookmark surface", async ({ page }) => {
    await page.goto("/");
    await button(page, "메모 작성").click();
    await page.getByLabel("메모 내용").fill("메인 화면 카드 확인");
    const note = "배치 테스트 메모 " + Date.now();
    await page.getByLabel("메모 제목 (선택)").fill(note);
    await button(page, "메모 저장").click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await button(page, "북마크").click();
    await button(page, "화면 순서 편집").click();
    for (const name of ["습관 트래커", note, "캘린더"]) {
      await button(page, "북마크에 배치").click();
      await button(page, name + " 배치").click();
    }
    await button(page, "화면 편집 완료").click();
    await expect(page.locator(".home-tile")).toHaveCount(3);
    await expect(page.locator(".tile-content .widget-note")).toHaveText("메인 화면 카드 확인");
    await page.getByLabel("일정 날짜").fill("2026-12-13");
    await expect(page.getByLabel("일정 날짜")).toHaveValue("2026-12-13");
    await button(page, "dev 탭").click();
    await expect(page.getByLabel("일정 날짜")).toHaveValue("2026-12-13");
    await page.reload();
    await expect(page.locator(".home-tile")).toHaveCount(3);
    await expect(page.locator('[data-tile="habits"] .ws-main')).toBeVisible();
    const overlap = await page.locator(".home-tile").evaluateAll((els) => {
      const boxes = els.map((el) => el.getBoundingClientRect());
      return boxes.some((b, i) =>
        boxes.some((p, j) => i !== j && b.x < p.right && b.y < p.bottom && p.x < b.right && p.y < b.bottom),
      );
    });
    expect(overlap).toBe(false);
  });

  test("bookmark services add, configure and unpin Proxmox and Prometheus across browsers", async ({
    page,
    browser,
  }) => {
    const mockMetrics = async (p) => {
      await p.route("**/api/integrations/proxmox/*/refresh**", (route) =>
        route.fulfill({
          json: {
            config: { name: "PVE 테스트", enabled: true },
            checked_at: 1780000000,
            error: "",
            data: { summary: { cpu: 24, memory: 62, storage: 42 }, nodes: [], guests: [] },
          },
        }),
      );
      await p.route("**/api/integrations/prometheus/*/refresh**", (route) =>
        route.fulfill({
          json: {
            series: [{ label: "api", values: [3, 7, 2, 4, 6] }],
          },
        }),
      );
    };
    await mockMetrics(page);
    await page.goto("/?edit=1");
    const art = page.locator(".startpage-art");
    const bounds = await art.boundingBox();
    const picker = page.getByRole("dialog", { name: "북마크에 배치" });
    const editor = page.getByRole("dialog", { name: "북마크에 추가" });
    const open = async (name) => {
      await button(page, "북마크에 배치").click();
      await button(picker, "서비스 연동").click();
      await expect(picker.locator('[data-source="app"]')).toHaveCount(0);
      await expect(picker.getByRole("button", { name: /Proxmox VE/ })).toHaveCount(1);
      await button(picker, name + " 배치").click();
    };
    const connect = async (name, address, prox) => {
      await button(editor, "서버 연결").click();
      await editor.getByLabel("연결 이름").fill(name);
      await editor.getByLabel("서버 주소").fill(address);
      if (prox) {
        await editor.getByLabel("API 토큰 ID").fill("owner@pve!read");
        await editor.getByLabel("API 토큰 비밀값").fill("local-example-token");
      }
      await button(editor, "연결 저장").click();
      await expect(editor.locator("select[name=integration] option:checked")).toHaveText(name);
    };
    const add = async (title) => {
      await editor.getByLabel("위젯 제목").fill(title);
      await button(editor, "북마크에 추가").click();
      await expect(editor).toHaveCount(0);
      await expect(button(page, title + " 배치 해제")).toBeVisible();
      await checkBookmarkPanel(art, bounds);
    };
    await open("Proxmox VE");
    await expect(editor.locator(".widget-catalog button")).toHaveCount(7);
    await button(editor, "CPU 사용량").click();
    await connect("PVE 테스트", "https://pve.example.test:8006", true);
    await editor.getByLabel("추가 정보").selectOption("memory");
    await add("노드 CPU");
    await open("Prometheus");
    await button(editor, "PromQL 시계열").click();
    await connect("지표 테스트", "https://prom.example.test", false);
    await editor.getByLabel("PromQL").fill("sum(up)");
    await editor.getByLabel("추가 정보").selectOption("trend");
    await add("가동 서비스");
    await button(page, "화면 편집 완료").click();
    const cpu = page.locator(".home-tile").filter({ hasText: "노드 CPU" });
    const prom = page.locator(".home-tile").filter({ hasText: "가동 서비스" });
    await expect(cpu.locator(".widget-reading strong")).toContainText("24");
    await expect(cpu.locator(".widget-secondary")).toContainText("62");
    await expect(prom.locator(".reading-trend")).toBeVisible();
    await button(cpu, "노드 CPU 상세 보기").click();
    await expect(page.getByRole("dialog", { name: "노드 CPU 상세 정보" })).toContainText("스토리지");
    await page.keyboard.press("Escape");
    await button(page, "가동 서비스 확대").click();
    await expect(prom).toContainText("최대");
    await button(page, "가동 서비스 축소").click();
    await button(page, "화면 순서 편집").click();
    await button(page, "노드 CPU 설정").click();
    const settings = page.getByRole("dialog", { name: "위젯 설정" });
    await settings.getByLabel("대표 정보").selectOption("storage");
    await button(settings, "설정 저장").click();
    await expect(settings).toHaveCount(0);
    await expect(cpu.locator(".widget-reading strong")).toContainText("42");
    const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      await other.addCookies(cookies);
      const phone = await other.newPage();
      await mockMetrics(phone);
      await phone.goto("/");
      await expect(phone.locator(".home-tile")).toHaveCount(2);
      await expect(
        phone.locator(".home-tile").filter({ hasText: "노드 CPU" }).locator(".widget-reading strong"),
      ).toContainText("42");
      await fit(phone);
    } finally {
      await other.close();
    }
    await button(page, "노드 CPU 배치 해제").click();
    await expect(cpu).toHaveCount(0);
    const layout = await (await page.request.get("/api/dashboard/layout")).json();
    expect(layout.widgets.some((w) => w.title === "노드 CPU")).toBe(true);
    expect(layout.widgets.some((w) => w.title === "가동 서비스" && w.config.query === "sum(up)")).toBe(true);
    const grid = await (await page.request.get("/api/dashboard/bookmarks")).json();
    expect(grid.tiles).toHaveLength(1);
    expect(JSON.stringify(grid)).not.toContain("local-example-token");
  });
  test("custom service overviews keep ordered metrics in bookmarks and the widget tab", async ({ page }) => {
    const server = async (provider, config = {}) => {
      const res = await page.request.post("/api/integrations/" + provider, {
        headers,
        data: { name: "종합 테스트", base_url: "https://overview.example.test", ...config },
      });
      expect(res.ok()).toBeTruthy();
      return (await res.json()).id;
    };
    const prom = await server("prometheus");
    const pve = await server("proxmox", { token_id: "read@pve!dock", token: "example-test-only" });
    const layout = await (await page.request.get("/api/dashboard/layout")).json();
    layout.widgets.push({
      title: "가동 대상 합계",
      widget_type: "prometheus.query",
      integration_id: prom,
      config: { query: "sum(up)", decimals: 0, unit: "개" },
      layout: { x: 0, y: 60, w: 4, h: 3 },
    });
    expect((await page.request.put("/api/dashboard/layout", { headers, data: layout })).ok()).toBeTruthy();
    await page.route("**/api/integrations/prometheus/*/refresh**", (route) =>
      route.fulfill({
        json: {
          metrics: [
            { values: [19, 63] },
            { values: [11, 21] },
            { error: "데이터 없음" },
            { values: [4] },
            { values: [9] },
          ],
          series: [{ label: "test", values: [3] }],
        },
      }),
    );
    await page.route("**/api/integrations/proxmox/*/refresh**", (route) =>
      route.fulfill({
        json: {
          config: { name: "테스트", enabled: true },
          checked_at: 1780000000,
          error: "",
          data: {
            summary: { cpu: 17, memory: 73, storage: 37 },
            nodes: [],
            guests: [{ id: "vm/101", type: "qemu", name: "test", status: "running" }],
          },
        },
      }),
    );
    await page.goto("/?edit=1");
    const editor = page.getByRole("dialog", { name: "북마크에 추가" });
    async function open(provider, id, title) {
      await button(page, "북마크에 배치").click();
      await button(page, provider + " 배치").click();
      await button(editor, "종합 위젯").click();
      await editor.getByLabel("연동 서버").selectOption(id);
      await editor.getByLabel("위젯 제목").fill(title);
    }
    await open("Prometheus", prom, "서버 한눈에");
    await button(editor, "메모리 위로").click();
    await editor.getByLabel("지표 추가").selectOption({ label: "가동 대상 합계" });
    await button(editor, "직접 입력").click();
    const custom = editor.locator(".metric-inputs:visible");
    await custom.getByLabel("지표 이름").fill("요청");
    await custom.getByLabel("PromQL").fill("sum(requests)");
    await custom.getByLabel("단위").fill("건");
    await custom.getByLabel("소수 자릿수").selectOption("0");
    await button(editor, "북마크에 추가").click();
    await expect(editor).toHaveCount(0);
    await open("Proxmox VE", pve, "가상화 현황");
    await button(editor, "노드 삭제").click();
    await button(editor, "북마크에 추가").click();
    await expect(editor).toHaveCount(0);
    await button(page, "화면 편집 완료").click();
    await page.reload();
    const card = (title) => page.locator(".home-tile").filter({ hasText: title });
    const metrics = card("서버 한눈에").locator(".overview-metric");
    await expect(metrics.locator("span")).toHaveText(["메모리", "CPU", "디스크", "가동 대상 합계", "요청"]);
    await expect(metrics.locator("strong")).toHaveText(["63.0%", "21.0%", "—", "4개", "9건"]);
    await expect(button(card("서버 한눈에"),"서버 한눈에 내용 추가")).toHaveCount(0);
    await expect(card("가상화 현황").locator(".overview-metric")).toHaveCount(5);
    await expect(card("가상화 현황")).toContainText("가상 머신1/ 1");
    await button(page, "서버 한눈에 상세 보기").click();
    const detail = page.getByRole("dialog", { name: "서버 한눈에 상세 정보" });
    await expect(detail).toContainText("데이터 없음");
    await expect(detail.locator(".reading-trend")).toHaveCount(2);
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 360, height: 800 });
    await fit(page);
    for (const el of await page.locator(".home-tile .widget-compact").all()) {
      expect(await el.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
    }
    await button(page, "위젯").click();
    const saved = (await (await page.request.get("/api/dashboard/layout")).json()).widgets;
    const created = saved.filter((w) => w.integration_id === prom || w.integration_id === pve);
    const overviews = created.filter((w) => w.widget_type.endsWith(".overview"));
    expect(overviews).toHaveLength(2);
    for (const w of overviews)
      await expect(page.locator("#widget-" + w.id + " .overview-grid")).toHaveCount(1);
    const list = created.find((w) => w.title === "서버 한눈에").config.metrics;
    expect(list.slice(-2).map((m) => m.query)).toEqual(["sum(up)", "sum(requests)"]);
    expect(created.find((w) => w.title === "가상화 현황").config.metrics).toEqual([
      "cpu",
      "memory",
      "storage",
      "vm",
      "lxc",
    ]);
  });
  test("build a custom widget from scratch, preview, edit and copy it independently", async ({ page }) => {
    const create = async (kind, details = {}) => {
      const res = await page.request.post("/api/integrations/" + kind, {
        headers,
        data: {
          name: "제작 테스트",
          base_url: "https://builder.example.test",
          ...details,
        },
      });
      expect(res.ok()).toBeTruthy();
      return (await res.json()).id;
    };
    const prom = await create("prometheus");
    const pve = await create("proxmox", { token_id: "read@pve!dock", token: "example-test-only" });
    let expressions;
    await page.route(/\/api\/integrations\/prometheus\/[^/]+\/evaluate(?:\?canvas_id=[^&]+)?$/, (route) => {
      expressions = route.request().postDataJSON().queries;
      return route.fulfill({ json: { metrics: [{ values: [1, 3, 7, 4] }] } });
    });
    await page.route(/\/api\/integrations\/proxmox\/[^/]+\/refresh(?:\?canvas_id=[^&]+)?$/, (route) =>
      route.fulfill({
        json: {
          config: { enabled: true },
          error: "",
          data: { summary: { cpu: 35, memory: 47 }, nodes: [], guests: [] },
        },
      }),
    );
    await page.goto("/?edit=1");
    const before = await page.locator(".startpage-art").boundingBox();
    const dialog = page.locator("dialog.canvas-editor");
    await button(page, "북마크에 배치").click();
    await button(page, "커스텀 위젯 만들기").click();
    await expect(dialog.locator(".canvas-cell")).toHaveCount(0);
    await dialog.getByLabel("위젯 이름").fill("우리 집");
    await button(dialog, "Proxmox VE 추가").click();
    await dialog.getByLabel("연동 서버").selectOption(pve);
    await dialog.getByRole("combobox", { name: "지표", exact: true }).selectOption("memory");
    await button(dialog, "Prometheus 추가").click();
    await dialog.getByLabel("연동 서버").selectOption(prom);
    await dialog.getByRole("textbox", { name: "PromQL", exact: true }).fill("sum(up)");
    await button(dialog, "텍스트 추가").click();
    await dialog.getByLabel("텍스트 내용").fill("매주 금요일 백업");
    await dialog.getByLabel("한 줄 전체 사용").check();
    await button(dialog, "항목 앞으로").click();
    await button(dialog, "앱 상태 추가").click();
    await button(dialog, "데이터 미리보기").click();
    await expect(dialog.locator(".canvas-grid")).toContainText("47.0%");
    await expect(dialog.locator(".reading-trend")).toHaveCount(1);
    expect(expressions).toEqual(["sum(up)"]);
    await button(dialog, "저장하고 북마크에 추가").click();
    await expect(dialog).toHaveCount(0);
    await checkBookmarkPanel(page.locator(".startpage-art"), before);
    await button(page, "화면 편집 완료").click();
    await page.reload();
    const home = page.locator(".home-tile .canvas-grid");
    await expect(home.locator(".canvas-label")).toHaveText(["메모리", "메모", "가동 대상", "캘린더"]);
    await expect(home).toContainText("매주 금요일 백업");
    await expect(home).toContainText("4개");
    await button(page, "우리 집 상세 보기").click();
    await expect(page.getByRole("dialog", { name: "우리 집 상세 정보" })).toContainText("Proxmox VE");
    await page.keyboard.press("Escape");
    await button(page, "화면 순서 편집").click();
    await button(page, "우리 집 설정").click();
    await button(dialog, "숫자 추가").click();
    await dialog.getByLabel("표시 이름").fill("운동");
    await dialog.getByLabel("표시 값").fill("8");
    await dialog.getByLabel("표시 방식").selectOption("bar");
    await dialog.getByLabel("막대 최댓값").fill("10");
    await button(dialog, "초록").click();
    await button(dialog, "설정 저장").click();
    await expect(home.locator(".canvas-track i").last()).toHaveAttribute("style", /width: 80%/);
    await page.setViewportSize({ width: 390, height: 844 });
    await fit(page);
    await expect(home.locator(".canvas-cell")).toHaveCount(5);
    await button(page, "위젯").click();
    await button(page, "위젯 추가").click();
    await button(page, "커스텀 위젯 만들기").click();
    await dialog.getByLabel("저장한 위젯 복사").selectOption({ label: "우리 집" });
    await dialog.getByLabel("위젯 이름").fill("다른 카드");
    await button(dialog, "항목 삭제").click();
    await button(dialog, "내 위젯에 저장").click();
    await expect(dialog).toHaveCount(0);
    const data = await (await page.request.get("/api/dashboard/layout")).json();
    const original = data.widgets.find((w) => w.title === "우리 집").config.blocks;
    expect(original).toHaveLength(5);
    expect(original.at(-1)).toMatchObject({ label: "운동", amount: 8, maximum: 10, color: "green" });
    expect(data.widgets.find((w) => w.title === "다른 카드").config.blocks).toHaveLength(4);
  });

  test("universal builder combines weather, clock, monitoring, proxy, apps and native widgets", async ({
    page,
  }) => {
    const register = async (path, data) => {
      const response = await page.request.post("/api/admin/" + path, {
        headers,
        data: { base_url: "https://card.example.test", ...data },
      });
      expect(response.ok()).toBeTruthy();
      return (await response.json()).id;
    };
    const proxy = await register("proxy-sources", { name: "홈 프록시", provider: "npm", token: "test-only" });
    const metric = await register("footer/metrics", {
      name: "NAS 온도",
      provider: "grafana",
      query: "test",
      datasource_uid: "metric",
      unit: "°C",
    });
    await page.route("**/api/weather**", (r) =>
      r.fulfill({
        json: {
          available: true,
          temperature: 17.6,
          scale: "C",
          location: "서울",
          observed_at: "2026-12-14T16:00",
        },
      }),
    );
    await page.route("**/api/bookmark-status", (r) =>
      r.fulfill({ json: { abc: { state: "up" }, other: { state: "down" } } }),
    );
    await page.route("**/api/footer", async (r) => {
      const response = await r.fetch();
      const json = await response.json();
      for (const m of json.metrics)
        if (m.id === metric) m.result = { available: true, value: 53, points: [32, 44, 53], state: "up" };
      return r.fulfill({ response, json });
    });
    await page.route("**/api/admin/proxy-sources/*/sync", (r) =>
      r.fulfill({
        json: {
          enabled: true,
          checked_at: 1234,
          error: "",
          changes: [{ id: "one", name: "App", kind: "added" }],
        },
      }),
    );
    await page.goto("/?edit=1");
    const art = page.locator(".startpage-art");
    await button(page, "북마크에 배치").waitFor();
    const before = await art.boundingBox();
    await button(page, "북마크에 배치").click();
    await button(page, "서비스 연동").click();
    await button(page, "현재 날씨 배치").click();
    const editor = page.locator("dialog.widget-editor");
    await editor.getByLabel("위젯 제목").fill("우리 집 날씨");
    await button(editor, "북마크에 추가").click();
    await expect(editor).toHaveCount(0);
    await button(page, "우리 집 날씨 설정").click();
    await button(editor, "커스텀 위젯 만들기").click();
    const grid = editor.locator(".canvas-grid");
    await expect(grid.locator(".canvas-label")).toHaveText(["현재 기온", "지역", "현지 관측 시각"]);
    await button(editor, "현지 관측 시각 편집").click();
    await button(editor, "항목 삭제").click();
    await editor.getByLabel("위젯 이름").fill("우리 집 현황");
    await button(editor, "북마크 상태 추가").click();
    await editor.getByRole("combobox", { name: "지표", exact: true }).selectOption("ratio");
    await button(editor, "모니터링 지표 추가").click();
    await editor.getByLabel("데이터 소스").selectOption(metric);
    await editor.getByLabel("표시 방식").selectOption("trend");
    await button(editor, "프록시 추가").click();
    await editor.getByLabel("데이터 소스").selectOption(proxy);
    await editor.getByRole("combobox", { name: "지표", exact: true }).selectOption("added");
    await button(editor, "세계 시계 추가").click();
    await editor.getByLabel("시간대").selectOption("Europe/Paris");
    await button(editor, "데이터 미리보기").click();
    for (const value of ["17.6°C", "서울", "50.0%", "53.0°C", "1건"]) await expect(grid).toContainText(value);
    await expect(grid.locator(".reading-trend")).toHaveCount(1);
    await button(editor, "저장하고 북마크에 추가").click();
    await expect(editor).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".home-tile .canvas-grid")).toContainText("53.0°C");
    await expect(page.locator(".home-tile")).toHaveCount(2);
    await button(page, "화면 순서 편집").click();
    await checkBookmarkPanel(art, before);
    const data = await (await page.request.get("/api/dashboard/layout")).json();
    expect(data.widgets.some((w) => w.title === "우리 집 날씨" && w.widget_type === "weather.current")).toBe(
      true,
    );
    const blocks = data.widgets.find(
      (w) => w.title === "우리 집 현황" && w.config.blocks.some((b) => b.server === proxy),
    ).config.blocks;
    expect(blocks.map((b) => b.kind)).toEqual(["weather", "weather", "status", "metric", "proxy", "clock"]);
    expect(blocks[5].content).toBe("Europe/Paris");
    await page.setViewportSize({ width: 390, height: 844 });
    await button(page, "북마크에 배치").click();
    await button(page, "커스텀 위젯 만들기").click();
    await editor.getByLabel("저장한 위젯 복사").selectOption({ label: "우리 집 날씨" });
    await editor.getByLabel("위젯 이름").fill("일정과 음악");
    await button(editor, "앱 상태 추가").click();
    await expect(
      editor.getByRole("combobox", { name: "앱 선택", exact: true }).locator("option"),
    ).toHaveCount(30);
    await editor.getByRole("combobox", { name: "앱 선택", exact: true }).selectOption("music");
    await button(editor, "디데이 추가").click();
    await editor.getByLabel("목표 날짜", { exact: true }).fill("2030-01-01");
    await editor.getByLabel("저장한 위젯에서 항목 추가").selectOption({ label: "정상 비율" });
    await expect(grid).toContainText("재생목록");
    await expect(grid).toContainText("정상 비율");
    await fit(page);
    await button(editor, "저장하고 북마크에 추가").click();
    const placement = page.getByRole("dialog", { name: "빈 공간에 맞춰 배치" });
    await button(placement, "기존 카드 축소").click();
    await button(placement, "선택한 방식으로 배치").click();
    await expect(editor).toHaveCount(0);
    const combined = page.locator(".home-tile").filter({ hasText: "일정과 음악" });
    await expect(combined.locator(".canvas-grid")).toContainText("재생목록");
    await expect(combined.locator(".canvas-cell")).toHaveCount(6);
  });

  test("universal builder starts from each service and charts real samples across refreshes", async ({
    page,
  }) => {
    const servers = {};
    for (const [kind, settings] of Object.entries({
      jellyfin: { token: "example" },
      adguard: { username: "reader", token: "example" },
      kuma: { slug: "default" },
    })) {
      const r = await page.request.post("/api/integrations/" + kind, {
        headers,
        data: { name: "연결 " + kind, base_url: "https://" + kind + ".example.test", ...settings },
      });
      expect(r.ok()).toBeTruthy();
      servers[kind] = (await r.json()).id;
    }
    let count = 0;
    await page.route(/\/api\/integrations\/jellyfin\/[^/]+\/refresh(?:\?canvas_id=[^&]+)?$/, (r) =>
      r.fulfill({
        json: {
          movies: 123,
          episodes: 80,
          series: 9,
          playing: ++count,
          transcoding: 1,
          paused: 0,
          music: 329,
        },
      }),
    );
    await page.route(/\/api\/integrations\/kuma\/[^/]+\/refresh(?:\?canvas_id=[^&]+)?$/, (r) =>
      r.fulfill({
        json: {
          monitors: [
            { name: "NAS", status: "down", uptime: 83 },
            { name: "웹", status: "up", uptime: 97 },
          ],
        },
      }),
    );
    await page.route(/\/api\/integrations\/adguard\/[^/]+\/refresh(?:\?canvas_id=[^&]+)?$/, (r) =>
      r.fulfill({ json: { queries: 500, ratio: 34, blocked: 170, latency: 5, trend: [1, 4, 2] } }),
    );
    await page.goto("/?edit=1");
    const editor = page.locator("dialog.widget-editor");
    const grid = editor.locator(".canvas-grid");
    for (const [provider, total] of [
      ["Proxmox VE", 6],
      ["Prometheus", 3],
      ["AdGuard Home", 4],
      ["Uptime Kuma", 4],
      ["Jellyfin", 6],
    ]) {
      await button(page, "북마크에 배치").click();
      await button(page, provider + " 배치").click();
      await button(editor, "커스텀 위젯 만들기").click();
      await expect(grid.locator(".canvas-cell")).toHaveCount(total);
      if (provider !== "Jellyfin") await button(editor, "닫기").click();
    }
    await editor.getByLabel("연동 서버").selectOption(servers.jellyfin);
    const all = button(editor, "모든 Jellyfin 항목에 이 서버 적용");
    if (await all.count()) await all.click();
    await editor.getByLabel("위젯 이름").fill("미디어 서버");
    await button(editor, "시리즈 편집").click();
    await editor.getByLabel("선택한 항목 교체").selectOption("kuma");
    await editor.getByLabel("연동 서버").selectOption(servers.kuma);
    await editor.getByRole("combobox", { name: "지표", exact: true }).selectOption("issue");
    await button(editor, "에피소드 편집").click();
    await button(editor, "항목 삭제").click();
    await button(editor, "재생 중 편집").click();
    await editor.getByLabel("표시 방식").selectOption("trend");
    await button(editor, "AdGuard Home 추가").click();
    await editor.getByLabel("연동 서버").selectOption(servers.adguard);
    await editor.getByRole("combobox", { name: "지표", exact: true }).selectOption("ratio");
    await button(editor, "데이터 미리보기").click();
    await expect(grid).toContainText("다음 조회 대기");
    await button(editor, "다시 조회").click();
    await expect(grid.locator(".reading-trend")).toHaveCount(1);
    expect(count).toBe(2);
    for (const value of ["123편", "NAS", "34.0%"]) await expect(grid).toContainText(value);
    await button(editor, "저장하고 북마크에 추가").click();
    await expect(editor).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".home-tile .canvas-grid")).toContainText("NAS");
    await button(page, "미디어 서버 상세 보기").click();
    await button(page, "위젯 새로고침").click();
    await expect(page.locator(".home-tile .canvas-grid .reading-trend")).toHaveCount(1);
  });
});

test("universal builder opens with editable blocks from every native catalog entry", async ({ page }) => {
  const catalog = await (await page.request.get("/api/dashboard/catalog")).json();
  const dialog = page.locator("dialog.widget-editor");
  const entries = Object.entries(catalog).filter(([key]) => key !== "custom.canvas")
    .map(([key, value]) => ({...value, key}));
  // Exercise the full editor cycle for every registered widget, including new integrations.
  test.setTimeout(45000 + entries.length * 1800);
  page.setDefaultTimeout(10000);
  expect(entries.length).toBeGreaterThan(0);
  await page.goto("/?edit=1");
  for (const entry of entries) {
    await test.step(entry.module_name + " / " + entry.name, async () => {
      await button(page, "위젯 추가").click();
      await dialog.getByRole("searchbox", { name:"위젯 검색" }).fill(entry.connections ? entry.module_name : entry.name);
      const choices = dialog.locator(".widget-catalog button");
      if (entry.connections) {
        await choices.filter({ has: page.getByText(entry.module_name, { exact: true }) }).click();
        if (entries.filter((w) => w.module === entry.module && w.connections).length > 1)
          await dialog.locator('[data-choice="'+entry.key+'"]').click();
      } else {
        await dialog.locator('[data-choice="'+entry.key+'"]').click();
      }
      await expect(dialog.locator("form.settings-form:not(.canvas-form)")).toBeVisible();
      // These two catalog entries have their own schema and editor.
      if (entry.key === "hub.fields" || entry.key === "hub.inventory") {
        if (entry.key === "hub.fields") {
          await expect(dialog.getByLabel("위젯 이름")).toBeEditable();
          await expect(dialog.getByRole("combobox", {name:"JSON API", exact:true})).toBeVisible();
        } else {
          await expect(dialog.getByLabel("위젯 제목")).toBeEditable();
        }
        await button(dialog,"닫기").click();
        return;
      }
      await expect(button(dialog, "커스텀 위젯 만들기")).toBeEnabled();
      await button(dialog, "커스텀 위젯 만들기").click();
      await expect(dialog.locator(".canvas-cell").first()).toBeVisible();
      await expect(dialog.getByLabel("표시 이름", { exact: true })).toBeEditable();
      await button(dialog, "이전").click();
      await expect(dialog.locator("form.settings-form:not(.canvas-form)")).toBeVisible();
      await button(dialog, "닫기").click();
    });
  }
});
test.describe("dock center", () => {
  let initial;
  const get = async (page, path) => (await page.request.get("/api/" + path)).json();
  const put = async (page, path, data) => {
    const response = await page.request.put("/api/" + path, { headers, data });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  };
  test.beforeEach(async ({ page }) => {
    initial = await get(page, "hub");
  });
  test.afterEach(async ({ page }) => {
    const { revision } = await get(page, "hub");
    await put(page, "hub", { revision, settings: initial.settings });
  });
  const openPalette = async page => {
    await button(page,"독 센터").click();
    const panel=page.locator("dialog.hub-center");
    await button(panel.locator("nav"),"테마").click();
    return panel.locator(".palette");
  };
  test("theme palette · follows the system, pins a mode and persists colors independently",async({page})=>{
    await put(page,"hub",{revision:initial.revision,settings:{...initial.settings,colors:{accent:"#145e98"},theme_colors:{}}});
    await page.emulateMedia({colorScheme:"light"});
    await page.goto("/");
    const root = page.locator("html");
    const override=()=>root.evaluate(el=>el.style.getPropertyValue("--accent"));
    const editor=await openPalette(page);
    const input=editor.getByLabel("강조 HEX",{exact:true});
    await expect(input).toHaveValue("#145e98");
    await button(editor,"기본색 미리보기").click();
    await expect(input).toHaveValue("#8839ef");
    await expect(editor.locator("[data-low=true]")).toHaveCount(0);
    await expect(editor.getByLabel("패널 HEX")).toHaveValue("#ffffff");
    await expect(editor.getByLabel("테두리 HEX")).toHaveValue(/^#[a-f0-9]{6}$/);
    await button(editor,"색상 저장").click();
    await expect.poll(async()=>(await get(page,"hub")).settings.theme_colors).toEqual({latte:{}});
    await page.emulateMedia({colorScheme:"dark"});
    await expect(root).toHaveAttribute("data-theme","mocha");
    await expect(input).toHaveValue("#145e98");
    await input.fill("Fc9");
    await input.press("Enter");
    await expect.poll(override).toBe("#ffcc99");
    await button(editor,"다크 모드").click();
    await page.emulateMedia({colorScheme:"light"});
    await expect(root).toHaveAttribute("data-theme","mocha");
    await button(editor,"색상 저장").click();
    await expect.poll(async()=>(await get(page,"hub")).settings.theme_colors).toEqual({mocha:{accent:"#ffcc99"},latte:{}});
    await page.reload();
    await expect(root).toHaveAttribute("data-theme","mocha");
    await expect.poll(override).toBe("#ffcc99");
    await openPalette(page);
    await button(editor,"시스템 설정").click();
    await expect(root).toHaveAttribute("data-theme","latte");
    await expect.poll(override).toBe("");
    await page.reload();
    await page.emulateMedia({colorScheme:"dark"});
    await expect.poll(override).toBe("#ffcc99");
    await page.goto("/?safe=1");
    await expect(page.locator(".startpage-panel")).toBeVisible();
    await expect.poll(override).toBe("");
  });

  test("theme palette · invalid HEX, contrast correction, reset and preview cancellation", async({page})=>{
    await page.emulateMedia({colorScheme:"dark"});
    await page.goto("/");
    const editor=await openPalette(page);
    const text=editor.getByLabel("텍스트 HEX");
    await text.fill("wrong");
    await expect(text).toHaveAttribute("aria-invalid","true");
    await expect(button(editor,"색상 저장")).toBeDisabled();
    await text.press("Escape");
    await expect(text).toHaveValue("#cdd6f4");
    await text.fill("#1e1e2e");
    await text.press("Enter");
    await expect(editor.locator("[data-low=true]")).toHaveCount(1);
    await expect(editor).toHaveCSS("color","rgb(205, 214, 244)");
    await button(editor,"대비 보정").click();
    await expect(editor.locator("[data-low=true]")).toHaveCount(0);
    await expect(text).not.toHaveValue("#1e1e2e");
    await button(editor,"텍스트 · 기본색 복원").click();
    await expect(text).toHaveValue("#cdd6f4");
    await button(editor,"포인트 색상").click();
    await editor.getByLabel("보라 HEX").fill("aabbcc");
    await button(editor,"기본 색상").click();
    await expect(editor.getByLabel("강조 HEX")).toHaveValue("#aabbcc");
    for(const [width,height] of [[320,582],[390,810],[740,385],[1366,801]]){
      await page.setViewportSize({width,height});
      await expect.poll(()=>editor.evaluate(node=>node.scrollWidth-node.clientWidth)).toBe(0);
      await button(editor,"색상 저장").scrollIntoViewIfNeeded();
      await expect(button(editor,"색상 저장")).toBeInViewport({ratio:1});
    }
    await page.keyboard.press("Escape");
    await expect(editor).toHaveCount(0);
    expect(await page.locator("html").evaluate(el=>el.style.getPropertyValue("--mauve"))).toBe("");
    expect((await get(page,"hub")).settings).toEqual(initial.settings);
  });

  test("theme palette · the finder reopens a folded palette and keeps a draft on collapse",async({page})=>{
    await page.goto("/");
    const editor=await openPalette(page);
    const panel=page.locator("dialog.hub-center");
    const fold=editor.locator("summary");
    await editor.getByLabel("강조 HEX").fill("#c0ffee");
    await fold.click();
    await expect(editor.locator(".palette-grid")).toBeHidden();
    await fold.click();
    await expect(editor.getByLabel("강조 HEX")).toHaveValue("#c0ffee");
    await button(editor,"되돌리기").click();
    await fold.click();
    await button(panel,"독 센터 기능 검색").click();
    const query=panel.getByLabel("독 센터 기능 찾기");
    await query.fill("Catppuccin 색상");
    await query.press("Enter");
    await expect(fold).toBeFocused();
    await expect(editor.locator(".palette-grid")).toBeVisible();
  });

  test("theme palette · restoring panel defaults updates range and font controls",async({page})=>{
    await page.goto("/");
    await openPalette(page);
    const panel=page.locator("dialog.hub-center");
    const style=panel.locator("details").filter({has:page.locator("summary",{hasText:"패널과 글꼴"})}).first();
    await style.locator("summary").first().click();
    const radius=style.getByRole("slider").first();
    await radius.fill("14");
    await style.getByRole("combobox").selectOption("명조");
    await button(style,"모양 저장").click();
    await expect.poll(async()=>(await get(page,"hub")).settings.extra.styles?.radius).toBe(14);
    await button(style,"기본 모양 복원").click();
    await expect(radius).toHaveValue("6");
    await expect(style.getByRole("combobox")).toHaveValue("기본");
  });

  test("dock center stacks, derived values, alarms, device grids and saved templates", async ({ page }) => {
    const grid = await get(page, "dashboard/bookmarks");
    const existing = await get(page, "dashboard/layout");
    const layout = { x: 0, y: 0, w: 6, h: 4 };
    const widgets = [
      {
        widget_type: "custom.canvas",
        title: "Test budget",
        layout,
        config: {
          blocks: [
            { kind: "number", label: "기본", amount: 24 },
            { kind: "formula", label: "합계", content: "A * 4", conditional: true, threshold: 80 },
          ],
        },
      },
      {
        widget_type: "personal.note",
        title: "Test note",
        layout: { ...layout, y: 4 },
        config: { text: "스택 속 메모" },
      },
    ];
    const saved = await put(page, "dashboard/layout", {
      ...existing,
      widgets: [...existing.widgets, ...widgets],
    });
    const [budget, note] = widgets.map((w) => saved.widgets.find((v) => v.title === w.title).id);
    const layer = page.locator("dialog.hub-center");
    const nav = (name) => button(layer.locator("nav"), name).click();
    const close = () => button(layer, "독 센터 닫기").click();
    try {
      await put(page, "dashboard/bookmarks", {
        revision: grid.revision,
        tiles: [{ ...layout, i: "widget-" + budget }],
      });
      await page.goto("/");
      const art = page.locator(".startpage-art");
      await expect(page.locator(".home-tile [data-warn=true]")).toContainText("96");
      const before = await art.boundingBox();
      await button(page, "독 센터").click();
      await layer.getByLabel("프리셋 이름").fill("작업");
      await button(layer, "현재 배치 저장").click();
      await expect(layer.getByText("작업 · 1개")).toBeVisible();
      await layer.getByLabel("Test budget · 배치됨").check();
      await layer.getByLabel("Test note").check();
      await button(layer, "스택 만들기").click();
      await expect(layer.getByText(/Test budget \/ Test note/)).toBeVisible();
      await layer.getByLabel(/기기별 위젯 배치/).click();
      await expect(layer.getByLabel(/기기별 위젯 배치/)).toBeChecked();
      await button(layer, "적용").click();
      await expect(layer).toContainText("배치를 적용했습니다.");
      expect((await get(page, "dashboard/bookmarks?device=desktop")).revision).toBeTruthy();
      await nav("템플릿");
      await layer.getByLabel("원본 위젯").selectOption(budget);
      await layer.getByLabel("템플릿 이름").fill("테스트 계산식");
      await button(layer, "템플릿 저장").click();
      await expect(layer).toContainText("테스트 계산식 · 항목 2개");
      await button(layer, "북마크에 추가").click();
      const editor = page.locator("dialog.canvas-editor");
      await expect(editor.getByLabel("위젯 이름")).toHaveValue("테스트 계산식");
      await expect(editor.locator(".canvas-grid")).toContainText("96");
      await button(editor, "닫기").click();
      await button(page, "독 센터").click();
      await nav("북마크");
      await layer.getByLabel("북마크 선택").selectOption({ index: 1 });
      const bookmarkId = await layer.getByLabel("북마크 선택").inputValue();
      await layer.getByLabel("미리 볼 위젯").selectOption(budget);
      await button(layer, "미리보기 연결").click();
      await expect(layer).toContainText("→ Test budget");
      await close();
      await page
        .locator('.startpage-categories [data-bookmark-id="' + bookmarkId + '"]')
        .first()
        .hover();
      await expect(page.locator(".hub-preview")).toContainText("96");
      await page.mouse.move(10, 10);
      await page.reload();
      await button(page, "스택 다음").click();
      await expect(page.locator(".home-tile")).toContainText("스택 속 메모");
      await button(page, "스택 이전").click();
      await expect(page.locator(".home-tile")).toContainText("96");
      await checkBookmarkPanel(art, before);
      await button(page, "독 센터").click();
      await nav("자동화");
      await layer.getByLabel("기록할 위젯").selectOption(budget);
      await layer.getByLabel("규칙 이름").fill("스택 계산 경보");
      await layer.getByLabel("측정 항목").selectOption("1");
      await layer.getByLabel("알림 조건").selectOption("above");
      await layer.getByLabel("표시할 위젯").selectOption(note);
      await button(layer, "기록 시작").click();
      await expect(layer).toContainText("경보 · 96");
      await button(layer, "30일").click();
      await expect(layer).toContainText("1회 측정");
      await nav("알림");
      await expect(layer).toContainText("스택 계산 경보 · 조건 충족");
      await close();
      await expect(page.locator(".home-tile")).toHaveCount(2);
      await button(page, "기록과 자동화 열기").click();
      await button(layer, "스택 계산 경보 삭제").click();
      await button(layer, "삭제 확인").click();
      await expect(layer).toContainText("측정 규칙과 기록을 삭제했습니다.");
      await close();
      await expect(page.locator(".home-tile")).toHaveCount(1);
    } finally {
      for (const p of (await get(page, "hub/feed")).probes.filter((p) => p.config.widget === budget))
        await page.request.delete("/api/hub/probes/" + p.id, { headers });
      await put(page, "dashboard/bookmarks", {
        revision: (await get(page, "dashboard/bookmarks")).revision,
        tiles: grid.tiles,
      });
      await put(page, "dashboard/layout", {
        ...existing,
        revision: (await get(page, "dashboard/layout")).revision,
      });
    }
  });
  test("dock center folders, live transfer, theme, app and service plugins", async ({ page }) => {
    const layer = page.locator("dialog.hub-center");
    const nav = (name) => button(layer.locator("nav"), name).click();
    const close = () => button(layer, "독 센터 닫기").click();
    await page.goto("/");
    await button(page, "독 센터").click();
    await nav("북마크");
    await layer.locator(".hc-list input").first().check();
    await layer.getByLabel("폴더 이름").fill("Test folder");
    await button(layer, "폴더 만들기").click();
    await expect(layer).toContainText("Test folder · 1개");
    await close();
    await page.locator(".hub-folder").first().click();
    await expect(layer.locator(".hc-link")).toHaveCount(1);
    await page.mouse.click(8, 8);
    await expect(layer).toHaveCount(0);
    await button(page, "독 센터").click();
    await nav("전송");
    await layer.getByRole("textbox", { name: "메모", exact: true }).fill("test-transfer");
    await button(layer, "보내기").click();
    await expect(layer).toContainText("보냈습니다.");
    await nav("알림");
    await expect(layer).toContainText("test-transfer");
    await expect(layer.locator(".hc-live")).toContainText("실시간");
    await page.request.post("/api/hub/send", {
      headers,
      data: { message: "stream test", url: "https://example.test/" },
    });
    await expect(layer.locator('a[href="https://example.test/"]').first()).toBeVisible({ timeout: 12000 });
    await nav("테마");
    await layer.getByLabel("강조",{exact:true}).fill("#a23bde");
    await button(layer, "색상 저장").click();
    await expect(layer).toContainText("저장했습니다.");
    await nav("플러그인");
    for (const example of ["앱", "서비스"]) {
      await button(layer, example + " 예시").click();
      await button(layer, "플러그인 설치").click();
      await expect(layer.getByText("내 " + example, { exact: true })).toBeVisible();
    }
    await button(layer, "연결").click();
    await expect(layer.getByLabel("JSON 데이터 경로")).toHaveValue("data.value");
    await close();
    await page.reload();
    await button(page, "앱").click();
    await expect(page.locator(".hub-apps a")).toHaveAttribute("href", "https://example.org/");
    expect(
      await page.evaluate(() => globalThis.document.documentElement.style.getPropertyValue("--accent")),
    ).toBe("#a23bde");
    await page.setViewportSize({ width: 390, height: 844 });
    await button(page, "독 센터").click();
    await nav("상태");
    await fit(page);
  });
});

test("rapid dock navigation restarts both tab slides and commits the last top selection", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await button(page, "myself 탭").waitFor();
  const measure = await page.evaluate(async () => {
    const doc = globalThis.document;
    const click = (name) => doc.querySelector('[aria-label="' + name + ' 탭"]').click();
    const tick = () => new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
    const slides = () =>
      doc.getAnimations().filter((a) => ["panel-enter", "panel-leave"].includes(a.animationName));
    click("dev");
    await tick();
    await tick();
    for (const a of slides()) a.currentTime = 170;
    click("chill");
    await tick();
    const middle = slides().map((a) => [a.animationName, a.currentTime]);
    click("dev");
    await tick();
    const last = slides().map((a) => [a.animationName, a.currentTime]);
    return [middle, last];
  });
  for (const pair of measure) {
    expect(pair.map((a) => a[0]).sort()).toEqual(["panel-enter", "panel-leave"]);
    expect(Math.max(...pair.map((a) => a[1]))).toBeLessThan(130);
  }
  await expect(page.locator(".startpage-content[inert]")).toHaveCount(0);
  await expect(button(page, "dev 탭")).toHaveAttribute("aria-current", "page");
  for (const sequence of [
    [1, 2, 3, 0],
    [3, 2, 0, 1],
    [1, 2, 0, 3],
    [3, 0, 2, 1, 0],
  ]) {
    await page.evaluate(async (seq) => {
      for (const i of seq) {
        globalThis.document.querySelectorAll(".dock-topbar .dock-views button")[i].click();
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
    }, sequence);
    await expect(page.locator(".dock-topbar .dock-views button").nth(sequence.at(-1))).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator("html")).not.toHaveAttribute("data-dock-shift", /./);
    await expect(page.locator(".startpage-content")).toHaveCount(1);
  }
  await expect(page.locator(".startpage-content")).toHaveCSS("transform", "none");
  for (const native of [true, false]) {
    await page.evaluate(async (useNative) => {
      const doc = globalThis.document;
      if (!useNative) doc.startViewTransition = undefined;
      const menus = doc.querySelectorAll(".dock-topbar .dock-views button");
      menus[3].click();
      menus[1].click();
      await new Promise((resolve) => setTimeout(resolve, 65));
      doc.querySelector('[aria-label="chill 탭"]').click();
      menus[2].click();
      doc.querySelector('[aria-label="myself 탭"]').click();
    }, native);
    await expect(button(page, "myself 탭")).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".dock-topbar .dock-views button").first()).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator("html")).not.toHaveAttribute("data-dock-shift", /./);
    await expect(page.locator(".startpage-content")).toHaveCount(1);
    await expect(page.locator(".startpage-content")).toHaveCSS("transform", "none");
    await expect(page).not.toHaveURL(/app=/);
  }
});

test("dock expansion manages tags, inspection, smart collection, clips and split apps", async ({ page }) => {
  await page.goto("/");
  const center = page.locator("dialog.hub-center"),
    link = page.locator(".startpage-category a").first();
  const open = async (name) => {
    await button(page, "독 센터").click();
    await button(center.locator("nav"), name).click();
  };
  const close = () => button(center, "독 센터 닫기").click();
  const expand = (label) => center.locator("summary").filter({ hasText: label }).first().click();
  await link.click({ button: "right" });
  await button(page, "서비스 상세 · 태그").click();
  await center.getByLabel("태그", { exact: true }).fill("서버, 통합시험");
  await center.getByLabel("관련 메모").fill("메모 테스트");
  await button(center, "태그와 메모 저장").click();
  await expect(center.getByRole("status")).toBeVisible();
  await close();
  await button(page, "검색 열기").click();
  await page.getByLabel("검색어", { exact: true }).fill("#통합시험");
  await expect(page.getByRole("button", { name: "독에서 위치 보기" })).toHaveCount(1);
  await page.getByLabel("검색어", { exact: true }).fill("!yt 재생");
  await expect(page.getByRole("option", { name: /YouTube에서 검색/ })).toHaveAttribute("href", /youtube.com/);
  await page.keyboard.press("Escape");
  await open("북마크");
  await expand("태그 · 스마트");
  await center.getByLabel("카테고리 이름").fill("업무용 링크");
  await center.getByLabel("태그 조건").fill("통합시험");
  await button(center, "스마트 카테고리 추가").click();
  await expect(button(center, "업무용 링크 · 1")).toBeVisible();
  await expand("임시 보관함");
  await center.getByLabel("임시 보관 내용").fill("텍스트 테스트");
  await button(center, "보관").click();
  await expect(center.getByText("텍스트 테스트", { exact: true })).toBeVisible();
  await close();
  await button(page, "스마트 카테고리").click();
  await button(center, "업무용 링크 · 1").click();
  await expect(center.locator("a")).toHaveCount(1);
  const zip = await page.request.get("/api/hub/extension");
  expect(zip.status()).toBe(200);
  expect((await zip.body()).subarray(0, 2).toString()).toBe("PK");
  await page.goto("/?app=wiki");
  await button(page, "화면 분할").click();
  await page.getByLabel("함께 열 앱").selectOption("habits");
  await expect(page.locator('.dock-pair .ws[data-tool="habits"]')).toBeVisible();
  await expect(page.locator('.dock-pair .ws[data-tool="wiki"]')).toBeVisible();
  const divider = page.getByRole("separator", { name: "앱 분할 비율" });
  await divider.press("ArrowLeft");
  await expect(divider).toHaveAttribute("aria-valuenow", "45");
  await button(page, "분할 닫기").click();
  await expect(page.locator(".dock-pair .ws")).toHaveCount(1);
});

test("dock expansion stores workflows, assets, macros and previews reports", async ({ page }) => {
  const getState = async () => (await page.request.get("/api/hub")).json();
  const { settings } = await getState();
  const channels = await (await page.request.get("/api/hub/channels")).json();
  let issued = false;
  try {
    await page.goto("/");
    const hub = page.locator("dialog.hub-center");
    const go = (name) => button(hub.locator("nav"), name).click();
    const expand = (label) => hub.locator("summary").filter({ hasText: label }).first().click();
    await button(page, "독 센터").click();
    await go("운영");
    await expand("서버 자산");
    await hub.getByLabel("자산 이름").fill("Lab NAS");
    await hub.getByLabel("평균 소비전력(W)").fill("125");
    await button(hub, "자산 저장").click();
    await expect(hub.locator(".asset-tree")).toContainText("Lab NAS");
    await expand("운영 보고서 · 용량 예측 · 전력");
    await expect(hub.getByText(/합계 21 kWh/)).toBeVisible();
    await expand("도메인 · DNS");
    await hub.getByLabel("도메인", { exact: true }).fill("example.test");
    await hub.getByLabel("등록 만료일").fill("2028-01-01");
    await button(hub, "도메인 저장").click();
    await expect(hub.getByText("example.test", { exact: true })).toBeVisible();
    await go("자동화");
    await expand("조건과 동작");
    await hub.getByLabel("자동화 이름").fill("검사 규칙");
    await hub.getByLabel("수신 웹훅 활성 상태").check();
    await hub.getByLabel("중요 할 일 추가").check();
    await button(hub, "자동화 저장").click();
    await expect(hub.getByText("검사 규칙", { exact: true })).toBeVisible();
    await expand("알림 채널");
    if (!channels.connected.includes("hook")) {
      await button(hub, "수신 키 발급").click();
      await expect(hub.getByLabel("한 번만 표시되는 수신 키")).toHaveValue(/.{32}/);
      issued = true;
    }
    await go("세션");
    await expand("실행 매크로");
    await hub.getByLabel("매크로 이름").fill("문서 열기");
    await hub.getByLabel("대상", { exact: true }).selectOption("wiki");
    await button(hub, "단계 추가").click();
    await button(hub, "매크로 저장").click();
    await button(hub, "실행").click();
    await expect(page.locator(".ws[data-tool=wiki]")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await button(page, "독 센터").click();
    for (const label of ["북마크", "전송", "테마", "세션", "자동화", "운영"]) {
      await go(label);
      await hub.locator(".hc-content>details").evaluateAll((ds) => ds.forEach((d) => (d.open = true)));
      await page.waitForTimeout(90);
      expect(
        await hub.locator(".hc-content").evaluate((el) => el.scrollWidth - el.clientWidth),
        label,
      ).toBeLessThan(3);
    }
  } finally {
    if (issued)
      expect((await page.request.put("/api/hub/channels/hook", { headers, data: {} })).ok()).toBeTruthy();
    const { revision } = await getState();
    const res = await page.request.put("/api/hub", { headers, data: { revision, settings } });
    expect(res.ok()).toBeTruthy();
  }
});

test("dock expansion shares selected links and syncs encrypted notes without overwriting conflicts", async ({
  page,
  browser,
}) => {
  const layout = async () => (await page.request.get("/api/dashboard/layout")).json();
  const save = async (data) => {
    const result = await page.request.put("/api/dashboard/layout", { headers, data });
    expect(result.ok(), await result.text()).toBeTruthy();
    return result.json();
  };
  const existing = await layout();
  const added = {
    title: "오프라인 시험",
    widget_type: "personal.note",
    layout: { x: 0, y: 4, w: 4, h: 3 },
    config: { text: "첫 비공개 메모" },
  };
  const find = (data) => data.widgets.find((w) => w.title === added.title);
  await save({ ...existing, widgets: [...existing.widgets, added] });
  const visitor = await browser.newPage();
  try {
    await page.goto("/");
    const hub = page.locator("dialog.hub-center");
    await button(page, "독 센터").click();
    await button(hub.locator("nav"), "전송").click();
    const summary = (name) => hub.locator("summary").filter({ hasText: name });
    const pick = summary("읽기 전용 대시보드 공유");
    await pick.click();
    const publish = pick.locator("..");
    await publish.locator(".hc-list input").first().check();
    await button(publish, "공유 주소 만들기").click();
    const input = publish.locator("input[readonly]");
    await expect(input).toBeVisible();
    await visitor.goto(await input.inputValue());
    await expect(visitor.locator(".shared-page a")).toHaveCount(1);
    await expect(visitor.locator("body")).not.toContainText("첫 비공개 메모");
    await button(publish, "공유 해제").click();
    await expect(input).toHaveCount(0);
    await visitor.reload();
    await expect(visitor.locator("body")).toContainText("만료된 방문자 화면입니다.");
    await summary("오프라인 북마크와 메모").click();
    const pass = "browser-local-test-password";
    await hub.getByLabel(/사본 비밀번호/).fill(pass);
    await button(hub, "암호화 사본 저장").click();
    await expect(hub.getByText("오프라인 창 열기", { exact: false })).toBeVisible();
    const vault = await page.evaluate(() => globalThis.localStorage.getItem("dock:vault:/"));
    expect(vault).toBeTruthy();
    expect(vault).not.toContain("첫 비공개 메모");
    await page.goto("/offline.html");
    await page.context().setOffline(true);
    await page.getByLabel("사본 비밀번호").fill(pass);
    await button(page, "잠금 해제").click();
    await expect(page.locator("#links a").first()).toBeVisible();
    const note = page.getByLabel(added.title);
    await expect(note).toHaveValue("첫 비공개 메모");
    await note.fill("오프라인 수정");
    await button(page, "이 기기에 저장").click();
    await expect(page.locator("#message")).toContainText("저장했습니다");
    await page.context().setOffline(false);
    await expect(page.locator("#message")).toContainText("저장 1건");
    const current = await layout();
    expect(find(current).config.text).toBe("오프라인 수정");
    find(current).config.text = "다른 기기 수정";
    await save(current);
    await note.fill("내 변경");
    await button(page, "변경 사항 동기화").click();
    await expect(page.locator("#message")).toContainText("충돌 1건");
    await expect(note).toHaveValue("내 변경");
    await note.fill("");
    await button(page, "변경 사항 동기화").click();
    await expect(page.locator("#message")).toContainText("빈 메모 1건");
    expect(find(await layout()).config.text).toBe("다른 기기 수정");
  } finally {
    await visitor.close();
    await page.context().setOffline(false);
    await save({ ...existing, revision: (await layout()).revision });
  }
});

test.describe("connected dock", () => {
  test.setTimeout(65000);
  const center = (page) => page.locator("dialog.hub-center");
  const go = (page, label) => button(center(page).locator("nav"), label).click();
  const section = (page, name) => center(page).locator("summary").filter({ hasText: name }).first();
  const open = async (page, label) => {
    await button(page, "독 센터").click();
    await go(page, label);
  };
  const close = (page) => button(center(page), "독 센터 닫기").click();
  const get = async (page, path) => (await page.request.get("/api/" + path)).json();
  const put = async (page, path, data) => {
    const result = await page.request.put("/api/" + path, { headers, data });
    expect(result.status(), await result.text()).toBe(200);
    return result.json();
  };
  const restore = async (page, settings) =>
    put(page, "hub", { revision: (await get(page, "hub")).revision, settings });
  test("lab live swipe tracks pointer and releases without jumping",async({page})=>{
    await page.emulateMedia({reducedMotion:"no-preference"})
    await page.goto("/")
    const dock=page.locator(".startpage-panel"),art=dock.locator(".startpage-art").first()
    await expect(art).toBeVisible()
    const box=await art.boundingBox()
    const start=box.x+box.width*.8,y=box.y+box.height*.45
    const step=async dx=>page.mouse.move(start+dx,y,{steps:6})
    await step(0);await page.mouse.down()
    for(const dx of [-140,85,-48]){
      await step(dx)
      await expect.poll(async()=>Math.round((await art.boundingBox()).x-box.x)).toBe(dx)
      await expect(dock.locator(".startpage-content[inert]")).toHaveCount(1)
    }
    await step(-15)
    await page.mouse.up()
    await expect(dock.locator(".startpage-content[inert]")).toHaveCount(0)
    await expect(button(page,"myself 탭")).toHaveAttribute("aria-current","page")
    await step(0);await page.mouse.down();await step(-196);await page.mouse.up()
    await expect(button(page,"dev 탭")).toHaveAttribute("aria-current","page")
    await expect(dock.locator(".startpage-content[inert]")).toHaveCount(0)
    await expect.poll(async()=>Math.round((await art.boundingBox()).x-box.x)).toBe(0)
  })
  test("lab grid designer, persisted dashboard, widgets and visibility",async({page})=>{
    const desk=await get(page,"hub/forge")
    try{
      await page.goto("/")
      await open(page,"대시보드")
      const hub=center(page)
      await button(hub,"대시보드 만들기").click()
      await hub.getByLabel("대시보드 이름").fill("테스트 스튜디오")
      await section(page,"위젯 갤러리").click()
      await button(hub,"위젯 제작기 2.0 추가").click()
      await section(page,"위젯 갤러리").click()
      const cell=hub.locator(".wb-cell").first()
      await button(cell,"편집").click()
      await button(cell,"원본 추가").click()
      await cell.getByLabel("데이터 변환식").fill("A+B")
      await expect(cell.locator(".lab-face strong")).toContainText("95")
      await cell.locator(".lab-face").first().click()
      await button(cell,"복사").click()
      await button(cell,"붙여넣기").click()
      await expect(cell.locator(".lab-face")).toHaveCount(5)
      await button(cell,"완료").click()
      await button(hub,"대시보드 저장").click()
      await expect(button(hub,"북마크에 배치")).toBeVisible()
      await expect(hub.locator(".wb-cell").first().locator(".lab-face")).toHaveCount(5)
      await go(page,"배치")
      await section(page,"전역 변수").click()
      await hub.getByPlaceholder("영문 이름 · host").fill("host")
      await hub.getByPlaceholder("값",{exact:true}).fill("nas")
      await button(hub,"변수 저장").click()
      await expect(hub.getByText("{host}",{exact:true})).toBeVisible()
      await section(page,"기능 표시 설정").click()
      await hub.getByLabel("전역 변수",{exact:true}).uncheck()
      await expect(hub.locator("summary").filter({hasText:"전역 변수"})).toHaveCount(0)
      await page.setViewportSize({width:390,height:844})
      await go(page,"운영")
      await section(page,"자동 백업과 보관").click()
      await expect(button(hub,"예약 저장")).toBeVisible()
      await expect.poll(()=>hub.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThan(3)
    }finally{await put(page,"hub/forge",{...desk,revision:(await get(page,"hub/forge")).revision})}
  })
  test("lab quick entry, search, cross-device writing and diagnostics",async({page})=>{
    await page.goto("/")
    const hub=center(page)
    await open(page,"자료")
    await section(page,"빠른 입력").click()
    await hub.getByLabel("빠른 입력",{exact:true}).fill("내일 오후 3시 서버 점검")
    await expect(hub.getByLabel("저장할 제목")).toHaveValue("서버 점검")
    await expect(hub.locator('input[type=time]').first()).toHaveValue("15:00")
    await section(page,"기기 간 초안").click()
    const before=await get(page,"hub/lab/draft")
    const message="test handoff "+Date.now()
    await hub.getByLabel("이어서 작성할 내용").fill(message)
    await button(hub,"계정에 저장").click()
    await expect.poll(async()=>(await get(page,"hub/lab/draft")).body).toBe(message)
    await put(page,"hub/lab/draft",{revision:(await get(page,"hub/lab/draft")).revision,body:before.body||""})
    await go(page,"상태")
    await section(page,"저장량과 위젯 성능").click()
    await expect(button(hub,"통계 갱신")).toBeVisible()
    await go(page,"템플릿")
    await section(page,"구성 패키지").click()
    await expect(button(hub,"구성 패키지 내려받기")).toBeVisible()
  })
  test("workbench widget wiring, independent view and command search", async({page})=>{
    const d = await get(page, "dashboard/layout")
    const grid = await get(page,"dashboard/bookmarks")
    const pair = ["왼쪽 검색","오른쪽 검색"].map((title,i)=>({widget_type:"hub.view",title,config:{source:"links"},layout:{x:i*6,y:0,w:6,h:5}}))
    try{
      const result=await put(page,"dashboard/layout",{...d,widgets:[...d.widgets,...pair]})
      const saved=pair.map(p=>result.widgets.find(w=>w.title===p.title))
      await put(page,"dashboard/bookmarks",{revision:grid.revision,tiles:saved.map(w=>({...w.layout,i:"widget-"+w.id}))})
      await page.goto("/")
      const left=button(page,"왼쪽 검색 위젯 상세"),right=button(page,"오른쪽 검색 위젯 상세")
      await expect(right).toBeVisible()
      await left.dragTo(right)
      await button(page.locator(".at-confirm"),"확인").click()
      await expect.poll(async()=> (await get(page,"dashboard/layout")).widgets.find(w=>w.id===saved[1].id).config.receive).not.toBe("")
      await page.reload()
      await expect(left).toBeVisible()
      await right.click()
      await expect(center(page)).toContainText("변경 이력")
      await close(page)
      await button(page,"검색 열기").click()
      await page.getByRole("combobox",{name:"검색어"}).fill("시스템 자가진단")
      await page.locator(".portal-search-row").filter({hasText:"시스템 자가진단"}).first().click()
      await expect(button(center(page),"최근 결과 다시 읽기")).toBeVisible()
      await close(page)
      if(await page.evaluate(()=>"documentPictureInPicture" in globalThis)){
        await button(page,"왼쪽 검색 새 창").click()
        await expect.poll(()=>page.evaluate(()=>globalThis.documentPictureInPicture.window?.document.querySelector(".fg-view")!=null)).toBe(true)
        await page.evaluate(()=>globalThis.documentPictureInPicture.window.close())
      }
    }finally{
      await put(page,"dashboard/bookmarks",{revision:(await get(page,"dashboard/bookmarks")).revision,tiles:grid.tiles})
      await put(page,"dashboard/layout",{...d,revision:(await get(page,"dashboard/layout")).revision})
    }
  })
  test("workbench dashboard editor, dock summary and mobile detail", async ({ page }) => {
    const old = await get(page, "hub/forge"), layout = await get(page,"dashboard/layout"), grid = await get(page,"dashboard/bookmarks")
    try {
      await page.goto("/")
      await open(page,"대시보드")
      const hub=center(page)
      await button(hub,"대시보드 만들기").click()
      await hub.getByLabel("대시보드 이름").fill("통합 관제")
      await hub.getByLabel("패널 종류").selectOption("memo")
      await button(hub,"패널 추가").click()
      await button(hub.locator(".wb-cell").first(),"편집").click()
      await hub.getByPlaceholder("메모",{exact:true}).fill("점검 대상")
      await button(hub,"완료").click()
      await hub.getByLabel("메모 드래그").dragTo(hub.locator(".wb-cell").nth(1))
      await expect(hub.locator(".wb-cell").nth(1)).toContainText("점검 대상")
      await button(hub,"대시보드 저장").click()
      await button(hub,"북마크에 배치").click()
      await button(page.locator("form.fg"),"위젯 추가").click()
      await expect(page.locator(".home-tile .wb-summary")).toContainText("통합 관제")
      await page.reload()
      await page.locator(".home-tile .wb-summary button").click()
      await expect(hub.locator(".wb-grid")).toContainText("점검 대상")
      await page.setViewportSize({width:390,height:844})
      await fit(page)
      await expect.poll(()=>hub.evaluate(d=>d.scrollWidth-d.clientWidth)).toBeLessThanOrEqual(1)
      await go(page,"상태")
      await section(page,"시스템 자가진단").click()
      await button(hub,"최근 결과 다시 읽기").click()
      await go(page,"운영")
      await section(page,"Compose 프로젝트").click()
      await expect(hub).toContainText("연결")
    } finally {
      await put(page,"dashboard/bookmarks",{revision:(await get(page,"dashboard/bookmarks")).revision,tiles:grid.tiles})
      await put(page,"dashboard/layout",{...layout,revision:(await get(page,"dashboard/layout")).revision})
      await put(page,"hub/forge",{...old,revision:(await get(page,"hub/forge")).revision})
    }
  })
  test("workbench form fields, CSV, chart, sharing and recovery",async({page})=>{
    const old=await get(page,"hub/forge")
    try {
      await page.goto("/")
      await open(page,"내 앱")
      const hub=center(page)
      await button(hub,"장비 대장").click()
      await button(hub,"장비 열 삭제").click()
      await expect(hub.getByLabel("금액 옵션")).toHaveValue("A*B")
      await section(page,"입력 폼 디자인").click()
      await hub.getByPlaceholder("입력 도움말").first().fill("금액 입력")
      await button(hub,"구조 저장").click()
      await button(hub,"CSV · Excel").click()
      await hub.locator("input[type=file]").setInputFiles({name:"data.csv",mimeType:"text/csv",buffer:Buffer.from("단가,수량\n30,4")})
      await button(hub,"1행 추가").click()
      await expect(hub.locator("table")).toContainText("120")
      await button(hub,"차트와 통계").click()
      await expect(hub.locator(".wb-bar")).toContainText("30")
      await button(hub,"공유 설정").click()
      await expect(hub.getByPlaceholder("상대 계정 이름")).toBeVisible()
      await button(hub,"목록").click()
      await section(page,"삭제한 위젯 복원").click()
      await expect(hub.getByText("장비 대장 · 0행 복원").first()).toBeVisible()
    } finally {
      await put(page,"hub/forge",{...old,revision:(await get(page,"hub/forge")).revision})
    }
  })
  test("forge builder persists formulas, exposes a dock widget and a personal footer action",async({page})=>{
    const old=await get(page,"hub/forge"), layout=await get(page,"dashboard/layout"), grid=await get(page,"dashboard/bookmarks")
    try{
      await page.goto("/")
      await open(page,"내 앱")
      const hub=center(page)
      await button(hub,"장비 대장").click()
      await button(hub,"구조 저장").click()
      await button(hub,"기록 추가").click()
      await hub.getByLabel("장비",{exact:true}).fill("서버 01")
      await hub.getByLabel("단가",{exact:true}).fill("120")
      await hub.getByLabel("수량",{exact:true}).fill("3")
      await button(hub,"기록 저장").click()
      await expect(hub.locator("table")).toContainText("360")
      await button(hub,"카드").click()
      await expect(hub.locator(".fg-record")).toContainText("서버 01")
      await button(hub,"북마크에 배치").click()
      const form=page.locator("form.fg")
      await expect(form.locator(".fg-view")).toContainText("서버 01")
      await button(form,"커스텀 위젯 만들기").click()
      await expect(page.locator(".canvas-cell").first()).toContainText("서버 01")
      await button(page.locator(".canvas-form"),"이전").click()
      await button(form,"위젯 추가").click()
      await expect(page.locator(".home-tile .fg-view")).toContainText("360")
      await page.reload()
      await expect(page.locator(".home-tile .fg-view")).toContainText("서버 01")
      await open(page,"배치")
      await section(page,"하단바 버튼과 화면 공유").click()
      await hub.getByLabel("버튼 대상").selectOption({label:"장비 대장"})
      await hub.getByPlaceholder("버튼 이름").fill("자산 기록")
      await button(hub,"하단바에 추가").click()
      await expect(page.locator("footer").getByText("자산 기록")).toBeAttached()
      await close(page)
      await button(page,"자산 기록").click()
      await expect(hub).toContainText("금액 합계 360")
    }finally{
      await put(page,"dashboard/bookmarks",{revision:(await get(page,"dashboard/bookmarks")).revision,tiles:grid.tiles})
      await put(page,"dashboard/layout",{...layout,revision:(await get(page,"dashboard/layout")).revision})
      await put(page,"hub/forge",{...old,revision:(await get(page,"hub/forge")).revision})
    }
  })
  test("forge flow simulation, execution, browser files and mobile navigation",async({page})=>{
    const base=await get(page,"hub/graphs")
    try{
      await page.goto("/")
      await open(page,"자동화")
      const hub=center(page)
      await section(page,"시각적 자동화").click()
      await button(hub,"흐름 만들기").click()
      await expect(hub.getByLabel("변수 이름")).toHaveValue("value")
      await button(hub,"모의 실행").click()
      await expect(hub.locator(".fg ol")).toContainText("기준 초과 · 90")
      await button(hub,"저장 전 검토").click()
      await button(hub,"흐름 저장").click()
      await hub.getByLabel("실행 입력값").fill("98")
      await button(hub,"실행").first().click()
      await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
      await expect(hub.locator("summary").filter({hasText:"새 흐름 · 완료"}).first()).toBeVisible()
      await go(page,"자료")
      await section(page,"사진 앨범").click()
      await hub.locator('input[type="file"]').first().setInputFiles({name:"forge.txt",mimeType:"text/plain",buffer:Buffer.from("가져온 자료")})
      await button(hub,"계정으로 보내기").click()
      await hub.locator("summary").filter({hasText:"계정 보관함"}).click()
      await button(hub,"이 기기로 가져오기").first().waitFor()
      await button(hub,"계정 사본 삭제").first().click()
      await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
      await button(hub,"forge.txt").click()
      await button(hub,"텍스트 보기").click()
      await expect(hub.getByLabel("문서 본문")).toHaveValue("가져온 자료")
      await page.setViewportSize({width:390,height:844})
      await page.reload()
      await open(page,"자료")
      await section(page,"사진 앨범").click()
      await expect(button(hub,"forge.txt")).toBeVisible()
      await expect.poll(()=>hub.evaluate(d=>d.scrollWidth<=d.clientWidth+1)).toBe(true)
      await go(page,"운영")
      await section(page,"가용률 목표").click()
      await expect(hub).toContainText("장애 시점 재생")
      await go(page,"AI")
      await expect(button(hub,"흐름 설계")).toBeVisible()
    }finally{await put(page,"hub/graphs",{...{graphs:base.graphs},revision:(await get(page,"hub/graphs")).revision})}
  })
  test("account version recovery and remote navigation work across two windows",async({page})=>{
    const original=await get(page,"workspace/kanban")
    const row={id:"previous-release",title:"저장 시점",body:"내용",project:"독",stage:"대기",due:""}
    const controller=await page.context().newPage()
    try{
      const saved=await put(page,"workspace/kanban",{revision:original.revision,records:[row]})
      await put(page,"workspace/kanban",{revision:saved.revision,records:[]})
      await page.goto("/")
      await open(page,"배치")
      const hub=center(page)
      await section(page,"앱과 위젯 버전 복원").click()
      await hub.getByLabel("복원 대상",{exact:true}).selectOption("app/kanban")
      await hub.getByLabel("저장 시각",{exact:true}).selectOption({index:1})
      await expect(hub.locator("pre").first()).toContainText("저장 시점")
      const done=write(page,"kanban")
      await button(hub,"이 버전 복원").click()
      await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
      expect((await done).status()).toBe(200)
      expect((await get(page,"workspace/kanban")).records[0].title).toBe(row.title)
      await go(page,"세션")
      await section(page,"모바일 리모컨").click()
      await hub.getByLabel("기기 이름",{exact:true}).fill("테스트 수신기")
      await button(hub,"이 창에서 수신 허용").click()
      await close(page)
      await controller.setViewportSize({width:390,height:844})
      await controller.goto("/")
      await open(controller,"세션")
      await section(controller,"모바일 리모컨").click()
      await center(controller).getByLabel("원격 기기",{exact:true}).selectOption({label:"테스트 수신기"})
      await button(center(controller),"위젯").click()
      await expect(button(page.locator(".dock-views"),"위젯")).toHaveAttribute("aria-pressed","true")
      await fit(controller)
    }finally{
      await controller.close()
      await put(page,"workspace/kanban",{revision:(await get(page,"workspace/kanban")).revision,records:original.records})
    }
  })
  test("independent modules share the existing dock and assistant permissions",async({page})=>{
    const prev=await get(page,"hub/ai")
    const before=await get(page,"hub/studio")
    const widgetBefore=await get(page,"dashboard/layout")
    const grid=await get(page,"dashboard/bookmarks")
    const link=(await get(page,"portal")).tabs[0].categories[0].links[0]
    const layout={x:0,y:0,w:6,h:5}
    const blocks=[{kind:"text",label:"Overview",content:"Overview body",page:"summary",jump:"stats"},{kind:"text",label:"Stats",content:"a|b",format:"table",page:"stats",action:"refresh"}]
    try{
      const saved=await put(page,"dashboard/layout",{...widgetBefore,widgets:[...widgetBefore.widgets,{widget_type:"custom.canvas",title:"페이지 예시",layout,config:{blocks}}]})
      const key=saved.widgets.find(w=>w.title==="페이지 예시").id
      await put(page,"dashboard/bookmarks",{revision:grid.revision,tiles:[{...layout,i:"widget-"+key}]})
      await put(page,"hub/studio",{...before,bindings:{[link.id]:{server:"ci",field:"running"}}})
      await page.route("**/api/hub/feed", async route=>{
        const response=await route.fetch(),feed=await response.json()
        feed.services.push({id:"ai",provider:"ollama",name:"Local AI"},{id:"ci",provider:"jenkins",name:"작업 서버"})
        await route.fulfill({response,json:feed})
      })
      await page.route("**/api/integrations/jenkins/ci/refresh",r=>r.fulfill({json:{metrics:{running:13},details:[]}}))
      await page.route("**/api/hub/remote/ai",r=>r.fulfill({json:{items:["model-a"]}}))
      await page.route("**/api/hub/ai/ask",r=>r.fulfill({json:{text:"검증용 답변",usage:{input:12,output:4,cost:null}}}))
      await page.goto("/")
      await expect(page.locator(".dock-live").first()).toContainText("13")
      const tile=page.locator(".home-tile").filter({hasText:"페이지 예시"}).first()
      await expect(tile).toContainText("Overview body")
      await button(tile,"stats →").click({timeout:6000})
      await expect(tile.locator("td")).toHaveCount(2)
      await button(page,"AI 비서").click()
      await center(page).getByLabel("질문",{exact:true}).fill("상태를 알려줘")
      await button(center(page),"Local AI에 전송").click()
      await expect(center(page)).toContainText("검증용 답변")
      await go(page,"세션")
      await section(page,"기기 간 클립보드").click()
      await center(page).getByPlaceholder("다른 기기로 보낼 내용").fill("교환 검증")
      await button(center(page),"보내기").first().click()
      await expect(center(page).locator(".bridge-copy")).toContainText("교환 검증")
      await go(page,"운영")
      await section(page,"통합 운영").click()
      await section(page,"홈랩 문서 생성").click()
      await expect(center(page)).toContainText("# 내 홈랩")
      await go(page,"배치")
      await section(page,"앱과 위젯 버전 복원").click()
      await center(page).getByLabel("복원 대상",{exact:true}).selectOption("app/kanban")
      await close(page)
      await fit(page)
    }finally{
      await put(page,"hub/ai",prev.settings)
      await put(page,"hub/studio",{...before,revision:(await get(page,"hub/studio")).revision})
      await put(page,"dashboard/bookmarks",{revision:(await get(page,"dashboard/bookmarks")).revision,tiles:grid.tiles})
      await put(page,"dashboard/layout",{...widgetBefore,revision:(await get(page,"dashboard/layout")).revision})
    }
  })
  test("surface hover previews every linked server and restores the common selection", async ({page})=>{
    const grid=await get(page,"dashboard/bookmarks")
    const old=await get(page,"dashboard/layout")
    const {settings}=await get(page,"hub")
    const link=(await get(page,"portal")).tabs[0].categories[0].links[0]
    const layout={x:0,y:0,w:6,h:4}
    const saved=await put(page,"dashboard/layout",{...old,widgets:[...old.widgets,{widget_type:"personal.note",title:"임시 카드",layout,config:{text:"기본"}}]})
    const key=saved.widgets.find(w=>w.title==="임시 카드").id
    try{
      await put(page,"dashboard/bookmarks",{revision:grid.revision,tiles:[{...layout,i:"widget-"+key}]})
      const dynamic={[key]:{servers:["alpha","beta"],field:"cpu"}}
      await restore(page,{...settings,extra:{...settings.extra,dynamic,bindings:{[link.id]:["beta"]}}})
      await page.route("**/api/hub/feed",async route=>{
        const response=await route.fetch(),feed=await response.json()
        feed.services.push(...["alpha","beta"].map(id=>({name:id,id,provider:"beszel",error:false})))
        await route.fulfill({response,json:feed})
      })
      await page.route(/\/api\/integrations\/beszel\/[^/]+\/refresh(?:\?canvas_id=[^&]+)?$/,route=>route.fulfill({json:{metrics:{cpu:route.request().url().includes("alpha")?24:75},details:[]}}))
      await page.goto("/")
      const value=page.locator(".home-tile .surface-reading b")
      await expect(value).toHaveText(/24/)
      await page.locator('[data-usage="'+link.id+'"]').first().hover()
      await expect(value).toHaveText(/75/)
      await page.mouse.move(5,5)
      await expect(value).toHaveText(/24/)
      await page.getByLabel("위젯 공통 서버").selectOption("beta")
      await expect(value).toHaveText(/75/)
      const pop=page.context().waitForEvent("page")
      await button(page,"임시 카드 새 창").click()
      const win=await pop
      await expect(win.locator(".floating-dock")).toContainText("임시 카드")
      await win.close()
    }finally{
      await restore(page,settings)
      await put(page,"dashboard/bookmarks",{revision:(await get(page,"dashboard/bookmarks")).revision,tiles:grid.tiles})
      await put(page,"dashboard/layout",{...old,revision:(await get(page,"dashboard/layout")).revision})
    }
  })
  test("surface controls persist bindings and open apps independently", async ({page})=>{
    const {settings}=await get(page,"hub")
    try{
      await page.goto("/")
      await open(page,"테마")
      const hub=center(page)
      await section(page,"단축키 · 제스처").click()
      await hub.getByPlaceholder("Ctrl, Alt, ⌘ 조합 입력").press("Alt+Shift+KeyV")
      await hub.getByLabel("연결 대상",{exact:true}).selectOption("widgets")
      await button(hub,"입력 동작 저장").click()
      await expect(hub.locator("kbd").filter({hasText:"KeyV"})).toBeVisible()
      await button(hub,"화면 보호 켜기").click()
      await expect(page.locator(".surface-unlock")).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(page.locator(".surface-unlock")).toHaveCount(0)
      await page.keyboard.press("Alt+Shift+KeyV")
      await expect(button(page.locator(".dock-views"),"위젯")).toHaveAttribute("aria-pressed","true")
      await open(page,"배치")
      await section(page,"독립 창").click()
      await hub.getByLabel("앱 또는 위젯",{exact:true}).selectOption("wiki")
      const popup=page.context().waitForEvent("page")
      await button(hub,"독립 창 열기").click()
      const win=await popup
      await expect(win.locator('.floating-dock .ws[data-tool="wiki"]')).toBeVisible()
      await win.close()
    } finally {await restore(page,settings)}
  })
  test("surface review, calendar planner, operations, rooms and archive tools", async({page})=>{
    await page.goto("/")
    await open(page,"세션")
    const hub=center(page)
    await section(page,"빈 시간에").click()
    await expect(hub.getByLabel("소요 시간 (분)")).toBeVisible()
    await section(page,"공유 작업 공간").click()
    await hub.getByPlaceholder("새 공유 공간 이름").fill("공유 시험")
    await button(hub,"공간 만들기").click()
    await expect(button(hub,"공유 공간 저장")).toBeVisible()
    const room=(await get(page,"hub/rooms")).find(r=>r.title==="공유 시험")
    try{
      await hub.getByLabel("공유할 항목",{exact:true}).selectOption({index:1})
      await button(hub,"목록에 반영").click()
      await button(hub,"공유 공간 저장").click()
      await expect.poll(async()=>(await get(page,"hub/rooms")).find(r=>r.key===room.key)?.entries.length).toEqual(1)
    }finally{
      const r=(await get(page,"hub/rooms")).find(r=>r.key===room.key)
      await page.request.delete("/api/hub/rooms/"+r.key+"?revision="+r.revision,{headers})
    }
    for(const [tab,names] of [["알림",["마지막 확인 이후","사용 통계"]],["운영",["서비스 자동 발견","연동 탐색","이력 비교","연쇄 장애","서버 랙 배치","월 운영 비용"]],["전송",["통합 파일 검색"]],["북마크",["웹 페이지 변경 비교"]],["배치",["공통 서버 · 북마크"]],["자동화",["문장으로 규칙"]]]){
      await go(page,tab)
      for(const name of names){
        const el=section(page,name)
        await el.click()
        await expect(el.locator("..")).toHaveAttribute("open","")
        await expect(hub.locator('[role="alert"]')).toHaveCount(0)
      }
    }
    await hub.getByLabel("조건 문장").fill("서버 메모리가 90% 이상으로 5분 지속되면 알려줘")
    await expect(hub.getByText(/90 이상 · 5분 지속/)).toBeVisible()
  })
  test("search opens the right wiki document, then returns from project and reading history", async ({
    page,
  }) => {
    const initial = await get(page, "workspace/wiki");
    const { settings } = await get(page, "hub");
    const row = { title: "문서 시험", section: "독", body: "위키검색단어", id: "bridgeDoc" };
    await put(page, "workspace/wiki", {
      revision: initial.revision,
      records: [
        { ...row, title: "첫 문서", id: "before", body: "[[문서 시험]]" },
        { ...row, body: row.body + "\n읽기 위치 시험".repeat(90) },
        ...initial.records,
      ],
    });
    try {
      await page.goto("/");
      await button(page, "검색 열기").click();
      await page.getByLabel("검색어", { exact: true }).fill(row.body);
      await page
        .locator(".bridge-search button.portal-search-row")
        .filter({ hasText: "문서 시험" })
        .click();
      await expect(page.locator(".ws-doc")).toContainText(row.body);
      await expect
        .poll(async () => (await get(page, "hub/continue")).some((x) => x.item === "bridgeDoc"))
        .toBe(true);
      const pane = page.locator(".startpage-main:has(.ws-doc)");
      await pane.evaluate((el) => (el.scrollTop = 300));
      await expect
        .poll(async () =>
          (await get(page, "hub/continue")).some((r) => r.item === "bridgeDoc" && r.offset === 300),
        )
        .toBe(true);
      await open(page, "세션");
      await section(page, "프로젝트 공간").click();
      await button(center(page), "프로젝트 만들기").click();
      await center(page).getByLabel("프로젝트 이름").fill("새 프로젝트");
      await center(page).getByRole("checkbox", { name: "개인 위키 · 문서 시험", exact:true }).check();
      await button(center(page), "프로젝트 저장").click();
      await section(page, "새 프로젝트").click();
      await expect(center(page).getByRole("button", { name: /문서 시험 ↗/ })).toBeVisible();
      await go(page, "북마크");
      await section(page, "개인 지식 그래프").click();
      await expect(center(page).locator(".knowledge-map line").first()).toBeAttached();
      await close(page);
      await button(page, "myself 탭").click();
      await open(page, "세션");
      await section(page, "다른 기기에서 이어하기").click();
      await center(page)
        .getByRole("button", { name: /문서 시험/ })
        .first()
        .click();
      await expect(page.locator(".ws-doc")).toContainText(row.body);
      await expect.poll(() => pane.evaluate((el) => el.scrollTop)).toBe(300);
    } finally {
      await put(page, "workspace/wiki", {
        revision: (await get(page, "workspace/wiki")).revision,
        records: initial.records,
      });
      await restore(page, settings);
    }
  });
  test("batch widget layout, templates, operating procedures, uptime chart and digest", async ({ page }) => {
    const { settings } = await get(page, "hub");
    const old = await get(page, "dashboard/bookmarks");
    const link = (await get(page, "portal")).tabs.flatMap((t) => t.categories.flatMap((c) => c.links))[0];
    const at = Math.floor(Date.now() / 1000);
    await page.route("**/api/hub/observations", (route) =>
      route.fulfill({
        json: {
          series: { metrics: [[at, { cpu: 42 }]] },
          monitors: { [link.id]: "monitor" },
          calendar: { monitor: { [at]: [4, 1, 40] } },
          probes: {},
          visits: {},
        },
      }),
    );
    await page.route("**/api/hub/feed", async (route) => {
      const res = await route.fetch(),
        feed = await res.json();
      feed.services.push({ id: "metrics", provider: "glances", name: "CPU 시험" });
      await route.fulfill({ response: res, json: feed });
    });
    await put(page, "dashboard/bookmarks", {
      revision: old.revision,
      tiles: [
        { i: "wiki", x: 0, y: 0, w: 3, h: 3 },
        { i: "music", x: 4, y: 4, w: 4, h: 4 },
      ],
    });
    try {
      await page.goto("/");
      await open(page, "배치");
      await section(page, "위젯 묶음").click();
      const hub = center(page);
      await hub.locator(".alignment-preview button").first().click();
      await hub.locator(".alignment-preview button").last().click();
      await button(hub, "가로 균등").click();
      await button(hub, "배치 적용").click();
      await expect.poll(async () => (await get(page, "dashboard/bookmarks")).tiles[1]?.x).toBe(6);
      await go(page, "템플릿");
      await section(page, "템플릿 가져오기").click();
      const template = {
        format: "CatppuccinDock.template/1",
        name: "가져온 템플릿",
        config: { blocks: [{ kind: "text", label: "내용", content: "공유 시험" }] },
      };
      await hub.getByLabel("템플릿 파일").setInputFiles({
        name: "test.json",
        mimeType: "application/json",
        buffer: globalThis.Buffer.from(JSON.stringify(template)),
      });
      await button(hub, "내 템플릿에 저장").click();
      await expect(button(hub, "가져온 템플릿 · JSON 다운로드")).toBeVisible();
      await go(page, "운영");
      await section(page, "가동률 달력").click();
      await expect(hub.locator(".uptime-grid button")).toHaveCount(91);
      await expect(hub.locator('.uptime-grid [data-level="warn"]')).toHaveAttribute(
        "title",
        /75% · 1\/4 실패/,
      );
      await section(page, "성능 히트맵").click();
      await expect(hub.locator(".heat-strip button")).toHaveCount(168);
      await expect(hub.locator('.heat-strip [title*="42 · 1개 구간"]')).toHaveCount(1);
      await section(page, "운영 절차서").click();
      await hub.getByLabel("절차서 이름").fill("점검");
      await hub.getByLabel(/점검 단계/).fill("로그 확인\n버전 확인");
      await button(hub, "절차서 저장").click();
      await hub.getByLabel("로그 확인", { exact: true }).click();
      await expect(hub.getByText("점검 · v1 · 공통 · 1/2")).toBeVisible();
      await section(page, "백업 검증").click();
      await hub.getByLabel("검증할 백업 파일").setInputFiles({
        name: "test.dat",
        mimeType: "application/octet-stream",
        buffer: globalThis.Buffer.from("abc"),
      });
      await button(hub, "무결성 확인").click();
      await expect(
        hub.getByText("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"),
      ).toBeVisible();
    } finally {
      await put(page, "dashboard/bookmarks", {
        revision: (await get(page, "dashboard/bookmarks")).revision,
        tiles: old.tiles,
      });
      await restore(page, settings);
    }
  });
  test("custom animation and display rotation, calendar rule and escape", async ({ page }) => {
    const { settings } = await get(page, "hub");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    try {
      await page.goto("/");
      for (const effect of ["zoom", "fade"]) {
        await open(page, "테마");
        await section(page, "전환 효과와 속도").click();
        await center(page).getByRole("combobox", { name: "화면 전환", exact: true }).selectOption(effect);
        await button(center(page), "전환 효과 저장").click();
        await expect(page.locator("html")).toHaveAttribute("data-dock-effect", effect);
        await close(page);
        const anim = await page.evaluate(async () => {
          const d = globalThis.document;
          const menus = d.querySelectorAll(".dock-topbar .dock-views button");
          menus[2].click();
          await new Promise((r) => setTimeout(r, 120));
          menus[1].click();
          // Frame capture is asynchronous, particularly on a busy software renderer.
          const samples = [];
          const start = performance.now();
          do {
            await new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
            const names = d.getAnimations().map((a) => a.animationName).filter(Boolean);
            if (d.documentElement.dataset.dockShift === "previous" && d.querySelector(".dock-month") && names.some(v => v.startsWith("panel-"))) return names;
            samples.push([Math.round(performance.now()-start),d.documentElement.dataset.dockShift,names]);
          } while (performance.now() - start < 1600);
          return samples;
        });
        expect(anim).toContain("panel-" + effect + "-in");
        await expect(page.locator(".dock-month")).toBeVisible();
        await button(page, "myself 탭").click();
      }
      await open(page, "세션");
      await section(page, "상황별 탭").click();
      const area = section(page, "상황별 탭").locator("..");
      await area.getByLabel("규칙 이름").fill("아침");
      await area.getByLabel("시작", { exact: true }).fill("00:00");
      await area.getByLabel("종료", { exact: true }).fill("00:00");
      await area.getByRole("combobox", { name: "열 탭" }).selectOption({ label: "dev" });
      for (const name of ["일", "토"]) await button(area, name).click();
      await button(area, "자동 전환 규칙 저장").click();
      await expect(area.getByText(/아침/)).toBeVisible();
      await close(page);
      await expect(button(page, "dev 탭")).toHaveAttribute("aria-current", "page");
      await open(page, "세션");
      await section(page, "디스플레이 모드").click();
      await center(page).getByLabel("화면당 시간(초)").fill("5");
      await button(center(page), "자동 순환 시작").click();
      await expect(button(page, "myself 탭")).toHaveAttribute("aria-current", "page");
      await expect(button(page, "dev 탭")).toHaveAttribute("aria-current", "page", { timeout: 7500 });
      await page.keyboard.press("Escape");
      await expect(page.locator(".rotation-controls")).toHaveCount(0);
    } finally {
      await restore(page, settings);
    }
  });
  test("inbox selects the upcoming occurrence and search opens the original calendar day", async ({
    page,
  }) => {
    const initial = await get(page, "workspace/calendar");
    const row = {
      id: "weeklyCall",
      title: "반복일정시험",
      day: "2022-06-03",
      repeat: "매주",
      time: "10:00",
      minutes: 20,
    };
    await put(page, "workspace/calendar", { revision: initial.revision, records: [row, ...initial.records] });
    try {
      await page.goto("/");
      await open(page, "알림");
      const inbox = section(page, "통합 알림함");
      await inbox.click();
      const event = inbox.locator("..").getByRole("button", { name: /반복일정시험/ });
      const date = (await event.innerText()).slice(0, 10);
      expect(date).not.toBe(row.day);
      await event.click();
      await expect(page.locator(".day-event[data-selected=true]")).toContainText(row.title);
      await expect(page).toHaveURL(new RegExp("day=" + date));
      await button(page, "myself 탭").click();
      await button(page, "검색 열기").click();
      await page.getByLabel("검색어", { exact: true }).fill(row.title);
      await page
        .locator(".bridge-search")
        .getByRole("button", { name: /^캘린더 · 반복일정시험 2022-06-03/ })
        .click();
      await expect(page.locator(".day-event[data-selected=true]")).toContainText(row.title);
      await expect(page.locator(".ws")).toContainText("6월 3일 일정");
    } finally {
      await put(page, "workspace/calendar", {
        revision: (await get(page, "workspace/calendar")).revision,
        records: initial.records,
      });
    }
  });
  test("connected dock previews an archived bookmark, opens its searchable text and removes the page", async ({
    page,
  }) => {
    await page.goto("/");
    const link = page.locator(".startpage-category a").first();
    const url = await link.getAttribute("href");
    await link.click({ button: "right" });
    await button(page, "서비스 상세 · 태그").click();
    await section(page, "페이지 보관 · 화면").click();
    const data = {
      format: "dock.capture/1",
      url,
      text: "아카이브검색어",
      image: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    };
    await center(page)
      .getByLabel("확장 프로그램 캡처 파일")
      .setInputFiles({
        name: "dock-capture.json",
        mimeType: "application/json",
        buffer: globalThis.Buffer.from(JSON.stringify(data)),
      });
    await button(center(page), "화면과 본문을 내 서버에 저장").click();
    await expect(button(center(page), "저장한 페이지 열기")).toBeVisible();
    const entry = (await get(page, "hub/pages")).find(
      (r) => new URL(r.url).hostname === new URL(url).hostname,
    );
    expect(entry.title).toBeTruthy();
    try {
      await close(page);
      await link.hover();
      await expect(page.locator(".hub-preview")).toContainText(data.text);
      await button(page, "검색 열기").click();
      await page.getByLabel("검색어", { exact: true }).fill(data.text);
      await page
        .locator(".bridge-search")
        .getByRole("button", { name: /페이지 보관함/ })
        .click();
      await expect(center(page).locator(".bridge-article")).toContainText(data.text);
      await button(center(page), "북마크로 돌아가기").click();
      await section(page, "페이지 보관함").click();
      const card = center(page)
        .locator(".hc-row")
        .filter({ hasText: entry.title })
        .filter({ has: page.getByRole("button", { name: entry.title, exact: true }) })
        .first();
      await button(card, entry.title + " 삭제").click();
      await button(card, "삭제 확인").click();
      await expect.poll(async () => (await get(page, "hub/pages")).length).toBe(0);
    } finally {
      await page.request.delete("/api/hub/pages/" + entry.id, { headers });
    }
  });
  test("connected dock only sends AI context on opt-in and reads files, logs, music and server metrics", async ({
    page,
  }) => {
    const calls = [];
    await page.route("**/api/hub/feed", async (route) => {
      const res = await route.fetch(),
        feed = await res.json();
      feed.services.push(
        ...["ollama", "webdav", "docker", "navidrome", "glances"].map((provider) => ({
          provider,
          id: "test" + provider,
          name: "테스트" + provider,
        })),
      );
      await route.fulfill({ response: res, json: feed });
    });
    await page.route("**/api/hub/remote/*", async (route) => {
      const payload = route.request().postDataJSON();
      calls.push(payload);
      if (payload.action === "preview")
        return route.fulfill({ body: "원격 문서 내용", contentType: "application/octet-stream" });
      const json = {
        models: { items: ["model"] },
        ask: { text: "테스트 답변" },
        files: { rows: [{ name: "demo.txt", size: 100, key: "demo.txt" }] },
        containers: {
          rows: [{ id: "1", name: "demo", state: "running", image: "image", status: "Up" }],
          controls: false,
          revision: 2,
        },
        logs: { content: "테스트 로그" },
        songs: { items: [{ title: "음악 테스트", artist: "Artist", id: "2" }] },
      }[payload.action];
      return route.fulfill({ json });
    });
    await page.route("**/api/integrations/glances/testglances/refresh", (route) =>
      route.fulfill({ json: { metrics: { cpu: 42 } } }),
    );
    await page.goto("/");
    await button(page, "검색 열기").click();
    await page.getByLabel("검색어", { exact: true }).fill("!ai 사용량");
    await expect(button(page, "질문 보내기")).toBeEnabled();
    expect(calls.some((x) => x.action === "ask")).toBe(false);
    await button(page, "질문 보내기").click();
    await expect(page.locator(".assistant-box")).toContainText("테스트 답변");
    expect(calls.find((x) => x.action === "ask").context).toBe("");
    await page.getByLabel(/참고 자료도 선택한 서버/).check();
    await button(page, "질문 보내기").click();
    await expect
      .poll(() => calls.filter((c) => c.action === "ask").at(-1).context)
      .toContain("테스트glances");
    await page.getByLabel("검색어", { exact: true }).fill("!ai 서버 질문");
    await expect(page.getByLabel(/참고 자료도 선택한 서버/)).not.toBeChecked();
    await page.getByLabel("검색어", { exact: true }).fill("테스트glances");
    await page
      .locator(".bridge-search .portal-search-row")
      .filter({ hasText: "테스트glances" })
      .click();
    await expect(center(page).locator(".hc-row[data-selected=true]")).toContainText("테스트glances");
    await close(page);
    await open(page, "전송");
    await section(page, "파일 탐색").click();
    await center(page)
      .getByRole("button", { name: /demo.txt/ })
      .click();
    await expect(center(page).getByText("원격 문서 내용")).toBeVisible();
    await go(page, "운영");
    await section(page, "컨테이너 · 상태와 로그").click();
    await button(center(page), "로그").click();
    await expect(center(page).getByText("테스트 로그")).toBeVisible();
    await expect(button(center(page), "재시작")).toHaveCount(0);
    await section(page, "서버 대시보드").click();
    await section(page, "서버 대시보드")
      .locator("..")
      .getByRole("checkbox", { name: "테스트glances" })
      .check();
    await expect(center(page).locator(".bridge-fleet")).toContainText("42");
    await close(page);
    await page.goto("/?app=music");
    await button(page, "Navidrome").click();
    await page.getByLabel("Navidrome 음악 검색").fill("Artist");
    await button(page.locator(".navidrome-panel"), "검색").click();
    await expect(page.locator(".navidrome-panel")).toContainText("음악 테스트");
    await page.setViewportSize({ width: 390, height: 844 });
    await fit(page);
  });
});

test("calendar jumps · month selection, day keys and quick due dates", async ({page},info) => {
  await page.goto("/?app=calendar");
  const calendar=page.locator(".dock-month");
  const trigger=calendar.locator(".month-trigger");
  const picker=calendar.locator(".month-picker");
  const chosen=calendar.locator('.month-days button[aria-pressed="true"]');
  const current=(await chosen.getAttribute("aria-label")).slice(0,10);
  await trigger.click();
  const year=picker.getByRole("textbox",{name:"연도"});
  await year.fill("2028");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(chosen).toHaveAttribute("aria-label",new RegExp("^"+current));
  await trigger.click();
  await year.fill("2027");
  await button(picker,"다음 연도").click();
  await expect(year).toHaveValue("2028");
  await page.screenshot({path:info.outputPath("calendar-months.png")});
  await button(picker,"1월").click();
  await calendar.getByRole("button",{name:/^2028-01-31 /}).click();
  await chosen.press("PageDown");
  await expect(chosen).toHaveAttribute("aria-label",/^2028-02-29 /);
  await expect(chosen).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(chosen).toHaveAttribute("aria-label",/^2028-03-01 /);
  await page.keyboard.press("ArrowLeft");
  await button(page,"할 일 추가").click();
  const dialog=page.getByRole("dialog",{name:"할 일 추가"});
  const due=dialog.getByLabel("기한 (선택)");
  await expect(due).toHaveValue("2028-02-29");
  await dialog.getByLabel("할 일 내용").fill("발표 자료 검토");
  const pickerField=dialog.locator(".dock-date");
  const days=dialog.locator(".dock-date-panel");
  await pickerField.locator("button").click();
  await button(days,"2028-02-28").click();
  await expect(due).toHaveValue("2028-02-28");
  await pickerField.locator("button").click();
  await button(days,"지우기").click();
  await expect(due).toHaveValue("");
  await expect(button(dialog,"기한 없음")).toHaveAttribute("aria-pressed","true");
  await button(dialog,"내일").click();
  await expect(due).toHaveValue(new Date(Date.parse(current)+86400000).toISOString().slice(0,10));
  await page.screenshot({path:info.outputPath("quick-due.png")});
  await button(dialog,"기한 없음").click();
  await expect(due).toHaveValue("");
  await button(dialog,"오늘").click();
  await expect(due).toHaveValue(current);
  await page.setViewportSize({width:360,height:780});
  await fit(page);
  await page.screenshot({path:info.outputPath("quick-due-phone.png")});
  await button(dialog,"닫기").click();
  await trigger.click();
  await expect(picker).toBeInViewport({ratio:1});
  await page.screenshot({path:info.outputPath("month-jump-phone.png")});
  await page.mouse.click(5,5);
  await expect(picker).toHaveCount(0);
  await expect(chosen).toHaveAttribute("aria-label",/^2028-02-29 /);
  await fit(page);
});

test("widget save keeps the Prometheus draft through a slow conflict and retries once", async ({ page }) => {
  const server = await page.request.post("/api/integrations/prometheus", {
    headers,
    data: { name: "재시도 테스트", base_url: "https://retry.example.test" },
  });
  expect(server.ok()).toBeTruthy();
  const connection = (await server.json()).id;
  const path = "/api/dashboard/bookmarks";
  const grid = await (await page.request.get(path)).json();
  if (grid.tiles.length) {
    expect((await page.request.put(path, { headers, data: { revision: grid.revision, tiles: [] } })).ok()).toBeTruthy();
  }
  await page.route("**/api/integrations/prometheus/*/refresh**", route =>
    route.fulfill({ json: { series: [{ label: "test", values: [1, 2] }] } }));
  await page.goto("/?edit=1");
  await button(page, "북마크에 배치").click();
  const picker = page.getByRole("dialog", { name: "북마크에 배치" });
  await button(picker, "서비스 연동").click();
  await button(picker, "Prometheus 배치").click();
  const editor = page.getByRole("dialog", { name: "북마크에 추가" });
  await button(editor, "PromQL 시계열").click();
  await page.setViewportSize({ width: 390, height: 660 });
  await editor.getByLabel("연동 서버").selectOption(connection);
  await editor.getByLabel("PromQL").fill("sum(up)");
  await editor.getByLabel("추가 정보").selectOption("trend");
  const title = editor.getByLabel("위젯 제목");
  await title.fill("서비스 가동 수");
  const submit = button(editor, "북마크에 추가");
  await expect(submit).toBeInViewport({ ratio: 1 });
  let attempts = 0;
  const pending = Promise.withResolvers();
  await page.route("**/api/dashboard/bookmarks**", async route => {
    if (route.request().method() !== "PUT" || ++attempts !== 1) return route.continue();
    await pending.promise;
    await route.fulfill({ status: 409, json: { detail: "배치가 변경되었습니다." } });
  });
  try {
    await submit.click();
    await expect(button(editor, "저장 중…")).toBeDisabled();
    await expect(title).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(editor).toBeVisible();
  } finally {
    pending.resolve();
  }
  await expect(editor.getByRole("alert")).toBeInViewport();
  await expect(title).toHaveValue("서비스 가동 수");
  await expect(editor.getByLabel("PromQL")).toHaveValue("sum(up)");
  await expect(editor.getByLabel("추가 정보")).toHaveValue("trend");
  await submit.click();
  await expect(editor).toHaveCount(0);
  expect(attempts).toBe(2);
  const saved = await (await page.request.get(path)).json();
  expect(saved.tiles).toHaveLength(1);
  const layout = await (await page.request.get("/api/dashboard/layout")).json();
  expect(layout.widgets.filter(w => w.integration_id === connection)).toHaveLength(1);
});
