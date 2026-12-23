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

const dock = "hub/wave/dock",
  grid = "dashboard/bookmarks",
  dash = "dashboard/layout";
async function restore(page, path, init) {
  const current = await get(page, path);
  await put(page, path, { ...init, revision: current.revision });
}
async function accepted(page, check) {
  await expect.poll(async () => check(await get(page, dock))).toBeTruthy();
  await expect(page.locator(".hc-content")).toHaveJSProperty("disabled", false);
}
async function focusLink(page) {
  const a = page.locator(".startpage-category a[data-usage]:visible").first();
  await expect(a).toBeVisible();
  return { id: await a.getAttribute("data-usage"), a };
}
test("reactive widget and radial commands preserve dock height", async ({ page }) => {
  await authenticate(page);
  const old = await get(page, dock),
    before = await get(page, grid);
  try {
    if (old.wheel.length) await put(page, dock, { ...old, wheel: [] });
    await put(page, grid, { ...before, tiles: [{ i: "wiki", x: 0, y: 0, w: 12, h: 3 }] });
    await enter(page);
    const { a, id } = await focusLink(page);
    const panel = page.locator(".startpage-panel").first();
    // Bookmark links can paint before the saved widget grid is mounted.
    const tile = panel.locator('[data-tile="wiki"]');
    await expect(tile).toBeVisible();
    const height = (await panel.boundingBox()).height;
    const form = await feature(page, "반응형 미리보기 영역");
    await form.getByLabel("미리보기 자리").selectOption("wiki");
    await accepted(page, (v) => v.slot === "wiki");
    await form.getByLabel("미리 볼 북마크").selectOption(id);
    await form.getByLabel("대신 보여줄 위젯").selectOption("kanban");
    await btn(form, "미리보기 연결").click();
    await accepted(page, (v) => v.previews[id] === "kanban");
    await expect(form.getByRole("button", { name: "연결 해제" }).first()).toBeVisible();
    await expect(page.locator("dialog.hub-center:focus-within")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog.hub-center")).toHaveCount(0);
    await a.hover();
    const preview = page.locator('[data-wv-preview="kanban"]');
    await expect(preview).toBeVisible();
    await btn(preview, "미리보기 고정").click();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(800);
    await btn(preview, "미리보기 고정 해제").click();
    await expect(preview).toHaveCount(0);
    await a.focus();
    await expect(preview).toBeVisible();
    await expect(tile).toHaveAttribute("data-wv-preview", "kanban");
    expect((await panel.boundingBox()).height).toBe(height);
    const wheel = await feature(page, "원형 퀵 메뉴");
    await wheel.getByLabel("빠른 동작", { exact: true }).selectOption("search");
    await wheel.getByRole("button", { name: /퀵 메뉴에 추가/ }).click();
    await accepted(page, (v) => v.wheel.includes("search"));
    await expect(wheel.getByRole("button", { name: "빼기" })).toBeEnabled();
    await btn(page.locator("dialog.hub-center"), "독 센터 닫기").click();
    await expect(page.locator("dialog.hub-center")).toHaveCount(0);
    await page.keyboard.press("Alt+q");
    await btn(page.locator(".wv-wheel"), "검색").click({ timeout: 4000 });
    await expect(page.getByLabel("검색어", { exact: true })).toBeVisible();
  } finally {
    await restore(page, dock, old);
    await restore(page, grid, before);
  }
});
test("nested folders and sandboxed web panels, design persistence", async ({ page }) => {
  await enter(page);
  const old = await get(page, dock);
  try {
    const { id } = await focusLink(page);
    const tab = (await get(page, "portal")).tabs
      .flatMap((t) => t.categories)
      .find((c) => c.links.some((l) => l.id === id));
    const link = tab.links.find((l) => l.id === id);
    const web = await feature(page, "웹사이트 내장 패널");
    await web.getByLabel("패널을 사용할 링크").selectOption(id);
    await btn(web, "웹 패널 연결").click();
    await accepted(page, (v) => v.frames.includes(id));
    const form = await feature(page, "다단계 북마크");
    await form.getByLabel("대상 카테고리").selectOption(tab.id);
    await form.getByLabel("폴더 이름").fill("보관");
    await btn(form, "폴더 만들기").click();
    await accepted(page, (v) => v.folders.length === 1);
    await form.getByLabel("폴더 이름").fill("개발 링크");
    await btn(form, "하위 폴더 만들기").click();
    await accepted(page, (v) => v.folders.length === 2);
    await form.getByRole("checkbox", { name: link.name, exact: true }).click();
    await accepted(page, (v) => v.folders[1].links.includes(id));
    const theme = await feature(page, "독 디자인 편집기");
    await theme.getByLabel("호버 효과").selectOption("강조");
    await btn(theme, "독 디자인 저장").click();
    await accepted(page, (v) => v.skin?.hover === "강조");
    await page.reload();
    await expect(page.locator(".startpage-panel").first()).toHaveAttribute("data-wv-style", "강조");
    await page
      .getByRole("button", { name: /보관.*1/ })
      .first()
      .click();
    await btn(page, "개발 링크").click();
    await page.route(link.url, (r) => r.fulfill({ contentType: "text/html", body: "<b>linked</b>" }));
    await btn(page, link.name + " 독 안에서 열기").click();
    await expect(page.frameLocator(".wv-frame").getByText("linked")).toBeVisible();
    await expect(page.locator(".wv-frame")).toHaveAttribute("sandbox", "allow-scripts allow-forms");
    await page.keyboard.press("Escape");
    await expect(page.locator(".wv-frame")).toHaveCount(0);
  } finally {
    await restore(page, dock, old);
  }
});
test("widget signal visually identifies the receiving search card", async ({ page }) => {
  await authenticate(page);
  const before = await get(page, grid),
    saved = await get(page, dash),
    old = await get(page, dock);
  try {
    const cards = ["보냄", "받음"].map((title, i) => ({
      title,
      widget_type: "hub.view",
      config: { source: "links", [i ? "receive" : "send"]: "flow" },
      layout: { x: i * 6, y: 0, w: 6, h: 3 },
    }));
    const result = await put(page, dash, { ...saved, widgets: [...saved.widgets, ...cards] });
    const [left, right] = cards.map((c) => "widget-" + result.widgets.find((w) => w.title === c.title).id);
    await put(page, grid, {
      ...before,
      tiles: [left, right].map((i, n) => ({ i, x: n * 6, y: 0, w: 6, h: 4 })),
    });
    await put(page, dock, { ...old, signals: true });
    await enter(page);
    await page.evaluate(() => {
      const animate = globalThis.Element.prototype.animate;
      globalThis.Element.prototype.animate = function (f, o) {
        if (f?.[0]?.outline) this.dataset.flashing = "true";
        return animate.call(this, f, o);
      };
    });
    await page
      .locator('[data-tile="' + left + '"] .fg-view button:has(strong)')
      .first()
      .click();
    await expect(page.locator('[data-tile="' + right + '"]')).toHaveAttribute("data-flashing", "true");
  } finally {
    await restore(page, dock, old);
    await restore(page, grid, before);
    await restore(page, dash, saved);
  }
});

test("custom top bar, category layout, contextual inspector and task return", async ({ page }) => {
  await enter(page);
  const old = await get(page, dock);
  const { id } = await focusLink(page);
  const pageInfo = await get(page, "portal"),
    tab = pageInfo.tabs.find((t) => t.categories.some((c) => c.links.some((l) => l.id === id)));
  const group = tab.categories.find((c) => c.links.some((l) => l.id === id)),
    item = group.links.find((l) => l.id === id);
  try {
    const f = await feature(page, "상단바와 작업 전환기");
    const pick = f.getByRole("combobox", { name: "상단에 표시할 기능" });
    await pick.selectOption("테마/독 디자인 편집기");
    await btn(f, "상단에 추가").click();
    await accepted(page, (v) => v.favorites.length === 1);
    await btn(page, "독 센터 닫기").click();
    await btn(page.locator(".wv-pins"), "독 디자인 편집기").click();
    await expect(page.locator(".wv-sample")).toBeVisible();
    await btn(page, "독 센터 닫기").click();
    await btn(page, "화면 순서 편집").click();
    await btn(page, group.name + " 아이콘 보기").click();
    await expect.poll(async () => (await get(page, dock)).category_views[group.id]).toBe("icons");
    await btn(page, item.name + " 북마크 수정").click();
    const editor = page.locator("dialog[data-sheet]");
    await expect(editor).toBeVisible();
    await editor.getByPlaceholder("표시할 이름").fill("확인용 미리보기");
    await expect(editor.locator(".wv-properties")).toContainText("확인용 미리보기");
    await btn(editor, "수정 닫기").click();
    await btn(page, "화면 편집 완료").click();
    const a = page.locator('.startpage-links[data-layout="icons"] a[data-usage="' + id + '"]');
    await expect(a).toHaveAccessibleName(item.name);
    const box = await a.boundingBox();
    expect(box.width).toBeLessThan(60);
    await btn(page.locator(".dock-views"), "위젯").click();
    await btn(page, "작업 전환기").click();
    await page.locator(".wv-tasks .widget-panel").getByRole("button").filter({ hasText: tab.name }).click();
    await expect(a).toBeVisible();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(380);
      expect(
        await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth),
      ).toBeTruthy();
      if (process.env.DOCK_SCREEN_DIR)
        await page.screenshot({ path: process.env.DOCK_SCREEN_DIR + "/compare" + width + ".png" });
    }
  } finally {
    await restore(page, dock, old);
  }
});

