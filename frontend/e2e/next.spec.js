/* global window, MutationObserver, document */
import { test, expect } from "@playwright/test";
const headers = { "X-CatppuccinDock": "1" };
const btn = (root, name) => root.getByRole("button", { name, exact: true });
const account = { username: process.env.E2E_USERNAME, password: process.env.E2E_PASSWORD };
const get = async (page, path) => (await page.request.get("/api/" + path)).json();
async function put(page, path, data) {
  const res = await page.request.put("/api/" + path, { headers, data });
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
}
// Finish any in-flight fixture reads before Playwright disposes the request context.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});
if (process.env.DOCK_TEST_STORAGE) test.use({ storageState: process.env.DOCK_TEST_STORAGE });
let testCookies;
async function authenticate(page, base = "") {
  if (!base && process.env.DOCK_TEST_STORAGE) return;
  if (!base && testCookies) {
    await page.context().addCookies(testCookies);
    return;
  }
  const status = await (await page.request.get(base + "/api/auth/status")).json();
  const res = await page.request.post(base + "/api/auth/" + (status.setup_required ? "setup" : "login"), {
    headers,
    data: status.setup_required ? { ...account, setup_code: process.env.E2E_SETUP_CODE } : account,
  });
  expect(res.status()).toBe(200);
  if (!base) testCookies = await page.context().cookies();
}
async function enter(page) {
  await authenticate(page);
  await page.goto("/");
  await expect(page.locator(".startpage-panel")).toBeVisible();
}
async function feature(page, name, query = name) {
  const root = page.locator("dialog.hub-center");
  if (await root.isVisible()) {
    await page.keyboard.press("Escape");
    await expect(root).toHaveCount(0);
  }
  await btn(page, "검색 열기").click();
  const input = page.getByLabel("검색어", { exact: true });
  await input.fill("!기능 " + query);
  const row = page.getByRole("option").filter({ hasText: name }).first();
  await expect(row).toBeVisible();
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(root).toBeVisible();
  const details = root
    .locator("details")
    .filter({ has: page.locator("summary").filter({ hasText: name }) })
    .last();
  await expect(details).toHaveAttribute("open", "");
  return details;
}
async function restore(page, path, init) {
  const current = await get(page, path);
  await put(page, path, { ...init, revision: current.revision });
}
test("autocomplete timing, prefix reuse, no stale reply or private searches", async ({ page }) => {
  await enter(page);
  if (process.env.LINKUP_STATE) await page.context().storageState({ path: process.env.LINKUP_STATE });
  const calls = [];
  await page.route("**/api/search/suggestions", async (route) => {
    const { query } = route.request().postDataJSON();
    calls.push(query);
    await new Promise((resolve) => setTimeout(resolve, query === "docke" ? 550 : 80));
    await route.fulfill({ json: { available: true, suggestions: [query + " help", "docker desktop"] } });
  });
  await btn(page, "검색 열기").click();
  const input = page.getByLabel("검색어", { exact: true });
  await input.evaluate((el) => {
    el.addEventListener("input", () => (window.startedAt = performance.now()));
    new MutationObserver(() => {
      if (
        document.querySelector("[role=option]") &&
        Array.from(document.querySelectorAll("[role=option]")).some((v) =>
          v.textContent.includes("docker desktop"),
        ) &&
        !window.delay
      )
        window.delay = performance.now() - window.startedAt;
    }).observe(document.body, { subtree: true, childList: true });
  });
  await input.fill("!g dock");
  const suggestion = page.getByRole("option", { name: "docker desktop", exact: true });
  await expect(suggestion).toBeVisible();
  console.log(
    "input → visible DOM with 80ms test upstream",
    await page.evaluate(() => Math.round(window.delay)),
  );
  await input.fill("!g docke");
  await expect(suggestion).toBeVisible({ timeout: 220 });
  await page.waitForTimeout(200);
  await input.fill("!g dock");
  await expect(suggestion).toBeVisible();
  await page.waitForTimeout(600);
  expect(calls.filter((q) => q === "dock")).toHaveLength(1);
  await expect(page.getByText("docke help", { exact: true })).toHaveCount(0);
  await input.fill("!g local.home");
  await page.waitForTimeout(260);
  expect(calls).not.toContain("local.home");
});

