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
test("service panel, automatic desktops and filters", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await enter(page);
  if (process.env.LINKUP_STATE) await page.context().storageState({ path: process.env.LINKUP_STATE });
  const path = "hub/wave/linkup",
    start = await get(page, path),
    a = page.locator(".startpage-links a[data-usage]:visible").first(),
    id = await a.getAttribute("data-usage");
  try {
    let f = await feature(page, "통합 서비스 관리");
    await btn(f, "서비스 추가").click();
    await f.getByLabel("서비스 이름").fill("Demo service");
    await f.getByLabel("대표 북마크").selectOption(id);
    await f.getByLabel("클러스터").fill("Lab");
    await btn(f, "서비스 저장").click();
    await expect(btn(f, "Demo service 수정")).toBeVisible();
    await page.keyboard.press("Escape");
    await a.hover();
    await expect(page.locator(".hub-preview")).toContainText("Demo service");
    await a.click({ button: "right" });
    await expect(page.locator("dialog.lk-panel")).toContainText("Demo service");
    await page.mouse.click(8, 8);
    f = await feature(page, "가상 데스크톱과 자동 전환");
    await btn(f, "데스크톱 추가").click();
    await f.getByLabel("데스크톱 이름").fill("Night");
    await f.getByLabel("시작").fill("23:00");
    await f.getByLabel("종료").fill("05:00");
    await f.getByLabel("조건에 따라 자동 전환").check();
    await btn(f, "데스크톱 저장").click();
    await expect(btn(f, "Night 수정")).toBeVisible();
    await page.keyboard.press("Escape");
    const quick = page.getByLabel("데스크톱 바로 전환");
    await quick.selectOption({ label: "Night" });
    await expect(quick.locator("option:checked")).toHaveText("Night");
    await quick.selectOption("");
    f = await feature(page, "대시보드 공통 필터");
    await f.getByLabel("클러스터").selectOption("Lab");
    await f.getByLabel("조회 구간").selectOption("24h");
    await btn(f, "필터 초기화").click();
    expect(errors).toEqual([]);
  } finally {
    await restore(page, path, start);
  }
});
test("resources, approvals, analytics and editor entry points", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await enter(page);
  const path = "hub/wave/capacity",
    start = await get(page, path);
  try {
    let f = await feature(page, "홈랩 자원 예약");
    await btn(f, "자원 풀 추가").click();
    await f.getByLabel("자원 풀 이름").fill("vm");
    await btn(f, "자원 풀 저장").click();
    await expect(btn(f, "vm 수정")).toBeVisible();
    await btn(f, "예약 추가").click();
    await f.getByLabel("예약 이름").fill("시험");
    await f.getByLabel("시작").fill("2026-12-23T01:00");
    await f.getByLabel("종료").fill("2026-12-23T02:00");
    await btn(f, "예약 저장").click();
    await expect(btn(f, "시험 수정")).toBeVisible();
    for (const key of [
      "작업과 변경 승인",
      "Docker Compose 관리",
      "실시간 인프라 토폴로지",
      "위젯 기록 재생",
      "API 필드 연결",
      "AI 독 운영 비서",
      "AI 자동화 제작기",
      "개인 MCP 연결",
      "통합 설정 검색",
    ]) {
      f = await feature(page, key);
      await expect(f.locator(".wv-form")).toBeVisible();
    }
    expect(errors).toEqual([]);
  } finally {
    await restore(page, path, start);
  }
});
test("API fields, smart home, MCP, Grafana and history use selected data only", async ({ page }) => {
  const calls = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const providers = [
    "jsonapi",
    "grafana",
    "prometheus",
    "homeassistant",
    "pdm",
    "mcp",
    "openbao",
    "docker",
    "kubernetes",
    "keycloak",
  ];
  await page.route("**/api/hub/feed", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        services: providers.map((provider) => ({
          name: provider,
          id: provider,
          provider,
          metrics: { cpu: 14 },
        })),
      },
    });
  });
  await page.route("**/api/hub/observations", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        series: {
          jsonapi: [
            [1000, { cpu: 8 }],
            [2000, { cpu: 12 }],
          ],
        },
      },
    });
  });
  await page.route("**/api/hub/remote/*", (route) => {
    const k = route.request().url().split("/").at(-1),
      p = route.request().postDataJSON();
    calls.push(p.action);
    const data = {
      jsonapi: { items: [{ name: "server.cpu", value: 14 }] },
      grafana: { name: "telemetry", items: [{ name: "usage", expr: "up" }] },
      homeassistant: { entity: "light.kitchen", value: "on" },
      pdm: { items: [{ name: "db", cluster: "lab", state: "running" }] },
      mcp: { tools: [{ name: "calc", schema: "{}" }], resources: [] },
      openbao: { name: "kv/db", version: 1, items: [] },
      docker: {
        rows: [{ name: "nginx", project: "app", id: "1", service: "web", state: "running", image: "nginx" }],
      },
      kubernetes:
        p.action === "dashboard"
          ? { events: ["Pod ready"], items: [{ name: "proxy", image: "web:2" }] }
          : {
              items: [{ name: "proxy", detail: "lab", state: "Running", services: [], deploy: [] }],
              metrics: { pods: 1 },
            },
      keycloak: { items: [{ name: "console", url: "https://example.test/" }] },
    }[k];
    return route.fulfill({ json: { revision: "r", controls: true, ...data } });
  });
  await enter(page);
  let f = await feature(page, "API 필드 연결");
  await f.getByText("server · 1", { exact: true }).click();
  await f.getByText("cpu · 14").dragTo(f.locator(".un-drop"));
  await expect(f.getByLabel("server.cpu 표시 이름")).toHaveValue("cpu");
  f = await feature(page, "Home Assistant 대시보드");
  await f.getByRole("checkbox").check();
  await expect(btn(f, "변경 검토")).toBeVisible();
  f = await feature(page, "개인 MCP 연결");
  await f.getByLabel("MCP 도구").selectOption("calc");
  await expect(btn(f, "실행 내용 확인")).toBeVisible();
  f = await feature(page, "OpenBao 비밀 참조");
  await expect(f).toContainText("kv/db");
  f = await feature(page, "Proxmox Datacenter Manager");
  await expect(f).toContainText("db");
  f = await feature(page, "Grafana 통합 탐색");
  await f.getByText("Grafana 패널을 위젯으로").click();
  await f.getByLabel("Prometheus 연결").selectOption("prometheus");
  await f.getByRole("checkbox", { name: "usage" }).check();
  await expect(f.getByLabel("usage", { exact: true }).last()).toHaveValue("up");
  f = await feature(page, "Kubernetes 워크로드");
  await btn(f, "Pod 상세").click();
  await expect(f).toContainText("Pod ready");
  await expect(f).toContainText("web:2");
  f = await feature(page, "위젯 기록 재생");
  await f.getByLabel("기록 시각").press("Home");
  await expect(f.locator(".un-metrics")).toContainText("8");
  await page.setViewportSize({ width: 390, height: 844 });
  f = await feature(page, "Docker Compose 관리");
  await f.getByLabel("프로젝트", { exact: true }).selectOption("app");
  await f.getByRole("checkbox").first().check();
  await expect(f).toContainText("nginx");
  expect(
    calls.every((v) => ["explore", "dashboard", "containers", "configuration"].includes(v)),
  ).toBeTruthy();
  expect(errors).toEqual([]);
});
test("reusable parts, packed layout preview and revisiting a registered package", async ({ page }) => {
  await authenticate(page);
  const saved = await get(page, "dashboard/layout"),
    before = await get(page, "dashboard/bookmarks"),
    parts = await get(page, "hub/wave/parts");
  const title = "Widget " + Date.now();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto("/?edit=1");
    await btn(page, "북마크에 배치").click();
    await btn(page, "커스텀 위젯 만들기").click();
    const dialog = page.locator("dialog.canvas-editor"),
      ui = dialog.locator(".wf-studio");
    await dialog.getByLabel("위젯 이름").fill(title);
    await ui.locator("summary").first().click();
    await btn(ui, "자유 배치 시작").click();
    await ui.getByText(/재사용 컴포넌트 ·/).click();
    await ui.getByPlaceholder("컴포넌트 이름").fill(title);
    await btn(ui, "컴포넌트 저장").click();
    await btn(ui, "그룹 삽입").last().click();
    await btn(dialog, "저장하고 북마크에 추가").click();
    await expect(dialog).toHaveCount(0);
    await btn(page, "화면 편집 완료").click();
    await page.reload();
    let f = await feature(page, "위젯 레이아웃 최적화");
    await expect(f.locator(".un-preview")).toContainText(title);
    await f.getByLabel("기준 열 수").selectOption("3");
    await btn(f, "미리 본 배치 적용").click();
    await expect
      .poll(async () => (await get(page, "dashboard/bookmarks")).tiles.some((t) => t.w === 6))
      .toBeTruthy();
    f = await feature(page, "위젯 패키지 제작과 설치");
    await f.getByText(title, { exact: true }).first().click();
    await btn(f, "패키지 만들기").click();
    const doc = await f.getByLabel("패키지 JSON").inputValue();
    await f.getByText(/개인 패키지 저장소 ·/).click();
    await f.getByPlaceholder("패키지 이름").fill(title);
    await btn(f, "현재 패키지를 새 버전으로 등록").click();
    await f.getByPlaceholder("저장소 검색").fill(title);
    await f.getByLabel("패키지 JSON").fill("");
    await btn(f, "설치·복원 준비").click();
    await expect(f.getByLabel("패키지 JSON")).toHaveValue(doc);
    expect(errors).toEqual([]);
  } finally {
    await restore(page, "dashboard/bookmarks", before);
    await restore(page, "dashboard/layout", saved);
    await restore(page, "hub/wave/parts", parts);
    const data = await get(page, "hub/wave/packages"),
      v = data.items.find((v) => v.name === title);
    if (v)
      await page.request.delete("/api/hub/wave/packages/" + v.id + "?revision=" + data.revision, { headers });
  }
});
