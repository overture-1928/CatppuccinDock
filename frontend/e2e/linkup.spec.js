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
test("bookmark control, context customization and long press", async ({ page }) => {
  await enter(page);
  if (process.env.LINKUP_STATE) await page.context().storageState({ path: process.env.LINKUP_STATE });
  const path = "hub/wave/linkup",
    start = await get(page, path),
    a = page.locator(".startpage-links a[data-usage]:visible").first(),
    id = await a.getAttribute("data-usage");
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    let f = await feature(page, "북마크 실행과 제어");
    await btn(f, "북마크 동작 추가").click();
    await f.getByLabel("북마크 동작 이름").fill("내 링크");
    await f.getByLabel("대상 북마크").selectOption(id);
    await btn(f, "북마크 동작 저장").click();
    await expect(btn(f, "내 링크 수정")).toBeVisible();
    f = await feature(page, "우클릭 메뉴 편집");
    await btn(f, "우클릭 메뉴 추가").click();
    await f.getByLabel("우클릭 메뉴 이름").fill("내 메뉴");
    await f.getByLabel("적용 대상").selectOption(id);
    await btn(f, "미니 제어판").click();
    await btn(f, "이름 복사").click();
    await btn(f, "우클릭 메뉴 저장").click();
    await expect(btn(f, "내 메뉴 수정")).toBeVisible();
    await page.reload();
    await expect
      .poll(() =>
        page.evaluate(() =>
          performance.getEntriesByType("resource").some((v) => v.name.includes("wave/linkup")),
        ),
      )
      .toBeTruthy();
    await a.click({ button: "right" });
    const panel = page.locator("dialog.lk-panel");
    await btn(panel, "미니 제어판").click();
    await expect(btn(panel, "동작 설정")).toBeVisible();
    await page.mouse.click(8, 8);
    await expect(panel).toHaveCount(0);
    await a.hover();
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await feature(page, "서비스 사용 빈도");
    expect(errors).toEqual([]);
  } finally {
    await restore(page, path, start);
  }
});
test("dependencies, rehearsal and rack, snapshots on a narrow screen", async ({ page }) => {
  await enter(page);
  const path = "hub/wave/operations-map",
    conf = "hub/wave/config-history",
    init = await get(page, path),
    old = await get(page, conf),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    let f = await feature(page, "서비스 경로 지도");
    for (const name of ["db1", "dock"]) {
      await btn(f, "경로 항목 추가").click();
      await f.getByLabel("경로 항목 이름").fill(name);
      if (name === "dock") await btn(f, "db1").click();
      await btn(f, "경로 항목 저장").click();
      await expect(btn(f, name + " 수정")).toBeVisible();
    }
    f = await feature(page, "홈랩 장애 훈련");
    await f.getByLabel("장애 시작점").selectOption({ label: "db1" });
    await expect(f.getByRole("checkbox")).toHaveCount(2);
    await f.getByRole("checkbox").first().check();
    await f.getByRole("checkbox").last().check();
    await btn(f, "훈련 완료").click();
    await expect(f.getByText("db1 → dock", { exact: false })).toBeVisible();
    await feature(page, "서버 기동·종료 계획");
    await feature(page, "인증 정보와 교체 일정");
    await feature(page, "홈랩 업그레이드 계획");
    f = await feature(page, "서버 랙 배치");
    await btn(f, "랙 장비 추가").click();
    await f.getByLabel("랙 장비 이름").fill("test unit");
    await f.getByLabel("랙 이름", { exact: true }).fill("lab");
    await btn(f, "랙 장비 저장").click();
    await expect(f.locator(".lk-rack")).toContainText("test unit");
    await page.setViewportSize({ width: 390, height: 844 });
    f = await feature(page, "설정 파일 변경 감시");
    await f.getByLabel("설정 파일 이름").fill("app.conf");
    await f.getByLabel("설정 원문").fill("enabled=true");
    await btn(f, "버전 저장").click();
    await expect(f.getByRole("status")).toContainText("저장했습니다");
    await f.getByLabel("설정 원문").fill("enabled=false");
    await expect(f.locator("pre")).toContainText("− 1 enabled=true");
    await expect(f.locator("pre")).toContainText("+ 1 enabled=false");
    await f.getByLabel("설정 원문").fill("token=example");
    await expect(btn(f, "버전 저장")).toBeDisabled();
    expect(
      await page.locator("dialog.hub-center").evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThan(4);
    expect(errors).toEqual([]);
  } finally {
    await restore(page, path, init);
    await restore(page, conf, old);
  }
});