test("recent tasks settings can be customized in-place, hidden and restored", async ({ page }) => {
  await enter(page);
  const path = "hub/wave/dock",
    saved = await get(page, path);
  try {
    await btn(page, "화면 순서 편집").click();
    await btn(page, "최근 작업 설정").click();
    const panel = page.locator(".dock-footer-controls");
    await panel.getByLabel("최대 개수").selectOption("3");
    await expect.poll(async () => (await get(page, path)).recent_limit).toBe(3);
    await panel.getByLabel("기록이 없어도 표시").click();
    await expect.poll(async () => (await get(page, path)).recent_always).toBe(true);
    await btn(page, "화면 편집 완료").click();
    await page.reload();
    await expect(btn(page, "작업 전환기")).toBeVisible();
    await btn(page, "화면 순서 편집").click();
    await btn(page, "최근 작업 하단바에서 삭제").click();
    await btn(page, "최근 작업 하단바에 추가").click();
    await expect(btn(page, "최근 작업 설정")).toBeVisible();
    await btn(page, "최근 작업 설정").click();
    await expect(page.locator(".dock-footer-controls").getByLabel("최대 개수")).toHaveValue("3");
  } finally {
    await restore(page, path, saved);
  }
});
test("integration sandbox, workspace layout, popup and deployment sections", async ({ page }) => {
  await enter(page);
  const lab = await feature(page, "연동 시험실");
  await expect(lab.getByText("demo-worker · Error", { exact: true })).toBeVisible();
  await lab.getByPlaceholder("시험 필터").fill("Healthy");
  await expect(lab.getByText("demo-worker · Error", { exact: true })).toHaveCount(0);
  for (const name of ["프로젝트와 화면 공유", "변수와 팝아웃", "변경 검토와 배포", "인프라 탐색과 로그"])
    await feature(page, name);
});

test("music keeps inline video on pause, controls volume and queue", async ({ page }) => {
  await authenticate(page);
  await page.route("https://www.youtube.com/embed/**", (r) =>
    r.fulfill({ contentType: "text/html", body: "player" }),
  );
  await page.route("https://www.youtube.com/iframe_api", (r) =>
    r.fulfill({
      contentType: "application/javascript",
      body: `window.YT={Player:class{
 constructor(el,{events}){this.events=events;events.onReady({target:this});this.playVideo()}
 playVideo(){this.events.onStateChange({data:1})}
 pauseVideo(){this.events.onStateChange({data:2})}
 getDuration(){return 150}
 getCurrentTime(){return 41}
 destroy(){}
 }};window.onYouTubeIframeAPIReady();`,
    }),
  );
  await page.goto("/?app=music");
  await expect(page.getByRole("button", { name: /^재생 · Ditto(?: · |$)/ })).toBeVisible();
  const height = await page.locator(".startpage-panel").evaluate((el) => el.offsetHeight);
  await page.getByRole("button", { name: /^재생 · Ditto(?: · |$)/ }).click();
  const frame = page.locator(".music-now iframe");
  await expect(frame).toBeVisible();
  await expect(page.locator(".yt-detached")).toBeHidden();
  expect(await page.locator(".startpage-panel").evaluate((el) => el.offsetHeight)).toBe(height);
  for (const [width, height] of [
    [1250, 805],
    [1024, 720],
    [390, 845],
    [1920, 1080],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() =>
        page.locator(".music").evaluate((root) => {
          const bounds = root.getBoundingClientRect();
          const nodes = root.querySelectorAll(
            ".music-now iframe, .music-play, .song-time, .music-deck, nav",
          );
          return (
            nodes.length === 5 &&
            [...nodes].every((node) => {
              const box = node.getBoundingClientRect();
              return (
                box.width > 0 &&
                box.height > 0 &&
                (node.tagName !== "IFRAME" || (box.width >= 200 && box.height >= 200)) &&
                box.top >= bounds.top - 1 &&
                box.bottom <= bounds.bottom + 1 &&
                box.left >= bounds.left - 1 &&
                box.right <= bounds.right + 1 &&
                node.scrollWidth <= node.clientWidth + 1 &&
                node.scrollHeight <= node.clientHeight + 1
              );
            })
          );
        }),
      )
      .toBe(true);
  }
  await expect(btn(page, "작은 창")).toHaveCount(0);
  await expect(btn(page, "영상 닫기")).toHaveCount(0);
  await expect(page.locator('select[aria-label="YouTube 영상 표시"] option[value="mini"]')).toHaveCount(0);
  await frame.evaluate(el => el.dataset.mounted = "yes");
  await btn(page, "일시정지").click();
  await expect(frame).toBeVisible();
  await btn(page, "재생").click();
  await expect(frame).toHaveAttribute("data-mounted", "yes");
  await btn(page, "음소거").click();
  await expect(page.getByLabel("음량", { exact: true })).toHaveValue("0");
  await btn(page, "음소거 해제").click();
  await btn(page, "밤편지 더보기").click();
  await btn(page, "밤편지 다음에 재생").click();
  await btn(page, "다음 곡").click();
  await expect(page.locator(".music-now .track-title")).toContainText("밤편지");
  await page
    .getByRole("navigation", { name: "내 음악" })
    .getByRole("button", { name: /^대기열/ })
    .click();
  await page.getByPlaceholder("재생목록에서 찾기").fill("밤편지");
  await expect(page.locator(".music-row")).toHaveCount(1);
  await btn(page, "목록 비우기").click();
  await btn(page, "되돌리기").click();
  await expect(page.getByRole("button", { name: /^(일시정지|재생) · 밤편지(?: · |$)/ })).toBeVisible();
});

