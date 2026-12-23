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
let testCookies;
async function authenticate(page, base = "") {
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
    // The API can answer a read before the previous save has refreshed the UI.
    // Escape is intentionally blocked until the editor finishes that update.
    await expect(btn(root, "독 센터 닫기")).toBeEnabled();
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
const prefs = async (page) => (await get(page, "hub/desk")).prefs;
async function restore(page, before) {
  await put(page, "hub/desk", { ...before, revision: (await prefs(page)).revision });
}
const anchors = (page) => page.locator(".startpage-category a[data-bookmark-id]:visible");
test("site child links persist, input stays within the URL and a multi-selection reaches the footer", async ({
  page,
}) => {
  await enter(page);
  const before = await prefs(page),
    a = anchors(page).first(),
    id = await a.getAttribute("data-bookmark-id");
  const panel = page.locator(".startpage-panel").first(),
    height = (await panel.boundingBox()).height;
  try {
    await a.click({ button: "right" });
    await btn(page, "사이트 바로가기").click();
    const sheet = page.locator("dialog.dk-sheet");
    await btn(sheet, "바로가기 추가").click();
    await sheet.getByLabel("바로가기 이름 1").fill("이슈 보기");
    await sheet.getByLabel("바로가기 주소 1").fill("https://example.org/issues/{value}");
    await sheet.getByLabel("북마크를 누르면 입력창부터 열기").check();
    await sheet.getByLabel("개인 호출명").fill("내사이트");
    await btn(sheet, "저장").click();
    await expect(sheet).toHaveCount(0);
    expect((await prefs(page)).utility.sites[id][0].primary).toBe(true);
    await page.reload();
    await expect(a).toHaveAttribute("aria-haspopup", "dialog");
    await a.click();
    await sheet.getByLabel("입력값").fill("12/?#");
    await expect(sheet).toContainText("https://example.org/issues/12%2F%3F%23");
    await page.keyboard.press("Escape");
    await a.click({ button: "right" });
    await btn(page, "하단바에서 선택").click();
    await anchors(page).nth(1).click();
    await expect(page.locator(".hz-tray")).toContainText("2개");
    await btn(page, "태그로 묶기").click();
    await btn(sheet, "보관함으로 보내기").click();
    await expect(sheet.locator(".hz-scroll > div")).toHaveCount(2);
    await page.keyboard.press("Escape");
    expect((await panel.boundingBox()).height).toBe(height);
  } finally {
    await restore(page, before);
  }
});
test("relocate previews, replaces and restores a full group through the ordinary undo stack", async ({
  page,
}) => {
  await enter(page);
  const a = anchors(page).first(),
    url = await a.getAttribute("href");
  const section = await feature(page, "북마크 주소 일괄 이전");
  await section.getByLabel("이전 주소").fill(new URL(url).origin);
  await section.getByLabel("새 주소").fill("https://dock-proof.example.org/new");
  await btn(section, "주소 대조").click();
  await expect(section.locator(".hz-scroll")).toContainText("https://dock-proof.example.org/new");
  await section.getByRole("button", { name: /개 주소 이전$/ }).click();
  await expect(section.locator("output")).toContainText("주소를 변경");
  await page.keyboard.press("Escape");
  await expect(a).toHaveAttribute("href", /dock-proof/);
  await page.keyboard.press("Control+z");
  await expect(a).toHaveAttribute("href", url);
});
test("drop text and file to write a private wiki page with a retrievable file", async ({ page }) => {
  await enter(page);
  await page.locator('.footer-item[data-sort-id="tray"]').waitFor({state:"attached"});
  const source = await page.evaluateHandle(() => {
    const transfer = new globalThis.DataTransfer();
    transfer.setData("text/plain", "보관함 첫 문장");
    return transfer;
  });
  await page.locator("body").dispatchEvent("dragover", { dataTransfer: source });
  await page.locator(".hz-drop").dispatchEvent("drop", { dataTransfer: source });
  const file = await page.evaluateHandle(() => {
    const transfer = new globalThis.DataTransfer();
    transfer.items.add(new File(["proof"], "tray.txt", { type: "text/plain" }));
    return transfer;
  });
  await page.locator("body").dispatchEvent("dragover", { dataTransfer: file });
  await page.locator(".hz-drop").dispatchEvent("drop", { dataTransfer: file });
  await btn(page, "보관함 2").click();
  const sheet = page.locator("dialog.dk-sheet");
  await sheet.getByLabel("제목", { exact: true }).fill("시험 메모 " + Date.now());
  await btn(sheet, "메모로 저장").click();
  await expect(sheet).toHaveCount(0);
  const saved = (await get(page, "workspace/wiki")).records.at(-1);
  expect(saved.body).toContain("보관함 첫 문장");
  expect(await (await page.request.get(saved.body.split("\n").at(-1))).text()).toBe("proof");
});
test("Tab opens bookmark actions, priority survives reload and frozen results can be subtracted", async ({
  page,
}) => {
  await enter(page);
  const before = await prefs(page),
    name = await anchors(page).first().getAttribute("title");
  const search = page.locator("dialog.portal-search"),
    input = search.getByLabel("검색어", { exact: true });
  try {
    await btn(page, "검색 열기").click();
    await input.fill(name);
    await input.press("ArrowDown");
    await input.press("Tab");
    await btn(search, "이 검색어에서 우선 표시").click();
    await expect(search.locator(".search-location").first()).toContainText("검색어 고정");
    await page.reload();
    await btn(page, "검색 열기").click();
    await input.fill(name);
    await expect(search.locator(".search-location").first()).toContainText("검색어 고정");
    await btn(search, "북마크 필터").click();
    await btn(search, "결과 고정").click();
    await input.fill(name);
    await btn(search, "제외").click();
    await expect(search.locator(".search-bookmark")).toHaveCount(0);
    await btn(search, "교집합").click();
    await expect(search.locator(".search-bookmark").first()).toContainText(name);
    await search.locator(".hz-refine button").last().click();
    await expect(page.locator(".hz-tray")).toBeVisible();
  } finally {
    await restore(page, before);
  }
});
test("pasting a table keeps it local and selected columns are saved to wiki", async ({ page }) => {
  await enter(page);
  await btn(page, "검색 열기").click();
  const search = page.locator("dialog.portal-search"),
    input = search.getByLabel("검색어", { exact: true });
  await input.evaluate((el) => {
    const data = new globalThis.DataTransfer();
    data.setData("text/plain", '분류,수량,비고\r\n"셀,하나",12,\r\n둘,-2,쓰지않음');
    el.dispatchEvent(
      new globalThis.ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  await expect(search).toContainText("빈칸 1개");
  await btn(search, "합계 10 · 차트").click();
  await expect(search.getByLabel("수량 임시 차트")).toContainText("-2");
  await search.getByLabel("비고").uncheck();
  await btn(search, "선택 열을 위키·칸반으로").click();
  const sheet = page.locator("dialog.dk-sheet");
  await sheet.getByLabel("제목", { exact: true }).fill("시험 메모 " + Date.now());
  await btn(sheet, "메모로 저장").click();
  await expect(sheet).toHaveCount(0);
  const saved = (await get(page, "workspace/wiki")).records.at(-1);
  expect(saved.body).toContain("셀,하나\t12");
  expect(saved.body).not.toContain("쓰지않음");
});
test("record calls retrieve a document under a personal name", async ({ page }) => {
  await enter(page);
  const before = await prefs(page),
    doc = await get(page, "workspace/wiki");
  const row = {
    id: "horizon" + Date.now(),
    title: "공통문서" + Date.now(),
    section: "개발",
    body: "서버 관리 절차",
  };
  await put(page, "workspace/wiki", { ...doc, records: [...doc.records, row] });
  try {
    await btn(page, "검색 열기").click();
    const search = page.locator("dialog.portal-search"),
      input = search.getByLabel("검색어", { exact: true });
    await input.fill(row.title);
    await btn(search, row.title + " 다음 동작").click();
    await search.getByLabel("결과 호출명").fill("서버당번");
    await btn(search, "호출명 저장").click();
    await expect(search.getByLabel("결과 호출명")).toHaveCount(0);
    await input.fill("서버당번");
    await expect(search.locator(".hz-record").first()).toContainText(row.title);
    await expect(search.locator(".hz-record").first()).toContainText("개발");
  } finally {
    await restore(page, before);
  }
});
test("extension source is editable and an input URL is attached while creating a bookmark", async ({
  page,
}) => {
  await authenticate(page);
  const title = "이슈 " + Date.now(),
    before = await prefs(page);
  const hash = new URLSearchParams({
    "dock-save": "https://example.test/issues",
    source: "https://docs.example.org/a?secret=yes#part",
    quote: "본문 인용",
    title,
  });
  await page.goto("/#" + hash);
  const dialog = page.getByRole("dialog", { name: "북마크 빠른 추가" });
  await expect(dialog.getByLabel("관련 메모")).toHaveValue("출처 · https://docs.example.org/a\n“본문 인용”");
  await dialog.locator("summary").filter({ hasText: "열 때 값을 입력하는 주소" }).click();
  await dialog.getByLabel("입력 주소", { exact: true }).fill("https://example.test/issues/{value}");
  await btn(dialog, "북마크 저장").click();
  await expect(dialog).toHaveCount(0);
  const data = (await prefs(page)).utility;
  expect(
    Object.values(data.sites)
      .flat()
      .find((v) => v.name === title)?.primary,
  ).toBe(true);
  const saved = Object.keys(data.sites).find((id) => data.sites[id].some((r) => r.name === title));
  await page.request.delete("/api/bookmarks/" + saved, { headers });
  await restore(page, before);
});
test("site notes and confirmed redirects remain in the weekly review", async ({ page }) => {
  await enter(page);
  const before = await prefs(page);
  try {
    const a = anchors(page).first();
    await a.click({ button: "right" });
    await btn(page, "서비스 상세 · 태그").click();
    const panel = page.locator("dialog.hub-center");
    await panel.locator("summary").filter({ hasText: "사이트별 작업 기록" }).click();
    await panel.getByLabel("방문 이유와 메모").fill("장애 원인 확인");
    await panel.getByLabel("직접 확인한 최종 도착 주소").fill("https://moved.example.org/new");
    await btn(panel, "기록 남기기").click();
    await expect(panel.locator(".hz-scroll")).toContainText("장애 원인 확인");
    await btn(panel, "주간 정리함에 추가").click();
    await expect(panel.getByText(/다음에 열면 완료 · /)).toBeVisible();
    const review = await feature(page, "주간 정리함과 주소 변경 후보");
    await expect(review).toContainText("일시 경유 가능");
    await btn(review, "읽음 표시").click();
    await btn(review, "보관").click();
    await expect(review).toContainText("주간 정리함 · 0개");
    await btn(review, "보관 포함 전체").click();
    await expect(btn(review, "보관 해제")).toBeVisible();
  } finally {
    await restore(page, before);
  }
});
test("multi-selection moves bookmarks and supports undo", async ({ page }) => {
  await enter(page);
  const before = (await get(page, "portal")).tabs[0],
    a = anchors(page).first();
  const id = await a.getAttribute("data-bookmark-id"),
    dest = before.categories.find((c) => !c.links.some((l) => l.id === id));
  await a.click({ button: "right" });
  await btn(page, "하단바에서 선택").click();
  await anchors(page).nth(1).click();
  await btn(page.locator(".hz-tray"), "이동").click();
  const sheet = page.locator("dialog.dk-sheet");
  await sheet.locator("select").selectOption(dest.id);
  await sheet.getByRole("button", { name: /개 이동/ }).click();
  await expect(sheet).toHaveCount(0);
  const at = async () =>
    (await get(page, "portal")).tabs[0].categories.find((c) => c.links.some((l) => l.id === id)).id;
  expect(await at()).toBe(dest.id);
  await page.keyboard.press("Control+z");
  await expect.poll(at).not.toBe(dest.id);
});
test("linked widget selection compares values and marks its source", async ({ page }) => {
  await authenticate(page);
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks",
    d = await get(page, path),
    b = await get(page, grid),
    old = await prefs(page);
  const url = "/api/integrations/prometheus",
    res = await page.request.post(url, {
      headers,
      data: { name: "비교 시험", base_url: "https://prom.example.test" },
    });
  expect(res.ok(), await res.text()).toBe(true);
  const { id } = await res.json(),
    metrics = [{ name: "VM", query: "up", unit: "", decimals: 0 }];
  await page.route(/\/api\/integrations\/prometheus\/[^/]+\/evaluate(?:\?canvas_id=[^&]+)?$/, (r) =>
    r.fulfill({ json: { metrics: [{ times: [Math.floor(Date.now() / 1000)], values: [12] }] } }),
  );
  try {
    const result = await put(page, path, {
      ...d,
      widgets: [
        ...d.widgets,
        ...[0, 1].map((i) => ({
          title: "비교 " + i,
          widget_type: "prometheus.overview",
          integration_id: id,
          layout: { x: i * 6, y: 0, w: 6, h: 4 },
          config: { metrics, window: "1h" },
        })),
      ],
    });
    const tiles = result.widgets
      .filter((r) => r.integration_id === id)
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((r, i) => ({ i: "widget-" + r.id, x: i * 6, y: 0, w: 6, h: 5 }));
    await put(page, grid, { revision: b.revision, tiles });
    await enter(page);
    const card = page.locator('[data-tile="' + tiles[0].i + '"]').first();
    await card.focus();
    await page.keyboard.down("Space");
    await expect(page.locator(".hz-cover")).toContainText("비교 0");
    await page.keyboard.up("Space");
    await expect(page.locator(".hz-cover")).toHaveCount(0);
    await expect(card).toBeFocused();
    await card.locator(":scope > header").click({ button: "right" });
    await page.getByRole("menuitem", { name: "상세 화면 고정" }).click();
    await expect(page.locator(".hz-side")).toContainText("비교 0");
    await btn(page, "고정 화면 접기").click();
    await btn(page, "고정 화면 펼치기").click();
    await btn(page, "상세 고정 해제").click();
    const markers = anchors(page);
    const before = await page.locator(".startpage-art").first().boundingBox();
    await markers.first().dragTo(markers.nth(1));
    const compare = page.locator(".hz-cover");
    await expect(compare).toContainText("서비스 비교");
    await compare.locator("select").first().selectOption(id);
    await compare.locator("select").last().selectOption(id);
    await expect(compare.locator("tbody")).toContainText("12");
    await btn(compare, "비교 닫기").click();
    expect(await page.locator(".startpage-art").first().boundingBox()).toEqual(before);
    for (const tile of tiles) {
      await page
        .locator('[data-tile="' + tile.i + '"] > header')
        .first()
        .click({ button: "right" });
      await page.getByRole("menuitem", { name: "하단바에서 선택" }).click();
    }
    await btn(page, "위젯 비교").click();
    const sheet = page.locator("dialog.dk-sheet");
    await expect(sheet.locator("th")).toHaveCount(3);
    await page.keyboard.press("Escape");
    await btn(page.locator(".hz-tray"), "기준 설정").click();
    await sheet.getByLabel("기준 이름").fill("작업 직전");
    await btn(sheet, "연결된 서버 1개에 현재 시각 기록").click();
    await expect(sheet).toHaveCount(0);
    expect(
      Object.values((await prefs(page)).marks).some((m) => m.server === id && m.label === "작업 직전"),
    ).toBe(true);
  } finally {
    await restore(page, old);
    await put(page, grid, { ...b, revision: (await get(page, grid)).revision });
    await put(page, path, { ...d, revision: (await get(page, path)).revision });
    await page.request.delete(url + "/" + id, { headers });
  }
});
test("design summary/detail together, merge by VM number and repeat only running guests", async ({
  page,
}) => {
  await authenticate(page);
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks",
    d = await get(page, path),
    b = await get(page, grid);
  const connect = async (kind, details) => {
    const response = await page.request.post("/api/integrations/" + kind, {
      headers,
      data: { name: "결합 검증", base_url: "https://joins.example.test", ...details },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).id;
  };
  const prom = await connect("prometheus", {}),
    pve = await connect("proxmox", { token_id: "read@pve!dock", token: "test-join" });
  let swap = false;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/\/api\/integrations\/proxmox\/[^/]+\/refresh(?:\?canvas_id=[^&]+)?$/, (r) =>
    r.fulfill({
      json: {
        config: { enabled: true },
        error: "",
        data: {
          nodes: [],
          summary: { cpu: 0.3 },
          guests: ["복숭아", "사과"].map((name, i) => ({
            type: "qemu",
            name,
            vmid: i + 300,
            node: "PVE",
            status: i === Number(swap) ? "running" : "stopped",
          })),
        },
      },
    }),
  );
  await page.route(/\/api\/integrations\/prometheus\/[^/]+\/evaluate(?:\?canvas_id=[^&]+)?$/, (r) =>
    r.fulfill({
      json: r.request().postDataJSON().labels
        ? {
            series: [300, 301, 310].map((vmid) => ({ labels: { vmid: String(vmid) }, values: [vmid - 200] })),
          }
        : { metrics: [{ values: [5] }] },
    }),
  );
  try {
    await page.goto("/?edit=1");
    const editor = page.locator("dialog.canvas-editor");
    await btn(page, "북마크에 배치").click();
    await btn(page, "커스텀 위젯 만들기").click();
    await editor.getByLabel("위젯 이름").fill("통합 서버");
    await btn(editor, "Proxmox VE 추가").click();
    await editor.getByLabel("연동 서버").selectOption(pve);
    await btn(editor, "Prometheus 추가").click();
    await editor.getByLabel("연동 서버").selectOption(prom);
    await editor.getByRole("textbox", { name: "PromQL", exact: true }).fill("up");
    await editor.locator("summary").filter({ hasText: "요약·상세 디자인" }).click();
    await editor.getByLabel("요약 테두리").check();
    await editor.getByLabel("상세 글꼴").selectOption("monospace");
    await editor.getByLabel("시험 입력").selectOption("error");
    await expect(editor.locator(".hz-sample").last()).toContainText("권한 없음");
    await btn(editor, "예상 결과 저장").click();
    await editor.locator("summary").filter({ hasText: "요약·상세 디자인" }).click();
    await editor.locator("summary").filter({ hasText: "목록으로 카드" }).click();
    await editor.getByLabel("원본의 행마다 표시").check();
    await editor.getByRole("combobox", { name: "결합 원본", exact: true }).selectOption("1");
    await editor.getByLabel("조건 열").fill("status");
    await editor.getByLabel("일치할 값").fill("running");
    await btn(editor, "목록 대조").click();
    await expect(editor.locator(".hz-rows")).toContainText("결합 2행");
    await expect(editor.locator(".hz-rows")).toContainText("결합되지 않음 · 310");
    await expect(editor.locator(".hz-clones")).toContainText("복숭아");
    await expect(editor.locator(".hz-clones")).not.toContainText("사과");
    await editor.getByLabel("탐색 순서").fill("node:value");
    await expect(editor.locator(".hz-clones")).toContainText("합계 100");
    await editor.locator(".hz-clones button").first().click();
    await expect(editor.locator(".hz-clones")).toContainText("복숭아");
    await editor.getByLabel("탐색 순서").fill("");
    await btn(editor, "저장하고 북마크에 추가").click();
    if (await btn(page,"그대로 추가").isVisible()) await btn(page,"그대로 추가").click();
    await expect(editor).toHaveCount(0);
    const widget = (await get(page, path)).widgets.find((r) => r.title === "통합 서버");
    expect(widget.config.summary.border).toBe(true);
    expect(widget.config.detail.font).toBe("monospace");
    expect(widget.config.examples).toHaveLength(1);
    swap = true;
    await page.goto("/");
    const card = page.locator('[data-tile="widget-' + widget.id + '"] .hz-clones');
    await expect(card).toContainText("사과");
    await expect(card).not.toContainText("복숭아");
    expect(errors).toEqual([]);
  } finally {
    await put(page, grid, { ...b, revision: (await get(page, grid)).revision });
    await put(page, path, { ...d, revision: (await get(page, path)).revision });
    for (const [kind, id] of [
      ["prometheus", prom],
      ["proxmox", pve],
    ])
      await page.request.delete("/api/integrations/" + kind + "/" + id, { headers });
  }
});
test("device preferences reduce motion and menu items without losing the full list", async ({ page }) => {
  await enter(page);
  const panel = await feature(page, "이 기기의 절전과 간단 모드");
  await panel.getByRole("combobox", { name: "절전 모드" }).selectOption("always");
  await expect(page.locator("html")).toHaveAttribute("data-dock-eco", "true");
  const nav = page.locator(".hub-center nav").first(),
    initial = await nav.locator("button").count();
  await panel.getByLabel("자주 쓰는 독 센터 메뉴만 먼저 보기").check();
  expect(await nav.locator("button").count()).toBeLessThan(initial);
  await btn(nav, "전체 메뉴").click();
  await expect(btn(nav, "자주 쓰는 메뉴")).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-dock-eco", "true");
  await btn(page, "절전 설정").click();
  await expect(page.getByRole("combobox", { name: "절전 모드" })).toHaveValue("always");
  const budget = await feature(page, "데이터 갱신 비용과 한도");
  await budget.getByRole("combobox", { name: "분당 갱신 한도" }).selectOption("5");
  await expect(budget).toContainText("중복 절약");
});
test("smart modes need consent and repeated use before appearing in the top bar", async ({ page }) => {
  await enter(page);
  const section = await feature(page, "스마트 독 모드");
  await section.getByLabel("함께 여는 앱 제안 받기").check();
  for (const app of ["wiki", "kanban", "wiki", "kanban"]) {
    await page.goto("/?app=" + app);
    await expect(page.locator(".hub-actions")).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            JSON.parse(
              globalThis.localStorage.getItem(
                Object.keys(globalThis.localStorage).find((k) => k.startsWith("dock:device-prefs:")),
              ) || "{}",
            ).last,
        ),
      )
      .toBe(app);
  }
  await page.goto("/");
  const settings = await feature(page, "스마트 독 모드");
  await expect(settings).toContainText("3회");
  await settings.getByLabel("모드 이름").fill("개발 작업");
  await btn(settings, "모드 저장").click();
  await btn(settings, "시작").click();
  await expect(page.locator(".hub-actions")).toContainText("개발 작업");
});
test("personal call names can launch an app directly", async ({ page }) => {
  await enter(page);
  const before = await prefs(page);
  try {
    await btn(page, "검색 열기").click();
    const input = page.getByLabel("검색어", { exact: true });
    await input.fill("!기능 칸반");
    const row = page.getByRole("option").filter({ hasText: "기본 앱 · kanban" }).first();
    await row.hover();
    await input.press("Tab");
    await page.getByLabel("결과 호출명").fill("내작업대");
    await btn(page, "호출명 저장").click();
    await expect(page.getByLabel("결과 호출명")).toHaveCount(0);
    await input.fill("내작업대");
    await page.getByRole("option").filter({ hasText: "개인 호출명" }).first().click();
    await expect(page).toHaveURL(/app=kanban/);
  } finally {
    await restore(page, before);
  }
});

test("footer jobs jump to the imported local file", async ({ page }) => {
  await enter(page);
  const files = await feature(page, "파일 · 사진 앨범 · 전자책 · OCR");
  await files
    .locator("input[type=file]")
    .first()
    .setInputFiles({ name: "proof.txt", mimeType: "text/plain", buffer: Buffer.from("job target reached") });
  await page.keyboard.press("Escape");
  await btn(page, "진행 중인 작업").click();
  await btn(page, "완료 · 결과 보기").first().click();
  await expect(page.getByLabel("파일 이름", { exact: true })).toHaveValue("proof.txt");
  await btn(page, "텍스트 보기").click();
  await expect(page.locator("dialog.hub-center")).toContainText("job target reached");
});
test("response criteria persist and recovery clears the footer count", async ({ page }) => {
  const now = Math.floor(Date.now() / 1000);
  const alarm = {
    id: "sample-alarm-1",
    at: now,
    message: "가상 서버 · 연결 실패",
    kind: "alarm",
    seen: false,
  };
  let recovered = false;
  await page.route("**/api/hub/feed", async (route) => {
    const response = await route.fetch(),
      feed = await response.json();
    feed.events = [alarm];
    if (recovered)
      feed.events.unshift({
        ...alarm,
        id: "sample-recovery-1",
        at: now + 1,
        message: "가상 서버 · 연결 복구",
        kind: "recovery",
      });
    await route.fulfill({ response, json: feed });
  });
  await enter(page);
  const before = await prefs(page);
  try {
    const section = await feature(page, "대응이 필요한 알림");
    await section.locator("summary").filter({ hasText: "가상 서버" }).click();
    await section.getByLabel("응답과 처리 기준").fill("점검 후 복구 확인");
    await btn(section, "기준 저장").click();
    await expect
      .poll(async () => (await prefs(page)).utility.responses[alarm.id]?.note)
      .toBe("점검 후 복구 확인");
    await section.getByRole("checkbox").first().click();
    await expect(section.getByRole("checkbox").first()).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(btn(page, "대응 1")).toBeVisible();
    recovered = true;
    await page.reload();
    const next = await feature(page, "대응이 필요한 알림");
    await btn(next, "정리됨 1").click();
    await expect(next).toContainText("가상 서버");
    await expect(btn(page, "대응 1")).toHaveCount(0);
  } finally {
    await restore(page, before);
  }
});
test("quality map separates insufficient, failed and trusted hours", async ({ page }) => {
  await enter(page);
  const link = (await get(page, "portal")).tabs[0].categories[0].links[0];
  const hour = Math.floor(Date.now() / 3600000) * 3600;
  const hours = { [hour - 7200]: [12, 2, 1200], [hour - 3600]: [1, 1, 5] };
  await page.route("**/api/hub/observations", async (route) => {
    const response = await route.fetch(),
      data = await response.json();
    await route.fulfill({
      response,
      json: {
        ...data,
        monitor_info: { demo: { interval: 300, history: [] } },
        monitors: { [link.id]: "demo" },
        calendar: { demo: hours },
      },
    });
  });
  const section = await feature(page, "오류 예산과 관측 품질");
  const cells = section.locator(".hz-map button");
  await expect(cells).toHaveCount(24);
  await cells.nth(22).click();
  await expect(section).toContainText("실패 2회");
  await expect(section).toContainText("평균 응답 100.0 ms");
  await expect(section).toContainText("자료 부족");
});

test("drag on timeline links metrics and requests, shared notes and dock rewind", async ({ page }) => {
  const hour = Math.floor(Date.now() / 3600000) * 3600;
  await page.route("**/api/hub/feed", async (r) => {
    const response = await r.fetch(),
      f = await response.json();
    f.services.push({ id: "proof-chart", name: "타임라인 서버", provider: "prometheus" });
    f.monitors.push({ id: "proof-monitor", name: "검사 원본", links: ["link1"] });
    await r.fulfill({ response, json: f });
  });
  await page.route("**/api/hub/observations", async (r) => {
    const response = await r.fetch(),
      data = await response.json();
    data.series["proof-chart"] = Array.from({ length: 6 }, (_, i) => [hour - 3600 * (6 - i), { cpu: i * 3 }]);
    data.samples["proof-chart"] = { [hour - 3600]: { cpu: 3 } };
    data.monitor_info["proof-monitor"] = {
      history: [
        { at: hour - 10800, ms: 88, state: "up" },
        { at: hour - 3600, ms: 55, state: "down" },
      ],
    };
    await r.fulfill({ response, json: data });
  });
  await enter(page);
  const before = await prefs(page),
    room = await (
      await page.request.post("/api/hub/rooms", { headers, data: { title: "차트 검증" } })
    ).json();
  try {
    const section = await feature(page, "통합 장애 타임라인");
    await section.getByLabel("시간축 원본").selectOption("proof-chart");
    await btn(section, "글 요약").click();
    await expect(section).toContainText("최저값");
    await btn(section, "표").click();
    const first = section.locator("tbody button").first();
    await first.focus();
    await first.press("ArrowRight");
    await expect(section.locator("tbody button").nth(1)).toBeFocused();
    await btn(section, "그래프").click();
    const box = await section.locator("svg.hz-plot").boundingBox();
    const x = (v) => box.x + box.width * v,
      y = box.y + box.height * 0.5;
    await expect(section).toContainText("55 ms");
    await page.mouse.move(x(0.18), y);
    await page.mouse.down();
    await page.mouse.move(x(0.72), y, { steps: 7 });
    await page.mouse.up();
    await expect(section).not.toContainText("55 ms");
    await expect(section).toContainText("88 ms");
    await section.locator("summary").filter({ hasText: "지점과 구간" }).click();
    await section.getByLabel("이 서버의 공유 주석").selectOption(room.key);
    await section.getByPlaceholder("작업 내용 또는 관측 결과").fill("교체 작업");
    await btn(section, "공유 공간에 저장").click();
    await expect(section).toContainText("교체 작업");
    const saved = (await get(page, "hub/rooms")).find((r) => r.key === room.key).entries[0];
    expect(saved.annotation.end).toBeGreaterThan(saved.annotation.at);
    expect(JSON.stringify(saved)).not.toContain("proof-chart");
    await btn(section, "이전 필터").click();
    await expect(section).toContainText("55 ms");
    await section.locator("svg.hz-plot").click();
    await btn(section, "독에서 확인").click();
    await expect(btn(page, "시점 되감기")).toHaveAttribute("aria-pressed", "true");
  } finally {
    await restore(page, before);
    const latest = (await get(page, "hub/rooms")).find((r) => r.key === room.key);
    if (latest)
      await page.request.delete("/api/hub/rooms/" + room.key + "?revision=" + latest.revision, { headers });
  }
});

test("alarm checklist, incident handoff and follow-up retain the selected version", async ({ page }) => {
  const now = Math.floor(Date.now() / 1000);
  await page.route("**/api/hub/feed", async (route) => {
    const response = await route.fetch(),
      feed = await response.json();
    feed.events = [
      { id: "alarm-proof", at: now, message: "시연 서버 · 연결 실패", kind: "alarm", seen: false },
    ];
    await route.fulfill({ response, json: feed });
  });
  await enter(page);
  const before = await prefs(page),
    hub = await get(page, "hub");
  let key;
  try {
    const manuals = await feature(page, "운영 절차서");
    await manuals.getByLabel("절차서 이름").fill("가용성 절차");
    await manuals.getByLabel("장애 유형 또는 경보 문구").fill("연결 실패");
    await manuals.getByLabel("절차서 버전").fill("2.1");
    await manuals.getByLabel("점검 단계").fill("주소 비교\n경로 확인");
    await btn(manuals, "절차서 저장").click();
    await expect(manuals).toContainText("v2.1");
    const alerts = await feature(page, "대응이 필요한 알림");
    await alerts.locator("summary").filter({ hasText: "시연 서버" }).click();
    await alerts.locator("summary").filter({ hasText: "대응 절차 1개" }).click();
    await alerts.getByLabel("경로 확인").click();
    await expect(alerts.getByLabel("경로 확인")).toBeChecked();
    await btn(alerts, "장애 대응실에서 열기").click();
    const start = page.getByLabel("대응 담당자", { exact: true });
    await start.fill("주간");
    await btn(page, "대응 시작").click();
    await expect(page.getByText("인계 · 주간", { exact: false })).toBeVisible();
    key = (await get(page, "hub/rooms")).find((v) => v.entries[0]?.title === "시연 서버 · 연결 실패")?.key;
    expect(key).toBeTruthy();
    await page.getByLabel("기록 종류").selectOption("가설");
    await page.getByLabel("기록 내용").fill("배포 직후 캐시 누락");
    await btn(page, "기록 추가").click();
    await expect(btn(page, "가설 확인")).toBeVisible();
    await page.getByLabel("기록 종류").selectOption("후속 작업");
    await page.getByLabel("기록 내용").fill("복원 훈련");
    await page.getByLabel("작업 담당자").fill("당직");
    await page.getByLabel("완료 기한").fill("2027-03-01");
    await btn(page, "기록 추가").click();
    await btn(page, "작업 완료").click();
    await expect(btn(page, "완료 · 다시 열기")).toBeVisible();
    await page.getByLabel("인계받을 담당자").fill("야간");
    await page.getByLabel("다음 점검 시각").fill("2027-02-01T22:15");
    await btn(page, "인계 기록").click();
    await expect(page.getByText("인계 · 야간", { exact: false })).toBeVisible();
    await page.reload();
    const cases = await feature(page, "장애 대응실과 사후 조치");
    await expect(cases).toContainText("미확인 가설 1건");
    await expect(cases).toContainText("남은 작업 0건");
    await expect(cases).toContainText("야간");
  } finally {
    await restore(page, before);
    await put(page, "hub", { settings: hub.settings, revision: (await get(page, "hub")).revision });
    const room = (await get(page, "hub/rooms")).find((v) => v.key === key);
    if (room)
      await page.request.delete("/api/hub/rooms/" + room.key + "?revision=" + room.revision, { headers });
  }
});

test("readability and touch settings keep the dock shape and allow a reversible preview", async ({
  page,
}) => {
  await enter(page);
  const art = page.locator(".startpage-art").first(),
    panel = page.locator(".startpage-panel").first(),
    bounds = await art.boundingBox(),
    height = (await panel.boundingBox()).height;
  const form = await feature(page, "화면과 입력 맞춤");
  await form.getByLabel("한 손 조작").selectOption("right");
  await form.getByLabel("화면 전환", { exact: false }).first().selectOption("off");
  await form.locator("summary").filter({ hasText: "읽기 크기" }).click();
  await form.getByLabel("데스크톱 북마크 링크", { exact: true }).press("ArrowRight");
  await expect(form).toContainText("보이는 링크");
  await expect(page.locator("html")).toHaveAttribute("data-page-motion", "off");
  await form.locator("summary").filter({ hasText: "기본값과 비교" }).click();
  await form.getByRole("checkbox", { name: /화면 전환/ }).check();
  await expect(page.locator("html")).toHaveAttribute("data-page-motion", "system");
  await btn(form, "미리보기 해제").click();
  await expect(page.locator("html")).toHaveAttribute("data-page-motion", "off");
  const quality = await feature(page, "화면 품질과 명암 검사");
  await btn(quality, "현재 독 검사").click();
  await expect(quality).toContainText("글자와 상태 색의 배경 대비");
  await page.keyboard.press("Escape");
  expect((await panel.boundingBox()).height).toBe(height);
  expect((await art.boundingBox()).width).toBe(bounds.width);
  await expect(page.locator("dialog.hub-center")).toHaveCount(0);
  await page
    .locator("footer.startpage-statusbar")
    .evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const footer = await page.locator("footer.startpage-statusbar").boundingBox();
  await page.mouse.move(footer.x + footer.width * 0.6, footer.y + 9);
  await page.mouse.down();
  await expect(page.getByRole("group", { name: "한 손 메뉴" })).toBeVisible();
  await page.mouse.up();
  await btn(page.locator(".hz-reach"), "검색").click();
  await expect(page.getByLabel("검색어", { exact: true })).toBeVisible();
});
test("keyboard resizes tiles and announces saved space", async ({ page }) => {
  await authenticate(page);
  const path = "dashboard/bookmarks",
    old = await get(page, path);
  try {
    await put(page, path, { ...old, tiles: [{ i: "shopping", x: 0, y: 0, w: 6, h: 3 }] });
    await page.goto("/?edit=1");
    const handle = btn(page, "장보기 위치 변경");
    await handle.press("Shift+ArrowRight");
    await expect(page.locator(".hz-readout").first()).toContainText("너비 7");
    await handle.press("Alt+ArrowRight");
    await expect.poll(async () => (await get(page, path)).tiles[0].x).toBe(1);
    await expect(page.locator(".hz-readout").first()).toContainText("빈 열 5개");
  } finally {
    await put(page, path, { ...old, revision: (await get(page, path)).revision });
  }
});

test("a crowded dock offers a stack and restores a selected branch only on apply", async ({ page }) => {
  await authenticate(page);
  const path = "dashboard/bookmarks",
    old = await get(page, path);
  try {
    await put(page, path, {
      ...old,
      tiles: [
        { i: "wiki", x: 0, y: 0, w: 12, h: 3 },
        { i: "kanban", x: 0, y: 3, w: 12, h: 3 },
      ],
    });
    await page.goto("/?edit=1");
    await btn(page, "북마크에 배치").click();
    const picker = page.getByRole("dialog", { name: "북마크에 배치" });
    await btn(picker, "앱 위젯").click();
    await picker.getByLabel("배치할 앱과 위젯 찾기").fill("장보기");
    await btn(picker, "장보기 배치").click();
    await btn(page, "스택으로 묶기").click();
    await btn(page, "선택한 방식으로 배치").click();
    await expect.poll(async () => (await get(page, path)).tiles.filter((t) => !!t.deck).length).toBe(2);
    await btn(page, "화면 편집 완료").click();
    await btn(page, "스택 다음").click();
    await btn(page, "화면 순서 편집").click();
    await btn(page, "배치 미리보기").click();
    const dialog = page.locator("dialog.nx-layout");
    await dialog.locator("summary").filter({ hasText: "시안 비교" }).click();
    await btn(dialog, "A안 저장").click();
    await dialog.getByLabel("우선순위 카드").selectOption("wiki");
    await dialog.getByLabel("표시 우선순위").selectOption("keep");
    await btn(dialog, "B안 저장").click();
    await btn(dialog, "A안 미리보기").click();
    await expect(dialog.getByLabel("표시 우선순위")).toHaveValue("");
    await btn(dialog, "B안 미리보기").click();
    expect((await get(page, path)).tiles.find((t) => t.i === "wiki").priority).toBeFalsy();
    await btn(dialog, "배치 적용").click();
    await expect
      .poll(async () => (await get(page, path)).tiles.find((t) => t.i === "wiki").priority)
      .toBe("keep");
  } finally {
    await put(page, path, { ...old, revision: (await get(page, path)).revision });
  }
});

test("previous work restores its search after switching to a different feature",async({page})=>{
 await enter(page)
 await btn(page,"검색 열기").click()
 const query=page.getByLabel("검색어",{exact:true})
 await query.fill("작업 기억 시험")
 await btn(page,"이전 작업에 보관").click()
 await btn(page,"작업 기억 시험").click()
 await expect(query).toHaveValue("작업 기억 시험")
 await page.keyboard.press("Escape")
 await feature(page,"스마트 독 모드")
 await page.keyboard.press("Escape")
 await btn(page,"이전 작업").click()
 await btn(page,"작업 기억 시험").click()
 await expect(query).toHaveValue("작업 기억 시험")
 await page.keyboard.press("Escape")
 await btn(page,"이전 작업").click()
 await btn(page,"보관 내역 비우기").click()
 await expect(btn(page,"이전 작업")).toHaveCount(0)
})
test("guided search highlights real menu targets without committing actions",async({page})=>{
 await enter(page)
 await btn(page,"검색 열기").click()
 const query=page.getByLabel("검색어",{exact:true})
 await query.fill("하단에서 날씨 없애기")
 await page.getByRole("option").filter({hasText:"화면 안내"}).first().click()
 const panel=page.locator(".hz-coach")
 await expect(panel).toContainText("화면 순서 편집")
 await btn(page,"화면 순서 편집").click()
 await expect(panel).toContainText("날씨 하단바에서 삭제")
 await btn(panel,"안내 닫기").click()
 await expect(page.locator(".hz-point")).toHaveCount(0)
 await btn(page,"화면 편집 완료").click()
})
test("persistent priority stays on every narrow and desktop page",async({page})=>{
 await authenticate(page)
 const path="dashboard/bookmarks",old=await get(page,path)
 try{
 await put(page,path,{...old,tiles:["wiki","kanban","shopping"].map((i,n)=>({i,x:0,y:3*n,w:12,h:3,priority:n===0?"keep":"page"}))})
 for(const width of [390,1360]){
 await page.setViewportSize({width,height:920})
 await page.goto("/")
 const keep=page.locator('[data-tile="wiki"]')
 await expect(keep).toBeVisible()
 const original=await page.locator(".startpage-panel").first().boundingBox()
 if (width === 1360) {
   await expect(page.getByRole("group", {name:"북마크 위젯 페이지"})).toContainText("2 / 2")
   await btn(page,"이전 위젯 페이지").click()
 }
 await expect(page.locator('[data-tile="kanban"]')).toBeVisible()
 await btn(page,"다음 위젯 페이지").click()
 await expect(keep).toBeVisible()
 await expect(page.locator('[data-tile="shopping"]')).toBeVisible()
 const after=await page.locator(".startpage-panel").first().boundingBox()
 expect(after.height).toBe(original.height)
 }
 }finally{await put(page,path,{...old,revision:(await get(page,path)).revision})}
})


async function uploadDoc(page,name,mimeType,buffer){
 const section=await feature(page,"파일 · 사진 앨범 · 전자책 · OCR")
 await section.locator('input[type=file]').first().setInputFiles({name,mimeType,buffer})
 await page.keyboard.press("Escape")
 await btn(page,"진행 중인 작업").click()
 await btn(page,"완료 · 결과 보기").first().click()
 await expect(page.getByLabel("파일 이름",{exact:true})).toHaveValue(name)
}
test("reader annotates a file, flags overdue review, creates a flashcard and resumes the text",async({page})=>{
 await enter(page)
 const before=await get(page,"hub/study")
 try{
 await uploadDoc(page,"reading-proof.txt","text/plain",Buffer.from("파일 원문 검증.\n뒷부분을 확인합니다."))
 await btn(page,"텍스트 보기").click()
 const text=page.locator("pre.hz-reading")
 await expect(text).toContainText("파일 원문")
 await text.evaluate(el=>{
 const r=globalThis.document.createRange(),selection=globalThis.getSelection()
 r.setStart(el.firstChild,0);r.setEnd(el.firstChild,5)
 selection.removeAllRanges();selection.addRange(r)
 })
 await btn(page,"선택 문장 표시").click()
 await page.getByLabel("문장 메모").fill("기억할 독서표시")
 await btn(page,"표시 저장").click()
 await expect(text.locator("mark")).toHaveText("파일 원문")
 await btn(page,"복습 카드 만들기").click()
 await expect(btn(page,"복습에서 빼기")).toBeVisible()
 await page.locator("summary").filter({hasText:"문서 검토일 지정"}).click()
 await page.getByLabel("문서 담당자").fill("당직")
 await page.getByLabel("다음 검토일").fill("2022-05-12")
 await btn(page,"검토 기록 저장").click()
 await expect(page.locator("dialog.hub-center")).toContainText("검토 필요")
 await btn(page,"읽기 대기열에 추가").click()
 await page.keyboard.press("Escape")
 await btn(page,"다음 문단").click()
 await page.getByLabel("읽기 속도").selectOption("1.25")
 await page.reload()
 await expect(btn(page,"읽기 대기열")).toContainText("2/2")
 await expect(page.getByLabel("읽기 속도")).toHaveValue("1.25")
 await btn(page,"검색 열기").click()
 await page.getByLabel("검색어",{exact:true}).fill("기억할 독서표시")
 await page.getByRole("button",{name:/검토 필요.*reading-proof/}).first().click()
 await expect(page.locator('mark[data-current="true"]')).toContainText("파일 원문")
 }finally{await put(page,"hub/study",{...before,revision:(await get(page,"hub/study")).revision})}
})
test("OCR coordinates highlight the search result on the original scan",async({page})=>{
 await enter(page)
 const b64=await page.evaluate(()=>{
 const c=globalThis.document.createElement("canvas")
 c.width=890;c.height=200
 const ctx=c.getContext("2d")
 ctx.fillStyle="white";ctx.fillRect(0,0,890,200)
 ctx.fillStyle="black";ctx.font="64px Arial,sans-serif";ctx.fillText("Reading Sample 2026",20,100)
 return c.toDataURL("image/png").split(",")[1]
 })
 await uploadDoc(page,"sample.png","image/png",Buffer.from(b64,"base64"))
 await btn(page,"한글 · 영문 OCR").click()
 await page.getByLabel("인식 영역 검색").fill("Sample")
 await expect(page.locator(".hz-highlight")).toHaveCount(1)
 await page.keyboard.press("Escape")
 await btn(page,"검색 열기").click()
 await page.getByLabel("검색어",{exact:true}).fill("2026")
 await page.getByRole("button",{name:/sample.png.*이미지 인식 영역/}).first().click()
 await expect(page.locator(".hz-highlight").first()).toHaveAttribute("title",/2026/)
})


test("wiki rename updates references and the comparison note links back to the original line",async({page})=>{
 await authenticate(page)
 const path="workspace/wiki",before=await get(page,path)
 const records=[{id:"wiki1",title:"용량 표",body:"보관 용량 10 GB",section:"시험"},{id:"wiki2",title:"운영 표",body:"[[용량 표]]\n보관 용량 25 GB",section:"시험"}]
 try{
 await put(page,path,{revision:before.revision,records})
 await page.goto("/?app=wiki")
 await btn(page,"용량 표 수정").first().click()
 const form=page.locator("dialog.ws-modal")
 await form.getByLabel("문서 이름").fill("새 용량 표")
 await expect(form).toContainText("기존 참조 · 1건")
 await btn(form,"저장").click()
 await expect.poll(async()=>(await get(page,path)).records[1].body).toContain("[[새 용량 표]]")
 await page.goto("/")
 const panel=await feature(page,"조사 노트와 수치 대조")
 await panel.getByLabel("참고 자료 1").selectOption("wiki:wiki1")
 await panel.getByLabel("참고 자료 2").selectOption("wiki:wiki2")
 await panel.locator("summary").filter({hasText:"문서 간 수치 불일치"}).click()
 await btn(panel,"이 값을 기준으로 인용").last().click()
 await expect(panel.getByLabel("조사 노트",{exact:true})).toHaveValue(/25 GB/)
 await btn(panel,"위키에 조사 노트 저장").click()
 await expect.poll(async()=>(await get(page,path)).records[0].body).toContain("운영 표 · 2행")
 }finally{await put(page,path,{records:before.records,revision:(await get(page,path)).revision})}
})
test("manually adjust PDF boundaries and keep original plus both new copies",async({page})=>{
 await enter(page)
 const objects=["<</Type /Catalog /Pages 2 0 R>>","<</Type /Pages /Kids [3 0 R 4 0 R] /Count 2>>",...Array(2).fill("<</Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources <<>>>>")]
 let pdf="%PDF-1.4\n",offsets="0000000000 65535 f \n"
 objects.forEach((v,i)=>{offsets+=String(pdf.length).padStart(10,"0")+" 00000 n \n";pdf+=(i+1)+" 0 obj\n"+v+"\nendobj\n"})
 pdf+="xref\n0 5\n"+offsets+"trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n"+pdf.length+"\n%%EOF\n"
 await uploadDoc(page,"combined.pdf","application/pdf",Buffer.from(pdf))
 await btn(page,"PDF 본문과 분할 후보 읽기").click()
 await page.locator("summary").filter({hasText:"스캔 묶음 분류"}).click()
 await page.getByRole("checkbox",{name:/2쪽/}).check()
 await page.getByLabel("2쪽부터 파일 이름").fill("invoice")
 await btn(page,"PDF 분할 저장").click()
 await expect(page.locator("dialog.hub-center")).toContainText("invoice.pdf")
 await btn(page,"← 목록").click()
 await expect(page.locator("dialog.hub-center")).toContainText("invoice.pdf")
 await expect(page.locator("dialog.hub-center")).toContainText("combined.pdf")
})


test("account transfer retries only missing chunks and compares selected copies",async({page})=>{
 await enter(page)
 const files=await feature(page,"파일 · 사진 앨범 · 전자책 · OCR")
 const name="resume-"+Date.now()+".txt",file={name,mimeType:"text/plain",buffer:Buffer.alloc(1048660,65)}
 const sent=[]
 let fail=true
 await page.route(/\/api\/hub\/transfers\/[\w-]+\/\d+$/,r=>{
 const part=r.request().url().split("/").at(-1)
 sent.push(part)
 if(fail&&part==="1"){fail=false;return r.fulfill({status:503,json:{detail:"시험 중단"}})}
 return r.continue()
 })
 try{
 await files.getByLabel("기기 파일 추가").setInputFiles(file)
 await btn(files,"계정으로 보내기").first().click()
 await expect(files).toContainText("시험 중단")
 await btn(files,"재시도").first().click()
 await expect(files).toContainText("전체 파일 일치")
 expect(sent).toEqual(["0","1","1"])
 await files.locator("summary").filter({hasText:"기기 폴더와 계정"}).click()
 await files.getByLabel("여러 파일로 비교").setInputFiles([file,{...file,name:"other.txt"}])
 await expect(files).toContainText(name+" · 일치")
 await expect(files).toContainText("other.txt · 기기에만 있음")
 }finally{
 for(const f of await get(page,"hub/forge/files"))if(f.name===name)await page.request.delete("/api/hub/forge/files/"+f.id,{headers})
 }
})


test("pin one document to a version, download, quarantine and restore",async({page})=>{
 await enter(page)
 const path="workspace/wiki",wiki=await get(page,path),assets=await get(page,"hub/assets")
 const ids=[]
 try{
 await put(page,path,{records:[{id:"manual",title:"실험문서",body:"시험",section:"시험"}],revision:wiki.revision})
 for(const version of ["first","second"]){
 const res=await page.request.post("/api/hub/forge/files?name="+version+".txt&album=test",{headers,data:Buffer.from(version)})
 ids.push((await res.json()).id)
 }
 const panel=await feature(page,"원본과 첨부 위치")
 await panel.getByLabel("첨부 원본").selectOption(ids[0])
 await btn(panel,"원본 등록").click()
 await panel.locator("summary").filter({hasText:"first.txt"}).click()
 await panel.getByLabel("새 첨부 위치").selectOption("wiki:manual")
 await btn(panel,"이 위치에 첨부").click()
 await panel.getByLabel("위키 · 실험문서",{exact:false}).selectOption(ids[0])
 await expect.poll(async()=>Object.values((await get(page,"hub/assets")).groups).some(v=>v.places["wiki:manual"]===ids[0])).toBe(true)
 await panel.getByLabel("교체할 파일").selectOption(ids[1])
 await btn(panel,"새 버전으로 교체").click()
 await expect(panel).toContainText("v2 · second.txt")
 await page.goto("/?app=wiki")
 const [download]=await Promise.all([page.waitForEvent("download"),btn(page,"첨부 · first.txt · v1").first().click()])
 const stream=await download.createReadStream(),buf=[]
 for await(const c of stream)buf.push(c)
 expect(Buffer.concat(buf).toString()).toBe("first")
 await put(page,"hub/assets",{...assets,revision:(await get(page,"hub/assets")).revision})
 await page.goto("/")
 const cleanup=await feature(page,"저장 용량과 미참조 파일")
 const row=cleanup.locator(".hz-box").filter({hasText:"first.txt"}).last()
 await btn(row,"7일 격리").click()
 await expect(row).toContainText("격리 중")
 expect((await page.request.get("/api/hub/forge/files/"+ids[0])).status()).toEqual(404)
 await btn(row,"격리 해제").click()
 await expect(row).toContainText("7일 격리")
 expect((await page.request.get("/api/hub/forge/files/"+ids[0])).status()).toEqual(200)
 }finally{
 await put(page,path,{records:wiki.records,revision:(await get(page,path)).revision})
 await put(page,"hub/assets",{...assets,revision:(await get(page,"hub/assets")).revision})
 for(const id of ids){
 await page.request.post("/api/hub/assets/"+id+"/isolate?restore=true",{headers})
 await page.request.delete("/api/hub/forge/files/"+id,{headers})
 }
 }
})


test("export selected documents and open or remove an encrypted app copy without network",async({page})=>{
 await enter(page)
 const path="workspace/wiki",wiki=await get(page,path)
 try{
 await put(page,path,{records:[{id:"book",title:"현장 설명서",body:"기기 자료 시험 [[연결없음]]",section:"시험"}],revision:wiki.revision})
 const panel=await feature(page,"프로젝트 자료집과 개방 형식")
 await panel.getByText("기본 앱 선택",{exact:false}).click()
 await panel.getByLabel("개인 위키").check()
 await btn(panel,"자료와 참조 검사").click()
 await expect(panel).toContainText("연결없음 연결 끊김")
 const [file]=await Promise.all([page.waitForEvent("download"),btn(panel,"누락을 남기고 ZIP 저장").click()])
 expect(file.suggestedFilename()).toContain(".zip")
 await btn(panel,"암호화 사본 설정으로 이동 · 오프라인 북마크와 메모").click()
 const hub=page.locator("dialog.hub-center")
 await hub.getByText("오프라인 북마크와 메모",{exact:true}).click()
 await hub.getByText("프로젝트와 앱 읽기 사본",{exact:true}).click()
 await hub.getByText("기본 앱 선택",{exact:false}).click()
 await hub.getByLabel("개인 위키").check()
 await btn(hub,"선택 용량 확인").click()
 await expect(hub).toContainText("연결없음 연결 끊김")
 const pwd="travel-test-password"
 await hub.getByLabel(/사본 비밀번호/).fill(pwd)
 await btn(hub,"암호화 사본 저장").click()
 await expect(hub.getByText("오프라인 창 열기",{exact:false})).toBeVisible()
 expect(await page.evaluate(()=>globalThis.localStorage.getItem("dock:vault:/"))).not.toContain("기기 자료 시험")
 await page.goto("/offline.html")
 await page.context().setOffline(true)
 await page.getByLabel("사본 비밀번호").fill(pwd)
 await btn(page,"잠금 해제").click()
 await page.locator("#copies summary").first().click()
 await page.getByText("현장 설명서",{exact:true}).click()
 await expect(page.locator("#copies pre")).toBeVisible()
 const lookup=page.getByRole("searchbox",{name:"북마크 찾기"})
 await lookup.fill("없는주소테스트")
 await expect(page.locator("#count")).toContainText("일치하는 북마크가 없습니다.")
 await lookup.press("Escape")
 await expect(lookup).toHaveValue("")
 await btn(page,"개인 위키 기기 사본 삭제").click()
 await page.keyboard.press("Escape")
 await expect(page.locator("#copies pre")).toBeVisible()
 await btn(page,"개인 위키 기기 사본 삭제").click()
 await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
 await expect(page.locator("#copies details")).toHaveCount(0)
 }finally{
 await page.context().setOffline(false)
 await put(page,path,{records:wiki.records,revision:(await get(page,path)).revision})
 }
})


test("editor automatically saves different fields from two writers without discarding version history",async({page})=>{
 await enter(page)
 const path="workspace/wiki",before=await get(page,path)
 const row={id:"merge",section:"작업",body:"old",title:"업무 안내"}
 try{
 const doc=await put(page,path,{records:[row],revision:before.revision})
 await page.goto("/?app=wiki")
 await btn(page,"업무 안내 수정").first().click()
 const form=page.locator("dialog.ws-modal")
 await form.getByLabel("본문").fill("기기 1에서 입력")
 await put(page,path,{records:[{...row,section:"기기 2"}],revision:doc.revision})
 await btn(form,"저장").click()
 await expect(form).toHaveCount(0)
 expect((await get(page,path)).records[0]).toMatchObject({body:"기기 1에서 입력",section:"기기 2",versions:["old"]})
 }finally{await put(page,path,{records:before.records,revision:(await get(page,path)).revision})}
})


test("photo capture dates select a matching trip on the device",async({page})=>{
 await enter(page)
 const path="workspace/travel",before=await get(page,path)
 try{
 await put(page,path,{records:[{id:"a",title:"현장 방문",day:"2026-12-07",time:"13:00",city:"서울",trip:"서버 점검",cost:0}],revision:before.revision})
 const jpeg=await page.evaluate(()=>{
 const c=globalThis.document.createElement("canvas")
 return c.toDataURL("image/jpeg").split(",")[1]
 })
 const file=Buffer.from(jpeg,"base64")
 const exif=Buffer.alloc(56)
 exif.write("Exif");exif.write("II",6);exif.writeUInt16LE(42,8);exif.writeUInt32LE(8,10)
 exif.writeUInt16LE(1,14);exif.writeUInt16LE(0x132,16);exif.writeUInt16LE(2,18);exif.writeUInt32LE(20,20);exif.writeUInt32LE(30,24);exif.write("2026:12:07 13:12:23",36)
 await uploadDoc(page,"photo.jpg","image/jpeg",Buffer.concat([file.subarray(0,2),Buffer.from([255,225,0,58]),exif,file.subarray(2)]))
 await btn(page,"← 목록").click()
 await page.locator("summary").filter({hasText:"촬영 순서와 현장 기록"}).click()
 await page.getByRole("checkbox",{name:"photo.jpg"}).check()
 await btn(page,"선택 사진으로 기록 만들기").click()
 await expect(page.getByLabel("사진 시각")).toHaveValue("2026-12-07T13:12")
 await page.getByLabel("같은 날의 기록").selectOption("travel:a")
 await btn(page,"여행 · 서버 점검 · 현장 방문 열기").click()
 await expect(page).toHaveURL(/app=travel.*record=a/)
 }finally{await put(page,path,{records:before.records,revision:(await get(page,path)).revision})}
})


test("installed share target receives multipart while offline and waits for a destination",async({page})=>{
 await enter(page)
 await page.evaluate(()=>globalThis.navigator.serviceWorker.ready.then(()=>true))
 const panel=await feature(page,"외부 앱 공유 대기열")
 await btn(panel,"이 계정으로 공유 받기").click()
 await expect(btn(panel,"이 계정으로 받기 중지")).toBeVisible()
 await page.context().setOffline(true)
 try{
 await page.evaluate(()=>{
 const d=globalThis.document,form=d.createElement("form")
 form.action="/receive";form.method="post";form.enctype="multipart/form-data"
 const t=d.createElement("input");t.name="url";t.value="https://example.test/shared"
 const f=d.createElement("input");f.type="file";f.name="files"
 const tr=new globalThis.DataTransfer()
 tr.items.add(new globalThis.File(["shared"],"receive.txt",{type:"text/plain"}))
 f.files=tr.files;form.append(f,t);d.body.append(form);form.submit()
 })
 await page.waitForURL(/offline.html.*receiving=ok/)
 await expect(page.getByText(/공유 대기열에 보관했습니다/)).toBeVisible()
 }finally{await page.context().setOffline(false)}
 await page.goto("/?receiving=ok")
 await expect(btn(page,"기기 파일로 저장")).toBeVisible()
 await expect(page.locator("dialog.hub-center")).toContainText("https://example.test/shared")
 await btn(page,"기기 파일로 저장").click()
 await expect(btn(page,"기기 파일로 저장")).toHaveCount(0)
 const section=await feature(page,"파일 · 사진 앨범 · 전자책 · OCR")
 await expect(section).toContainText("receive.txt")
})


test("replaceable equipment label opens only the owner asset and invalidates old code",async({page})=>{
 await enter(page)
 const before=await get(page,"hub"),p=await prefs(page)
 try{
 await restore(page,{...p,utility:{...p.utility,equipment:{}}})
 const settings=structuredClone(before.settings)
 settings.extra.assets=[{id:"labnode",name:"개발 노드",kind:"서버",address:"192.0.2.11"}]
 settings.extra.playbooks=[{name:"점검",steps:["팬 확인"]}]
 await put(page,"hub",{revision:before.revision,settings})
 await page.reload()
 const panel=await feature(page,"장비 QR 현장 보기")
 await btn(panel,"장비 라벨 발급").click()
 const input=panel.getByLabel("장비 라벨 주소")
 await expect(input).toBeVisible()
 const url=await input.inputValue()
 expect(url).toMatch(/\/#device=[a-f0-9]{32}$/)
 expect(url).not.toContain("192.0.2")
 await btn(panel,"QR 코드 만들기").click()
 await expect(panel.getByAltText("기기에서 열기 QR")).toBeVisible()
 await page.goto("/offline.html")
 await page.goto(url)
 await expect(page.locator("dialog.hub-center")).toContainText("192.0.2.11")
 await page.locator("summary").filter({hasText:"점검 · 0/1"}).click()
 await page.getByLabel("팬 확인").check()
 await expect.poll(async()=>(await get(page,"hub")).settings.extra.playbooks[0].checked).toEqual([0])
 await btn(page,"라벨 교체").click()
 await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
 await expect.poll(async()=>(await prefs(page)).utility.equipment.labnode).not.toEqual(url.split("=")[1])
 await page.reload()
 await expect(page.locator("dialog.hub-center")).toContainText("교체한 라벨")
 }finally{
 await restore(page,p)
 await put(page,"hub",{settings:before.settings,revision:(await get(page,"hub")).revision})
 }
})


test("companion tablet receives the selected wiki outline only",async({page})=>{
 await enter(page)
 const path="workspace/wiki",before=await get(page,path),receiver=await page.context().newPage()
 try{
 await put(page,path,{revision:before.revision,records:[{id:"topic",title:"검토용 문서",body:"# 입구\n## 세부 사항\n내부 내용",section:"개요"}]})
 await receiver.goto("/")
 const other=await feature(receiver,"모바일 리모컨")
 await other.getByLabel("기기 이름").fill("태블릿")
 await btn(other,"이 창에서 수신 허용").click()
 await expect(btn(other,"수신 중지")).toBeVisible()
 await receiver.keyboard.press("Escape")
 const control=await feature(page,"모바일 리모컨")
 await control.getByLabel("원격 기기").selectOption({label:"태블릿"})
 await control.getByLabel("보조 화면에 보낼 정보").selectOption("outline")
 await control.getByLabel("목차를 보낼 문서").selectOption("topic")
 await btn(control,"보조 화면에서 보기").click()
 const sheet=receiver.getByRole("dialog",{name:"보조 화면"})
 await expect(sheet).toContainText("세부 사항")
 await expect(sheet).not.toContainText("내부 내용")
 await expect(control.getByLabel("원격 기기")).toHaveValue("")
 }finally{
 await receiver.close()
 await put(page,path,{records:before.records,revision:(await get(page,path)).revision})
 }
})


test("device transfer previews without copying secret data, clamps input and preserves offline choices",async({page})=>{
 await enter(page)
 const panel=await feature(page,"기기 교체 마법사")
 await panel.getByText("기본 앱 선택",{exact:false}).click()
 await panel.getByLabel("개인 위키").check()
 const [file]=await Promise.all([page.waitForEvent("download"),btn(panel,"기기 설정 내보내기").click()])
 const stream=await file.createReadStream(),buf=[]
 for await(const b of stream)buf.push(b)
 const cfg=JSON.parse(Buffer.concat(buf).toString())
 expect(Object.keys(cfg).sort()).toEqual(["format","input","layout","offline","screen"])
 expect(cfg.offline.apps).toEqual(["wiki"])
 cfg.input.drag=2000
 cfg.input.hand="left"
 cfg.layout=[{i:"wiki",h:3,w:4,x:0,y:0}]
 await panel.getByLabel("다른 기기 설정 가져오기").setInputFiles({name:"setting.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(cfg))})
 await expect(panel).toContainText("드래그 9 px")
 await panel.getByLabel("독 배치",{exact:true}).uncheck()
 await btn(panel,"선택 설정 적용").click()
 await btn(panel,"오프라인 북마크와 메모에서 암호화 사본 만들기").click()
 const hub=page.locator("dialog.hub-center")
 await hub.getByText("오프라인 북마크와 메모",{exact:true}).click()
 await hub.getByText("프로젝트와 앱 읽기 사본",{exact:true}).click()
 await hub.getByText("기본 앱 선택",{exact:false}).click()
 await expect(hub.getByLabel("개인 위키")).toBeChecked()
})


test("anonymous status keeps an alias but not URLs and updates the notice in place",async({page,browser})=>{
 await enter(page)
 const link=(await get(page,"portal")).tabs[0].categories[0].links[0]
 const res=await page.request.post("/api/admin/monitors",{headers,data:{name:"private monitor",link_url:link.url,check_url:"https://example.invalid/check"}})
 const visitor=await browser.newPage()
 try{
 expect([200,409]).toContain(res.status())
 const panel=await feature(page,"실시간 공개 상태 페이지")
 await panel.getByLabel("모니터링 중인 북마크").selectOption(link.id)
 await btn(panel,"공개 목록에 추가").click()
 await panel.getByLabel(/공개 별칭/).fill("공개 웹사이트")
 await panel.getByLabel("공개 공지").fill("정기 점검")
 await btn(panel,"상태 페이지 공개").click()
 const url=await panel.getByLabel(/공개 주소 ·/).inputValue()
 await visitor.goto(url)
 await expect(visitor.locator(".shared-page")).toContainText("공개 웹사이트")
 await expect(visitor.locator("body")).not.toContainText(link.url)
 await expect(visitor.locator("body")).not.toContainText("private monitor")
 await panel.getByLabel("공개 공지").fill("정상화")
 const save=page.waitForResponse(r=>r.url().endsWith("/status-page")&&r.request().method()==="PUT")
 await btn(panel,"현재 주소 갱신").click();expect((await save).status()).toBe(200)
 await visitor.reload()
 await expect(visitor.locator("body")).toContainText("정상화")
 await btn(panel,"상태 공개 중지").click()
 await expect(btn(panel,"상태 페이지 공개")).toBeVisible()
 await visitor.reload()
 await expect(visitor.locator("body")).toContainText("만료된 방문자 화면입니다.")
 }finally{
 await page.request.delete("/api/hub/status-page",{headers})
 if(res.ok())await page.request.delete("/api/admin/monitors/"+(await res.json()).id,{headers})
 await visitor.close()
 }
})
test("dedicated wall logs out, survives restart, and never renders private menus",async({page,browser})=>{
 await enter(page)
 const res=await page.request.post("/api/hub/shares",{headers,data:{title:"현관",wall:true,links:[],widgets:[{name:"날씨 요약",text:"맑음"},{name:"예보",text:"비"}],days:1}})
 const visitor=await browser.newPage()
 try{
 const login=await visitor.request.post("/api/auth/login",{headers,data:account})
 expect(login.status()).toBe(200)
 await visitor.goto("/#share="+(await res.json()).token)
 await btn(visitor,"다음 카드").click()
 await expect(visitor.locator("article")).toContainText("예보")
 await btn(visitor,"방문자 전용 기기로 설정").click()
 await visitor.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
 await visitor.waitForURL(/\/$/)
 await visitor.reload()
 await expect(visitor.locator("article")).toContainText("맑음")
 await expect(visitor.locator(".startpage-panel")).toHaveCount(0)
 expect((await get(visitor,"auth/status")).authenticated).toBe(false)
 await visitor.keyboard.press("Tab")
 await btn(visitor,"방문자 화면 종료").click()
 await expect(visitor.locator(".hz-wall")).toHaveCount(0)
 }finally{
 await page.request.delete("/api/hub/shares",{headers})
 await visitor.close()
 }
})


test("virtual node evacuation, usage and manual asset linking follow the same guest ID",async({page})=>{
 await authenticate(page)
 const before=await get(page,"hub")
 const settings=structuredClone(before.settings)
 settings.extra.assets=[{id:"existing",name:"온실",kind:"VM",watts:35}]
 const base={node:"A",status:"online",maxcpu:8,maxmem:8*1024**3,maxdisk:50*1024**3}
 const guest={...base,type:"qemu",vmid:301,id:"qemu/301",status:"running",name:"온실",maxcpu:3,maxmem:2*1024**3,maxdisk:10*1024**3}
 const result=await page.request.post("/api/integrations/proxmox",{headers,data:{name:"이동 시험",base_url:"https://virtual.example.test",token_id:"read@pve!dock",token:"test-join"}})
 const {id}=await result.json()
 try{
 await put(page,"hub",{revision:before.revision,settings})
 await page.route(/\/api\/integrations\/proxmox\/[^/]+\/refresh(?:\?canvas_id=[^&]+)?$/,r=>r.fulfill({json:{config:{enabled:true},error:"",data:{nodes:["A","B"].map(node=>({...base,type:"node",id:"node/"+node,name:node,node})),guests:[guest],summary:{cpu:1}}}}))
 await page.route("**/api/hub/fleet/history?server=*",r=>r.fulfill({json:{stats:{"qemu/301":{[Math.floor(Date.now()/86400000)]:[10,7,5*1024**3,.9,1024**3]}}}}))
 await page.goto("/")
 const panel=await feature(page,"자산 이력과 노드 배치 계산")
 await panel.getByLabel("Proxmox 연결").selectOption(id)
 await panel.getByLabel("인벤토리 원본").selectOption("qemu/301")
 await panel.getByLabel("동명 자산 검토").selectOption("existing")
 await btn(panel,"기존 자산에 반영").click()
 await expect.poll(async()=>(await get(page,"hub")).settings.extra.assets[0].inventory).toEqual(id+":qemu/301")
 await panel.getByText("노드 제외 가상 배치").click()
 await panel.getByLabel("제외할 노드").selectOption("A")
 await expect(panel).toContainText("qemu/301 → B")
 await panel.locator("summary").filter({hasText:"최근 7일 자원 제안"}).click()
 await panel.locator("summary").filter({hasText:"10개 표본"}).click()
 await expect(panel).toContainText("회수 가능 1")
 }finally{
 await put(page,"hub",{settings:before.settings,revision:(await get(page,"hub")).revision})
 await page.request.delete("/api/integrations/proxmox/"+id,{headers})
 }
})
test("plan power, replica delays and dependency overlap without running any machine actions",async({page})=>{
 await authenticate(page)
 const before=await get(page,"hub"),old=(await get(page,"hub/fleet")).plans
 const settings=structuredClone(before.settings)
 settings.extra.assets=[{id:"r",name:"라우터",kind:"라우터",watts:50},{id:"n",name:"개발망",kind:"서버",watts:100}]
 settings.dependencies=[{source:"serverA",target:"serverB"}]
 try{
 await put(page,"hub",{revision:before.revision,settings})
 await page.route("**/api/hub/feed",async route=>{
 const res=await route.fetch()
 const data=await res.json()
 data.services=[{id:"serverA",name:"상위",error:true},{id:"serverB",name:"하위",error:true}]
 await route.fulfill({response:res,json:data})
 })
 await page.goto("/")
 const power=await feature(page,"정전 시 유지 시간")
 await power.getByLabel("현재 부하(W)").fill("200")
 await power.getByLabel("예상 유지 시간(분)").fill("15")
 await power.getByLabel("라우터 · 50 W").check()
 await expect(power.locator("output")).toContainText("30분")
 await power.getByLabel("정전 계획 이름").fill("비상 운전")
 await btn(power,"비교 계획 저장").click()
 await expect(power).toContainText("비상 운전")
 const disk=await feature(page,"복제 지연 지도")
 async function add(name){
 await disk.getByLabel("사본 이름").fill(name)
 await disk.getByLabel("물리 디스크").fill("A")
 await disk.getByLabel("마지막 일치 시각").fill("2020-12-01T00:00")
 await btn(disk,"복제 지점 등록").click()
 await expect(disk.getByLabel("사본 이름")).toHaveValue("")
 }
 await add("원본A")
 await disk.getByLabel("복제 원본").selectOption({label:"원본A"})
 await add("보조B")
 await expect(disk).toContainText("같은 물리 디스크")
 await expect(disk).toContainText("지연 · 원본A, 보조B")
 const fault=await feature(page,"장애 공통 지점")
 await expect(fault).toContainText("서비스 · 상위 · 2/2")
 const windows=await feature(page,"점검 영향 달력")
 await windows.getByLabel("점검할 서비스").selectOption("serverA")
 await windows.getByLabel("희망 시작 시각").fill("2030-12-01T00:00")
 await expect(windows).toContainText("영향 범위 · 상위, 하위")
 await expect(windows).toContainText("대안 3")
 }finally{
 await put(page,"hub",{settings:before.settings,revision:(await get(page,"hub")).revision})
 await put(page,"hub/fleet",{...old,revision:(await get(page,"hub/fleet")).plans.revision})
 }
})


test("automation saves named versions, tests with copied inputs and skips a duplicate external event",async({page})=>{
 await enter(page)
 const base=await get(page,"hub/graphs")
 const testId="testlab"+Date.now()
 const flow={id:testId,name:"실행 시험",dedupe:60,nodes:[{id:"branch",kind:"if",number:10,next:"high"},{id:"high",kind:"alert",text:"보낼 문구 {value}"}]}
 try{
 const cfg=await put(page,"hub/graphs",{revision:base.revision,graphs:[flow],labels:{[testId]:"첫 버전"}})
 await page.request.post("/api/hub/graphs/"+testId,{headers,data:{revision:cfg.revision,value:88,event_id:"abc"}})
 await page.reload()
 const panel=await feature(page,"시각적 자동화")
 await panel.getByLabel("사건 식별자").fill("abc")
 await btn(panel,"실행").first().click()
 await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
 const waiting=panel.locator("summary").filter({hasText:"실행 대기와 중복 생략"})
 await expect.poll(async()=>(await get(page,"hub/graphs")).skipped.length).toBe(base.skipped.length+1)
 await waiting.click()
 await expect(panel).toContainText("abc")
 await btn(panel,"편집").first().click()
 await panel.locator("summary").filter({hasText:"단계별 디버거"}).click()
 const runs=panel.getByLabel("복제할 실행 입력")
 await runs.selectOption({index:1})
 await btn(panel,"입력 복제 후 시험").click()
 await expect(panel.locator("pre").first()).toContainText("88")
 await btn(panel,"다음 중단점").click()
 await expect(panel).toContainText("예정 · 보낼 문구 88")
 await panel.locator("summary").filter({hasText:"버전과 후보 비교"}).click()
 await btn(panel,"이전 단계").click()
 await panel.getByLabel("기준값",{exact:true}).fill("100")
 await btn(panel,"편집안을 비교 후보로 등록").click()
 await expect(btn(panel,"후보 비교 중지")).toBeVisible()
 await page.request.post("/api/hub/graphs/"+testId,{headers,data:{revision:cfg.revision,value:80,event_id:"second"}})
 expect((await get(page,"hub/graphs")).comparisons[testId].history[0].different).toBe(true)
 await panel.getByLabel("비교할 버전").selectOption("0")
 await btn(panel,"편집기에 초안으로 복사").click()
 await expect(panel.getByLabel("기준값",{exact:true})).toHaveValue("10")
 await panel.getByLabel("저장할 버전 이름").fill("복원 완료")
 await btn(panel,"저장 전 검토").click()
 await expect(btn(panel,"흐름 저장")).toBeDisabled()
 await btn(panel,"모의 실행").click()
 await btn(panel,"흐름 저장").click()
 await expect.poll(async()=>(await get(page,"hub/graphs")).versions[0].label).toBe("복원 완료")
 }finally{await put(page,"hub/graphs",{graphs:base.graphs,revision:(await get(page,"hub/graphs")).revision})}
})
test("workday preview and a one-time answer route from the live flow editor",async({page})=>{
 await enter(page)
 const before=await get(page,"hub/graphs")
 const flow={id:"decision",name:"작업 확인",nodes:[{id:"choice",kind:"ask",number:1,key:"ok",text:"진행해도 되나요?",next:"answer"},{id:"answer",kind:"set",key:"checkpoint",number:9}]}
 try{
 const cfg=await put(page,"hub/graphs",{revision:before.revision,graphs:[flow]})
 await page.request.post("/api/hub/graphs/decision",{headers,data:{revision:cfg.revision,value:0}})
 await page.reload()
 const panel=await feature(page,"시각적 자동화")
 await panel.getByLabel("응답값").fill("1")
 await btn(panel,"응답 제출").click()
 await expect.poll(async()=>(await get(page,"hub/graphs")).runs[0].variables.checkpoint).toBe(9)
 await panel.locator("summary").filter({hasText:"업무일과 휴일"}).click()
 await panel.getByLabel("규칙표 이름").fill("업무 시간")
 await panel.getByLabel("휴일 또는 교대일").fill("2030-06-14")
 await btn(panel,"지역 휴일 추가").click()
 await btn(panel,"다음 허용 시각 계산").click()
 await btn(panel,"규칙표 저장").click()
 await expect.poll(async()=>Object.values((await get(page,"hub/graphs")).schedules).some(v=>v.closed.includes("2030-06-14"))).toBe(true)
 }finally{
 const doc=await get(page,"hub/graphs")
 for(const r of doc.runs.filter(v=>!v.done))await page.request.post("/api/hub/graphs/"+r.uid,{headers,data:{revision:doc.revision,stop:true}})
 await put(page,"hub/graphs",{graphs:before.graphs,schedules:before.schedules,revision:doc.revision})
 }
})


test("delivery settings persist and an acknowledged browser notification is traced",async({page})=>{
 await page.addInitScript(()=>{
 globalThis.window.received=[]
 globalThis.window.Notification=class{
   static permission="granted"
   static async requestPermission(){return "granted"}
   constructor(_title,{body,tag}){globalThis.window.received.push({body,tag})}
 }
 })
 await enter(page)
 const prior=await prefs(page)
 const group=await feature(page,"알림 전달 경로와 누락 확인")
 const setting=group.getByLabel("다른 기기에서도 알릴 때까지")
 await setting.selectOption("30")
 await expect.poll(async()=>(await prefs(page)).utility.primary_delay).toEqual(30)
 await group.getByLabel("재시도 대기 시간").selectOption("180")
 await expect.poll(async()=>(await prefs(page)).utility.retry_delay).toEqual(180)
 await group.getByLabel("알림 경로 검색").fill("없는사건123")
 await expect(group.getByText("표시할 알림이 없습니다.")).toBeVisible()
 let acknowledged=false
 await page.route("**/api/hub/delivery/pulse",async route=>{
   const {delivered}=route.request().postDataJSON()
   if(delivered?.includes("demo"))acknowledged=true
   await route.fulfill({json:{items:acknowledged?[]:[{id:"demo",message:"첫 기기 알림"}]}})
 })
 const enable=btn(group,"열린 창 알림 켜기")
 const toggle=await enable.isVisible()
 if(toggle)await enable.click()
 await expect.poll(()=>acknowledged).toBe(true)
 await expect.poll(()=>page.evaluate(()=>globalThis.window.received.filter(t=>t.tag==="demo"))).toEqual([{tag:"demo",body:"첫 기기 알림"}])
 if(toggle){await btn(group,"열린 창 알림 끄기").click();await expect(enable).toBeVisible()}
 await restore(page,prior)
})



test("canvas overlaps on a wide dock and falls back to reading order on mobile",async({page})=>{
 await authenticate(page)
 const path="dashboard/bookmarks", old=await get(page,path)
 try{
 await put(page,path,{...old,tiles:[{i:"wiki",x:0,y:0,w:6,h:3},{i:"kanban",x:0,y:3,w:6,h:3}]})
 await page.setViewportSize({width:1650,height:900})
 await page.goto("/?edit=1")
 await btn(page,"배치 미리보기").click()
 const dialog=page.locator("dialog.nx-layout")
 await dialog.locator("summary").filter({hasText:"자유 배치와 겹치기"}).click()
 await dialog.getByLabel("오른쪽 위젯 영역에서 겹치기 허용").check()
 await dialog.getByLabel("겹칠 카드").selectOption("kanban")
 await dialog.getByLabel("행 위치").fill("1")
 await btn(dialog,"먼저 읽기").click()
 await btn(dialog,"한 칸 뒤로").click()
 await btn(dialog,"배치 적용").click()
 await expect.poll(async()=>(await get(page,path)).tiles.find(t=>t.i==="kanban").reading).toBe(1)
 await page.goto("/")
 const tiles=page.locator(".home-layout .home-tile")
 const positions=()=>tiles.evaluateAll(nodes=>Object.fromEntries(nodes.map(t=>[t.dataset.tile,{top:t.getBoundingClientRect().top,bottom:t.getBoundingClientRect().bottom,z:globalThis.window.getComputedStyle(t).zIndex}])))
 await expect(tiles).toHaveCount(2)
 await expect.poll(async()=>+(await positions()).wiki.z).toBe(2)
 await expect.poll(async()=>Math.abs((await positions()).wiki.top-(await positions()).kanban.top)).toBeLessThan(2)
 await page.setViewportSize({width:393,height:852})
 await expect.poll(async()=>{const p=await positions();return p.wiki.top-p.kanban.bottom}).toBeGreaterThanOrEqual(0)
 await expect.poll(()=>page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.window.innerWidth)).toBeTruthy()
 }finally{await put(page,path,{...old,revision:(await get(page,path)).revision})}
})



test("dictionary imports a linked formula and pattern updates skip personal colors",async({page})=>{
 await authenticate(page)
 const path="dashboard/layout",grid="dashboard/bookmarks",d=await get(page,path),b=await get(page,grid)
 const widget=(title,color)=>({title,widget_type:"custom.canvas",layout:{x:0,y:0,w:6,h:3},config:{blocks:[{kind:"number",label:"값",color,amount:8},{kind:"formula",content:"A * 2",label:"두 배",...(color==="blue"?{definition:{key:"metric",name:"두 배",owner:"나"}}:{})}]}})
 const cards=async()=>(await get(page,path)).widgets
 try{
 const saved=await put(page,path,{...d,widgets:[...d.widgets,widget("기준값","blue"),widget("사본","red")]})
 const origin=saved.widgets.find(w=>w.title==="기준값")
 await page.goto("/?edit=1")
 const editor=page.locator("dialog.canvas-editor")
 await btn(page,"북마크에 배치").click()
 await btn(page,"커스텀 위젯 만들기").click()
 await editor.getByLabel("위젯 이름").fill("지표 복사본")
 await editor.locator("summary").filter({hasText:"공통 지표 사전"}).click()
 await btn(editor,"지표 추가 · 원본 포함 2칸").click()
 await btn(editor,"저장하고 북마크에 추가").click()
 if(await btn(page,"그대로 추가").isVisible())await btn(page,"그대로 추가").click()
 await expect(editor).toHaveCount(0)
 await page.goto("/")
 const panel=await feature(page,"공통 지표와 반복 위젯")
 await panel.getByLabel("공통 원본").selectOption(origin.id)
 await panel.getByLabel("사본",{exact:true}).check()
 await btn(panel,"원본에 연결 · 1개").click()
 await expect.poll(async()=>(await cards()).find(w=>w.title==="사본").config.blueprint?.source).toBe(origin.id)
 const live=await get(page,path)
 const src=live.widgets.find(w=>w.id===origin.id)
 src.config.blocks[0].color="mauve"
 src.config.blocks[1].content="A * 3"
 await put(page,path,live)
 await page.reload()
 const after=await feature(page,"공통 지표와 반복 위젯")
 await btn(after,"지표 변경 반영 · 1개").click()
 await expect.poll(async()=>(await cards()).find(w=>w.title==="지표 복사본").config.blocks[1].content).toBe("A * 3")
 await after.getByLabel("공통 원본").selectOption(origin.id)
 await expect(after).toContainText("개인 설정 유지")
 await btn(after,"원본 변경 적용 · 1개").click()
 await expect.poll(async()=>(await cards()).find(w=>w.title==="사본").config.blocks[1].content).toBe("A * 3")
 expect((await cards()).find(w=>w.title==="사본").config.blocks[0].color).toBe("red")
 }finally{
 await put(page,grid,{...b,revision:(await get(page,grid)).revision})
 await put(page,path,{...d,revision:(await get(page,path)).revision})
 }
})



test("template releases compare a personal conflict and preserve a private query",async({page})=>{
 await authenticate(page)
 const path="dashboard/layout",d=await get(page,path)
 const url="/api/integrations/prometheus"
 const res=await page.request.post(url,{headers,data:{name:"마켓 시험",base_url:"https://market.example.test"}})
 const {id}=await res.json()
 let key
 try{
 const block={kind:"prometheus",label:"처음",field:"query",server:id,content:"max(up)",color:"green"}
 const widget={title:"버전 비교",widget_type:"custom.canvas",config:{blocks:[block]},layout:{x:0,y:0,w:6,h:3}}
 const first=await put(page,path,{...d,widgets:[...d.widgets,widget]})
 const original=first.widgets.find(w=>w.title===widget.title)
 key=original.id
 const publish=async release=>(await page.request.post("/api/hub/plus/market",{headers,data:{widget:key,release}})).json()
 const initial=await publish("첫 버전")
 const child={...widget,title:"나의 버전",config:{publication:{key,version:initial.version},blocks:[{...block,color:"red",content:"private_query"}]}}
 original.config.blocks[0].color="blue"
 original.config.blocks[0].label="최신"
 await put(page,path,{...first,widgets:[...first.widgets,child]})
 await publish("두 번째")
 const history=await get(page,"hub/plus/market/"+key)
 expect(JSON.stringify(history)).not.toContain(id)
 expect(JSON.stringify(history)).not.toContain("max(up)")
 await enter(page)
 const panel=await feature(page,"위젯 마켓")
 await panel.locator("summary").filter({hasText:"버전 비교"}).click()
 await expect(panel).toContainText("충돌 · A · 색상")
 await expect(panel.getByLabel("충돌 · A · 색상")).not.toBeChecked()
 await btn(panel,"선택한 버전 반영").click()
 const saved=async()=>(await get(page,path)).widgets.find(w=>w.title===child.title).config.blocks[0]
 await expect.poll(async()=>(await saved()).label).toBe("최신")
 expect(await saved()).toMatchObject({color:"red",server:id,content:"private_query"})
 }finally{
 if(key)await page.request.delete("/api/hub/plus/market/"+key,{headers})
 await put(page,path,{...d,revision:(await get(page,path)).revision})
 await page.request.delete(url+"/"+id,{headers})
 }
})



test("typed natural search edits a range and tracks additions and departures per widget",async({page})=>{
 await authenticate(page)
 const path="workspace/ledger",saved=await get(page,path),dashboard="dashboard/layout",widgets=await get(page,dashboard),grid="dashboard/bookmarks",old=await get(page,grid)
 const transaction=(id,amount)=>({id,title:"이용료 "+id,day:"2026-02-01",kind:"지출",amount,category:"원격"})
 try{
 await put(page,path,{...saved,records:[transaction("a1",65000),transaction("b2",36000)]})
 await enter(page)
 await btn(page,"검색 열기").click()
 await page.getByLabel("검색어",{exact:true}).fill("5만 원 이상 지출")
 const scope=page.locator(".hz-natural")
 await expect(scope).toContainText("이용료 a1")
 await expect(scope).not.toContainText("이용료 b2")
 await scope.getByLabel("조건 최솟값").fill("30000")
 await expect(scope).toContainText("이용료 b2")
 await btn(scope,"조건을 위젯으로 저장").click()
 await btn(page.locator("form.fg"),"위젯 추가").click()
 if(await btn(page,"그대로 추가").isVisible())await btn(page,"그대로 추가").click()
 await expect.poll(async()=>(await get(page,dashboard)).widgets.filter(w=>w.config.lens?.low===30000).length).toBe(1)
 const id=(await get(page,dashboard)).widgets.find(w=>w.config.lens?.low===30000).id
 const card=page.locator('[data-tile="widget-'+id+'"]')
 await card.locator(".hz-watch button").first().click()
 await expect(card).toContainText("새 결과 0 · 제외 0")
 await put(page,path,{...await get(page,path),records:[transaction("a1",40),transaction("b2",36000),transaction("c3",70000)]})
 await page.reload()
 await expect(card).toContainText("새 결과 1 · 제외 1")
 await btn(card,"새 결과 1 · 제외 1").click()
 await expect(card.locator(".hz-watch")).toContainText("− 이용료 a1")
 await expect(card.locator(".hz-watch")).toContainText("+ 이용료 c3")
 await btn(card,"여기까지 읽음").click()
 await expect(card).toContainText("새 결과 0 · 제외 0")
 }finally{
 await put(page,path,{...saved,revision:(await get(page,path)).revision})
 await put(page,grid,{...old,revision:(await get(page,grid)).revision})
 await put(page,dashboard,{...widgets,revision:(await get(page,dashboard)).revision})
 }
})



test("browser import reviews remote name and folder changes and a shared collection is opt-in",async({page})=>{
 await authenticate(page)
 const stamp=Date.now()
 const address="https://compare.example.test/"+stamp
 const preview=async(name,folder)=>{
 await page.goto("/admin/?section=backup")
 await page.getByRole("combobox",{name:"가져올 파일 종류"}).click()
 await page.getByRole("option",{name:"Chrome·Firefox 북마크 HTML"}).click()
 const html='<DL><DT><H3>'+folder+'</H3><DL><DT><A HREF="'+address+'">'+name+'</A></DL></DL>'
 await page.getByLabel("브라우저 북마크 HTML 파일").setInputFiles({name:"bookmarks.html",mimeType:"text/html",buffer:Buffer.from(html)})
 await btn(page,"내용 미리 보기").click()
 }
 await preview("가져올 주소","최초")
 await btn(page,"선택한 1개 가져오기").click()
 await expect(page.getByText(/1개 북마크를 가져왔어요/)).toBeVisible()
 await preview("고친 주소","옮길 곳")
 await btn(page,"지난 가져오기와 양방향 비교").click()
 await expect(page.getByText(/파일 옮길 곳/)).toBeVisible()
 await btn(page,"비교한 변경만 반영").click()
 await expect(page.getByText(/비교한 변경 1개/)).toBeVisible()
 const category=(await get(page,"portal")).tabs.flatMap(t=>t.categories).find(c=>c.links.some(l=>l.url===address))
 expect(category.name).toBe("옮길 곳")
 expect(category.links.find(l=>l.url===address).name).toBe("고친 주소")
 await page.goto("/admin/?section=shared")
 await page.getByText("가족 공용 북마크 모음 관리",{exact:true}).click()
 await expect(page.getByLabel("모음 이름")).toBeVisible()
 await page.goto("/admin/?section=library")
 await page.getByText("가족 공용 북마크 모음 구독",{exact:true}).click()
 await expect(page.locator(".hz-family").getByLabel("공용 모음")).toBeVisible()
})



test("CI evidence compares releases, flaky tests, traffic, contracts, delivery windows and previews",async({page})=>{
 await enter(page)
 const path="hub/engineering",old=await get(page,path)
 try{
 const first=await feature(page,"커밋부터 실행 이미지까지")
 await first.locator("summary").filter({hasText:"CI 기록 일괄 입력"}).click()
 const at=Math.floor(Date.now()/1000)
 const base={project:"portal",duration:180,queue:51,sha:"commit1",image:"app:1",desired:"app:1",running:"app:1",release:"v1",tests:{search:"fail"},requests:120,errors:5,latency:29}
 await first.getByLabel("빌드 기록 JSON").fill(JSON.stringify([{...base,at:at-120},{...base,at:at-60,tests:{search:"pass"},hit:true,hourly:700},{...base,sha:"commit2",at,tests:{search:"pass"},files:["new-api.md"],issue:"이슈 27",note:"메뉴 확인",release:"v2",errors:0,latency:19}]))
 await btn(first,"빌드 기록 가져오기").click()
 await expect(first.getByText(/이미지 일치/).first()).toBeVisible()
 const stats=await feature(page,"릴리스 영향과 빌드 분석")
 await expect(stats).toContainText("new-api.md")
 await expect(stats).toContainText("응답 시간 차이 -10.0ms")
 await expect(stats).toContainText("search · prod")
 await expect(stats).toContainText("35원")
 await stats.getByLabel("최소 표본 수").fill("500")
 await expect(stats).toContainText("판단 유보 · 표본 부족")
 const contract=await feature(page,"환경별 설정 계약 검사")
 await contract.getByLabel("설정 프로젝트").fill("portal")
 await contract.getByLabel("환경 키").fill("AUTH_KEY")
 await contract.getByLabel("설정 타입").selectOption("비밀")
 await expect(contract.getByLabel("계약 버전")).toHaveCount(0)
 await btn(contract,"키 정보 등록").click()
 await btn(contract,"개발 · 누락").click()
 await btn(contract,"키 정보 등록").click()
 await expect(btn(contract,"개발 · 일치")).toBeVisible()
 const windows=await feature(page,"배포 시간과 임시 환경")
 await windows.getByLabel("배포 프로젝트",{exact:true}).fill("배포일정시험")
 await btn(windows,"캘린더에 배포 시간 표시").click()
 await expect(btn(windows,"배포 표시 제거")).toBeVisible()
 for(const [label,v] of [["임시 환경 프로젝트","portal"],["PR 번호","37"],["시험 주소","https://example.test/staging"],["담당자","개발팀"]])await windows.getByLabel(label,{exact:true}).fill(v)
 await windows.getByLabel("리뷰 상태").selectOption("merged")
 await btn(windows,"임시 환경 저장").click()
 await windows.getByLabel("정리 후보만 보기").check()
 await expect(windows).toContainText("· 정리 후보")
 const transfer=await feature(page,"개발 환경 인계서")
 await transfer.getByLabel("인계 프로젝트").fill("portal")
 await transfer.getByLabel("저장소 주소").fill("https://git.example.test/dev")
 await transfer.getByLabel("시작 전 점검").fill("저장소 점검\n테스트 실행")
 await btn(transfer,"인계서 저장").click()
 await transfer.getByText("portal · 0 / 2").click()
 const step = transfer.getByLabel("1. 저장소 점검")
 await step.click()
 await expect(step).toBeChecked()
 await expect(transfer).toContainText("portal · 1 / 2")
 }finally{await put(page,path,{...old,revision:(await get(page,path)).revision})}
})



test("review provider keyboard path identifies changed files after the last review",async({page})=>{
 await authenticate(page)
 const path="hub/engineering",old=await get(page,path)
 let version="a"
 const feed=await get(page,"hub/feed")
 await page.route("**/api/hub/feed",r=>r.fulfill({json:{...feed,services:[...feed.services,{id:"testrepo",provider:"github",name:"리뷰 서버"}]}}))
 await page.route("**/api/hub/remote/testrepo",r=>r.fulfill({json:r.request().postDataJSON().item?{files:{"doc.md":"abc","file.js":version},unresolved:2}:{project:"org/demo",account:"me",rows:[{number:"2",sha:version,assigned:true,teams:["team-a"],title:"새 리뷰",url:"https://example.test/review"}]}}))
 try{
 await enter(page)
 const reviews=await feature(page,"코드 리뷰 대기열")
 await btn(reviews,"리뷰 요청 조회").click()
 await expect(reviews).toContainText("팀 요청 · team-a")
 await expect(reviews).toContainText("변경 파일 2개")
 await btn(reviews,"검토 기준 저장").click()
 await expect(reviews).toContainText("변경 파일 0개")
 version="b"
 await btn(reviews,"리뷰 요청 조회").click()
 await expect(reviews).toContainText("변경 파일 1개")
 await expect(reviews).not.toContainText("doc.md")
 }finally{await put(page,path,{...old,revision:(await get(page,path)).revision})}
})




test("AI review keeps excluded rows out, rechecks changes, extracts decisions and inspects JSON locally",async({page})=>{
 await authenticate(page)
 const ai=await get(page,"hub/ai")
 await page.route("**/api/hub/feed",async route=>{
 const response=await route.fetch(),feed=await response.json()
 feed.services.unshift({id:"model",provider:"ollama",name:"대조 모델"})
 await route.fulfill({response,json:feed})
 })
 await page.route("**/api/hub/ai",r=>r.fulfill({json:{...ai,settings:{...ai.settings,scopes:["servers","events","bookmarks"],server:"model",model:"model-a",facts:[{id:"f",text:"UTC 표시"}]}}}))
 await page.route("**/api/hub/remote/model",r=>r.fulfill({json:{items:["model-a"]}}))
 const sent=[],checked=[]
 await page.route("**/api/hub/ai/preview",r=>{const data=r.request().postDataJSON();checked.push(data);return r.fulfill({json:{...data,history:[],digest:"ok",cost:null,limit:1500}})})
 await page.route("**/api/hub/ai/ask",r=>{sent.push(r.request().postDataJSON());return r.fulfill({json:{text:"응답 없음 [2]",usage:{input:1,output:5,cost:null}}})})
 await page.goto("/")
 const section=await feature(page,"AI 장애 분석")
 await section.getByPlaceholder(/민감한 정보를 제거한 로그/).fill("service")
 await btn(section,"AI 장애 분석 준비").click()
 const hub=page.locator("dialog.hub-center")
 await btn(hub,"회의록").click()
 const material=hub.getByLabel("직접 첨부")
 await material.fill("민수 내일 13:00 배포 확정\n제외할 줄")
 await hub.locator("summary").filter({hasText:"결정과 약속 발췌"}).click()
 await hub.getByRole("checkbox",{name:/참여자가/}).check()
 await btn(hub,"기록에서 후보 찾기").click()
 await expect(btn(hub,"30분 일정 등록")).toBeDisabled()
 await hub.getByRole("checkbox",{name:/원문과 대조/}).check()
 await expect(btn(hub,"30분 일정 등록")).toBeEnabled()
 await hub.locator("summary").filter({hasText:"전송 자료 확인"}).click()
 await hub.getByLabel("2행 제외").check()
 await hub.getByLabel("첨부에서 바꿀 말").fill("민수")
 await hub.getByLabel("임시 이름").fill("A")
 await hub.getByRole("checkbox",{name:/UTC 표시/}).check()
 const preview=btn(hub,"모델 호출 없이 전송 내용 확인")
 await preview.click()
 await expect(hub.getByText("최종 질문과 첨부")).toBeVisible()
 expect(checked[0].context).toBe("A 내일 13:00 배포 확정")
 expect(sent.length).toBe(0)
 await hub.getByLabel("임시 이름").fill("X")
 await expect(btn(hub,"대조 모델에 전송")).toBeDisabled()
 await preview.click()
 await btn(hub,"대조 모델에 전송").click()
 await hub.locator("summary").filter({hasText:"문장별 근거 확인"}).click()
 await expect(hub.getByText(/근거 부족 · 없는 번호/)).toBeVisible()
 expect(sent[0]).toMatchObject({digest:"ok",facts:["f"],context:"X 내일 13:00 배포 확정"})
 await page.goto("/?edit=1")
 const editor=page.locator("dialog.canvas-editor")
 await btn(page,"북마크에 배치").click()
 await btn(page,"커스텀 위젯 만들기").click()
 await editor.locator("summary").filter({hasText:"응답 표본으로 카드 설계"}).click()
 await editor.getByLabel("JSON 응답 표본").fill('{"list":[{"name":"one","v":1},{"name":"two"}],"cpu":45}')
 await btn(editor,"표본 분석").click()
 await expect(editor.getByLabel("행 제목")).toHaveValue("name")
 await expect(editor.getByText(/누락 있음/)).toBeVisible()
 await btn(editor,"기존 블록을 고정 블록으로 교체").click()
 await expect(editor.getByText(/고정 블록을 만들었습니다/)).toBeVisible()
})




test("weekly planning moves a single occurrence across days and warns before a collision",async({page})=>{
 await authenticate(page)
 const path="workspace/calendar",before=await get(page,path),day="2033-06-06"
 const row={id:"singleoccurrence",title:"격주 준비",day,time:"10:00",repeat:"매주",minutes:60}
 try{
 await put(page,path,{...before,records:[...before.records,row,{...row,id:"otherevent",title:"장소 이동",time:"11:30",repeat:"한 번"}]})
 await page.goto("/?app=calendar&day="+day+"&record="+row.id)
 const tools = page.locator("details.ds-planning")
 await tools.locator(":scope > summary").click()
 const plan=tools.locator("details.hz-plan").first()
 await plan.locator("summary").first().click()
 await expect(plan.getByText(/06-06 ·/).first()).toBeVisible()
 await plan.getByLabel("일정 계획").selectOption("shift")
 await plan.getByLabel("옮길 시각").fill("11:10")
 await expect(plan.getByText(/겹침 · 장소 이동/)).toBeVisible()
 await expect(btn(plan,"선택 일정 이동")).toBeDisabled()
 await btn(plan,"10:00 · 격주 준비").dragTo(btn(plan,"06-07"))
 await expect(plan.getByLabel("옮길 날짜")).toHaveValue("2033-06-07")
 await btn(plan,"선택 일정 이동").click()
 await expect.poll(async()=>(await get(page,path)).records.find(r=>r.id===row.id)?.exceptions?.[day]).toBe(null)
 const changed=(await get(page,path)).records
 expect(changed.some(v=>v.title===row.title&&v.day==="2033-06-07"&&v.repeat==="한 번")).toBe(true)
 }finally{await put(page,path,{...before,revision:(await get(page,path)).revision})}
})
test("work forecasts share saved capacity, preserve task estimates and prepare next meeting",async({page})=>{
 await enter(page)
 const path="workspace/kanban",plan="hub/plan",meeting="workspace/meetings",old=await get(page,plan),board=await get(page,path),minutes=await get(page,meeting)
 let task
 try{
 await btn(page,"할 일").click()
 const form=page.getByRole("dialog",{name:"할 일 추가"})
 await form.getByLabel("할 일 내용").fill("보정할 일")
 await form.locator("summary").filter({hasText:"유형과 소요 시간"}).click()
 await form.getByLabel("작업 유형").fill("연구")
 await form.getByLabel("예상 시간(분)").fill("72")
 await btn(form,"추가").click()
 await expect(btn(page,"보정할 일 수정")).toBeVisible()
 task=(await get(page,"today")).tasks.find(v=>v.name==="보정할 일")
 expect((await get(page,plan)).estimates[task.id].planned).toBe(72)
 const a={id:"worka",title:"연구 카드",stage:"진행",project:"연구실"}
 await put(page,path,{...board,records:[a,{...a,id:"workb",title:"회의 준비",stage:"대기"}]})
 await page.goto("/?app=kanban")
 const panel=page.locator("details.hz-plan").first()
 await panel.locator("summary").first().click()
 await panel.getByLabel("진행 동시 진행").fill("1")
 await btn(panel,"단계 제한 저장").click()
 await expect(panel.getByText(/계획을 저장/)).toBeVisible()
 await expect(page.getByLabel("회의 준비 단계").locator('option').filter({hasText:"진행"})).toBeDisabled()
 await btn(panel,"완료일 비교").click()
 await panel.getByLabel("남은 분").fill("100")
 await expect(panel.getByText(/소요 시간 차이 40분/)).toBeVisible()
 await btn(panel,"선택한 카드 조건 저장").click()
 await expect.poll(async()=>(await get(page,plan)).work.worka?.minutes).toBe(100)
 const r={id:"minutes1",title:"금요일 회의",day:"2033-06-10",people:"팀",body:"발표",decisions:"일정 확정",actions:"자료 준비"}
 await put(page,meeting,{...minutes,records:[r]})
 await page.goto("/?app=meetings")
 await page.locator("summary").filter({hasText:"같은 회의 후속 관리"}).click()
 await btn(page,"미결 사항으로 다음 회의 준비").click()
 await expect(page.getByLabel("다음 회의일")).toHaveValue("2033-06-17")
 await expect(page.getByRole("textbox",{name:"안건",exact:true})).toHaveValue(/자료 준비/)
 }finally{
 if(task)await page.request.delete("/api/today/tasks/"+task.id,{headers})
 for(const [url,doc] of [[plan,old],[path,board],[meeting,minutes]])await put(page,url,{...doc,revision:(await get(page,url)).revision})
 }
})




test("resume checkpoint appears on the top bar after reload and opens the selected document",async({page})=>{
 await authenticate(page)
 const before=await prefs(page)
 try{
 const checkpoint={task:"운영 계획",next:"초안 읽기",project:"집",blocked:"검토 대기",position:"첫 문장",app:"wiki",record:"",offset:0}
 await put(page,"hub/desk",{...before,utility:{...before.utility,checkpoint}})
 await page.goto("/")
 const resume=btn(page.locator(".dock-topbar"),"작업 재개")
 await resume.click()
 const sheet=page.getByRole("dialog",{name:"작업 재개"})
 await expect(sheet).toContainText("초안 읽기")
 await btn(sheet,"재개 카드 편집").click()
 const dialog=page.locator("dialog.hub-center")
 await dialog.locator("summary").filter({hasText:"다음 접속 때 재개할 작업"}).click()
 await dialog.getByLabel("다음 한 단계").fill("결론 읽기")
 await btn(dialog,"상단에 재개 카드 저장").click()
 await expect.poll(async()=>(await prefs(page)).utility.checkpoint?.next).toBe("결론 읽기")
 await page.reload()
 await resume.click()
 await btn(sheet,"문서 위치로 이동").click()
 await expect(page).toHaveURL(/app=wiki/)
 }finally{await restore(page,before)}
})




test("shared watch room follows clock and pause while allowing private detours",async({page})=>{
 await authenticate(page)
 const other=await page.context().newPage()
 const room=await (await page.request.post("/api/hub/rooms",{data:{title:"시청방"},headers})).json()
 try{
 for(const p of [page,other]){
 await p.route("https://www.youtube.com/embed/**",r=>r.fulfill({contentType:"text/html",body:"<p>video</p>"}))
 await p.route("https://i.ytimg.com/**",r=>r.abort())
 await p.addInitScript(()=>{
 globalThis.YT={Player:class{
 constructor(el,{events}){this.events=events;events.onReady({target:this});this.playVideo()}
 getDuration(){return 450}
 getCurrentTime(){return globalThis.atSecond||1}
 seekTo(n){globalThis.atSecond=n}
 playVideo(){globalThis.playing=true;this.events.onStateChange({data:1})}
 pauseVideo(){globalThis.playing=false;this.events.onStateChange({data:2})}
 destroy(){}
 }}
 })
 await p.goto("/?app=music")
 if(p===page){
 const search=p.getByLabel("YouTube 음악 검색")
 await search.fill("https://youtu.be/abcde12345_")
 await search.press("Enter")
 await expect.poll(()=>p.evaluate(()=>globalThis.playing)).toBe(true)
 await p.evaluate(()=>{globalThis.atSecond=35})
 }
 await btn(p,"음악 보관함과 가사").click()
 const panel=p.locator("dialog.dk-sheet")
 await btn(panel,"함께 보기").click()
 await panel.getByLabel("함께 보는 방").selectOption(room.key)
 await btn(panel,p===page?"현재 영상으로 진행":"내 권한으로 참여").click()
 }
 await expect.poll(()=>other.evaluate(()=>globalThis.atSecond||0),{timeout:12500}).toBeGreaterThanOrEqual(34)
 await btn(other,"잠시 혼자 보기").click()
 await page.keyboard.press("Escape")
 await btn(page.locator(".music"),"일시정지").click()
 await expect.poll(async()=>(await get(page,"hub/pulse/watch/"+room.owner+"/"+room.key)).playing).toBe(false)
 expect(await other.evaluate(()=>globalThis.playing)).toBe(true)
 await btn(other,"방 위치로 복귀").click()
 await expect.poll(()=>other.evaluate(()=>globalThis.playing)).toBe(false)
 }finally{
 await other.close()
 await page.request.delete("/api/hub/rooms/"+room.key+"?revision="+room.revision,{headers})
 }
})




test("household transaction mapping, cash calendar and manual room enrollment isolate expenses",async({page})=>{
 await authenticate(page)
 const path="workspace/ledger",house="hub/home",old=await get(page,house),before=await get(page,path)
 const room=await (await page.request.post("/api/hub/rooms",{headers,data:{title:"장부 검증"}})).json()
 try{
 await page.goto("/?app=ledger")
 const panel=page.locator("details.hz-plan").first()
 await panel.locator("summary").first().click()
 await panel.getByPlaceholder("통장 별칭").fill("보조")
 await panel.getByLabel("통장 CSV").setInputFiles({name:"book.csv",mimeType:"text/csv",buffer:Buffer.from('일자,내용,금액,거래번호\n20261201,연필,"-1,000",p1\n2026-12-04,정산,1200,p2')})
 await expect(panel).toContainText("전체 2건 · 선택 2건")
 await btn(panel,"이 통장 열 매핑 저장").click()
 await expect.poll(async()=>(await get(page,house)).banks["보조"]?.date).toBe("일자")
 await btn(panel,"선택한 거래 가계부에 추가").click()
 await expect.poll(async()=>(await get(page,path)).records.some(v=>v.reference==="p1"&&v.amount===1000)).toBe(true)
 await btn(panel,"현금 흐름 달력").click()
 await panel.getByPlaceholder("잔액을 볼 통장 이름").fill("보조 통장")
 await panel.getByLabel("시작 잔액").fill("1800")
 await btn(panel,"통장 추가").click()
 await panel.getByPlaceholder("월급, 카드 출금 등").fill("카드")
 await panel.getByLabel(/거래 금액/).fill("-1600")
 await btn(panel,"예정 거래 추가").click()
 await expect(panel).toContainText("최저 200원")
 await page.goto("/?app=split")
 await panel.locator("summary").first().click()
 await panel.getByLabel("생활 공유 공간").selectOption(room.key)
 await btn(panel,"이 공간의 생활 기록에 참여").click()
 await panel.getByLabel("내 가계부에서 복사").selectOption({index:1})
 await btn(panel,"이 지출만 공동 장부에 공유").click()
 await expect.poll(async()=>(await get(page,"hub/household/"+room.owner+"/"+room.key)).bills.length).toBe(1)
 }finally{
 await page.request.delete("/api/hub/rooms/"+room.key+"?revision="+room.revision,{headers})
 for(const [url,doc] of [[path,before],[house,old]])await put(page,url,{...doc,revision:(await get(page,url)).revision})
 }
})

test("household QR decodes a real image, food quantities commit and offline travel includes the selected day",async({page})=>{
 await authenticate(page)
 const urls=["workspace/assets","workspace/recipes","workspace/shopping","workspace/travel","hub/home"]
 const original=await Promise.all(urls.map(url=>get(page,url)))
 try{
 const assets=["A","B"].map(n=>({id:"loan"+n,title:"물건"+n,quantity:2,location:"서랍",minimum:1}))
 await put(page,urls[0],{...original[0],records:assets})
 await put(page,urls[1],{...original[1],records:[{id:"testmeal",title:"도시락",servings:2,ingredients:"밥 | 3 | 개",body:"준비"}]})
 await put(page,urls[3],{...original[3],records:[{id:"ride",title:"공항 이동 <탑승>",trip:"산책",day:"2033-01-02",time:"10:00",city:"서울",body:"시외 버스",cost:4000}]})
 await page.goto("/?app=assets")
 const panel=page.locator("details.hz-plan").first()
 await panel.locator("summary").first().click()
 await panel.locator("summary").filter({hasText:"물품 QR"}).click()
 await btn(panel,"QR 코드 만들기").click()
 const url=await panel.getByAltText("기기에서 열기 QR").getAttribute("src")
 await panel.getByLabel("관리할 물품").selectOption("loanB")
 await panel.getByLabel("QR 사진 읽기").setInputFiles({name:"qr.png",mimeType:"image/png",buffer:Buffer.from(url.split(",")[1],"base64")})
 await expect(panel.getByLabel("관리할 물품")).toHaveValue("loanA")
 await panel.getByPlaceholder("빌린 사람").fill("시험")
 await btn(panel,"한 개 대여 기록").click()
 await btn(panel,"시험 반납 처리").click()
 await expect.poll(async()=>(await get(page,urls[4])).loans.at(0)?.returned).toBeTruthy()
 await page.goto("/?app=recipes")
 await panel.locator("summary").first().click()
 await panel.getByPlaceholder("재료 이름").fill("밥")
 await btn(panel,"보유 재료 등록").click()
 await expect(panel).toContainText("보유 1개")
 await btn(panel,"조리 완료 후 재고 반영").click()
 await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
 await expect(panel).toContainText("장보기 1건 추가")
 expect((await get(page,urls[2])).records[0].quantity).toBe("2 개")
 await page.goto("/?app=travel")
 await panel.locator("summary").first().click()
 const download=page.waitForEvent("download")
 await btn(panel,"여행 꾸러미 저장과 내려받기").click()
 const stream=await (await download).createReadStream(),parts=[]
 for await(const chunk of stream)parts.push(chunk)
 const result=Buffer.concat(parts).toString()
 expect(result).toContain("2033-01-02")
 expect(result).toContain("공항 이동 &lt;탑승&gt;")
 await btn(panel,"기기 사본 정리").click()
 await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
 await expect(btn(panel,"기기 사본 정리")).toHaveCount(0)
 }finally{
 for(const [i,url] of urls.entries())await put(page,url,{...original[i],revision:(await get(page,url)).revision})
 }
})




test("app relations, schema checks, conditional draft and submission-only request",async({page,browser})=>{
 await authenticate(page)
 const old=await get(page,"hub/forge"), root=page.locator("dialog.hub-center")
 const assets={name:"현장 자산",id:"hzassets",view:"table",fields:[{id:"title",type:"text",name:"장치명",required:true},{id:"due",type:"text",name:"만료일",required:true,when:"title",equals:"임대"}],rows:[{id:"server",values:{title:"서울",due:"invalid"}}]}
 const logs={name:"점검 기록",id:"hzrepair",view:"table",fields:[{id:"note",type:"text",name:"점검 내용"},{id:"ref",type:"link",name:"대상",option:"hzassets"}],rows:[]}
 await put(page,"hub/forge",{...old,apps:[assets,logs]})
 try{
 await enter(page)
 await btn(page,"독 센터").click()
 await btn(root.locator("nav"),"내 앱").click()
 await root.locator(".fg-record").filter({hasText:"현장 자산"}).first().click()
 await btn(root,"구조 편집").click()
 await root.getByLabel("2번째 열 형식").selectOption("date")
 await expect(root).toContainText("변환 불가 1건")
 await expect(btn(root,"구조 저장")).toBeDisabled()
 await btn(root,"취소").click()
 await btn(root,"서울").click()
 await root.locator("summary").filter({hasText:"연결된 기록"}).click()
 await btn(root,"점검 기록 연결 추가").click()
 await root.getByLabel("점검 내용").fill("교체")
 await btn(root,"연결 기록 저장").click()
 await expect(btn(root,"교체")).toBeVisible()
 await btn(root,"현장 자산").click()
 await btn(root,"기록 추가").click()
 await expect(root.getByLabel(/만료일/)).toHaveCount(0)
 await root.getByLabel(/장치명/).fill("임대")
 await expect(btn(root,"기록 저장")).toBeDisabled()
 await root.getByLabel(/만료일/).fill("내일")
 await btn(root,"이 탭에 임시 저장").click()
 await btn(root,"임시 답변 이어 쓰기").click()
 await expect(root.getByLabel(/만료일/)).toHaveValue("내일")
 await btn(root,"기록 저장").click()
 await btn(root,"외부 제출").click()
 await root.getByLabel("공개 제목").fill("신규 자산")
 await root.getByLabel("장치명",{exact:true}).check()
 await root.getByLabel("만료일",{exact:true}).check()
 await btn(root,"제출 링크 발급").click()
 const url=await root.getByLabel(/요청 링크/).inputValue()
 const guest=await browser.newPage()
 let ticketNumber
 try{
 await guest.goto(url)
 await guest.getByLabel(/장치명/).fill("부산")
 await btn(guest,"응답 제출").click()
 await expect(guest.getByRole("status")).toContainText("제출을 마쳤습니다")
 ticketNumber=(await guest.locator("main strong").textContent()).match(/R-[A-Z0-9]+/)[0]
 await guest.getByText("진행 상태 확인").click()
 await expect(guest.getByRole("status")).toContainText("처리 단계 · 접수")
 await expect(guest.locator("main")).not.toContainText("부산")
 }finally{await guest.close()}
 await btn(root,"외부 제출").click()
 await btn(root,"외부 제출").click()
 await btn(root,"승인하고 기록 추가").click()
 await expect(btn(root,"부산")).toBeVisible()
 await root.locator("summary").filter({hasText:"요청별 처리 현황"}).click()
 await expect(root.locator("section.hz-box").filter({hasText:ticketNumber}).getByPlaceholder("내부 처리 제목")).toBeVisible()
 await btn(root,"접수 중지").click()
 await expect(root).toContainText("종료")
 }finally{await put(page,"hub/forge",{...old,revision:(await get(page,"hub/forge")).revision})}
})




test("room cell resolution, pointer and shift controls use the selected room",async({page})=>{
 await authenticate(page)
 const space=await (await page.request.post("/api/hub/rooms",{headers,data:{title:"교대용 공간",entries:[{kind:"메모",title:"비품",detail:"마우스|2개"}]}})).json()
 const hub=page.locator("dialog.hub-center")
 try{
 await enter(page)
 await btn(page,"독 센터").click()
 await btn(hub.locator("nav"),"세션").click()
 await hub.locator("summary").filter({hasText:"공유 작업 공간"}).click()
 await hub.getByLabel("공유 공간 선택").selectOption(space.key)
 await btn(hub,"의견과 수정안").click()
 await hub.getByLabel("의견을 남길 카드").selectOption({index:1})
 await hub.getByLabel("내용 위치").selectOption("0-1")
 await hub.getByPlaceholder("의견 또는 수정 사유").fill("구매 반영")
 await hub.getByLabel("수정안 첨부").check()
 await hub.getByLabel("제안할 내용").fill("3개")
 await btn(hub,"의견 등록").click()
 await hub.getByLabel("답변 또는 처리 사유").fill("확인 완료")
 await btn(hub,"이 수정안 수락").click()
 await expect(hub.getByLabel("답변 또는 처리 사유")).toHaveCount(0)
 await hub.getByLabel("남은 논의만").uncheck()
 await expect(hub).toContainText("확인 완료")
 await btn(hub,"카드 발표").click()
 await hub.getByLabel("살펴볼 카드").selectOption({index:1})
 await btn(hub,"발표 시작").click()
 await expect(hub.getByLabel("발표 포인터")).toBeVisible()
 const card=hub.locator(".hc-card").filter({has:page.getByLabel("발표 포인터")})
 await expect(card).toContainText("마우스|3개")
 await card.hover({position:{x:30,y:40}})
 await expect.poll(async()=>(await get(page,"hub/review/"+space.owner+"/"+space.key+"/point"))?.x).toBeLessThan(.25)
 await btn(hub,"발표 종료").click()
 await expect(btn(hub,"발표 시작")).toBeVisible()
 await btn(hub,"교대 인계").click()
 await expect(hub.getByPlaceholder("다음 담당 계정")).toBeVisible()
 }finally{
 const r=(await get(page,"hub/rooms")).find(s=>s.key===space.key)
 if(r)await page.request.delete("/api/hub/rooms/"+space.key+"?revision="+r.revision,{headers})
 }
})




test("archive reuses unchanged objects, restores one page with versioned files and rehearses in PostgreSQL",async({page})=>{
 await enter(page)
 const wiki="workspace/wiki",old=await get(page,wiki),assets=await get(page,"hub/assets")
 const item={id:"hz"+Date.now(),title:"보관 문서 "+Date.now(),body:"과거 원문",section:"시험",versions:[]}
 const file=await (await page.request.post("/api/hub/forge/files?name=test.txt&album=work",{headers,data:Buffer.from("archived bytes")})).json()
 const grp={name:"참조 버전",versions:[file.id],places:{["wiki:"+item.id]:file.id}}
 await put(page,wiki,{...old,records:[...old.records,item]})
 await put(page,"hub/assets",{...assets,groups:{...assets.groups,[item.id]:grp}})
 try{
 const s=await feature(page,"자동 백업과 보관")
 await btn(s,"지금 증분 백업").click()
 await expect(s).toContainText("누락 0개",{timeout:15000})
 const first=(await get(page,"hub/archive")).points[0]
 await btn(s,"지금 증분 백업").click()
 await expect.poll(async()=>(await get(page,"hub/archive")).points[0].id).not.toEqual(first.id)
 const point=(await get(page,"hub/archive")).points[0]
 expect(point.changed).toBe(0)
 await expect(s).toContainText("변경 0/")
 await s.getByPlaceholder("내려받을 파일 암호 12자 이상").fill("isolated archive test")
 const download=page.waitForEvent("download")
 await btn(s,"암호화 백업 저장").click()
 const local=await (await download).path()
 await btn(s,"한 항목만 꺼내기").click()
 await s.getByPlaceholder("북마크 또는 위키 검색").fill(item.title)
 await s.getByRole("button").filter({hasText:item.title}).click()
 await s.getByLabel("연결된 첨부 버전까지 함께 복원").check()
 await btn(s,"현재 자료에 사본 추가").click()
 await expect.poll(async()=>(await get(page,wiki)).records.length).toBe(old.records.length+2)
 await page.waitForLoadState("domcontentloaded")
 const saved=(await get(page,wiki)).records[0]
 const copy=Object.values((await get(page,"hub/assets")).groups).find(g=>g.places["wiki:"+saved.id])
 expect(copy.versions[0]).not.toBe(file.id)
 expect(await (await page.request.get("/api/hub/forge/files/"+copy.versions[0])).text()).toBe("archived bytes")
 const drill=await feature(page,"백업 복원 검사")
 await drill.locator("input[type=file]").setInputFiles(local)
 await drill.getByPlaceholder("암호화 백업 비밀번호").fill("isolated archive test")
 await btn(drill,"PostgreSQL · 객체 저장소 복구 시험").click()
 await expect(drill).toContainText("임시 객체 정리 완료",{timeout:20000})
 await expect(drill).toContainText("누락 0개")
 }finally{
 await put(page,"hub/assets",{...assets,revision:(await get(page,"hub/assets")).revision})
 await put(page,wiki,{...old,revision:(await get(page,wiki)).revision})
 }
})




test("selective portal package and reversible record batch",async({page})=>{
 await authenticate(page)
 const original=await get(page,"hub/forge")
 const app={id:"sample"+Date.now(),name:"이전용"+Date.now(),fields:[{id:"one",name:"점검",type:"text"}],rows:[],view:"table"}
 await put(page,"hub/forge",{...original,apps:[app]})
 try{
 await enter(page)
 const s=await feature(page,"포털 간 선택 이전")
 await s.getByPlaceholder("대상 포털의 계정 이름").fill(account.username)
 await s.locator("summary").filter({hasText:"내 앱"}).click()
 await s.getByLabel(app.name).check()
 await s.getByPlaceholder("이전 파일 암호 12자 이상").fill("portable test password")
 const dl=page.waitForEvent("download")
 await btn(s,"암호화 이전 파일 만들기").click()
 const local=await (await dl).path()
 await btn(s,"받기").click()
 await s.getByLabel("포털 이전 파일").setInputFiles(local)
 await s.getByPlaceholder("이전 파일 비밀번호").fill("portable test password")
 await btn(s,"이전 미리보기").click()
 await expect(s).toContainText("내 앱 이름 변경")
 await btn(s,"이 계정으로 이전").click()
 await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
 await page.getByRole("dialog",{name:"안내"}).getByRole("button",{name:"확인",exact:true}).click();
 await expect.poll(async()=>(await get(page,"hub/forge")).apps.length).toBe(2)
 await expect(page.locator("dialog.hub-center")).toHaveCount(0)
 const u=await feature(page,"가져오기와 일괄 변경 되돌리기")
 await u.getByRole("button").filter({hasText:"포털 이전"}).first().click()
 await expect(u).toContainText(app.name+" · 이전")
 await btn(u,"복원 가능 항목 전체 선택").click()
 await btn(u,"선택한 1건 되돌리기").click()
 await page.getByRole("dialog",{name:"변경 확인"}).getByRole("button",{name:"확인",exact:true}).click();
 await page.getByRole("dialog",{name:"안내"}).getByRole("button",{name:"확인",exact:true}).click();
 await expect.poll(async()=>(await get(page,"hub/forge")).apps.length).toBe(1)
 }finally{await put(page,"hub/forge",{...original,revision:(await get(page,"hub/forge")).revision})}
})



test("redacted support download, storage estimate and worker schedule",async({page})=>{
 await enter(page)
 const d=await feature(page,"공유용 진단 보고서")
 await btn(d,"공유용 미리보기").click()
 const body=await d.locator("pre").textContent()
 expect(body).not.toContain(account.username)
 expect(body).not.toContain("https://")
 expect(JSON.parse(body).versions.python).toBeTruthy()
 const download=page.waitForEvent("download")
 await btn(d,"확인한 보고서 저장").click()
 expect((await download).suggestedFilename()).toContain("diagnostics")
 const costs=await feature(page,"보관 기간과 비용 예상")
 await costs.getByLabel("가정한 보관일").fill("15")
 await costs.getByLabel("서비스 응답도 보관").check()
 await btn(costs,"예상치 기록").click()
 await expect(costs).toContainText("15일 예상과 현재 차이")
 await page.locator("dialog.hub-center summary").filter({hasText:"시스템 자가진단"}).first().click()
 await page.locator("dialog.hub-center summary").filter({hasText:"백그라운드 작업 상태"}).first().click()
 await page.getByLabel("시각 이동(초)").fill("20")
 await expect(page.getByLabel("시각 이동(초)")).toHaveValue("20")
 const access=await feature(page,"공유 권한 관리")
 await access.locator("summary").filter({hasText:"문서와 앱의 공개 범위"}).click()
 await expect(access.getByLabel("확인할 자료")).toBeVisible()
})



test("speed samples, card isolation and recovery startup preserve the grid",async({page})=>{
 await authenticate(page)
 const path="dashboard/layout",grid="dashboard/bookmarks",d=await get(page,path),b=await get(page,grid)
 const widget={widget_type:"hub.view",title:"성능 카드",config:{source:"links"},layout:{x:0,y:0,w:6,h:3}}
 const result=await put(page,path,{...d,widgets:[...d.widgets,widget]})
 const id=result.widgets.find(w=>w.title===widget.title).id
 const saved=await put(page,grid,{revision:b.revision,tiles:[{i:"widget-"+id,x:0,y:0,w:6,h:4}]})
 try{
 await enter(page)
 const p=await feature(page,"기기별 체감 속도")
 const alias="검증 PC "+Date.now()
 await p.getByPlaceholder("이 기기의 별칭").fill(alias)
 await btn(p,"기기 요약 저장").click()
 await expect(p.locator("option").filter({hasText:alias})).toHaveCount(1)
 await expect(btn(p,"기기 요약 저장")).toBeEnabled()
 const panel=await feature(page,"느린 카드와 시작 복구")
 await panel.locator(".hc-row").filter({hasText:"성능 카드"}).getByRole("button",{name:"이 카드 중지"}).click()
 await page.keyboard.press("Escape")
 const card=page.locator('[data-tile="widget-'+id+'"]').first()
 await expect(card).toContainText("직접 중지")
 await btn(card,"이 카드 다시 켜기").click()
 await expect(card).not.toContainText("직접 중지")
 await page.goto("/?safe=1")
 await expect(card).toContainText("복구 모드 · 일시 정지")
 await btn(page,"복구 모드").click()
 await btn(page,"성능 카드 · 시험 켜기").click()
 await expect(page).toHaveURL(/checks=/)
 await expect(card).toBeVisible()
 await expect(card).not.toContainText("일시 정지")
 expect((await get(page,grid)).revision).toBe(saved.revision)
 }finally{
 await put(page,grid,{...b,revision:(await get(page,grid)).revision})
 await put(page,path,{...d,revision:(await get(page,path)).revision})
 }
})


test("account language and selective preferences reset preserve other overrides",async({page})=>{
 await authenticate(page)
 const path="account/preferences",initial=await get(page,path)
 try{
 await put(page,path,{language:"en",clock_format:"12h",weather_location:"독서실"})
 await page.goto("/")
 await expect(btn(page.locator(".dock-views"),"Calendar")).toBeVisible()
 await expect(btn(page.locator(".dock-views"),"Bookmarks")).toBeVisible()
 await btn(page,"Dock center").click()
 const hub=page.locator("dialog.hub-center")
 await btn(hub,"Search Dock features").click()
 await hub.getByLabel("Find Dock features").fill("personal yearbook")
 await hub.getByLabel("Find Dock features").press("Enter")
 await expect(hub.getByLabel("Record type")).toBeVisible()
 await page.keyboard.press("Escape")
 await btn(page.locator(".dock-views"),"Calendar").click()
 await btn(page,"Add event").click()
 const entry=page.getByRole("dialog",{name:"Add event",exact:true})
 await expect(entry.getByLabel("Event name")).toBeVisible()
 const repeat=entry.getByRole("combobox",{name:"Repeat",exact:true})
 await expect(repeat).toBeVisible()
 await repeat.selectOption({label:"Weekly"},{timeout:5000})
 await expect(repeat).toHaveValue("매주")
 await btn(entry,"Close").click()
 await page.goto("/admin/?section=preferences")
 const lookup=page.getByRole("searchbox",{name:"Search settings"})
 await lookup.fill("backup")
 await expect(page.locator(".settings-search-result").first()).toBeVisible()
 await lookup.clear()
 await page.locator("summary").filter({hasText:"Compare overrides"}).click()
 await page.getByRole("checkbox",{name:/Time format/}).check()
 await expect(page.getByText("Preview reset")).toBeVisible()
 await btn(page,"Reset selected preferences").click()
 await expect.poll(async()=>(await get(page,path)).overrides).toEqual({language:"en",weather_location:"독서실"})
 await page.getByLabel("Language · 언어").filter({has:page.locator("option")}).selectOption("ko")
 await btn(page,"Save preferences").click()
 await expect(page.locator("html")).toHaveAttribute("lang","ko")
 await expect(btn(page,"개인 설정 저장")).toBeVisible()
 }finally{await put(page,path,initial.overrides)}
})


test("playground brings selected placements only and upgrade compares layout",async({page})=>{
 await authenticate(page)
 const path="dashboard/bookmarks",b=await get(page,path)
 await put(page,path,{...b,tiles:[]})
 try{
 await enter(page)
 const p=await feature(page,"목적별 체험 독")
 await btn(p,"▷ 달빛 · 0:00").click()
 await expect(p).toContainText("Ⅱ 달빛")
 await btn(p,"서버 점검").click()
 await btn(p,"runs 앞으로").click()
 await p.getByRole("checkbox",{name:"장애 대응"}).uncheck()
 await btn(p,"내 독에 배치 미리보기").click()
 expect((await get(page,path)).tiles).toHaveLength(0)
 await btn(p,"선택한 배치만 가져오기").click()
 await expect(page.locator("dialog.hub-center")).toHaveCount(0)
 expect((await get(page,path)).tiles.map(t=>t.i)).toEqual(["runs","map"])
 const u=await feature(page,"업데이트 미리보기")
 await expect(u).toContainText("호환 확인 필요")
 }finally{await put(page,path,{...b,revision:(await get(page,path)).revision})}
})
test("pilot toggles visible control, counts activity, collects feedback and restores",async({page})=>{
 await enter(page)
 const root=await feature(page,"기능별 시험 공개")
 const panel=root.locator("details").filter({hasText:"잊은 북마크 한 장"}).last()
 await panel.locator("summary").first().click()
 await panel.getByRole("checkbox",{name:/모든 기기/}).first().check()
 const id="hub/steward/trials"
 const before=(await get(page,id)).policies.rediscover
 try{
 await btn(panel,"시험 범위 적용").click()
 await btn(root,"잊은 북마크 한 장 실행").click()
 await root.getByPlaceholder("관리자에게 보낼 의견").fill("시험 피드백")
 await btn(root,"의견 남기기").click()
 await expect.poll(async()=>(await get(page,id)).policies.rediscover?.feedback?.[0]?.message).toBe("시험 피드백")
 await expect(btn(page,"시험 기능")).toBeVisible()
 await panel.locator("summary").first().click()
 await btn(panel,"이전 공개 범위로 복원").click()
 await expect(btn(page,"시험 기능")).toHaveCount(0)
 }finally{
 const policy=(await get(page,id)).policies.rediscover
 if(policy?.targets?.length&&!before?.targets?.length)await page.request.post("/api/"+id,{headers,data:{key:"rediscover",revision:policy.revision,targets:[]}})
 }
})


test("plugin dry run stays isolated until approved",async({page})=>{
 await enter(page)
 const before=await get(page,"hub")
 await btn(page,"검색 열기").click()
 const query=page.getByLabel("검색어",{exact:true})
 await query.fill("!기능 플러그인 관리")
 await page.getByRole("option").filter({hasText:"플러그인 관리"}).first().click()
 const modal=page.locator("dialog.hub-center")
 await btn(modal,"서비스 예시").click()
 await btn(modal,"예제 계정에서 설치 시험").click()
 await expect(modal).toContainText("등록 성공 · 제거 성공")
 expect((await get(page,"hub")).settings.plugins).toEqual(before.settings.plugins)
})


test("usage priority persists and service access follows the selected connection",async({page})=>{
 await authenticate(page)
 const path="dashboard/layout",before=await get(page,path),base="/api/integrations/jsonapi"
 const res=await page.request.post(base,{headers,data:{name:"호출량 검증",base_url:"https://127.0.0.1:1/",scope:"data.cpu"}})
 expect(res.status()).toBe(200)
 const {id}=await res.json()
 try{
 const item={integration_id:id,widget_type:"jsonapi.summary",title:"우선 카드",config:{},layout:{x:0,y:0,w:6,h:4}}
 const d=await put(page,path,{...before,widgets:[...before.widgets,item]})
 const card=d.widgets.find(w=>w.integration_id===id)
 await enter(page)
 const p=await feature(page,"서비스 호출 한도와 응답 변경")
 await p.getByLabel("확인할 서비스").selectOption(id)
 await p.getByLabel("우선 카드에 남길 횟수").fill("3")
 await p.getByRole("checkbox",{name:"우선 카드"}).check()
 await btn(p,"호출 우선순위 저장").click()
 await expect.poll(async()=>(await get(page,"hub/usage/"+id)).priority).toEqual([card.id])
 await page.reload()
 const again=await feature(page,"서비스 호출 한도와 응답 변경")
 await again.getByLabel("확인할 서비스").selectOption(id)
 await expect(again.getByLabel("우선 카드에 남길 횟수")).toHaveValue("3")
 await expect(again.getByRole("checkbox",{name:"우선 카드"})).toBeChecked()
 }finally{
 await put(page,path,{...before,revision:(await get(page,path)).revision})
 await page.request.delete(base+"/"+id,{headers})
 }
})

test("floor plan sensor, bookmark widget and revocable guest instructions",async({page,browser})=>{
 await enter(page)
 const visitor=await browser.newPage()
 const path="hub/habitat",grid="dashboard/bookmarks",dashboard="dashboard/layout"
 const before=(await get(page,path)).home,layout=await get(page,dashboard),old=await get(page,grid)
 try{
 const floor=await feature(page,"집 평면도와 기기")
 await floor.getByPlaceholder("방 이름").fill("작은 방")
 await btn(floor,"방 추가").click()
 await floor.getByText("이 방에 센서 추가").click()
 await floor.getByPlaceholder("센서 이름").fill("방 온도")
 await btn(floor,"센서 추가").click()
 await floor.getByPlaceholder("측정값").fill("24")
 await btn(floor,"해당 시각 측정값 저장").click()
 await expect(floor.locator(".hz-sensor").first()).toContainText("24")
 await floor.getByText("방 크기와 안내 · 자동화").click()
 await floor.getByPlaceholder("방 사용 설명").fill("사용 후 조명을 꺼 주세요.")
 await btn(floor,"방 설정 저장").click()
 await expect.poll(async()=>(await get(page,path)).home.rooms.at(-1)?.guide).toContain("조명")
 const item={widget_type:"hub.view",title:"평면도 검증",config:{source:"orbit_floor"},layout:{x:0,y:0,w:6,h:4}}
 const saved=await put(page,dashboard,{...layout,widgets:[...layout.widgets,item]})
 const id="widget-"+saved.widgets.at(-1).id
 await put(page,grid,{revision:old.revision,tiles:[{i:id,x:0,y:0,w:8,h:6}]})
 await page.reload()
 const tile=page.locator('[data-tile="'+id+'"]').first()
 await expect(tile.locator(".hz-sensor")).toContainText("24")
 await btn(tile,"작은 방").click()
 await expect(page.getByPlaceholder("센서 이름")).toBeAttached()
 const stays=await feature(page,"손님용 공간 안내")
 await btn(stays,"손님용 안내 링크 발급").click()
 const url=await stays.locator("input[readonly]").inputValue()
 await visitor.goto(url)
 await expect(visitor.getByText("사용 후 조명을 꺼 주세요.")).toBeVisible()
 await expect(visitor.getByText("방 온도")).toHaveCount(0)
 await btn(stays,"지금 만료").click()
 await expect(btn(stays,"지금 만료")).toHaveCount(0)
 await visitor.reload()
 await expect(visitor.getByText("종료된 안내입니다.")).toBeVisible()
 }finally{
 await visitor.close()
 await put(page,grid,{...old,revision:(await get(page,grid)).revision})
 await put(page,dashboard,{...layout,revision:(await get(page,dashboard)).revision})
 await put(page,path,{...before,revision:(await get(page,path)).home.revision})
 }
})
test("sensor review, plant journal, water meter and solar plan to calendar",async({page})=>{
 await enter(page)
 const path="hub/habitat",cal="workspace/calendar"
 const before=(await get(page,path)).home,agenda=await get(page,cal)
 const t=Math.floor(Date.now()/1000)
 const rooms=[{id:"r",name:"정원",x:0,y:0,width:80,height:80}]
 const sensors=["moisture","water","load","forecast"].map(type=>({id:type,name:type,zone:"r",type,every:60}))
 const readings=[{at:t-100,value:23,sensor:"moisture"},{at:t-600,value:100,sensor:"water"},{at:t-300,value:130,sensor:"water"},{at:t,value:150,sensor:"water"},{at:t-82800,value:300,sensor:"load"},{at:t+3600,value:1200,sensor:"forecast"}]
 const notes=[{id:"quiet",kind:"unused",at:t-900,end:t+1}]
 try{
 await put(page,path,{revision:before.revision,rooms,sensors,readings,notes})
 const status=await feature(page,"센서 상태 달력")
 await expect(status.locator(".hz-days button").first()).toBeVisible()
 const garden=await feature(page,"화분과 재배 기록")
 await garden.getByPlaceholder("화분 이름").fill("바질")
 await garden.getByLabel("기록할 센서").selectOption("moisture")
 await btn(garden,"화분 추가").click()
 await btn(garden,"재배 기록 추가").click()
 await expect(garden.getByText("물주기",{exact:false}).filter({visible:true}).first()).toBeVisible()
 await expect.poll(async()=>(await get(page,path)).home.notes[0].kind).toBe("water")
 const water=await feature(page,"가정용 수도 사용량")
 await expect(water).toContainText("2회 연속 증가")
 const solar=await feature(page,"태양광 자가소비 계획")
 await btn(solar,"이 시간에 일정 추가").first().click()
 await expect.poll(async()=>(await get(page,cal)).records.length).toBe(agenda.records.length+1)
 }finally{
 await put(page,cal,{records:agenda.records,revision:(await get(page,cal)).revision})
 await put(page,path,{...before,revision:(await get(page,path)).home.revision})
 }
})

test("power comparison, environment markers and imported command collisions",async({page})=>{
 await enter(page)
 const path="hub/habitat",before=(await get(page,path)).home,t=Math.floor(Date.now()/1000)
 const rooms=[{id:"r",name:"거실",x:0,y:0,width:100,height:100}]
 const sensors=["watts","light"].map(type=>({id:type,name:type,zone:"r",type}))
 try{
 await put(page,path,{revision:before.revision,rooms,sensors,readings:[{sensor:"watts",at:t-88000,value:4},{sensor:"watts",at:t-10,value:34}],notes:[{id:"away",kind:"absent",at:t-90000,end:t}]})
 const standby=await feature(page,"콘센트 대기 전력")
 await expect(standby).toContainText("+30.0 W")
 const env=await feature(page,"공간별 생활 기록")
 await env.getByPlaceholder("내용 · 창문 개방, 청소 등").fill("가습기 작동")
 await btn(env,"사건 추가").click()
 await expect(env).toContainText("가습기 작동")
 const commands=await feature(page,"조명 명령 충돌 분석")
 await commands.getByText("명령 이력 가져오기").click()
 await commands.getByPlaceholder("2026-01-01T08:30:20,기상 조명,on").fill("2026-01-01T08:30:20,기상 조명,on\n2026-01-01T08:30:45,외출 조명,off")
 await btn(commands,"중복 제외 2건 추가").click()
 await expect(commands).toContainText("25초 뒤 외출 조명")
 }finally{await put(page,path,{...before,revision:(await get(page,path)).home.revision})}
})

async function linkedFixture(page,kind,config,metrics,records,run){
 await authenticate(page)
 const path="dashboard/layout",grid="dashboard/bookmarks",url="/api/integrations/"+kind
 const d=await get(page,path),b=await get(page,grid)
 const created=await page.request.post(url,{headers,data:{name:"자료 시험",base_url:"https://127.0.0.1:1/",...config}})
 expect(created.status(),await created.text()).toBe(200)
 const {id}=await created.json()
 await page.route("**"+url+"/"+id+"/refresh**",r=>r.fulfill({json:kind==="jellyfin"?metrics:{metrics,records,details:[]}}))
 try{
 const result=await put(page,path,{...d,widgets:[...d.widgets,{widget_type:kind+(kind==="jellyfin"?".library":".summary"),title:"자료 읽기",integration_id:id,config:{},layout:{x:0,y:0,w:6,h:4}}]})
 const widget=result.widgets.find(v=>v.integration_id===id)
 const tileId="widget-"+widget.id
 await put(page,grid,{revision:b.revision,tiles:[{i:tileId,x:0,y:0,w:8,h:6}]})
 await enter(page)
 const tile=page.locator('[data-tile="'+tileId+'"]').first()
 const trigger=tile.locator("button.widget-trigger")
 await expect(trigger).toBeVisible()
 await trigger.click()
 await page.locator(".widget-detail-panel:not([inert]) .hz-linked").click({timeout:8000})
 const sheet=page.locator("dialog.dk-sheet").last()
 await expect(sheet).toBeVisible()
 await run(sheet,id)
 }finally{
 await put(page,grid,{...b,revision:(await get(page,grid)).revision})
 await put(page,path,{...d,revision:(await get(page,path)).revision})
 await page.request.delete(url+"/"+id,{headers})
 }
}
test("reading links transfer highlighted passages into a note draft",async({page})=>{
 await linkedFixture(page,"readeck",{token:"fixture-only"},{unread:2,minutes:80},[{id:"r1",title:"가까운 별",minutes:7,url:"https://example.test/1"},{id:"r2",title:"긴 글",minutes:73}],async(sheet,id)=>{
 await page.route("**/api/hub/catalogue/"+id,r=>r.fulfill({json:{quotes:["표시 문장"],text:"낭독 체험"}}))
 await expect(sheet.getByLabel("읽을 글").locator("option")).toHaveCount(1)
 await btn(sheet,"읽기 대기열에 추가").click()
 await expect(sheet).toContainText("읽기 대기열에 추가했습니다")
 await btn(sheet,"표시한 문장 보기").click()
 await btn(sheet,"메모로 보내기").click()
 await expect(page.locator("dialog[open] textarea").first()).toHaveValue(/표시 문장/)
 })
})
test("library integration citations can be saved to research notes",async({page})=>{
 await linkedFixture(page,"zotero",{token:"fixture-only",scope:"users/234"},{items:1,notes:0},[{id:"z",title:"문헌 시험",citation:"아무개 (2025)",doi:"10.123/example"}],async sheet=>{
 const orig=await get(page,"workspace/wiki")
 try{
 await btn(sheet,"출처를 노트에 연결").click()
 await expect(sheet).toContainText("위키에 저장했습니다.")
 expect((await get(page,"workspace/wiki")).records[0].body).toContain("10.123/example")
 }finally{await put(page,"workspace/wiki",{records:orig.records,revision:(await get(page,"workspace/wiki")).revision})}
 })
})

test("document links filter grist records and remember card condition", async({page})=>{
 await linkedFixture(page,"grist",{scope:"doc/Table1",token:"fixture-only"},{count:2,match:2,filter:"전체"},[{id:"10",values:{State:"OPEN"}},{id:"11",values:{State:"DONE"}}], async(sheet)=>{
 await sheet.getByLabel("조건 열").selectOption("State")
 await sheet.getByLabel("일치 값").selectOption("DONE")
 await expect(sheet).toContainText("조회한 2행 중 1행 일치")
 await btn(sheet,"조건과 열 대응 저장").click()
 await expect(sheet).toContainText("카드 필터와 열 대응을 저장했습니다.")
 })
})
test("document links attach specific HedgeDoc revision to calendar and wiki",async({page})=>{
 const url="https://example.test/weekly"
 await linkedFixture(page,"hedgedoc",{scope:"weekly"},{versions:1,latest:"2026-11-03"},[{id:"1723000000000",url,size:40}],async(sheet,id)=>{
 const path="workspace/calendar",orig=await get(page,path),wiki=await get(page,"workspace/wiki")
 try{
 await page.route("**/api/hub/catalogue/"+id,r=>r.fulfill({json:{title:"회의",text:"확정본"}}))
 await btn(sheet,"버전 미리보기").click()
 await btn(sheet,"출처를 노트에 연결").click()
 await expect(sheet).toContainText("위키에 저장했습니다.")
 expect((await get(page,"workspace/wiki")).records[0].body).toContain("확정본")
 if(!orig.records.length){
  await put(page,path,{records:[{title:"회의",id:"calendar-test",day:"2026-12-31",time:"12:30",minutes:30,place:"회의실",repeat:"한 번"}],revision:orig.revision})
  await page.reload()
  await page.locator(".widget-trigger").first().click()
  await page.locator(".widget-detail-panel:not([inert]) .hz-linked").click({timeout:8000})
 }
 await btn(sheet,"일정에 문서 연결").click()
 await expect(sheet).toContainText("일정에 연결했습니다.")
 expect((await get(page,path)).records[0].place).toContain(url)
 }finally{
 for(const [p,o] of [[path,orig],["workspace/wiki",wiki]])await put(page,p,{records:o.records,revision:(await get(page,p)).revision})
 }
 })
})

test("operation links separate project and idle allocations",async({page})=>{
 await linkedFixture(page,"opencost",{},{cluster:"main",total:15,idle:3},[{title:"main",namespace:"app",project:"Alpha",cost:12,idle:false},{title:"main",namespace:"__idle__",project:"",cost:3,idle:true}],async sheet=>{
 await sheet.getByLabel("비용 분류").selectOption("project")
 await expect(sheet).toContainText("Alpha")
 await expect(sheet).toContainText("유휴")
 })
})
test("operation links estimate queue recovery with no false completion",async({page})=>{
 const rows=[{title:"jobs",ready:180,inflight:0,incoming:1,drain:4},{title:"tasks",ready:50,inflight:1,incoming:5,drain:1}]
 await linkedFixture(page,"rabbitmq",{token:"fixture-only",scope:"queue"},{queue:"jobs",rate:4,backlog:180},rows,async sheet=>{
 await expect(sheet).toContainText("예상 해소 1.0분")
 await expect(sheet).toContainText("현재 속도로는 해소되지 않음")
 })
})
test("operation links compare storage and append restoration notes",async({page})=>{
 const records=[{kind:"replicas",all:251,total:256,quorum:256},{kind:"bucket",id:"sample",title:"files",objects:10,pending:0,size:800}]
 await linkedFixture(page,"garage",{token:"fixture-only"},{nodes:2,online:2,available:12,capacity:30,healthy:1,replicas:251},records,async(sheet,id)=>{
 const state=await get(page,"hub/forge")
 try{
 await sheet.locator("summary").filter({hasText:"복구 계획"}).click()
 await sheet.getByPlaceholder("복구 우선순위와 확인 순서").fill("문서부터 대조")
 await btn(sheet,"복구 계획에 추가").click()
 await expect(sheet).toContainText("복구 계획에 추가했습니다.")
 const val=(await get(page,"hub/forge")).tools.plans[id]
 expect(val).toContain("251/256")
 expect(val).toContain("문서부터 대조")
 }finally{await put(page,"hub/forge",{...state,revision:(await get(page,"hub/forge")).revision})}
 })
})

test("household links scale Tandoor groceries in a room",async({page})=>{
 const records=[{id:"12",title:"수프",at:1800000000,start:"12:00",servings:2,base:2,ingredients:[{title:"양파",unit:"개",amount:2}]}]
 await linkedFixture(page,"tandoor",{scope:"Asia/Seoul",token:"fixture-only"},{recipe:"수프",start:"12:00",servings:2},records,async sheet=>{
 await sheet.getByLabel("인원수").fill("4")
 await expect(sheet).toContainText("양파 · 4 개")
 await sheet.getByLabel("인원수").fill("3")
 await expect(sheet).toContainText("양파 · 3 개")
 })
})
test("household links add shortage and view substitute storage",async({page})=>{
 const records=[{bom:{project:"작업대",parts:[]}},{id:"a",title:"나사",quantity:2,location:"첫 칸"},{id:"b",title:"나사 대체",quantity:8,location:"둘째 칸"}]
 await linkedFixture(page,"homebox",{token:"fixture-only"},{shortage:0,items:2,quantity:10},records,async sheet=>{
 await btn(sheet,"부품 추가").click()
 await sheet.getByLabel("필요 수량").fill("3")
 await sheet.getByLabel("대체 가능 품목").selectOption("b")
 await expect(sheet).toContainText("부족한 종류 1")
 await expect(sheet).toContainText("둘째 칸 · 재고 8")
 await btn(sheet,"부품표 저장").click()
 await expect(sheet).toContainText("부품표를 카드에 연결했습니다.")
 })
})

test("media links queue Koel album in the integrated player",async({page})=>{
 await linkedFixture(page,"koel",{token:"fixture-only"},{album:"노래",latest:"노래"},[{id:"1",today:true,title:"노래",artist:"artist"}],async(sheet,id)=>{
 await page.route("**/api/hub/catalogue/"+id,r=>r.fulfill({json:{tracks:[{id:"abd3",title:"재생 시험",artist:"artist",length:60}]}}))
 await btn(sheet,"수록곡과 크레딧").click()
 await btn(sheet,"앨범을 대기열에 추가").click()
 await expect(sheet).toContainText("음악 대기열에 담았습니다.")
 expect(await page.evaluate(id=>Object.keys(localStorage).filter(k=>k.startsWith("dock:music:queue:")).some(k=>localStorage[k].includes("koel:"+id+":abd3")),id)).toBeTruthy()
 })
})
test("media links show caption timestamps and preserve the selected archive",async({page})=>{
 await linkedFixture(page,"tubearchivist",{token:"fixture-only"},{title:"영상",count:1,left:12},[{id:"abcdefghijk",title:"영상",position:2,total:20,subtitles:1}],async(sheet,id)=>{
 await page.route("**/api/hub/catalogue/"+id,r=>r.fulfill({json:{matches:[{text:"구간 1",at:10,lang:"ko"}]}}))
 await sheet.getByPlaceholder("영상 안의 자막 검색").fill("구간")
 await btn(sheet,"자막 구간 찾기").click()
 await expect(sheet).toContainText("0:10 · ko · 구간 1")
 await expect(sheet.locator("video")).toHaveAttribute("src",/abcdefghijk$/)
 })
})

test("media links turn a screening vote into a calendar event",async({page})=>{
 await authenticate(page)
 const room=await (await page.request.post("/api/hub/rooms",{headers,data:{title:"공동 상영 시험"}})).json()
 const path="workspace/calendar",before=await get(page,path)
 try{
 await linkedFixture(page,"jellyfin",{token:"fixture-only"},{movies:5,series:1,episodes:2,music:0,playing:1,paused:0,transcoding:0},[],async(sheet,id)=>{
 await page.route("**/api/hub/catalogue/"+id,r=>r.fulfill({json:{movies:[{title:"시험 영화",minutes:125,watched:false}]}}))
 await sheet.getByLabel("모임 공간").selectOption(room.owner+"/"+room.key)
 await btn(sheet,"Jellyfin 영화 찾기").click()
 await sheet.getByLabel("상영 가능 시각").fill("2031-01-31T12:00")
 await btn(sheet,"상영 후보로 공유").click()
 await sheet.getByLabel("한 표").check()
 await sheet.getByLabel(/참석 가능/).check()
 await btn(sheet,"시청 여부와 시간·투표 저장").click()
 await sheet.getByRole("button",{name:/시험 영화.*내 캘린더에 추가/}).click()
 await expect(sheet).toContainText("내 캘린더에 등록했습니다.")
 expect((await get(page,path)).records.at(-1).title).toContain("시험 영화")
 })
 }finally{
 await put(page,path,{records:before.records,revision:(await get(page,path)).revision})
 await page.request.delete("/api/hub/rooms/"+room.key+"?revision="+room.revision,{headers})
 }
})

test("project bundle records an example and traces app totals",async({page})=>{
 await authenticate(page)
 const old=await get(page,"hub/forge"), p=await get(page,"hub/projects"),root=page.locator("dialog.hub-center")
 const app={id:"hztrace",name:"부품 수량",view:"table",fields:[{id:"name",name:"부품명",type:"text"},{id:"n",name:"개수",type:"number"}],rows:[]}
 await put(page,"hub/forge",{...old,apps:[app]})
 try{
 await enter(page)
 await btn(page,"독 센터").click()
 await btn(root.locator("nav"),"내 앱").click()
 await root.locator(".fg-record").filter({hasText:"부품 수량"}).first().click()
 await root.locator("summary").filter({hasText:"작업 예시로 반복 절차 만들기"}).click()
 await btn(root,"실행 예시 기록 시작").click()
 await btn(root,"기록 추가").click()
 await root.getByLabel("부품명").fill("나사")
 await root.getByLabel("개수",{exact:true}).fill("8")
 await btn(root,"기록 저장").click()
 await root.getByPlaceholder("절차 이름").fill("재고 절차")
 await root.getByLabel(/개수.*매번 입력/).check()
 await btn(root,"반복 절차 저장").click()
 await expect(root).toContainText("절차를 저장했습니다.")
 await root.getByLabel(/1단계.*개수/).fill("12")
 await btn(root,"저장 없이 시험").click()
 expect((await get(page,"hub/forge")).apps[0].rows).toHaveLength(1)
 await btn(root,"확인한 내용 적용").click()
 await expect(btn(root,"개수 합계 20")).toBeVisible()
 await btn(root,"개수 합계 20").click()
 const sheet=page.locator("dialog.dk-sheet").last()
 await sheet.getByLabel(/나사.*12/).uncheck()
 await expect(sheet).toContainText("20 → 8")
 expect((await get(page,"hub/forge")).apps[0].rows).toHaveLength(2)
 await btn(sheet,"닫기").click()
 await btn(root,"기록 추가").click()
 await root.getByLabel("부품명").fill("미완성 기록")
 await btn(root,"이 탭에 임시 저장").click()
 const card=await feature(page,"프로젝트 작업 묶음")
 await card.getByLabel("작업 묶음 이름").fill("테스트 프로젝트")
 await card.getByLabel(/부품 수량.*임시 답변/).check()
 await btn(card,"현재 작업 묶음 저장").click()
 await expect(card).toContainText("현재 작업을 저장했습니다.")
 await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith("dock:entry:")).forEach(k=>sessionStorage.removeItem(k)))
 await btn(card,"한 번에 복원").first().click()
 await btn(root,"임시 답변 이어 쓰기").click()
 await expect(root.getByLabel("부품명")).toHaveValue("미완성 기록")
 }finally{
 for(const [path,v] of [["hub/forge",old],["hub/projects",p]])await put(page,path,{...v,revision:(await get(page,path)).revision})
 }
})


test("portal previews the fixed links and saves only personal label preferences",async({page})=>{
 const sections=[{id:"news",title:"공지",flexible:true,links:[{id:"a",name:"설비",url:"https://example.test/"}]}]
 let model={owner:1,name:"공용 구조",sections,applied:[],hidden:[],aliases:{},current:"",revision:"one",accepted:""}
 await page.route("**/api/library/portals",route=>route.fulfill({json:[model]}))
 await page.route("**/api/library/portals/1",route=>{
 const p=route.request().postDataJSON()
 model={...model,...p,current:"rev"+Date.now(),accepted:"one",applied:sections}
 return route.fulfill({json:model})
 })
 await enter(page)
 await btn(page,"공용 독").click()
 await btn(page,"공용 변경 적용").click()
 await page.locator("summary").filter({hasText:"내 표시 설정"}).click()
 await page.getByPlaceholder("내 별칭").fill("개인용 표시")
 await btn(page,"표시 설정 저장").click()
 await expect(page.getByText("개인용 표시 ↗")).toBeVisible()
 await expect(page.getByPlaceholder("내 별칭")).not.toBeVisible()
})



test("hardware swaps preserve the map and travel checks schedule just the selected work",async({page})=>{
 await authenticate(page)
 const paths=["workspace/map","workspace/runs","workspace/calendar","hub/fleet"]
 const [map,runs,cal,fleet]=await Promise.all(paths.map(p=>get(page,p)))
 try{
 await put(page,paths[0],{revision:map.revision,records:[{id:"switch",title:"분배기",link:""},{id:"office",parent:"switch",title:"사무실",link:""}]})
 await enter(page)
 let root=await feature(page,"장비 교체 가상 계획")
 await root.getByLabel("교체할 장비").selectOption("switch")
 await root.getByLabel("교체 모델").fill("장비 B")
 await expect(root).toContainText("중단 예상 1개")
 await root.getByLabel("교체일").fill("2034-08-01")
 await btn(root,"비교안 저장").click()
 await expect(btn(root,"이 안 선택")).toBeVisible()
 await btn(root,"선택한 안으로 점검표 만들기").click()
 await expect(root).toContainText("점검표에 추가했습니다")
 root=await feature(page,"여행 전 홈랩 점검")
 await root.getByLabel("출발일").fill("2034-08-01")
 await root.getByLabel("귀가일").fill("2034-08-08")
 await root.getByLabel(/분배기.*장비 B/).check()
 await btn(root,"선택한 점검 일정 추가").click()
 await expect(root).toContainText("1건을 출발 전 일정에 추가")
 expect((await get(page,paths[2])).records[0].day).toBe("2034-07-31")
 }finally{
 for(const [i,doc] of [map,runs,cal].entries())await put(page,paths[i],{revision:(await get(page,paths[i])).revision,records:doc.records})
 await put(page,paths[3],{...fleet.plans,revision:(await get(page,paths[3])).plans.revision})
 }
})



test("local bulletin keeps a conflicting edit in the encrypted offline vault until reviewed",async({page})=>{
 await authenticate(page)
 const space=await (await page.request.post("/api/hub/rooms",{headers,data:{title:"내부 공지실"}})).json()
 const key=space.owner+"/"+space.key,path="hub/bulletin/"+key,pwd="test-board-password"
 try{
 await enter(page)
 const root=await feature(page,"로컬 게시판")
 await root.getByLabel("게시판 공간").selectOption(key)
 await btn(root,"게시물 작성").click()
 await root.getByLabel("게시물 제목").fill("인터넷 점검")
 await root.getByLabel("게시물 내용").fill("LAN 전용 안내서")
 await btn(root,"게시물 저장").click()
 await expect(root.getByText("LAN 전용 안내서")).toBeVisible()
 await btn(root,"오프라인 북마크와 메모에서 게시판 저장").click()
 const hub=page.locator("dialog.hub-center")
 await hub.getByText("오프라인 북마크와 메모",{exact:true}).click()
 await hub.getByLabel("암호화할 로컬 게시판").selectOption(key)
 await hub.getByLabel(/사본 비밀번호/).fill(pwd)
 await btn(hub,"암호화 사본 저장").click()
 await expect(hub.getByText("오프라인 창 열기",{exact:false})).toBeVisible()
 const {id,title,revision,kind,state}=(await get(page,path)).items[0]
 await put(page,path,{edits:[{id,revision,title,kind,state,text:"다른 사람의 글"}]})
 await page.goto("/offline.html")
 await page.context().setOffline(true)
 await page.getByLabel("사본 비밀번호").fill(pwd)
 await btn(page,"잠금 해제").click()
 await page.locator("#board summary").click()
 await page.getByLabel("게시물 내용").fill("출장 중에 편집")
 await btn(page,"이 기기에 저장").click()
 await expect(page.locator("#message")).toContainText("저장했습니다")
 expect(await page.evaluate(()=>globalThis.localStorage.getItem("dock:vault:/"))).not.toContain("출장 중에 편집")
 await page.context().setOffline(false)
 await expect(page.locator("#conflict")).toContainText("다른 사람의 글")
 await btn(page,"게시판 내 값 유지").click()
 await expect(page.locator("#message")).toContainText("선택을 저장")
 await btn(page,"변경 사항 동기화").click()
 await expect(page.locator("#message")).toContainText("동기화 완료")
 expect((await get(page,path)).items[0].text).toBe("출장 중에 편집")
 }finally{await page.context().setOffline(false);await page.request.delete("/api/hub/rooms/"+space.key,{headers})}
})



test("yearbook export separates private links from selected public text and photos",async({page})=>{
 await authenticate(page)
 const path="workspace/library",old=await get(page,path)
 try{
 const data={title:"도시 기록",id:"vol1",author:"시험",total:300,page:300,quotes:"비공개 문구"}
 await put(page,path,{revision:old.revision,records:[data,{...data,id:"vol2",title:"추가하지 않은 책"}]})
 await enter(page)
 await page.evaluate(async()=>{
 const owner=await fetch("/api/auth/status").then(r=>r.json())
 const id=JSON.stringify([owner.username,owner.role])
 const db=await new Promise(resolve=>{
 const req=globalThis.indexedDB.open("dock-documents-"+id,1)
 req.onupgradeneeded=()=>req.result.createObjectStore("library",{keyPath:"id"})
 req.onsuccess=()=>resolve(req.result)
 })
 const canvas=globalThis.document.createElement("canvas")
 const blob=await new Promise(resolve=>canvas.toBlob(resolve))
 const file=new File([blob,"LOCATION-METADATA"],"private-file.png",{type:"image/png"})
 const t=db.transaction("library","readwrite")
 t.objectStore("library").put({name:file.name,id:"secretfile",file,at:Date.now()})
 await new Promise(resolve=>t.oncomplete=resolve)
 db.close()
 })
 const root=await feature(page,"개인 기록 결산집")
 await root.getByRole("button",{name:/독서 · 도시 기록/}).click()
 await root.getByLabel("수록 월").selectOption("03")
 await root.getByLabel("수록 설명").fill("<script>unsafe</script>")
 await root.getByRole("button",{name:/사진 · private-file/}).click()
 for(const personal of [false,true]){
 const [d]=await Promise.all([page.waitForEvent("download"),btn(root,personal?"개인판 저장 · 원문 링크 포함":"공개판 저장").click()])
 const text=await (await import("node:fs/promises")).readFile(await d.path(),"utf8")
 expect(text).toContain("도시 기록")
 expect(text).toContain("data:image/jpeg;base64")
 expect(text).not.toMatch(/비공개 문구|추가하지 않은 책|<script>|private-file|LOCATION-METADATA/)
 expect(text.includes("href=")).toBe(personal)
 expect(text.includes("secretfile")).toBe(personal)
 }
 }finally{await put(page,path,{revision:(await get(page,path)).revision,records:old.records})}
})