test("adaptive widget, threshold view, package and dry run", async ({ page }) => {
  await authenticate(page);
  const saved = await get(page, dash),
    before = await get(page, grid),
    old = await get(page, dock),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto("/?edit=1");
    await btn(page, "북마크에 배치").click();
    await btn(page, "커스텀 위젯 만들기").click();
    const dialog = page.locator("dialog.canvas-editor"),
      ui = dialog.locator(".wf-studio");
    await dialog.getByLabel("위젯 이름").fill("상태 시험");
    await ui.locator("summary").first().click();
    await btn(ui, "자유 배치 시작").click();
    await btn(ui, "작게 · 300 미만").click();
    await ui.getByLabel("너비", { exact: true }).first().fill("260");
    await btn(ui, "기본").click();
    await expect(ui.getByLabel("너비", { exact: true }).first()).toHaveValue("480");
    await ui.locator("summary").filter({ hasText: "상태 전환과 서버별 반복" }).click();
    await ui.getByText("지표로 화면 전환").click();
    await ui.getByLabel("주의 이상", { exact: true }).fill("50");
    await btn(ui, "동작 시험").click();
    await expect(ui.locator(".lk-measure")).toHaveAttribute("data-phase", "주의");
    await btn(dialog, "저장하고 북마크에 추가").click();
    await expect(dialog).toHaveCount(0);
    await btn(page, "화면 편집 완료").click();
    await page.reload();
    await expect(page.locator(".home-tile .lk-measure").last()).toHaveAttribute("data-phase", "주의");
    const config = (await get(page, dash)).widgets.find((v) => v.title === "상태 시험").config;
    expect(config.free.sizes.small.width).toBe(260);
    let f = await feature(page, "위젯 패키지 제작과 설치");
    await f.getByText("상태 시험", { exact: true }).first().click();
    await btn(f, "패키지 만들기").click();
    const source = JSON.parse(await f.getByLabel("패키지 JSON").inputValue());
    source.widgets[0].title = "패키지 사본";
    await f.getByLabel("패키지 JSON").fill(JSON.stringify(source));
    await btn(f, "변경 검토").click();
    await expect(f.getByText(/위젯 추가 · 패키지 사본/)).toBeVisible();
    await btn(f, "검토한 변경 적용 · 1건").click();
    await expect(btn(f, "적용한 독 다시 열기")).toBeVisible();
    expect((await get(page, dash)).widgets.some((v) => v.title === "패키지 사본")).toBeTruthy();
    await feature(page, "실시간 위젯 스트림");
    expect(errors).toEqual([]);
  } finally {
    await restore(page, grid, before);
    await restore(page, dash, saved);
    await restore(page, dock, old);
  }
});
test("explorer search is opt-in, ten provider panels and telemetry", async ({ page }) => {
  const errors = [],
    seen = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const providers = [
    "netbird",
    "cnpg",
    "guacamole",
    "keycloak",
    "wakapi",
    "changedetection",
    "searxng",
    "openwebui",
    "kubernetes",
    "alloy",
    "loki",
    "tempo",
  ];
  await page.route("**/api/hub/feed", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        services: providers.map((provider) => ({ provider, id: provider, name: provider })),
      },
    });
  });
  await page.route("**/api/hub/remote/*", (route) => {
    const k = route.request().url().split("/").at(-1),
      p = route.request().postDataJSON();
    seen.push(k + ":" + p.action);
    return route.fulfill({
      json: {
        controls: true,
        revision: "rev",
        details: ["trace 1234567890abcdef"],
        items: [
          {
            name: "result-" + k,
            id: "1234567890abcdef",
            state: "ready",
            detail: "one",
            duration: 12,
            start: 0,
            service: "api",
            url: k === "guacamole" ? "https://example.test" : "",
            seconds: k === "wakapi" ? 220 : undefined,
          },
        ],
        metrics: { total: 1 },
      },
    });
  });
  await enter(page);
  for (const [title, k] of [
    ["NetBird VPN 피어", "netbird"],
    ["CloudNativePG 복제 현황", "cnpg"],
    ["Guacamole 원격 데스크톱", "guacamole"],
    ["Kubernetes 워크로드", "kubernetes"],
    ["Keycloak 세션", "keycloak"],
    ["Wakapi 개발 시간", "wakapi"],
    ["changedetection.io 변경 이력", "changedetection"],
  ]) {
    const f = await feature(page, title);
    await expect(f.getByText("result-" + k, { exact: false })).toBeVisible();
  }
  let f = await feature(page, "Grafana 통합 탐색");
  await f.getByText("요청 추적", { exact: true }).click();
  await expect(f.getByText(/12.0 ms/)).toBeVisible();
  f = await feature(page, "Open WebUI 지식 베이스");
  await f.getByLabel("지식 베이스", { exact: true }).selectOption({ index: 1 });
  await expect(btn(f, "문서 연결")).toBeDisabled();
  f = await feature(page, "SearXNG 검색");
  await f.getByLabel("SearXNG 검색어").fill("dock");
  expect(seen.includes("searxng:explore")).toBeFalsy();
  await btn(f, "searxng에서 검색").click();
  await expect(f.getByText("result-searxng")).toBeVisible();
  expect(errors).toEqual([]);
});