test("named playlists survive reload and the starter catalog is optional", async ({ page }) => {
  await authenticate(page);
  const path = "hub/wave/music-shelf",
    initial = await get(page, path);
  try {
    await page.goto("/?app=music");
    await btn(page, "Ditto 더보기").click();
    await btn(page, "Ditto 내 목록에 저장").click();
    await page.getByLabel("새 목록 이름", { exact: true }).fill("출근 음악");
    await btn(page, "만들고 저장").click();
    await expect.poll(async () => (await get(page, path)).lists.length).toBe(initial.lists.length + 1);
    await btn(page, "보관함").click();
    await btn(page, "시작 목록으로 지정").click();
    await expect.poll(async () => (await get(page, path)).start).toBe("내 목록");
    await page.getByLabel("추천곡 표시").click();
    await expect.poll(async () => (await get(page, path)).discover).toBe(false);
    await page.reload();
    await expect(page.locator(".album-rail")).toContainText("출근 음악");
    await expect(page.locator(".playlist-stack .music-row")).toHaveCount(1);
    await btn(page, "홈").click();
    await expect(page.locator(".music-row")).toHaveCount(1);
    await expect(page.locator(".music-row")).toContainText("Ditto");
  } finally {
    await restore(page, path, initial);
  }
});

test("additional settings sections open without unhandled errors", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await enter(page);
  for (const name of [
    "자동화 충돌과 실행 예산",
    "전력과 절전 계획",
    "서비스 교체와 참조 검사",
    "API와 화면 성능",
    "여러 서버 동시 재생",
    "컴포넌트 변경 반영",
    "AI 위젯 수정",
    "AI 서비스 구성 분석",
    "AI 복구 사례 검색",
    "AI 대시보드 구성",
  ]) {
    const panel = await feature(page, name);
    if (name === "서비스 교체와 참조 검사")
      await expect(panel.getByText("다시 검사", { exact: true })).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("widget popout opens the actual account card in a standalone window", async ({ page }) => {
  await enter(page);
  const board = await get(page, "dashboard/layout");
  const title = "독립창 확인";
  const saved = await put(page, "dashboard/layout", {
    ...board,
    widgets: [
      ...board.widgets,
      {
        title,
        widget_type: "custom.canvas",
        config: { blocks: [{ kind: "number", label: "온도", amount: 29 }] },
        layout: { x: 0, y: 12, w: 6, h: 4 },
      },
    ],
  });
  try {
    await page.reload();
    const panel = await feature(page, "변수와 팝아웃");
    const popup = page.context().waitForEvent("page");
    await panel.getByRole("button", { name: /독립창 확인/ }).click();
    const window = await popup;
    await expect(window.getByRole("heading", { name: title })).toBeVisible();
    await expect(window.getByText("온도", { exact: true })).toBeVisible();
    await window.close();
  } finally {
    await put(page, "dashboard/layout", { ...board, revision: saved.revision });
  }
});

test("music discovery and playlist import are explicit and deduplicate before saving", async ({ page }) => {
  await authenticate(page);
  const path = "hub/wave/music-shelf",
    initial = await get(page, path);
  const song = { title: "비 오는 날", artist: "홍길동", id: "dcbaabcdefg" };
  await page.route("**/api/music/youtube", (r) => r.fulfill({ json: { connected: true } }));
  await page.route("**/api/music/search", (r) => r.fulfill({ json: [song] }));
  await page.route("**/api/music/playlist", (r) =>
    r.fulfill({ json: { tracks: [song, { ...song, id: "xxxyyyzzzzz", title: "둘째 곡" }], more: false } }),
  );
  try {
    await page.goto("/?app=music");
    await page.getByText("취향으로 음악 찾기", { exact: true }).click();
    await page.getByPlaceholder(/분위기, 장르/).fill("재즈");
    await btn(page, "YouTube에서 추천 찾기").click();
    await btn(page, "비 오는 날 더보기").click();
    await btn(page, "비 오는 날 내 목록에 저장").click();
    await page.getByLabel("새 목록 이름", { exact: true }).fill("퇴근길");
    await btn(page, "만들고 저장").click();
    await expect.poll(async () => (await get(page, path)).lists.length).toBe(initial.lists.length + 1);
    await btn(page, "보관함").click();
    await page.getByText("YouTube 재생목록 가져오기", { exact: true }).click();
    await page.getByLabel("YouTube 재생목록 주소").fill("https://www.youtube.com/playlist?list=PLabcdefghij");
    await btn(page, "곡 미리보기").click();
    await btn(page, "퇴근길에 1곡 추가").click();
    await expect(page.locator(".playlist-stack .music-row")).toHaveCount(2);
  } finally {
    await restore(page, path, initial);
  }
});

test("music search keeps navigation visible and exposes track actions on small screens", async ({ page }) => {
  await authenticate(page);
  const title = "아주 긴 검색 결과 · Stone Cold (3-1) Alpha Mix";
  const songs = Array.from({ length: 20 }, (_, i) => ({
    id: "abc123_-4" + (10 + i),
    title: title + " " + i,
    artist: "테스트",
  }));
  await page.route("**/api/music/youtube", (route) => route.fulfill({ json: { connected: true } }));
  await page.route("**/api/music/search", (route) => route.fulfill({ json: songs }));
  await page.goto("/?app=music");
  const search = page.getByLabel("YouTube 음악 검색");
  await search.fill("stone cold");
  await search.press("Enter");
  const library = page.locator(".music-browse");
  await expect(library.locator(".music-row")).toHaveCount(20);
  await expect(library.getByRole("link", { name: "YouTube Music에서 검색" })).toHaveAttribute(
    "href",
    /stone%20cold/,
  );
  for (const width of [1850, 1250, 700, 390, 320]) {
    await page.setViewportSize({ width, height: 830 });
    await expect
      .poll(() =>
        page
          .locator(".music")
          .evaluate((root) =>
            [...root.querySelectorAll(".music-top, .music-browse, nav, .music-heading, .music-row")].every(
              (el) => el.scrollWidth <= el.clientWidth + 1,
            ),
          ),
      )
      .toBe(true);
  }
  const menu = btn(library, songs[0].title + " 더보기");
  await menu.click();
  const next = btn(library, songs[0].title + " 다음에 재생");
  await expect(next).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(next).toBeHidden();
  await btn(library, songs[0].title + " 좋아요").click();
  await btn(library, "좋아요한 곡").click();
  await expect(library.locator(".music-row")).toContainText(songs[0].title);
  await btn(library, "검색").click();
  await expect(library.locator(".music-row")).toHaveCount(20);
});

test("empty widgets open edit mode and the mobile toolbar fits its actions", async ({ page }) => {
  await authenticate(page);
  await page.route("**/api/dashboard/layout", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ json: { ...(await response.json()), widgets: [] } });
  });
  await page.goto("/");
  await btn(page, "위젯").click();
  await expect(btn(page, "위젯 추가")).toHaveCount(0);
  await btn(page, "편집 시작").click();
  const picker = page.getByRole("dialog", { name: "위젯 추가" });
  await expect(picker).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(btn(page, "화면 편집 완료")).toBeVisible();
  const bar = page.locator(".dock-topbar");
  for (const width of [320, 375, 390, 480, 520, 670, 768, 815, 960]) {
    await page.setViewportSize({ width, height: 740 });
    await expect.poll(() => bar.evaluate(el => {
      const actions = el.querySelector(".dock-actions");
      return el.scrollWidth <= el.clientWidth && actions.scrollWidth <= actions.clientWidth;
    })).toBe(true);
  }
  await btn(page, "화면 편집 완료").click();
  await expect(btn(page, "위젯 추가")).toHaveCount(0);
});