test("free design data, actions, shared theme and gallery survive reload", async ({ page }) => {
  await authenticate(page);
  const saved = await get(page, dash),
    before = await get(page, grid),
    old = await get(page, dock),
    lib = await get(page, "hub/wave/gallery");
  const err = [];
  page.on("pageerror", (e) => err.push(e.message));
  try {
    await page.goto("/?edit=1");
    await btn(page, "북마크에 배치").click();
    await btn(page, "커스텀 위젯 만들기").click();
    const dialog = page.locator("dialog.canvas-editor");
    await dialog.getByLabel("위젯 이름").fill("자유 배치 검증");
    const ui = dialog.locator(".wf-studio");
    await ui.locator("summary").first().click();
    await btn(ui, "자유 배치 시작").click();
    await ui.getByLabel("강조 기준 이상").fill("50");
    await expect(ui.locator(".wf-area .wf-layer[data-kind=bar]")).toHaveAttribute("data-hot", "true");
    await btn(ui, "잠금").click();
    await expect(ui.getByLabel("레이어 내용")).toBeDisabled();
    await btn(ui, "잠금 해제").click();
    await btn(ui, "화면 추가").click();
    await ui.getByLabel("화면 이름").fill("분석");
    await ui.getByText("외부 데이터 변환기", { exact: true }).click();
    await ui.getByLabel("입력 형식").selectOption("XML");
    await ui.getByLabel("변환할 데이터").fill("<data><cpu>60</cpu><cpu>32</cpu></data>");
    await btn(ui, "열 찾기").click();
    await ui.getByLabel("집계 방식").selectOption("mean");
    await btn(ui, "고정 지표와 그래프 추가").click();
    await btn(ui, "+ 버튼").click();
    await ui.getByLabel("레이어 내용").fill("자세히");
    await ui.getByLabel("X", { exact: true }).fill("291");
    await ui.getByLabel("Y", { exact: true }).fill("8");
    await ui.getByText("디자인 공통 변수", { exact: true }).click();
    await ui.getByLabel("스타일 이름").fill("공통 글꼴");
    await btn(ui, "새 공통 스타일 저장").click();
    await expect.poll(async () => Object.keys((await get(page, dock)).palettes).length).toBeGreaterThan(0);
    await ui.getByText("위젯 템플릿 갤러리", { exact: true }).click();
    await ui.getByLabel("새 템플릿 이름").fill("대시보드");
    await btn(ui, "갤러리 등록").click();
    await expect(ui.locator(".wf-library article").first()).toBeVisible();
    const download = page.waitForEvent("download");
    await btn(ui, "공유 파일").first().click();
    const output = await download;
    await ui.getByLabel("템플릿 파일 가져오기").setInputFiles({
      name: "copy.json",
      mimeType: "application/json",
      buffer: await (await import("node:fs/promises")).readFile(await output.path()),
    });
    await expect(ui.locator(".wf-library article")).toHaveCount(lib.items.length + 2);
    await btn(ui, "동작 시험").click();
    await btn(ui, "자세히").click();
    await expect(ui.locator(".wf-area [data-kind=value]")).toContainText("46");
    await btn(dialog, "저장하고 북마크에 추가").click();
    await expect(dialog).toHaveCount(0);
    await btn(page, "화면 편집 완료").click();
    await page.reload();
    const live = page.locator(".home-tile .wf-root").last();
    await expect(live.locator("[data-kind=bar]")).toHaveAttribute("data-hot", "true");
    await btn(live, "자세히").click({ timeout: 5000 });
    await expect(live.locator("[data-kind=value]")).toContainText("46");
    await btn(live, "요약").click();
    await expect(btn(live, "자세히")).toBeVisible();
    expect(err).toEqual([]);
  } finally {
    await restore(page, grid, before);
    await restore(page, dash, saved);
    await restore(page, dock, old);
    await restore(page, "hub/wave/gallery", lib);
  }
});
test("atlas registration, capacity, addresses, documentation and Git review", async ({ page }) => {
  await enter(page);
  const url = "hub/wave/atlas",
    initial = await get(page, url);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    let v = await feature(page, "통합 서비스 인벤토리");
    async function add(kind, name) {
      await btn(v, kind + " 추가").click();
      await v.getByLabel(kind + " 이름", { exact: true }).fill(name);
    }
    async function save(kind, name) {
      await btn(v, kind + " 저장").click();
      await expect(v.getByRole("button", { name: name + " 수정", exact: true })).toBeVisible();
    }
    await add("장비", "alpha");
    await save("장비", "alpha");
    await add("장비", "beta");
    await save("장비", "beta");
    await add("서비스", "portal");
    await v.getByLabel("메모리 GiB", { exact: true }).fill("16");
    await save("서비스", "portal");
    v = await feature(page, "서버 이전 시뮬레이션");
    await v.getByLabel("이전할 장비").selectOption({ label: "beta" });
    await v.getByRole("checkbox").check();
    await expect(v.getByText("메모리 초과")).toBeVisible();
    v = await feature(page, "IP 주소 관리");
    await add("서브넷", "lab");
    await v.getByLabel("IPv4 CIDR").fill("10.0.0.0/24");
    await save("서브넷", "lab");
    await btn(v, "10.0.0.1").click();
    await add("주소", "router");
    await save("주소", "router");
    await expect(v).toContainText("빈 주소 253");
    v = await feature(page, "홈랩 구성 문서 자동 생성");
    await expect(v.locator("pre")).toContainText("portal");
    await expect(v.locator("pre")).toContainText("10.0.0.1");
    v = await feature(page, "GitOps 기반 독 관리");
    await btn(v, "예시 작성").click();
    await btn(v, "변경 검토").click();
    await expect(v).toContainText("북마크 추가");
    v = await feature(page, "DIUN 이미지 알림");
    await expect(v).toContainText("api/hub/wave/diun");
    v = await feature(page, "NocoDB 외부 표");
    await expect(v).toContainText("nocodb");
    expect(errors).toEqual([]);
  } finally {
    await restore(page, url, initial);
  }
});
test("personal records: price, delivery, visits, course and weekly achievements", async ({ page }) => {
  await enter(page);
  const prices = await get(page, "hub/wave/prices");
  const url = "hub/wave/personal",
    initial = await get(page, url);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let v;
  async function add(kind, name, values = {}) {
    await btn(v, kind + " 추가").click();
    await v.getByLabel(kind + " 이름", { exact: true }).fill(name);
    for (const [key, value] of Object.entries(values)) await v.getByLabel(key, { exact: true }).fill(value);
    await btn(v, kind + " 저장").click();
    await expect(btn(v, name + " 수정")).toBeVisible();
  }
  try {
    v = await feature(page, "제품 가격 추적");
    await add("제품", "phone", { "목표 가격": "99" });
    await v.getByLabel("phone 가격").fill("89");
    await btn(v, "가격 기록").click();
    await expect(v).toContainText("✓ 도달");
    v = await feature(page, "배송 통합 관리");
    await add("주문", "parcel", { "송장 번호": "12345678" });
    await v.getByLabel("배송 단계").selectOption("도착");
    await expect(v.getByText(/· 도착/).last()).toBeVisible();
    v = await feature(page, "개인 지도");
    await add("장소", "Seoul", { 위도: "37.5", 경도: "126.9" });
    await expect(v.getByLabel("방문 경로 지도")).toBeVisible();
    v = await feature(page, "학습 과정 제작");
    await add("과정", "Basics");
    await add("강의", "Introduction");
    await btn(v, "학습 완료").click();
    await expect(v).toContainText("1/1강");
    v = await feature(page, "개인 목표 관리");
    await add("장기 목표", "Distance");
    await add("월간 계획", "Plan");
    await add("주간 작업", "Run", { 실적: "5" });
    await v.getByRole("button", { name: /실적 반영/ }).click();
    await expect(v).toContainText("5 / 100");
    expect(errors).toEqual([]);
  } finally {
    await restore(page, "hub/wave/prices", prices);
    await restore(page, url, initial);
  }
});
test("AI draft requires preflight, saves a design, attaches evidence and never contacts a provider", async ({
  page,
}) => {
  await authenticate(page);
  const lib = "hub/wave/gallery",
    old = await get(page, lib);
  const initial = await get(page, "hub/ai");
  const errors = [],
    sent = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/hub/feed", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({
      response,
      json: { ...data, services: [{ id: "local", name: "test model", provider: "ollama" }] },
    });
  });
  await page.route("**/api/hub/ai", (r) =>
    r.fulfill({
      json: {
        ...initial,
        settings: {
          ...initial.settings,
          scopes: ["servers", "bookmarks", "apps", "documents", "pages", "tasks", "events"],
          model: "fixture",
          server: "local",
        },
      },
    }),
  );
  await page.route("**/api/hub/remote/local", (r) => r.fulfill({ json: { items: ["fixture"] } }));
  await page.route("**/api/hub/wave/material", (r) =>
    r.fulfill({ json: { items: [{ kind: "wiki", title: "테스트 자료", snippet: "근거" }] } }),
  );
  await page.route("**/api/hub/ai/preview", (r) =>
    r.fulfill({ json: { ...r.request().postDataJSON(), instruction: "점검용 규칙", digest: "abc" } }),
  );
  await page.route("**/api/hub/ai/ask", (r) => {
    const v = r.request().postDataJSON();
    sent.push(v);
    return r.fulfill({
      json: {
        text: JSON.stringify(
          v.mode === "design"
            ? { pages: ["요약"], parts: [{ id: "a", kind: "value", x: 0, y: 0, w: 70, h: 45 }] }
            : { groups: [{ title: "문서 모음", refs: [1, 501], note: "근거 확인" }] },
        ),
      },
    });
  });
  try {
    await page.goto("/");
    let v = await feature(page, "AI 위젯 제작");
    await btn(v, "전송 전 자료 검토").click();
    await expect(v).toContainText("점검용 규칙");
    await v.getByLabel("요청 내용").fill("수정한 배치");
    await expect(btn(v, "확인한 자료로 요청")).toHaveCount(0);
    expect(sent).toHaveLength(0);
    await btn(v, "전송 전 자료 검토").click();
    await btn(v, "확인한 자료로 요청").click();
    await btn(v, "갤러리에 배치 저장").click();
    await expect(btn(v, "갤러리에 저장됨")).toBeVisible();
    expect(sent[0].digest).toBe("abc");
    v = await feature(page, "AI 문서 자동 정리");
    await btn(v, "전송 전 자료 검토").click();
    await btn(v, "확인한 자료로 요청").click();
    await expect(v).toContainText("[[테스트 자료]]");
    expect(errors).toEqual([]);
  } finally {
    await restore(page, lib, old);
  }
});