test("drop confirmation, live badge and start before navigation", async ({ page }) => {
  await authenticate(page);
  const path = "hub/wave/linkup",
    old = await get(page, path),
    portal = await get(page, "portal");
  const link = portal.tabs[0].categories[0].links[0],
    support = ["docker", "immich", "netbird"];
  const seen = [];
  let running = false;
  try {
    await put(page, path, {
      ...old,
      bindings: [
        {
          name: "테스트",
          id: "demo",
          link: link.id,
          server: "docker",
          target: "myhost",
          auto: true,
          drop: "immich",
          metric: "netbird",
          field: "online",
        },
      ],
    });
    await page.route("**/api/hub/feed", async (r) => {
      const res = await r.fetch();
      await r.fulfill({
        response: res,
        json: {
          ...(await res.json()),
          services: support.map((provider) => ({
            provider,
            id: provider,
            name: provider,
            metrics: provider === "netbird" ? { online: 8 } : {},
          })),
          monitors: [],
        },
      });
    });
    await page.route("**/api/integrations/netbird/netbird/refresh", (r) =>
      r.fulfill({ json: { metrics: { online: 8 } } }),
    );
    await page.route("**/api/hub/remote/*", (r) => {
      const p = r.request().postDataJSON();
      seen.push(p);
      if (p.action === "start") running = true;
      return r.fulfill({
        json: {
          revision: "rev",
          controls: true,
          name: "immich",
          provider: "immich",
          rows: [{ id: "abcd", name: "myhost", state: running ? "running" : "exited" }],
        },
      });
    });
    await page.goto("/");
    const a = page.locator('a[data-usage="' + link.id + '"]:visible').first();
    await expect(a.locator(".lk-badge")).toHaveText("8");
    await a.evaluate((el) => {
      const dataTransfer = new globalThis.DataTransfer();
      dataTransfer.items.add(new File(["png"], "photo.png", { type: "image/png" }));
      el.dispatchEvent(new globalThis.DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
    });
    const panel = page.locator("dialog.lk-panel");
    await expect(btn(panel, "immich에 전송")).toBeVisible();
    expect(seen).toHaveLength(0);
    await btn(panel, "immich에 전송").click();
    await expect(panel).toContainText("전송했습니다.");
    expect(seen[1]).toMatchObject({
      item: "photo.png",
      action: "dropfile",
      revision: "rev",
      confirm: "immich",
    });
    await btn(panel, "닫기").click();
    const url = await a.getAttribute("href");
    await page.route("**/*", async (r) =>
      r.request().isNavigationRequest()
        ? r.fulfill({ contentType: "text/html", body: "<b>launched fixture</b>" })
        : r.fallback(),
    );
    await a.click();
    await expect(panel).toContainText("상태 확인 중");
    await expect(page.getByText("launched fixture")).toBeVisible();
    expect(page.url()).toEqual(new URL(url).href);
    expect(seen.map((p) => p.action)).toEqual(["explore", "dropfile", "containers", "start", "containers"]);
  } finally {
    await restore(page, path, old);
  }
});
test("startup and shutdown respect dependency order and stop on failure", async ({ page }) => {
  await authenticate(page);
  const path = "hub/wave/operations-map",
    state = await get(page, path),
    calls = [];
  const row = (id, needs = []) => ({ id, needs, name: id, kind: "컨테이너", runtime: "docker", target: id });
  const rows = [row("api", ["db"]), row("db")],
    running = new Set();
  try {
    await put(page, path, { ...state, nodes: rows });
    await page.route("**/api/hub/feed", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: {
          ...(await response.json()),
          services: [{ id: "docker", provider: "docker", name: "test engine" }],
        },
      });
    });
    await page.route("**/api/hub/remote/docker", (route) => {
      const p = route.request().postDataJSON();
      if (p.action !== "containers") {
        calls.push(p.action + " " + p.item);
        if (p.action === "start") running.add(p.item);
        else if (p.item === "api") return route.fulfill({ status: 409, json: { detail: "mock error" } });
      }
      return route.fulfill({
        json: {
          controls: true,
          revision: "r",
          rows: rows.map((r) => ({
            id: r.id,
            name: r.name,
            state: running.has(r.id) ? "running" : "exited",
          })),
        },
      });
    });
    await enter(page);
    const f = await feature(page, "서버 기동·종료 계획");
    await expect(btn(f, "계획 실행")).toBeDisabled();
    await f.getByLabel(/확인 문구/).fill("기동 2");
    await btn(f, "계획 실행").click();
    await expect(f.getByRole("status")).toContainText("계획을 완료했습니다.");
    expect(calls).toEqual(["start db", "start api"]);
    await f.getByLabel("작업 방향").selectOption("stop");
    await f.getByLabel(/확인 문구/).fill("종료 2");
    await btn(f, "계획 실행").click();
    await expect(f.getByRole("status")).toContainText("계획 중단");
    expect(calls).toEqual(["start db", "start api", "stop api"]);
  } finally {
    await restore(page, path, state);
  }
});
test("live event updates repeated cards, controls address only the selected server", async ({ page }) => {
  const errors = [],
    actions = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    globalThis.EventSource = class extends EventTarget {
      constructor() {
        super();
        globalThis.stream = this;
      }
      close() {}
    };
  });
  const services = ["first", "second"].map((id, i) => ({
    id,
    name: id,
    provider: "homeassistant",
    metrics: { on: i + 3 },
  }));
  await page.route("**/api/hub/feed", async (r) => {
    const response = await r.fetch();
    await r.fulfill({ response, json: { ...(await response.json()), services } });
  });
  await page.route("**/api/dashboard/layout", async (r) => {
    const response = await r.fetch();
    const widget = {
      id: "demoCard",
      title: "제어",
      widget_type: "custom.canvas",
      schema_version: 1,
      enabled: true,
      source_id: null,
      integration_id: null,
      layout: { x: 0, y: 0, w: 12, h: 8 },
      config: {
        columns: 1,
        window: "instant",
        refresh_interval: 60,
        blocks: [{ kind: "homeassistant", server: "first", field: "on", label: "조명", display: "number" }],
        free: {
          width: 240,
          height: 100,
          repeat: 0,
          pages: ["기본"],
          parts: [
            {
              kind: "value",
              label: "개수 ",
              index: 0,
              id: "a",
              page: 0,
              x: 10,
              y: 12,
              w: 180,
              h: 30,
              color: "text",
            },
            {
              kind: "switch",
              label: "조명",
              index: 0,
              id: "b",
              page: 0,
              x: 10,
              y: 60,
              w: 180,
              h: 30,
              color: "text",
            },
          ],
        },
      },
    };
    await r.fulfill({ response, json: { ...(await response.json()), widgets: [widget] } });
  });
  await page.route("**/api/integrations/homeassistant/*/refresh*", (r) =>
    r.fulfill({ json: { metrics: { on: 2 } } }),
  );
  await page.route("**/api/hub/remote/*", (r) => {
    const id = r.request().url().split("/").at(-1),
      p = r.request().postDataJSON();
    if (p.action === "operate") actions.push({ id, ...p });
    return r.fulfill({
      json: {
        entity: "switch." + id,
        revision: "rev",
        controls: true,
        value: actions.some((a) => a.id === id) ? "on" : "off",
      },
    });
  });
  await enter(page);
  await btn(page.locator(".dock-views"), "위젯").click();
  const rows = page.locator("#widget-demoCard .lk-repeat > div");
  await expect(rows).toHaveCount(2);
  await expect(rows.last()).toContainText("개수 4");
  await page.evaluate(() =>
    globalThis.stream.dispatchEvent(
      new globalThis.MessageEvent("metrics", {
        data: JSON.stringify([{ id: "second", metrics: { on: 9 }, at: 9 }]),
      }),
    ),
  );
  await expect(rows.last()).toContainText("개수 9");
  await expect(rows.first()).toContainText("개수 3");
  await rows.last().getByRole("switch").click();
  await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
  await expect(rows.last().getByRole("switch")).toBeChecked();
  expect(actions).toEqual([
    {
      id: "second",
      action: "operate",
      item: "switch.second",
      question: "on",
      confirm: "second",
      revision: "rev",
    },
  ]);
  expect(errors).toEqual([]);
});