test("music dynamic playlist and radio schedule are attached to the player", async ({ page }) => {
  await authenticate(page);
  const url = "hub/wave/radio",
    old = await get(page, url);
  try {
    await page.goto("/?app=music");
    await btn(page, "자동 목록과 라디오").click();
    const ui = page.getByRole("dialog", { name: "동적 재생목록과 개인 라디오" });
    await btn(ui, "자동 목록 추가").click();
    await ui.getByLabel("자동 목록 이름").fill("Evening");
    await btn(ui, "자동 목록 저장").click();
    await expect(btn(ui, "Evening 수정")).toBeVisible();
    await btn(ui, "방송 추가").click();
    await ui.getByLabel("방송 이름").fill("Station");
    await ui.getByLabel("자동 목록", { exact: true }).selectOption({ label: "Evening" });
    await btn(ui, "방송 저장").click();
    await expect(btn(ui, "라디오 시작")).toBeEnabled();
    await page.reload();
    await btn(page, "자동 목록과 라디오").click();
    await expect(ui).toContainText("Station");
  } finally {
    await restore(page, url, old);
  }
});
test("connected table, trace, mailbox and storage readers in the existing center", async ({ page }) => {
  await authenticate(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const providers = [
    "nocodb",
    "tempo",
    "imap",
    "webdav",
    "netbox",
    "karakeep",
    "librenms",
    "scrutiny",
    "immich",
    "audiobookshelf",
    "renovate",
    "phpipam",
  ];
  await page.route("**/api/hub/feed", async (r) => {
    const response = await r.fetch();
    const data = await response.json();
    await r.fulfill({
      response,
      json: { ...data, services: providers.map((provider) => ({ provider, id: provider, name: provider })) },
    });
  });
  await page.route("**/api/hub/remote/*", (r) => {
    const k = r.request().url().split("/").at(-1),
      p = r.request().postDataJSON();
    const data = {
      nocodb: { count: 2, items: [{ Price: 10 }, { Price: 40 }] },
      tempo: {
        items: p.item
          ? [{ name: "slow-query", service: "db", duration: 27, start: 0 }]
          : [{ id: "ff01", name: "HTTP" }],
      },
      imap: p.item
        ? { title: "Order", to: "shop@example.org", text: "Tracking 12345678", files: ["order.txt"] }
        : { items: [{ id: "1-1", name: "Order", sender: "shop", flags: [] }] },
      webdav: {
        rows: p.item
          ? [{ name: "hello.txt", key: "files/hello.txt", size: 18 }]
          : [{ folder: true, name: "files", key: "files/" }],
      },
      netbox: { count: 1, items: [{ name: "rack-A" }] },
      phpipam: { count: 1, cidr: "10.0.0.0/24", items: [{ name: "router", ip: "10.0.0.1" }] },
      librenms: { items: [{ name: "eth0", device: "nas", rx: 10, tx: 15 }] },
      scrutiny: { items: [{ name: "disk0", hours: 1, status: 0, temp: 43, wear: 5 }] },
      immich: { albums: [{ id: "trip", name: "Travel" }], items: [] },
      audiobookshelf: { items: [{ name: "Story", seconds: 120, at: Date.now() }] },
      karakeep: { items: [{ id: "kb", name: "Manual", url: "https://example.org", tags: [] }] },
      renovate: {
        items: [{ id: 2, name: "Upgrade", branch: "new", base: "main", url: "https://example.org" }],
      },
    };
    return r.fulfill({ json: data[k] || { items: [] } });
  });
  await page.goto("/");
  let v = await feature(page, "NocoDB 외부 표");
  await v.getByLabel("집계 열").selectOption("Price");
  await expect(v).toContainText("평균 25");
  v = await feature(page, "분산 요청 추적");
  await v.getByRole("button", { name: /HTTP/ }).click();
  await expect(v).toContainText("slow-query");
  v = await feature(page, "개인 이메일 클라이언트");
  await v.getByRole("button", { name: /Order/ }).click();
  await v.getByText("배송 정보 가져오기").click();
  await expect(v.getByLabel("송장 번호")).toHaveValue("12345678");
  v = await feature(page, "개인 파일 탐색기");
  await v.getByRole("button", { name: /files/ }).click();
  await expect(v).toContainText("hello.txt");
  for (const [name, text] of [
    ["NetBox 장비와 배선", "rack-A"],
    ["phpIPAM 주소 할당", "10.0.0.1"],
    ["LibreNMS 트래픽", "eth0"],
    ["Scrutiny 디스크 변화", "disk0"],
    ["Immich 앨범 편집", "Travel"],
    ["Audiobookshelf 청취 기록", "Story"],
    ["Karakeep 동기화", "Manual"],
    ["Renovate 업데이트", "Upgrade"],
  ]) {
    v = await feature(page, name);
    await expect(v).toContainText(text);
  }
  expect(errors).toEqual([]);
});
test("photo album uses reduced previews and similarity filter", async ({ page }) => {
  await enter(page);
  const path = "hub/wave/personal",
    old = await get(page, path);
  try {
    const v = await feature(page, "사진 라이브러리");
    const buffer = await page.locator(".startpage-art").first().screenshot({ type: "png" });
    await v.getByLabel("사진 선택").setInputFiles({ name: "dock.png", mimeType: "image/png", buffer });
    await btn(v, "사진 저장").click();
    await btn(v, "유사 사진").first().click();
    await expect(v).toContainText("필터 해제");
    const current = await get(page, path);
    expect(current.photos[0].signature.length).toBe(64);
    expect(current.photos[0].thumb.slice(0, 4)).toBe("/9j/");
  } finally {
    await restore(page, path, old);
  }
});
