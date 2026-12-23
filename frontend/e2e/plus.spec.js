import { test, expect } from "@playwright/test";

import { sections } from "../src/features/dock/tools/sections";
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
const get = async (p, path) => (await p.request.get("/api/" + path)).json();
async function put(p, path, data) {
  const r = await p.request.put("/api/" + path, { headers, data });
  expect(r.status(), await r.text()).toBe(200);
  return r.json();
}
test("dock overview, category zoom, tab drop and redo keep the artwork", async ({ page }) => {
  await page.goto("/");
  const art = page.locator(".startpage-art").first(),
    dock = page.locator(".startpage-panel");
  await expect(art).toBeVisible();
  const size = await art.boundingBox(),
    panel = await dock.boundingBox();
  await button(page, "전체 탭 펼쳐보기").click();
  await expect(page.locator(".pd-overview button").first()).toBeVisible();
  expect(await art.boundingBox()).toEqual(size);
  await page.keyboard.press("Escape");
  await page.locator(".pd-zoom").first().click();
  await expect(page.locator(".pd-overview a").first()).toBeVisible();
  await button(page, "북마크로 돌아가기").click();
  expect(await dock.boundingBox()).toEqual(panel);
  const source = page.locator(".startpage-category a[data-usage]").first(),
    id = await source.getAttribute("data-usage");
  const group = async () =>
    (await get(page, "portal")).tabs
      .flatMap((t) => t.categories)
      .find((c) => c.links.some((l) => l.id === id))?.id;
  const original = await group();
  await source.dragTo(button(page, "dev 탭"));
  await page.locator(".pd-overview button").first().click();
  await expect.poll(group).not.toBe(original);
  // Leave the inverse request in flight while the next two shortcuts arrive.
  let release;
  const delayed = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/api/trash/*/restore**",
    async (route) => {
      await delayed;
      await route.continue();
    },
    { times: 1 },
  );
  const restoring = page.waitForRequest("**/api/trash/*/restore**");
  await page.keyboard.press("Control+z");
  await restoring;
  const requests = [];
  page.on("request", (r) => {
    if (r.url().includes("/restore?reversible")) requests.push(r);
  });
  await page.keyboard.press("Control+y");
  await page.keyboard.press("Control+z");
  release();
  await expect.poll(() => requests.length).toBe(2);
  await expect.poll(group).toBe(original);
  await page.keyboard.press("Control+y");
  await expect.poll(group).not.toBe(original);
  await page.keyboard.press("Control+z");
  await expect.poll(group).toBe(original);
});
test("plus center opens every section, schedules in reverse, and builds a QR code", async ({ page }) => {
  test.setTimeout(85000);
  const before = await storage(page, "calendar");
  const hub = page.locator("dialog.hub-center");
  await page.goto("/");
  await button(page, "독 센터").click();
  try {
    for (const [area, items] of Object.entries(sections)) {
      await button(hub.locator("nav"), area).click();
      for (const [name, key] of Object.entries(items)) {
        const summary = hub.locator("summary").filter({ hasText: name }).first();
        await summary.click();
        const target = summary.locator("..");
        await expect(target.locator(".pd-stack").first()).toBeVisible();
        if (key === "Send") {
          await target.locator("select").selectOption({ index: 1 });
          await button(target, "QR 코드 만들기").click();
          await expect(target.locator("img")).toBeVisible();
        }
        if (key === "Reverse") {
          await target.locator("textarea").fill("업무 준비\n업무 마무리");
          await button(target, "캘린더에 1시간씩 추가").click();
          await expect
            .poll(async () => (await storage(page, "calendar")).records.length)
            .toBe(before.records.length + 2);
        }
        if (key === "Capacity") await expect(target.locator("output")).toHaveCount(3);
        await summary.click();
      }
    }
  } finally {
    const now = await storage(page, "calendar");
    if (now.revision !== before.revision)
      await put(page, "workspace/calendar", { ...before, revision: now.revision });
  }
});
test("right pane note editing, diagnostics and temporary app pin", async ({ page }) => {
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks",
    d = await get(page, path),
    b = await get(page, grid);
  const note = {
    title: "오른쪽 메모",
    widget_type: "personal.note",
    layout: { x: 0, y: 0, w: 6, h: 3 },
    config: { text: "원래 메모" },
  };
  try {
    const next = await put(page, path, { ...d, widgets: [...d.widgets, note] });
    const w = next.widgets.find((x) => x.title === note.title);
    await put(page, grid, { revision: b.revision, tiles: [{ i: "widget-" + w.id, x: 0, y: 0, w: 6, h: 3 }] });
    await page.goto("/");
    const panel = page.locator(".startpage-panel");
    await expect(button(page, "오른쪽 메모 위젯 상세")).toBeVisible();
    const { height } = await panel.boundingBox();
    await button(page, "오른쪽 메모 위젯 상세").click();
    await expect(page.locator(".startpage-art").first()).toBeVisible();
    await page.locator(".pd-detail textarea").fill("독 내부 편집");
    await button(page, "메모 저장").click();
    await expect(page.locator(".pd-detail")).toContainText("저장했습니다");
    expect((await panel.boundingBox()).height).toBeCloseTo(height, 0);
    await button(page, "진단").click();
    await expect(page.locator(".pd-detail")).toContainText("변경 이력");
    await page.keyboard.press("Escape");
    await expect(page.locator(".pd-detail")).toHaveCount(0);
    await button(page, "독 센터").click();
    const hub = page.locator("dialog.hub-center");
    await button(hub.locator("nav"), "배치").click();
    await hub.getByText("앱과 위젯 임시 고정", { exact: true }).click();
    await hub.getByLabel("앱 또는 위젯", { exact: true }).selectOption("music");
    await button(hub, "북마크에 임시 고정").click();
    await expect(page.locator('[data-tile="music"]')).toBeVisible();
    await button(page, "임시 고정 해제").click();
    await expect(page.locator('[data-tile="music"]')).toHaveCount(0);
  } finally {
    await put(page, grid, { ...b, revision: (await get(page, grid)).revision });
    await put(page, path, { ...d, revision: (await get(page, path)).revision });
  }
});
test("offline calendar merges fields and asks before overwriting simultaneous edits", async ({ page }) => {
  const doc = await storage(page, "calendar");
  const row = {
    id: crypto.randomUUID(),
    title: "오프라인 일정",
    day: "2026-12-16",
    time: "09:00",
    minutes: 60,
    repeat: "한 번",
    place: "A",
  };
  const path = "workspace/calendar";
  const first = await put(page, path, { ...doc, records: [...doc.records, row] });
  const pass = "browser-local-test-password";
  try {
    await page.goto("/");
    await button(page, "독 센터").click();
    const hub = page.locator("dialog.hub-center");
    await button(hub.locator("nav"), "전송").click();
    await hub.getByText("오프라인 북마크와 메모", { exact: true }).click();
    await hub.getByLabel("캘린더 일정도 암호화해 보관").check();
    await hub.getByLabel(/사본 비밀번호/).fill(pass);
    await button(hub, "암호화 사본 저장").click();
    await expect(hub.getByText("오프라인 창 열기", { exact: false })).toBeVisible();
    await page.goto("/offline.html");
    await page.getByLabel("사본 비밀번호").fill(pass);
    await button(page, "잠금 해제").click();
    await page.getByLabel("일정", { exact: true }).last().fill("기기에서 수정");
    await put(page, path, {
      ...first,
      records: [...doc.records, { ...row, title: "서버 편집", place: "B" }],
    });
    await button(page, "변경 사항 동기화").click();
    await button(page, "내 값 유지").click();
    await button(page, "변경 사항 동기화").click();
    await expect
      .poll(async () => (await storage(page, "calendar")).records.at(-1))
      .toMatchObject({ title: "기기에서 수정", place: "B" });
  } finally {
    await put(page, path, { ...doc, revision: (await storage(page, "calendar")).revision });
  }
});
test("recommended Prometheus and Nexus cards can be customized and added to bookmarks", async ({ page }) => {
  test.setTimeout(60000);
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks";
  for (const kind of ["prometheus", "nexus"]) {
    const d = await get(page, path),
      b = await get(page, grid),
      name = "추천 " + kind;
    const url = "/api/integrations/" + kind;
    const r = await page.request.post(url, {
      headers,
      data: {
        name,
        base_url: "https://" + kind + ".example.test",
        ...(kind === "nexus" ? { scope: "viewer", token: "fixture-only" } : {}),
      },
    });
    expect(r.status(), await r.text()).toBe(200);
    const { id } = await r.json();
    try {
      await page.route("**/api/integrations/" + kind + "/*/**", (route) =>
        route.fulfill({ json: { metrics: { repos: 3 }, data: [], value: 2, points: [] } }),
      );
      await page.goto("/");
      await button(page, "독 센터").click();
      const hub = page.locator("dialog.hub-center");
      await button(hub.locator("nav"), "배치").click();
      await hub.getByText("위젯 자동 구성 마법사", { exact: true }).click();
      await hub.getByLabel("추천 구성의 원본").selectOption(id);
      await button(
        hub,
        kind === "prometheus"
          ? "CPU · 메모리 · 디스크 · 가동 대상 추천 (node_exporter)"
          : "종합 위젯 편집 · 북마크에 배치",
      ).click();
      const form = page.locator(".canvas-form");
      await expect(form.getByLabel("위젯 이름", { exact: true })).toHaveValue(name + " 종합");
      await form.getByLabel("위젯 이름", { exact: true }).fill(name + " 모니터");
      await button(form, "저장하고 북마크에 추가").click();
      await expect
        .poll(async () => (await get(page, path)).widgets.some((x) => x.title === name + " 모니터"))
        .toBe(true);
      const card = (await get(page, path)).widgets.find((x) => x.title === name + " 모니터");
      expect(card.config.blocks.length).toBeGreaterThan(1);
      expect(card.config.blocks.every((x) => x.server === id)).toBe(true);
      await expect
        .poll(async () => (await get(page, grid)).tiles.some((x) => x.i === "widget-" + card.id))
        .toBe(true);
    } finally {
      await put(page, grid, { ...b, revision: (await get(page, grid)).revision });
      await put(page, path, { ...d, revision: (await get(page, path)).revision });
      expect((await page.request.delete(url + "/" + id, { headers })).ok()).toBe(true);
    }
  }
});
test("inbox priority survives a PostgreSQL JSONB round trip", async ({ page }) => {
  const path = "hub/plus",
    prefs = (await get(page, path)).prefs;
  const order = async () => Object.values((await get(page, path)).prefs.rules).map((x) => x.contains);
  const hub = page.locator("dialog.hub-center");
  try {
    await page.goto("/");
    await button(page, "독 센터").click();
    await button(hub.locator("nav"), "자료").click();
    const target = hub.getByText("통합 수신함 자동 처리", { exact: true });
    await target.click();
    const panel = target.locator("..");
    for (const word of ["보고", "보고서"]) {
      await panel.getByLabel("포함할 단어").fill(word);
      await panel.getByLabel("분류함").fill("업무");
      await button(panel, "수신 규칙 추가").click();
      await expect(button(panel, word + " 규칙 위로")).toBeVisible();
    }
    await expect.poll(order).toEqual(["보고", "보고서"]);
    await button(panel, "보고서 규칙 위로").click();
    await expect.poll(order).toEqual(["보고서", "보고"]);
  } finally {
    await put(page, path, { ...prefs, revision: (await get(page, path)).prefs.revision });
  }
});
async function area(page, panel, heading) {
  await button(page, "독 센터").click();
  const hub = page.locator("dialog.hub-center");
  await button(hub.locator("nav"), panel).click();
  const head = hub.getByText(heading, { exact: true }).first();
  await head.click();
  return head.locator("..");
}
test("integrated bookmark preview, dragging to widget and responsive layout", async ({ page }) => {
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks",
    d = await get(page, path),
    b = await get(page, grid);
  try {
    await page.goto("/");
    const source = page.locator(".startpage-category a[data-usage]").first();
    await source.hover();
    await expect(page.locator(".nx-preview")).toBeVisible();
    const id = await source.getAttribute("data-usage");
    const x = await source.boundingBox();
    await page.mouse.down();
    await page.mouse.move(x.x + x.width / 2, x.y + x.height + 16, { steps: 7 });
    const dest = page.getByText("북마크 위젯에 놓기", { exact: true });
    await expect(dest).toBeVisible();
    const box = await dest.boundingBox();
    await page.mouse.move(box.x + 10, box.y + 10, { steps: 10 });
    await page.mouse.up();
    await button(page.locator(".canvas-form"), "저장하고 북마크에 추가").click();
    await expect
      .poll(async () => (await get(page, path)).widgets.some((v) => v.config.blocks?.[0]?.target === id))
      .toBe(true);
    await page.goto("/?edit=1");
    await button(page, "배치 미리보기").click();
    const preview = page.locator("dialog.nx-layout");
    for (const label of ["모바일", "태블릿", "PC"]) {
      await button(preview, label).click();
      await expect(preview.locator(".nx-drawing button").first()).toBeVisible();
    }
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
  } finally {
    await put(page, grid, { ...b, revision: (await get(page, grid)).revision });
    await put(page, path, { ...d, revision: (await get(page, path)).revision });
  }
});
test("integrated source policy, chart time selection, hover and hidden tile keep saved layout", async ({
  page,
}) => {
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks",
    d = await get(page, path),
    b = await get(page, grid),
    prefs = (await get(page, "hub/plus")).prefs;
  const url = "/api/integrations/mapped";
  const r = await page.request.post(url, {
    headers,
    data: {
      name: "센서 원본",
      base_url: "https://sensor.example.test",
      scope: "bearer|data.temp|data.voltage",
    },
  });
  expect(r.status(), await r.text()).toBe(200);
  const { id } = await r.json();
  await page.route("**/api/integrations/mapped/*/refresh**", (route) =>
    route.fulfill({ json: { metrics: { a: 72, b: 15 }, details: ["온도", "전압"] } }),
  );
  try {
    const doc = await put(page, path, {
      ...d,
      widgets: [
        ...d.widgets,
        {
          title: "온도계",
          widget_type: "mapped.summary",
          integration_id: id,
          layout: { x: 0, y: 0, w: 6, h: 3 },
          config: {},
        },
      ],
    });
    const key = "widget-" + doc.widgets.find((v) => v.title === "온도계").id;
    await put(page, grid, { revision: b.revision, tiles: [{ i: key, x: 0, y: 0, w: 6, h: 4 }] });
    await page.goto("/");
    const panel = await area(page, "배치", "카드 표시와 동작");
    await panel.getByLabel("설정할 카드").selectOption(key);
    await panel.getByLabel("차트 모양").selectOption("영역");
    await panel.getByLabel("제목에 머무르면 미리보기").check();
    await panel.getByLabel("상단에 시간 선택 표시").check();
    await panel.getByLabel("공통 시간 범위").selectOption("6h");
    await panel.getByLabel("제목 클릭").selectOption("진단");
    await button(panel, "설정 일괄 적용").click();
    await expect.poll(async () => (await get(page, "hub/plus")).prefs.tiles[key]?.chart).toBe("영역");
    await expect(page.locator(".hc-notice")).toContainText("저장했습니다");
    await button(page, "독 센터 닫기").click();
    await expect(page.locator("dialog.hub-center")).toHaveCount(0);
    const tile = page.locator('[data-tile="' + key + '"]');
    await expect(tile.locator(".nx-plot")).toContainText("72");
    await expect(page.locator(".nx-range").first()).toHaveValue("6h");
    await button(page, "온도계 위젯 상세").hover();
    await expect(page.locator(".nx-peek")).toBeVisible();
    await button(page, "온도계 위젯 상세").click();
    await expect(tile.getByText("변경 이력 · 관련 작업")).toBeVisible();
    await button(tile, "분석").click();
    await expect(tile.locator(".nx-values")).toContainText("72");
    await page.keyboard.press("Escape");
    const before = (await get(page, "hub/plus")).prefs;
    await put(page, "hub/plus", {
      ...before,
      tiles: { ...before.tiles, [key]: { ...before.tiles[key], condition: "기준 이상", threshold: 90 } },
    });
    await page.reload();
    await expect(button(page, "전체 탭 펼쳐보기")).toBeVisible();
    await expect(tile).toHaveCount(0);
    await page.goto("/?edit=1");
    await expect(tile).toBeVisible();
  } finally {
    await put(page, "hub/plus", { ...prefs, revision: (await get(page, "hub/plus")).prefs.revision });
    await put(page, grid, { ...b, revision: (await get(page, grid)).revision });
    await put(page, path, { ...d, revision: (await get(page, path)).revision });
    await page.request.delete(url + "/" + id, { headers });
  }
});
test("integrated comparison retains references when the search changes", async ({ page }) => {
  const prefs = (await get(page, "hub/plus")).prefs;
  const list = (await get(page, "portal")).tabs[0].categories.flatMap((g) => g.links).slice(0, 2);
  try {
    await page.goto("/");
    const panel = await area(page, "자료", "자료 비교와 연결");
    for (const link of list) {
      await panel.getByLabel("자료 비교 검색").fill(link.name);
      await button(panel, "자료 찾기").click();
      await button(panel, "북마크 · " + link.name)
        .first()
        .click();
    }
    await panel.getByLabel("묶음 이름").fill("작업 자료");
    await button(panel, "연결 저장").click();
    await panel.getByText("원본 다시 비교 · 2건").click();
    await expect(panel.locator(".pd-pair article")).toHaveCount(2);
  } finally {
    await put(page, "hub/plus", { ...prefs, revision: (await get(page, "hub/plus")).prefs.revision });
  }
});
test("integrated VM selection changes CPU and memory across cards", async ({ page }) => {
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks",
    d = await get(page, path),
    b = await get(page, grid),
    prefs = (await get(page, "hub/plus")).prefs;
  const url = "/api/integrations/proxmox";
  const r = await page.request.post(url, {
    headers,
    data: {
      name: "VM 실습",
      base_url: "https://pve.example.test:8006",
      token_id: "dock@pve!portal",
      token: "fixture-only-token",
      controls: false,
    },
  });
  expect(r.ok(), await r.text()).toBe(true);
  const { id } = await r.json();
  await page.route("**/api/integrations/proxmox/*/refresh**", (route) =>
    route.fulfill({
      json: {
        config: { name: "VM 실습", enabled: true },
        checked_at: Date.now() / 1000,
        error: "",
        data: {
          summary: { cpu: 22, memory: 30 },
          nodes: [],
          guests: [
            {
              id: "qemu/101",
              type: "qemu",
              name: "build",
              status: "running",
              node: "pve",
              vmid: 101,
              cpu: 0.81,
              mem: 300,
              maxmem: 400,
            },
          ],
        },
      },
    }),
  );
  try {
    const widgets = ["cpu", "memory"].map((kind, i) => ({
      title: "VM " + kind,
      widget_type: "proxmox." + kind,
      integration_id: id,
      layout: { x: i * 6, y: 0, w: 6, h: 3 },
      config: {},
    }));
    const result = await put(page, path, { ...d, widgets: [...d.widgets, ...widgets] });
    const keys = widgets.map((w) => "widget-" + result.widgets.find((v) => v.title === w.title).id);
    await put(page, grid, {
      revision: b.revision,
      tiles: keys.map((i, j) => ({ i, x: j * 6, y: 0, w: 6, h: 4 })),
    });
    await put(page, "hub/plus", {
      ...prefs,
      tiles: { [keys[0]]: { follow: "CPU" }, [keys[1]]: { follow: "메모리" } },
    });
    await page.goto("/");
    await button(page, "VM cpu 위젯 상세").click();
    await button(page, "분석").click();
    await page.getByLabel("연결된 카드에서 볼 VM").selectOption("qemu/101");
    await page.keyboard.press("Escape");
    for (const [i, v] of ["81%", "75%"].entries())
      await expect(page.locator('[data-tile="' + keys[i] + '"] .nx-guest')).toContainText(v);
  } finally {
    await put(page, "hub/plus", { ...prefs, revision: (await get(page, "hub/plus")).prefs.revision });
    await put(page, grid, { ...b, revision: (await get(page, grid)).revision });
    await put(page, path, { ...d, revision: (await get(page, path)).revision });
    await page.request.delete(url + "/" + id, { headers });
  }
});
test("integrated player loads a queue and stores its position", async ({ page }) => {
  const path = "hub/studio-tools/queue",
    q = await get(page, path),
    track = { id: "abc123_-456", artist: "test", title: "공유 테스트" };
  const video = "https://www.youtube.com/embed/**";
  await page.route(video, (r) => r.fulfill({ contentType: "text/html", body: "player" }));
  await page.route("https://www.youtube.com/iframe_api", (r) => r.abort());
  await page.route("https://i.ytimg.com/**", (r) => r.abort());
  try {
    await put(page, path, { tracks: [track], current: track.id, seconds: 8, revision: q.revision || "" });
    await page.goto("/?app=music");
    await button(page, "기기 간 재생목록").click();
    const dialog = page.getByRole("dialog", { name: "기기 간 재생목록" });
    await dialog.getByText(/공유 테스트.*이어 듣기/).click();
    await expect(page.locator(".yt-frame iframe")).toHaveAttribute("src", /start=8/);
    await page.getByLabel("음량", { exact: true }).fill("41");
    await button(page, "기기 간 재생목록").click();
    await button(dialog, "곡 합치기").click();
    await expect(dialog).toContainText("기기 간 재생목록을 저장했습니다.");
    expect((await get(page, path)).tracks).toHaveLength(1);
  } finally {
    await put(page, path, {
      tracks: q.tracks || [],
      current: q.current || "",
      seconds: q.seconds || 0,
      revision: (await get(page, path)).revision,
    });
  }
});
test("integrated Prometheus charts use the configured query and staged grid edits require apply", async ({
  page,
}, info) => {
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks";
  const d = await get(page, path),
    b = await get(page, grid),
    prefs = (await get(page, "hub/plus")).prefs;
  const url = "/api/integrations/prometheus";
  const r = await page.request.post(url, {
    headers,
    data: { name: "홈랩", base_url: "https://prom.example.test" },
  });
  expect(r.ok(), await r.text()).toBe(true);
  const { id } = await r.json();
  const metrics = [
    { name: "CPU", query: "avg(dock_cpu)", unit: "%", decimals: 1 },
    { name: "메모리", query: "avg(dock_memory)", unit: "%", decimals: 1 },
  ];
  const actual = [];
  await page.route(/\/api\/integrations\/prometheus\/[^/]+\/evaluate(?:\?canvas_id=[^&]+)?$/, (route) => {
    const payload = route.request().postDataJSON();
    actual.push(payload);
    const start = Math.floor(Date.now() / 1000);
    const times = Array.from({ length: 60 }, (_, i) => start - (59 - i) * 360);
    return route.fulfill({
      json: {
        metrics: metrics.map((_, k) => ({
          times,
          values: times.map((_, i) =>
            i === 59 ? (k ? 68 : 27) : Math.round((k ? 66 : 33) + 8 * Math.sin(i / 4) + 6 * Math.cos(i / 2)),
          ),
        })),
      },
    });
  });
  await page.route("**/api/integrations/prometheus/*/refresh**", (route) =>
    route.fulfill({ json: { metrics: [{ values: [27] }, { values: [68] }] } }),
  );
  try {
    const widgets = ["연산 부하", "메모리 사용률"].map((title, i) => ({
      title,
      widget_type: "prometheus.overview",
      integration_id: id,
      layout: { x: i * 6, y: 0, w: 6, h: 4 },
      config: { metrics, window: "1h" },
    }));
    const result = await put(page, path, { ...d, widgets: [...d.widgets, ...widgets] });
    const keys = widgets.map((w) => "widget-" + result.widgets.find((v) => v.title === w.title).id);
    const initial = await put(page, grid, {
      revision: b.revision,
      tiles: keys.map((i, j) => ({ i, x: j * 6, y: 0, w: 6, h: 4 })),
    });
    await put(page, "hub/plus", {
      ...prefs,
      horizon: "6h",
      show_time: true,
      tiles: {
        [keys[0]]: { field: "query", chart: "영역" },
        [keys[1]]: { field: "query_2", chart: "막대", condition: "기준 이상", threshold: 60 },
      },
    });
    await page.goto("/");
    await expect(page.locator(".nx-plot")).toHaveCount(2);
    await expect(page.locator(".nx-plot").last()).toContainText("68");
    expect(actual[0]).toEqual({ queries: metrics.map((m) => m.query), window: "6h", timestamps: true });
    await page.locator(".nx-range").first().selectOption("7d");
    await expect.poll(() => actual.at(-1).window).toBe("7d");
    await expect(page.locator(".nx-plot").first()).toContainText("60개 표본");
    await info.attach("chart", {
      body: await page
        .locator(".startpage-stage")
        .screenshot({ path: process.env.DOCK_CAPTURE || undefined }),
      contentType: "image/png",
    });
    await page.goto("/?edit=1");
    const preview = page.locator("dialog.nx-layout");
    for (const mode of ["취소", "배치 적용"]) {
      await button(page, "배치 미리보기").click();
      await button(preview, "모두 선택").click();
      await button(preview, "한 줄씩 정렬").click();
      expect((await get(page, grid)).revision).toEqual(initial.revision);
      await button(preview, mode).click();
      await expect(preview).toHaveCount(0);
    }
    await expect.poll(async () => (await get(page, grid)).tiles.map((x) => x.w)).toEqual([12, 12]);
  } finally {
    await put(page, "hub/plus", { ...prefs, revision: (await get(page, "hub/plus")).prefs.revision });
    await put(page, grid, { ...b, revision: (await get(page, grid)).revision });
    await put(page, path, { ...d, revision: (await get(page, path)).revision });
    await page.request.delete(url + "/" + id, { headers });
  }
});
test("integrated service catalog and custom JSON paths become a reusable local widget draft", async ({
  page,
}) => {
  const names = [
    "Nginx Proxy Manager",
    "Caddy",
    "HAProxy",
    "Scrutiny",
    "LibreNMS",
    "Observium",
    "FortiGate",
    "UniFi Protect",
    "AdGuard DNS",
    "GitHub Actions",
    "TeamCity",
    "Buildkite",
    "SeaweedFS",
    "Garage",
    "GlusterFS",
    "Bazarr",
    "Overseerr",
    "Tunarr",
    "ntfy",
    "Gotify",
    "Apprise",
    "Homey",
    "Domoticz",
    "Scrypted",
  ];
  await page.goto("/?edit=1");
  const picker = page.getByRole("dialog", { name: "북마크에 배치" });
  await button(page, "북마크에 배치").click();
  await button(picker, "서비스 연동").click();
  for (const name of names) await expect(button(picker, name + " 배치")).toHaveCount(1);
  await button(picker, "커스텀 API 제작기 배치").click();
  const dialog = page.locator("dialog.widget-editor");
  await button(dialog, "서버 연결").click();
  await dialog.getByLabel("연결 이름").fill("환경 센서");
  await dialog.getByLabel("서버 주소").fill("https://sensors.example.test/data");
  await dialog.getByLabel(/응답 예시/).fill('{"room":[{"temp":29,"power":17}],"local":"do-not-save-this"}');
  await button(dialog,"room.0.temp").click();
  await button(dialog,"room.0.power").click();
  await expect(dialog.getByLabel(/지표 1 · JSON 경로/)).toHaveValue("room.0.temp");
  await expect(dialog.getByLabel(/지표 2 · JSON 경로/)).toHaveValue("room.0.power");
  const sent = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/api/integrations/mapped"),
  );
  await button(dialog, "연결 저장").click();
  const response = await sent;
  expect(response.ok()).toBeTruthy();
  const { id } = await response.json();
  try {
    expect(response.request().postDataJSON().scope).toBe("bearer|room.0.temp|room.0.power");
    expect(response.request().postData()).not.toContain("do-not-save-this");
    await expect(dialog.locator("select[name=integration] option:checked")).toHaveText("환경 센서");
    await page.goto("/");
    const form = await area(page, "배치", "문장으로 종합 위젯 만들기");
    await form.getByLabel("환경 센서").check();
    await form.getByLabel("만들고 싶은 위젯").fill("지표1 30% 이상");
    await button(form, "로컬 초안 편집").click();
    await expect(page.locator(".canvas-form .canvas-label").first()).toContainText("환경 센서");
  } finally {
    await page.request.delete("/api/integrations/mapped/" + id, { headers });
  }
});
test("integrated host group, incident preview and journal keep existing account data", async ({ page }) => {
  const prefs = (await get(page, "hub/plus")).prefs;
  const journal = await storage(page, "journal");
  const url = "/api/integrations/glances";
  const res = await page.request.post(url, {
    headers,
    data: { name: "홈 서버", base_url: "https://dashboard.example.test" },
  });
  expect(res.ok()).toBeTruthy();
  const { id } = await res.json();
  const path = "workspace/journal";
  try {
    const day = "2031-04-05";
    const row = { id: crypto.randomUUID(), day, title: "기존 일기", body: "이미 있던 기록", mood: 3 };
    await put(page, path, { ...journal, records: [...journal.records, row] });
    await page.goto("/");
    const hosts = await area(page, "운영", "통합 서버 탐색기");
    await hosts.getByLabel("서버 별칭").fill("연구실");
    await hosts.getByLabel("홈 서버 · glances").check();
    await button(hosts, "서버 묶음 추가").click();
    await expect(hosts.locator("article")).toContainText("연구실");
    const calls = [];
    page.on("request", (r) => {
      if (r.url().includes("/hub/remote/")) calls.push(r.url());
    });
    const hub = page.locator("dialog.hub-center");
    await hub.getByText("장애 대응 훈련", { exact: true }).click();
    await hub.getByLabel("장애 가정").selectOption(id);
    await hub.getByLabel("영향 범위 기록").check();
    await expect(hub.getByText("예상 영향 · 홈 서버")).toBeVisible();
    expect(calls).toEqual([]);
    await button(hub.locator("nav"), "자료").click();
    await hub.getByText("날짜별 작업 일지", { exact: true }).click();
    await hub.getByLabel("기록 날짜").fill(day);
    await hub.getByLabel("자동 정리한 내용").fill("사용량 확인");
    await button(hub, "기존 일기에 덧붙이기").click();
    await expect
      .poll(async () => (await storage(page, "journal")).records.find((x) => x.day === day)?.body)
      .toBe("이미 있던 기록\n\n사용량 확인");
  } finally {
    await put(page, path, { ...journal, revision: (await storage(page, "journal")).revision });
    await put(page, "hub/plus", { ...prefs, revision: (await get(page, "hub/plus")).prefs.revision });
    await page.request.delete(url + "/" + id, { headers });
  }
});
test("connection diagnosis carries a widget to its own settings row and waits for cached errors", async ({
  page,
}) => {
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks";
  const d = await get(page, path),
    b = await get(page, grid),
    url = "/api/integrations/jsonapi";
  const config = { name: "점검할 서버", base_url: "https://127.0.0.1", scope: "value" };
  const r = await page.request.post(url, { headers, data: config });
  expect(r.ok()).toBeTruthy();
  const { id } = await r.json();
  try {
    const doc = await put(page, path, {
      ...d,
      widgets: [
        ...d.widgets,
        {
          title: "연결 진단",
          widget_type: "jsonapi.summary",
          integration_id: id,
          layout: { x: 0, y: 0, w: 6, h: 4 },
          config: {},
        },
      ],
    });
    const key = "widget-" + doc.widgets.find((w) => w.title === "연결 진단").id;
    await put(page, grid, { revision: b.revision, tiles: [{ i: key, x: 0, y: 0, w: 12, h: 5 }] });
    await page.goto("/");
    await button(page, "연결 진단 위젯 상세").click();
    const tile = page.locator('[data-tile="' + key + '"]');
    await expect(tile.getByText("사용할 수 없는 주소", { exact: true })).toBeVisible();
    await expect(button(tile, "위젯 새로고침")).toBeDisabled();
    await tile.getByRole("link", { name: "연결 설정 열기" }).click();
    await expect(page).toHaveURL(new RegExp("admin/\\?section=jsonapi&anchor=connection-" + id));
    const row = page.locator('[data-settings-anchor="connection-' + id + '"]');
    await expect(row.locator(".connection-hint")).toContainText("사용할 수 없는 주소");
    await expect(row).toBeInViewport();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(row.locator(".connection-hint")).toBeVisible();
    expect(
      await page.evaluate(() => globalThis.document.body.scrollWidth <= globalThis.innerWidth),
    ).toBeTruthy();
    const retry = button(row, "점검할 서버 연결 확인");
    await expect(retry).toBeDisabled();
    await expect(retry).toHaveText(/초 후 재시도/);
    const retryResponse = page.waitForResponse((r) => r.url().includes("/jsonapi/" + id + "/refresh"));
    await expect(retry).toBeEnabled({ timeout: 11500 });
    await retry.click();
    expect((await retryResponse).headers()["x-dock-issue"]).toBe("blocked");
    await button(row, "점검할 서버 수정").click();
    const form = page.locator(".service-form");
    await form.getByLabel("연결 활성화").uncheck();
    await button(form, "연결 저장").click();
    await expect(row).toContainText("사용 중지됨");
    await expect(row.locator(".connection-hint")).toHaveCount(0);
  } finally {
    await put(page, grid, { ...b, revision: (await get(page, grid)).revision });
    await put(page, path, { ...d, revision: (await get(page, path)).revision });
    await page.request.delete(url + "/" + id, { headers });
  }
});

test("grid recovery brings a single missing card back into an empty layout without touching saved data before apply", async ({
  page,
}) => {
  const path = "dashboard/bookmarks",
    saved = await get(page, path);
  const a = { i: "music", x: 0, y: 0, w: 6, h: 4, footer: true };
  const b = { i: "calendar", x: 6, y: 0, w: 6, h: 4 };
  try {
    const prev = await put(page, path, { revision: saved.revision, tiles: [a, b] });
    const empty = await put(page, path, { revision: prev.revision, tiles: [] });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?edit=1");
    await button(page, "배치 미리보기").click();
    const dialog = page.locator("dialog.nx-layout");
    await button(dialog, "이전 배치 복구").click();
    const choices = dialog.locator(".nx-recovery-items label");
    await expect(choices).toHaveCount(2);
    await choices.nth(1).locator("input").uncheck();
    await button(dialog, "미리보기에 반영").click();
    await expect(dialog.locator(".nx-drawing button")).toHaveCount(1);
    expect((await get(page, path)).revision).toBe(empty.revision);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await button(dialog, "배치 적용").click();
    await expect.poll(async () => (await get(page, path)).tiles).toEqual([a]);
    await page.reload();
    await expect(page.locator('[data-tile="music"]')).toBeVisible();
  } finally {
    await put(page, path, { ...saved, revision: (await get(page, path)).revision });
  }
});
test("grid recovery merges a concurrent footer change with an unsaved resize", async ({ page }) => {
  const path = "dashboard/bookmarks",
    saved = await get(page, path);
  const a = { i: "music", x: 0, y: 0, w: 6, h: 4 };
  try {
    const before = await put(page, path, { revision: saved.revision, tiles: [a] });
    await page.goto("/?edit=1");
    await button(page, "배치 미리보기").click();
    const dialog = page.locator("dialog.nx-layout");
    await button(dialog, "모두 선택").click();
    await button(dialog, "한 줄씩 정렬").click();
    let changed = false;
    await page.route("**/api/dashboard/bookmarks", async (route) => {
      if (!changed && route.request().method() === "PUT") {
        changed = true;
        await put(page, path, { revision: before.revision, tiles: [{ ...a, footer: true }] });
      }
      await route.continue();
    });
    await button(dialog, "배치 적용").click();
    await expect(page.locator(".nx-unsaved")).toBeVisible();
    await page.goto("/?edit=1");
    await expect(page.locator(".nx-unsaved")).toBeVisible();
    await button(page, "배치 미리보기").click();
    await expect(dialog.getByText(/다른 화면에서 먼저 저장/)).toBeVisible();
    await expect(dialog.locator(".nx-recovery-items input")).toBeChecked();
    await button(dialog, "미리보기에 반영").click();
    await button(dialog, "배치 적용").click();
    await expect.poll(async () => (await get(page, path)).tiles).toEqual([{ ...a, w: 12, footer: true }]);
    await expect(page.locator(".nx-unsaved")).toHaveCount(0);
  } finally {
    await put(page, path, { ...saved, revision: (await get(page, path)).revision });
  }
});
test("grid recovery returns a mobile override to the changing common layout", async ({ page }) => {
  const path = "dashboard/bookmarks",
    phone = path + "?device=mobile";
  const original = await get(page, path),
    prev = await get(page, phone),
    hub = await get(page, "hub");
  const a = { i: "music", x: 0, y: 0, w: 6, h: 4 };
  const b = { i: "calendar", x: 6, y: 0, w: 6, h: 4 };
  try {
    const common = await put(page, path, { revision: original.revision, tiles: [a] });
    await put(page, phone, { revision: prev.revision, tiles: [b] });
    await put(page, "hub", { revision: hub.revision, settings: { ...hub.settings, devices: true } });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?edit=1");
    await expect(page.locator('[data-tile="calendar"]')).toBeVisible();
    await button(page, "배치 미리보기").click();
    const dialog = page.locator("dialog.nx-layout");
    await button(dialog, "이전 배치 복구").click();
    await dialog.getByLabel("비교할 배치").selectOption({ label: "공통 배치 따라가기" });
    await button(dialog, "미리보기에 반영").click();
    await button(dialog, "배치 적용").click();
    await expect.poll(async () => (await get(page, phone)).revision).toBe("");
    await expect(page.locator('[data-tile="music"]')).toBeVisible();
    await put(page, path, { revision: common.revision, tiles: [a, b] });
    await page.reload();
    await expect(page.locator('[data-tile="calendar"]')).toBeVisible();
  } finally {
    await put(page, "hub", { revision: (await get(page, "hub")).revision, settings: hub.settings });
    await put(page, path, { revision: (await get(page, path)).revision, tiles: original.tiles });
    if (prev.revision)
      await put(page, phone, { revision: (await get(page, phone)).revision, tiles: prev.tiles });
  }
});
test("bookmark filters stay local, save criteria only and narrow results on mobile", async ({ page }) => {
  const path = "hub/plus",
    prefs = (await get(page, path)).prefs;
  const tabs = (await get(page, "portal")).tabs;
  const tab = tabs.find((t) => t.categories.some((c) => c.links.length > 1));
  const group = tab.categories.find((c) => c.links.length > 1);
  const host = new URL(group.links[0].url).hostname;
  const q = "private term restricted";
  const sent = [];
  page.on("request", (r) => {
    if ((r.postData() || "").includes(q) || decodeURIComponent(r.url()).includes(q))
      sent.push(new URL(r.url()).pathname);
  });
  await page.route("**/api/search/suggestions", (r) =>
    r.fulfill({ json: { available: true, suggestions: ["추천"] } }),
  );
  const open = async () => {
    await page.goto("/");
    await button(page, "검색 열기").click();
    await button(page, "북마크 필터").click();
  };
  const scope = page.locator(".search-scopes"),
    input = page.getByRole("combobox", { name: "검색어", exact: true });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.install();
    await page.goto("/");
    await button(page, "검색 열기").waitFor();
    await page.keyboard.press("Shift+s");
    await expect(scope.getByLabel("검색 탭")).toHaveValue(tabs[0].id);
    await expect(input).toBeFocused();
    await page.keyboard.press("Escape");
    await button(page, "검색 열기").click();
    await expect(scope).toHaveCount(0);
    await button(page, "북마크 필터").click();
    await expect(input).toBeFocused();
    await scope.getByLabel("검색 탭").selectOption(tab.id);
    await scope.getByLabel("검색 카테고리").selectOption(group.id);
    await scope.getByLabel("검색 도메인").selectOption(host);
    await scope.getByLabel("검색 결과 순서").selectOption("name");
    const count = group.links.filter((l) => new URL(l.url).hostname === host).length;
    await expect(page.locator(".search-bookmark")).toHaveCount(Math.min(count, 8));
    expect(await scope.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
    if (process.env.SEARCH_CAPTURE)
      await page.locator("dialog.portal-search").screenshot({ path: process.env.SEARCH_CAPTURE });
    await input.fill(q);
    await page.clock.runFor(850);
    await expect(page.locator(".search-bookmark")).toHaveCount(0);
    await expect(page.locator(".search-engine-shortcuts")).toHaveCount(0);
    await expect(page.locator(".search-empty")).toContainText("필터");
    await button(scope, "필터 저장").click();
    await scope.getByLabel("필터 이름").fill("관리 화면");
    await button(scope, "조건 저장").click();
    await expect(scope.getByRole("status")).toContainText("저장했습니다");
    const filters = (await get(page, path)).prefs.searches;
    expect(Object.values(filters).find((item) => item.name === "관리 화면")).toMatchObject({
      domain: host,
      tab: tab.id,
      category: group.id,
      order: "name",
    });
    expect(JSON.stringify(filters)).not.toContain(q);
    await button(scope, "통합 검색으로").click();
    await expect(input).toHaveValue("");
    await page.clock.runFor(900);
    expect(sent).toEqual([]);
    await open();
    await scope.getByLabel("저장한 필터").selectOption({ label: "관리 화면" });
    await expect(scope.getByLabel("검색 도메인")).toHaveValue(host);
    await expect(page.locator(".search-bookmark")).toHaveCount(Math.min(count, 8));
    await button(scope, "저장한 필터 삭제").click();
    await expect(scope.getByRole("status")).toContainText("삭제했습니다");
    await expect.poll(async () => (await get(page, path)).prefs.searches).toEqual(prefs.searches);
  } finally {
    await put(page, path, { ...prefs, revision: (await get(page, path)).prefs.revision });
  }
});

test("quick URL review finds an existing bookmark, keeps original queries and skips sensitive previews", async ({
  page,
}, testInfo) => {
  const tabs = (await get(page, "portal")).tabs;
  const tab = tabs.slice(1).find((t) => t.categories.some((c) => c.links.some((l) => !/[?#]/.test(l.url))));
  const group = tab.categories.find((c) => c.links.some((l) => !/[?#]/.test(l.url)));
  const link = group.links.find((l) => !/[?#]/.test(l.url));
  const previews = [];
  await page.route("**/api/bookmark-tools/preview", (r) => {
    previews.push(r.request().postDataJSON().url);
    return r.fulfill({ json: { name: "미리보기", icon: "world", notice: "" } });
  });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  await button(page, "북마크 빠른 추가").click();
  const dialog = page.locator(".quick-add-dialog"),
    url = dialog.locator("#quick-bookmark-url");
  const restricted = "https://demo.invalid?token=do-not-submit&utm_medium=web";
  await url.fill(restricted);
  await expect(button(dialog, "제목·아이콘 다시 불러오기")).toBeDisabled();
  await expect(button(dialog, "추적값 제거")).toHaveCount(0);
  await page.waitForTimeout(800);
  expect(previews).toEqual([]);
  const dirty = link.url + "?utm_source=test&fbclid=sample";
  await url.fill(dirty);
  const matches = dialog.getByRole("region", { name: "기존 북마크" });
  await expect(matches).toContainText("추적값만 다름");
  await expect(matches).toContainText(tab.name + " › " + group.name);
  await expect(dialog.locator(".quick-url-hint")).not.toContainText("sample");
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("quick-urls.png") });
  await button(dialog, "추적값 제거").click();
  await expect(url).toHaveValue(link.url);
  await expect(matches).toContainText("같은 주소");
  await button(dialog, "원래 주소로").click();
  await expect(url).toHaveValue(dirty);
  await button(matches, "이름·아이콘 사용").first().click();
  await expect(dialog.getByLabel("북마크 이름")).toHaveValue(link.name);
  await expect(button(dialog, "북마크 저장")).toBeEnabled();
  await button(matches, "작성 취소 후 위치 보기").first().click();
  await expect(dialog).toHaveCount(0);
  await expect(button(page, tab.name + " 탭")).toHaveAttribute("aria-current", "page");
  await expect(page.locator('.startpage-category a[data-usage="' + link.id + '"]')).toBeVisible();
  expect(previews).toEqual([]);
  expect((await get(page, "portal")).tabs).toEqual(tabs);
  await button(page, "북마크 빠른 추가").click();
  const clean = "https://doc.invalid/q?k=x%2Fy+k&k=a#section";
  await url.fill(clean.replace("#", "&utm_id=one#"));
  await button(dialog, "추적값 제거").click();
  await expect(url).toHaveValue(clean);
  await expect(dialog.getByLabel("북마크 이름")).toHaveValue("미리보기");
  expect(previews.at(-1)).toEqual(clean);
  await url.fill("https://doc.invalid/next");
  await expect(button(dialog, "원래 주소로")).toHaveCount(0);
});

test("quick annotations resolve concurrent notes, undo and redo while preserving tags", async ({
  page,
}, testInfo) => {
  const tab = (await get(page, "portal")).tabs[0];
  const link = tab.categories[0].links[0],
    id = link.id;
  const values = async () => {
    const extra = (await get(page, "hub")).settings.extra;
    return { tags: extra.tags[id] || [], note: extra.notes[id] || "" };
  };
  const before = await values();
  const changeOther = async (note) => {
    const { settings, revision } = await get(page, "hub");
    settings.extra.notes[id] = note;
    await put(page, "hub", { settings, revision });
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?edit=1");
  const form = page.locator(".quick-add-dialog");
  const dialogToggle = form.locator(".quick-annotation-toggle");
  try {
    await button(page, link.name + " 북마크 수정")
      .first()
      .click();
    await dialogToggle.click();
    await form.locator("#quick-tags").fill("홈 서버, 자료, 홈 서버");
    await form.locator("#quick-tags").press("Enter");
    await expect(button(form, "홈 서버 태그 제거")).toHaveCount(1);
    await form.getByLabel("관련 메모").fill("현재 작성 중");
    await changeOther("다른 화면");
    await button(form, "변경 저장").click();
    await expect(form.locator(".quick-other-note")).toHaveText("다른 화면");
    expect(await values()).toEqual({ ...before, note: "다른 화면" });
    await form.locator(".quick-other-note").scrollIntoViewIfNeeded();
    expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("annotation-merge.png") });
    await button(form, "두 내용 합치기").click();
    const after = { tags: [...before.tags, "홈 서버", "자료"], note: "다른 화면\n\n현재 작성 중" };
    await expect(form.getByLabel("관련 메모")).toHaveValue(after.note);
    await button(form, "변경 저장").click();
    await expect(form).toHaveCount(0);
    await expect.poll(values).toEqual(after);
    await page.keyboard.press("Control+z");
    await expect.poll(values).toEqual({ ...before, note: "다른 화면" });
    await page.keyboard.press("Control+y");
    await expect.poll(values).toEqual(after);
    await page.goto("/?edit=1");
    await button(page, link.name + " 북마크 수정")
      .first()
      .click();
    await dialogToggle.click();
    await expect(form.getByLabel("관련 메모")).toHaveValue(after.note);
    await expect(button(form, "자료 태그 제거")).toHaveCount(1);
  } finally {
    const { settings, revision } = await get(page, "hub");
    if (before.note) settings.extra.notes[id] = before.note;
    else delete settings.extra.notes[id];
    if (before.tags.length) settings.extra.tags[id] = before.tags;
    else delete settings.extra.tags[id];
    await put(page, "hub", { settings, revision });
  }
});
test("quick annotations submit in one creation request, survive validation and appear in search", async ({
  page,
}) => {
  const name = "통합 저장 " + Date.now();
  const form = page.locator(".quick-add-dialog");
  const received = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/bookmarks")) received.push(r.postDataJSON());
  });
  await page.route("**/api/bookmark-tools/preview", (r) =>
    r.fulfill({ json: { name: "문서", icon: "world", notice: "" } }),
  );
  await page.goto("/");
  await button(page, "북마크 빠른 추가").click();
  await form.locator("#quick-bookmark-url").fill("https://docs.invalid/guide");
  await form.getByLabel("북마크 이름").fill(name);
  await form.locator(".quick-annotation-toggle").click();
  await form.locator("#quick-tags").fill("가".repeat(31));
  await button(form, "북마크 저장").click();
  await expect(form).toBeVisible();
  expect(received).toHaveLength(0);
  await form.locator("#quick-tags").fill("한번에저장, 검색");
  await form.getByLabel("관련 메모").fill("나중에 읽기");
  await button(form, "북마크 저장").click();
  await expect(form).toHaveCount(0);
  expect(received).toHaveLength(1);
  expect(received[0].annotation.after).toEqual({ tags: ["한번에저장", "검색"], note: "나중에 읽기" });
  const entries = (await get(page, "portal")).tabs
    .flatMap((t) => t.categories.flatMap((c) => c.links))
    .filter((l) => l.name === name);
  expect(entries).toHaveLength(1);
  const id = entries[0].id;
  try {
    await button(page, "검색 열기").click();
    await button(page, "북마크 필터").click();
    await page.locator(".search-scopes").getByLabel("검색 태그").selectOption("한번에저장");
    await expect(page.locator(".search-bookmark")).toHaveCount(1);
    await expect(page.locator(".search-bookmark")).toContainText(name);
  } finally {
    const { settings, revision } = await get(page, "hub");
    delete settings.extra.tags[id];
    delete settings.extra.notes[id];
    await put(page, "hub", { settings, revision });
    await page.request.delete("/api/bookmarks/" + id, { headers });
  }
});

test("note filter stays local and editing results keeps filters in place", async ({ page }, testInfo) => {
  const link = (await get(page, "portal")).tabs[0].categories[0].links[0];
  const { settings, revision } = await get(page, "hub");
  const before = settings.extra.notes[link.id];
  const marker = "비공개 보관함";
  settings.extra.notes[link.id] = "설치 안내 ".repeat(20) + marker + " 서버 관리 기록";
  await put(page, "hub", { settings, revision });
  try {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/");
    await button(page, "검색 열기").click();
    await button(page, "북마크 필터").click();
    const scope = page.locator(".search-scopes");
    const query = page.getByRole("combobox", { name: "검색어", exact: true });
    const target = scope.getByLabel("검색 대상");
    const result = page.locator(".search-bookmark");
    const sent = [];
    page.on("request", (r) => {
      if (
        [marker, "ㅂㄱㄱ"].some(
          (q) => decodeURIComponent(r.url()).includes(q) || (r.postData() || "").includes(q),
        )
      )
        sent.push(new URL(r.url()).pathname);
    });
    await query.fill(marker);
    await expect(result).toHaveCount(0);
    await target.selectOption("notes");
    await expect(result).toHaveCount(1);
    await expect(result.locator("mark")).toHaveText("비공개");
    await query.fill("ㅂㄱㄱ");
    await expect(result.locator("mark")).toHaveText("비공개");
    await expect(result).toContainText(link.name);
    await page.waitForTimeout(580);
    expect(sent).toEqual([]);
    const dialog = page.locator("dialog.portal-search");
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await dialog.screenshot({ path: testInfo.outputPath("search-notes.png") });
    const edit = button(result, link.name + " 태그·메모 수정");
    await edit.click();
    const editor = page.locator("dialog.quick-add-dialog");
    await expect(editor.locator("#quick-tags")).toBeFocused();
    await expect(editor.getByLabel("관련 메모")).toHaveValue(settings.extra.notes[link.id]);
    await page.keyboard.press("Escape");
    await expect(editor).toHaveCount(0);
    await expect(target).toHaveValue("notes");
    await expect(query).toHaveValue("ㅂㄱㄱ");
    await edit.click();
    await editor.getByLabel("관련 메모").fill("서버 점검 일지");
    await button(editor, "변경 저장").click();
    await expect(editor).toHaveCount(0);
    await expect(result).toHaveCount(0);
    await query.fill("점검");
    await expect(result.locator("mark")).toHaveText("점검");
    await target.selectOption("untagged");
    await query.fill("");
    await expect(result.filter({ hasText: link.name })).toHaveCount(1);
    await target.selectOption("notes");
    await query.fill("ㅂㄱㄱ");
    await button(scope, "통합 검색으로").click();
    await expect(query).toHaveValue("");
    await expect(page.locator(".search-note-match")).toHaveCount(0);
  } finally {
    const fresh = await get(page, "hub");
    if (before) fresh.settings.extra.notes[link.id] = before;
    else delete fresh.settings.extra.notes[link.id];
    await put(page, "hub", { settings: fresh.settings, revision: fresh.revision });
  }
});

test("widget refresh respects cooldowns, retries failures alone and resumes automatic refresh", async ({
  page,
}, testInfo) => {
  test.setTimeout(75000);
  const path = "dashboard/layout",
    url = "/api/integrations/jsonapi",
    items = [];
  const before = await get(page, path);
  const calls = [0, 0];
  try {
    for (let index = 0; index < 2; index++) {
      const server = await page.request.post(url, {
        headers,
        data: { name: "조회 시험 " + index, base_url: "https://127.0.0.1/" + index, scope: "value" },
      });
      expect(server.ok(), await server.text()).toBeTruthy();
      const { id } = await server.json();
      items.push(id);
      await page.route("**" + url + "/" + id + "/refresh**", (r) => {
        const count = ++calls[index];
        if ((index === 0 && count === 6) || (index === 1 && count === 5))
          return r.fulfill({ json: { _warning: "조회 실패", _last_good: Date.now()/1000 - 30, metrics: {value:count-1}, details: [] } });
        if (index === 0 && count === 1)
          return r.fulfill({
            status: 502,
            headers: { "Retry-After": "30", "X-Dock-Issue": "timeout" },
            json: { detail: "테스트 지연" },
          });
        const extra =
          index === 0 && count === 2
            ? { _warning: "지연", _issue: "timeout", _last_good: Date.now() / 1000 - 20, _retry_in: 15 }
            : {};
        return r.fulfill({ json: { metrics: { value: count }, details: [], ...extra } });
      });
    }
    const widgets = [...items, items[1]].map((integration_id, i) => ({
      title: ["지연 중인 카드", "사용량", "같은 사용량"][i],
      widget_type: "jsonapi.summary",
      integration_id,
      layout: { x: (i % 2) * 6, y: Math.floor(i / 2) * 4, w: 6, h: 4 },
      config: {},
    }));
    await put(page, path, { ...before, widgets: [...before.widgets, ...widgets] });
    await page.clock.install();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await button(page, "위젯").click();
    await expect.poll(() => calls.slice()).toEqual([1, 1]);
    await button(page, "전체 위젯 새로고침").click();
    await expect.poll(() => calls.slice()).toEqual([1, 2]);
    await button(page, "위젯 갱신 관리").click();
    const dialog = page.getByRole("dialog", { name: "위젯 갱신 관리" });
    await expect(dialog.locator(".refresh-summary strong")).toHaveText(["2", "1", "1"]);
    await expect(dialog.getByText(/초 후 재시도/)).toBeVisible();
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await expect(button(dialog,"지연 중인 카드 재시도")).toBeDisabled();
    await dialog.screenshot({ path: testInfo.outputPath("widget-refresh.png") });
    await button(dialog, "5분 정지").click();
    await expect(button(dialog, "지금 재개")).toBeVisible();
    await page.clock.fastForward(35000);
    await button(dialog, "실패한 항목만 다시 확인 · 1개").click();
    await expect.poll(() => calls.slice()).toEqual([2, 2]);
    await expect(dialog.getByText(/초 후 재시도/)).toBeVisible();
    await expect(button(dialog, "실패한 항목만 다시 확인 · 0개")).toBeDisabled();
    await page.clock.fastForward(17000);
    await button(dialog, "실패한 항목만 다시 확인 · 1개").click();
    await expect.poll(() => calls.slice()).toEqual([3, 2]);
    await expect(dialog.locator(".refresh-summary strong")).toHaveText(["2", "0", "0"]);
    await page.clock.fastForward(120000);
    await expect(button(dialog, "지금 재개")).toBeVisible();
    expect(calls).toEqual([3, 2]);
    await page.clock.fastForward(140000);
    await expect(button(dialog, "5분 정지")).toBeVisible();
    await expect.poll(() => calls.slice()).toEqual([4, 3]);
    await button(dialog, "15분 정지").click();
    await button(dialog, "지금 재개").click();
    await expect(button(dialog, "5분 정지")).toBeVisible();
    await expect.poll(() => calls.slice()).toEqual([5, 4]);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await button(page,"전체 위젯 새로고침").click();
    await expect.poll(() => calls.slice()).toEqual([6,5]);
    await button(page,"위젯 갱신 관리").click();
    await expect(dialog.locator(".refresh-summary strong")).toHaveText(["2","2","0"]);
    await expect(button(dialog,"사용량 위치 보기")).toBeVisible();
    await expect(button(dialog,"같은 사용량 위치 보기")).toBeVisible();
    await dialog.screenshot({path:testInfo.outputPath("refresh-shared.png")});
    await button(dialog,"지연 중인 카드 재시도").click();
    await expect.poll(() => calls.slice()).toEqual([7,5]);
    await expect(dialog.locator(".refresh-summary strong")).toHaveText(["2","1","0"]);
    await button(dialog,"같은 사용량 위치 보기").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".dashboard-widget").filter({hasText:"같은 사용량"})).toBeFocused();
  } finally {
    await put(page, path, { ...before, revision: (await get(page, path)).revision });
    for (const id of items) await page.request.delete(url + "/" + id, { headers });
  }
});

test("calendar import previews locally, saves only chosen task fields, and undoes the batch", async ({
  page,
}, testInfo) => {
  const original = await get(page, "today");
  const text = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "DTSTART;VALUE=DATE:20281220",
    "SUMMARY:장비 점검",
    "PRIORITY:1",
    "URL:https://skip.invalid/data",
    "DESCRIPTION:보내지 않을 정보",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART;VALUE=DATE:20281220",
    "SUMMARY:장비 점검",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART:20281221T120000",
    "SUMMARY:다음 회의",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART:20281229",
    "SUMMARY:반복 예시",
    "RRULE:FREQ=WEEKLY",
    "END:VEVENT",
    "BEGIN:VTODO",
    "DUE:20281231",
    "SUMMARY:정리",
    "END:VTODO",
    "END:VCALENDAR",
  ].join("\r\n");
  const file = { name: "일정.ics", mimeType: "text/calendar", buffer: Buffer.from(text) };
  const writes = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/today/tasks/import")) writes.push(r.postDataJSON());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await button(page, "캘린더").click();
  await button(page, "할 일 목록 열기").click();
  await button(page, "일정 가져오기").click();
  const modal = page.getByRole("dialog", { name: "일정 가져오기" });
  const choose = modal.getByLabel("캘린더 파일 선택");
  await choose.setInputFiles({ ...file, buffer: Buffer.from("BEGIN:VCALENDAR") });
  await expect(modal.getByRole("alert")).toHaveText(/올바른/);
  await choose.setInputFiles(file);
  await expect(modal.getByRole("status")).toContainText("새 일정 3개 · 중복 1개");
  await expect(modal.getByRole("status")).toContainText("반복 일정 1개 제외");
  await modal.getByRole("checkbox", { name: /다음 회의/ }).uncheck();
  expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await modal.screenshot({ path: testInfo.outputPath("calendar-import.png") });
  await modal.getByLabel("가져올 일정 검색").fill("장비");
  await expect(modal.getByRole("checkbox")).toHaveCount(1);
  expect(writes).toEqual([]);
  await button(modal, "2개 가져오기").click();
  await expect(modal).toHaveCount(0);
  expect(writes).toEqual([
    {
      tasks: [
        { name: "장비 점검", due: "2028-12-20", important: true },
        { name: "정리", due: "2028-12-31", important: false },
      ],
    },
  ]);
  const status = page.locator(".task-undo");
  await expect(status).toContainText("할 일 2개를 가져왔어요.");
  await expect(button(page, "장비 점검 수정")).toBeVisible();
  await button(page, "일정 가져오기").click();
  await choose.setInputFiles(file);
  await expect(modal.getByRole("status")).toContainText("새 일정 1개 · 중복 3개");
  await page.keyboard.press("Escape");
  await button(status, "실행 취소").click();
  await expect(button(page, "장비 점검 수정")).toHaveCount(0);
  expect((await get(page, "today")).tasks).toEqual(original.tasks);
});

test("timed calendar import flags overlaps and appends without losing another device's changes", async ({
  page,
}, testInfo) => {
  const path = "workspace/calendar";
  const before = await get(page, path);
  const base = {
    id: "review-ics-a",
    title: "매주 동기화",
    day: "2032-04-01",
    minutes: 60,
    time: "09:00",
    repeat: "매주",
    place: "",
  };
  const mobile = {
    ...base,
    id: "review-ics-b",
    title: "다른 화면 일정",
    time: "11:00",
    day: "2032-04-08",
    repeat: "한 번",
  };
  const rows = [base, ...before.records];
  const saved = await put(page, path, { records: rows, revision: before.revision });
  const data = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    ...[
      ["매주 동기화", "0900"],
      ["겹침 후보", "0930"],
      ["다른 시간", "1100"],
      ["남은 일정", "1345"],
    ].flatMap(([title, t]) => [
      "BEGIN:VEVENT",
      "SUMMARY:" + title,
      "DTSTART:20320408T" + t + "00",
      "DURATION:PT45M",
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ].join("\r\n");
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await button(page, "캘린더").click();
    await button(page, "캘린더 일정 · .ics 가져오기").click();
    const dialog = page.getByRole("dialog", { name: "캘린더 일정 가져오기" });
    await dialog
      .getByLabel("캘린더 파일 선택")
      .setInputFiles({ name: "meeting.ics", mimeType: "text/calendar", buffer: Buffer.from(data) });
    await expect(dialog.getByRole("status")).toContainText("새 일정 3개 · 중복 1개");
    await expect(dialog.getByRole("checkbox", { name: /겹침 후보/ })).not.toBeChecked();
    await expect(dialog.getByRole("checkbox", { name: /다른 시간/ })).toBeChecked();
    await expect(dialog.getByRole("checkbox", { name: /남은 일정/ })).toBeChecked();
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await dialog.screenshot({ path: testInfo.outputPath("timed-ics.png") });
    const remote = await put(page, path, { records: [mobile, ...rows], revision: saved.revision });
    if (await button(dialog, "2개 가져오기").isVisible()) await button(dialog, "2개 가져오기").click();
    await expect(dialog.getByRole("checkbox", { name: /다른 시간/ })).not.toBeChecked();
    expect((await get(page, path)).records).toEqual(remote.records);
    await button(dialog, "1개 가져오기").click();
    await expect(dialog).toHaveCount(0);
    const list = (await get(page, path)).records;
    expect(list[0]).toMatchObject({
      title: "남은 일정",
      time: "13:45",
      day: "2032-04-08",
      minutes: 45,
      repeat: "한 번",
    });
    expect(list.slice(1)).toEqual(remote.records);
    await expect(page.locator(".day-event").filter({ hasText: "남은 일정" })).toBeVisible();
    await button(page.locator('.ws[data-tool="calendar"]'), "실행 취소").click();
    await expect.poll(async () => (await get(page, path)).records).toEqual(remote.records);
  } finally {
    await put(page, path, { records: before.records, revision: (await get(page, path)).revision });
  }
});

test("calendar checks six occurrences and lets the user try and revert nearby starts", async ({
  page,
}, testInfo) => {
  const path = "workspace/calendar";
  const before = await get(page, path);
  const base = {
    id: "preview-weekly",
    title: "주간 회의",
    day: "2032-04-01",
    minutes: 60,
    time: "09:00",
    repeat: "매주",
    place: "",
  };
  const later = {
    ...base,
    id: "preview-later",
    day: "2032-05-13",
    time: "10:00",
    repeat: "한 번",
    title: "다음 달 교육",
  };
  const doc = await put(page, path, { records: [base, later, ...before.records], revision: before.revision });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await button(page, "캘린더").click();
    await button(page, "일정 추가").click();
    const form = page.getByRole("dialog", { name: "일정 추가" });
    await form.getByLabel("일정 이름").fill("설계 검토");
    await form.getByLabel("시작 날짜").fill("2032-04-08");
    const review = form.locator(".schedule-preview");
    await expect(review).toContainText("주간 회의");
    await expect(button(review, "10:00로 변경")).toBeVisible();
    await form.getByRole("combobox", { name: "반복" }).selectOption("매주");
    await expect(review).toContainText("6회 확인");
    await expect(button(review, "10:00로 변경")).toHaveCount(0);
    await review.getByLabel("일정 사이 여유 시간").selectOption("15");
    await expect(button(review, "11:15로 변경")).toBeVisible();
    await review.scrollIntoViewIfNeeded();
    await review.screenshot({ path: testInfo.outputPath("schedule-preview.png") });
    expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await button(review, "11:15로 변경").click();
    await expect(form.getByLabel("시작 시간")).toHaveValue("11:15");
    await expect(review).toContainText("겹치는 일정 없음");
    await button(review, "원래 시간 09:00").click();
    await expect(form.getByLabel("시작 시간")).toHaveValue("09:00");
    expect((await get(page, path)).revision).toEqual(doc.revision);
    await button(review, "11:15로 변경").click();
    await button(form, "저장").click();
    await expect(form).toHaveCount(0);
    expect((await get(page, path)).records[0]).toMatchObject({
      title: "설계 검토",
      day: "2032-04-08",
      time: "11:15",
      repeat: "매주",
    });
    await button(page, "주간 회의 수정").click();
    const edit = page.getByRole("dialog", { name: "항목 수정" });
    await expect(edit.locator(".schedule-preview")).toContainText("겹치는 일정 없음");
    await edit.getByLabel("장소").fill("강의실");
    await button(edit, "저장").click();
    await expect(edit).toHaveCount(0);
    await expect(page.locator(".month-days [aria-pressed=true]")).toHaveAttribute(
      "aria-label",
      /^2032-04-08/,
    );
  } finally {
    await put(page, path, { records: before.records, revision: (await get(page, path)).revision });
  }
});

test("single recurrence edits, skips and restoration stay local to one date", async ({ page }, testInfo) => {
  page.setDefaultTimeout(10000);
  const path = "workspace/calendar";
  const before = await get(page, path);
  const base = {
    id: "series-review",
    title: "주간 회의",
    day: "2032-04-01",
    time: "09:00",
    minutes: 60,
    repeat: "매주",
    place: "본사",
  };
  await put(page, path, { records: [base], revision: before.revision });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.setFixedTime(new Date("2032-04-08T11:30:00Z"));
    await page.goto("/");
    await button(page, "캘린더").click();
    const day = (d) => page.locator('.month-days [aria-label^="2032-04-' + d + '"]');
    await day("08").click();
    const manage = button(page, "주간 회의 이번 회차 관리");
    const form = page.getByRole("dialog", { name: "이번 회차 관리" });
    await manage.click();
    await form.getByLabel("시작 시간").fill("11:00");
    await form.getByLabel("장소").fill("별관");
    await form.getByLabel("일정 이름").fill("발표 리허설");
    await expect(form.locator(".schedule-preview")).toContainText("겹치는 일정 없음");
    expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await form.screenshot({ path: testInfo.outputPath("occurrence.png") });
    await button(form, "이번만 저장").click();
    await expect(form).toHaveCount(0);
    await expect(day("08")).toHaveAttribute("title", /11:00 발표 리허설/);
    await expect(day("15")).toHaveAttribute("title", /09:00 주간 회의/);
    await expect(page.locator(".day-event")).toContainText("이번만 변경");
    await button(page, "주간 회의 수정").click();
    const series = page.getByRole("dialog", { name: "항목 수정" });
    await expect(series.getByLabel("시작 시간")).toHaveValue("09:00");
    await series.getByLabel("시작 날짜").fill("2032-04-02");
    await button(series, "저장").click();
    await page.locator("dialog.at-confirm").getByRole("button",{name:"취소",exact:true}).click();
    await expect(series).toContainText("변경을 취소");
    await button(series, "닫기").click();
    await manage.click();
    await button(form, "원래 일정 복원").click();
    await expect(day("08")).toHaveAttribute("title", /09:00 주간 회의/);
    await manage.click();
    await button(form, "이날 건너뛰기").click();
    await expect(day("08")).toHaveAttribute("aria-label", /일정 0개/);
    await button(page, "달력 다음 주").click();
    await expect(day("15")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".day-event")).toContainText("주간 회의");
    await button(page, "달력 이전 주").click();
    await expect(day("08")).toHaveAttribute("aria-pressed", "true");
    await button(page, "주간 회의 이날 복원").click();
    await expect(day("08")).toHaveAttribute("aria-label", /일정 1개/);
    expect((await get(page, path)).records).toEqual([base]);
  } finally {
    await put(page, path, { records: before.records, revision: (await get(page, path)).revision });
  }
});

test("workspace review protects a concurrent wiki edit, history, an extra record and undo", async ({
  page,
}, testInfo) => {
  const path = "workspace/wiki";
  const before = await get(page, path);
  const row = { id: "shared", title: "홈서버", section: "일반", body: "작업 전", versions: [] };
  const doc = await put(page, path, { records: [row], revision: before.revision });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?app=wiki");
    await button(page, "홈서버 수정").click();
    const form = page.getByRole("dialog", { name: "항목 수정" });
    await form.getByLabel("본문").fill("내가 추가한 점검 절차");
    await form.getByLabel("문서 이름").fill("홈서버 운영");
    const remote = await put(page, path, {
      records: [
        { ...row, section: "운영", body: "다른 화면에서 적은 절차", versions: ["작업 전"] },
        { ...row, id: "another", title: "네트워크" },
      ],
      revision: doc.revision,
    });
    await button(form, "저장").click();
    const review = form.getByRole("region", { name: "동시 편집 검토" });
    await expect(review).toContainText("운영");
    await expect(review).toContainText("다른 화면에서 적은 절차");
    await expect(button(review, "편집창에 반영")).toBeDisabled();
    await button(review, "본문 내 입력 선택").click();
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
    await button(page, "작성 이어가기").click();
    await expect(button(review, "본문 내 입력 선택")).toHaveAttribute("aria-pressed", "true");
    await form.screenshot({ path: testInfo.outputPath("edit-review.png") });
    expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await button(review, "편집창에 반영").click();
    await expect(form.getByLabel("문서 이름")).toHaveValue("홈서버 운영");
    await expect(form.getByLabel("분류")).toHaveValue("운영");
    await expect(form.getByLabel("본문")).toHaveValue("내가 추가한 점검 절차");
    expect((await get(page, path)).revision).toBe(remote.revision);
    const again = await put(page, path, {
      records: [{ ...remote.records[0], section: "문서" }, remote.records[1]],
      revision: remote.revision,
    });
    await button(form, "저장").click();
    await expect(review).toContainText("문서");
    await button(review, "편집창에 반영").click();
    await button(form, "저장").click();
    await expect(form).toHaveCount(0);
    expect((await get(page, path)).records).toEqual([
      {
        ...again.records[0],
        title: "홈서버 운영",
        body: "내가 추가한 점검 절차",
        versions: ["다른 화면에서 적은 절차", "작업 전"],
      },
      again.records[1],
    ]);
    await button(page.locator(".ws[data-tool=wiki]"), "실행 취소").click();
    await expect.poll(async () => (await get(page, path)).records).toEqual(again.records);
  } finally {
    await put(page, path, { records: before.records, revision: (await get(page, path)).revision });
  }
});
test("workspace review requires explicit copying after another device deletes the record", async ({
  page,
}) => {
  const path = "workspace/wiki";
  const before = await get(page, path);
  const row = { id: "deleted", title: "교체 기록", section: "기록", body: "초안", versions: ["이전 기록"] };
  const doc = await put(page, path, { records: [row], revision: before.revision });
  try {
    await page.goto("/?app=wiki");
    await button(page, "교체 기록 수정").click();
    const form = page.getByRole("dialog", { name: "항목 수정" });
    await form.getByLabel("본문").fill("남길 내용");
    await put(page, path, { records: [], revision: doc.revision });
    await button(form, "저장").click();
    await expect(form).toContainText("삭제됐습니다");
    await button(form, "새 항목으로 전환").click();
    const add = page.getByRole("dialog", { name: "문서 추가" });
    await expect(add.getByLabel("본문")).toHaveValue("남길 내용");
    expect((await get(page, path)).records).toEqual([]);
    await button(add, "저장").click();
    await expect(add).toHaveCount(0);
    const [result] = (await get(page, path)).records;
    expect(result).toMatchObject({ title: row.title, body: "남길 내용", versions: [] });
    expect(result.id).not.toBe(row.id);
  } finally {
    await put(page, path, { records: before.records, revision: (await get(page, path)).revision });
  }
});

test("recent drafts remember incomplete input, cycle with a limit and save once via shortcut", async ({
  page,
}, testInfo) => {
  const path = "workspace/wiki";
  const before = await get(page, path);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?app=wiki");
    const newPage = button(page, "문서 추가");
    const form = page.getByRole("dialog", { name: "문서 추가" });
    const drafts = page.getByRole("group", { name: "닫은 편집창" });
    await newPage.click();
    await button(form, "닫기").click();
    await expect(drafts).toHaveCount(0);
    for (let i = 1; i <= 4; i++) {
      await newPage.click();
      await form.getByLabel("문서 이름").fill("점검 초안 " + i);
      if (i !== 3) await form.getByLabel("본문").fill("메모 " + i + "\n두 번째 줄");
      if (i === 1 || i === 4) await page.mouse.click(8, 8);
      else if (i === 2) await button(form, "닫기").click();
      else await page.keyboard.press("Escape");
      await expect(form).toHaveCount(0);
      await expect(drafts).toContainText("점검 초안 " + i);
    }
    expect((await get(page, path)).revision).toBe(before.revision);
    await expect(drafts).toContainText("3개");
    expect(await drafts.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await drafts.screenshot({ path: testInfo.outputPath("draft-recovery.png") });
    await button(drafts, "다음 초안").click();
    await expect(drafts).toContainText("점검 초안 3");
    await button(drafts, "작성 이어가기").click();
    await expect(form.getByLabel("문서 이름")).toHaveValue("점검 초안 3");
    await expect(form.getByLabel("본문")).toHaveValue("");
    await button(form, "닫기").click();
    await button(drafts, "초안 지우기").click();
    await expect(drafts).toContainText("점검 초안 2");
    await button(drafts, "작성 이어가기").click();
    await expect(form.getByLabel("본문")).toHaveValue("메모 2\n두 번째 줄");
    await form
      .getByLabel("본문")
      .dispatchEvent("keydown", { key: "Enter", ctrlKey: true, isComposing: true, bubbles: true });
    await expect(form).toBeVisible();
    await form.getByLabel("본문").press("Control+Enter");
    await expect(form).toHaveCount(0);
    const doc = await get(page, path);
    expect(doc.records.length).toBe(before.records.length + 1);
    expect(doc.records[0]).toMatchObject({ title: "점검 초안 2", body: "메모 2\n두 번째 줄" });
    await expect(drafts).toContainText("점검 초안 4");
    await page.reload();
    await expect(newPage).toBeVisible();
    await expect(drafts).toHaveCount(0);
  } finally {
    await put(page, path, { records: before.records, revision: (await get(page, path)).revision });
  }
});

test("formula builder preserves ratios through moving and removing cells, then reloads the card", async ({
  page,
}, testInfo) => {
  const layout = "dashboard/layout",
    home = "dashboard/bookmarks";
  const before = await get(page, layout),
    grid = await get(page, home);
  try {
    await page.goto("/?edit=1");
    const editor = page.locator("dialog.canvas-editor");
    await button(page, "북마크에 배치").click();
    await button(page, "커스텀 위젯 만들기").click();
    await editor.getByLabel("위젯 이름").fill("사용 비율 확인");
    await button(editor, "텍스트 추가").click();
    await editor.getByLabel("텍스트 내용").fill("홈 lab");
    for (const [title, n] of [
      ["사용량", "20"],
      ["전체 용량", "80"],
    ]) {
      await button(editor, "숫자 추가").click();
      await editor.getByLabel("표시 이름").fill(title);
      await editor.getByLabel("표시 값").fill(n);
    }
    await button(editor, "계산식 추가").click();
    await editor.getByLabel("표시 이름").fill("사용률");
    const input = editor.getByLabel("계산식", { exact: true });
    await expect(input).toHaveValue("B + C");
    await input.fill(" / C * 100");
    await input.press("Home");
    await button(editor, "B 사용량 넣기").click();
    await expect(input).toHaveValue("B / C * 100");
    const result = editor.locator(".canvas-cell").filter({ hasText: "사용률" });
    await expect(result).toContainText("25");
    await button(editor, "사용량 편집").click();
    await button(editor, "항목 뒤로").click();
    await expect(editor.locator(".canvas-reference-note")).toContainText("참조");
    await expect(result).toContainText("25");
    await button(editor, "항목 삭제").click();
    await expect(editor.locator(".canvas-reference-note")).toContainText("사용률");
    await button(editor, "항목 뒤로").click();
    await expect(editor.locator(".canvas-reference-note")).toContainText("앞에");
    await button(editor, "메모 편집").click();
    await button(editor, "항목 삭제").click();
    await expect(result).toContainText("25");
    await button(editor, "사용률 편집").click();
    await expect(input).toHaveValue("B / A * 100");
    await editor.locator(".formula-editor").screenshot({ path: testInfo.outputPath("formula-links.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await editor.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await button(editor, "저장하고 북마크에 추가").click();
    await expect(editor).toHaveCount(0);
    const actual = (await get(page, layout)).widgets.find((w) => w.title === "사용 비율 확인");
    expect(actual.config.blocks[2].content).toBe("B / A * 100");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.locator(".home-tile .canvas-cell").filter({ hasText: "사용률" })).toContainText("25");
  } finally {
    const current = await get(page, home);
    if (current.revision !== grid.revision)
      await put(page, home, { revision: current.revision, tiles: grid.tiles });
    const saved = await get(page, layout);
    if (saved.revision !== before.revision)
      await put(page, layout, { widgets: before.widgets, revision: saved.revision });
  }
});

test("widget edit history restores a replacement on mobile, redoes deletion and branches without saving", async ({
  page,
}, testInfo) => {
  const layout = "dashboard/layout";
  const before = await get(page, layout);
  await page.goto("/?edit=1");
  await button(page, "북마크에 배치").click();
  await button(page, "커스텀 위젯 만들기").click();
  const editor = page.locator("dialog.canvas-editor");
  const undo = button(editor, "위젯 편집 실행 취소"),
    redo = button(editor, "위젯 편집 다시 실행");
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
  const title = editor.getByLabel("위젯 이름");
  await title.pressSequentially("ABC");
  await undo.click();
  await expect(title).toHaveValue("");
  await redo.click();
  await expect(title).toHaveValue("ABC");
  await button(editor, "숫자 추가").click();
  await editor.getByLabel("표시 값").fill("12");
  await button(editor, "계산식 추가").click();
  const grid = editor.locator(".canvas-grid");
  await expect(grid).toContainText("24");
  await button(editor, "항목 삭제").click();
  await expect(grid.locator(".canvas-cell")).toHaveCount(1);
  await button(editor, "항목 복제").press("Control+z");
  await expect(grid).toContainText("24");
  await button(editor, "항목 복제").press("Control+Shift+z");
  await expect(grid.locator(".canvas-cell")).toHaveCount(1);
  await undo.click();
  for (let i = 0; i < 4; i++) await button(editor, "숫자 추가").click();
  await editor.getByLabel("표시 이름").fill("온도");
  await editor.getByLabel("표시 값").fill("18");
  await editor.getByLabel("선택한 항목 교체").selectOption("text");
  await expect(editor.getByLabel("텍스트 내용")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await undo.click();
  await expect(editor.getByLabel("표시 이름")).toHaveValue("온도");
  await expect(editor.getByLabel("표시 값")).toHaveValue("18");
  await expect(redo).toBeEnabled();
  await editor
    .locator(".canvas-line")
    .first()
    .screenshot({ path: testInfo.outputPath("widget-history.png") });
  expect(await editor.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await button(editor, "3열").click();
  await expect(redo).toBeDisabled();
  await undo.click();
  await expect(button(editor, "2열")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  expect((await get(page, layout)).revision).toBe(before.revision);
});

test("mobile widget swipes track the finger while taps still open details and vertical drags scroll", async ({
  page,
}) => {
  const layout = "dashboard/layout",
    home = "dashboard/bookmarks";
  const before = await get(page, layout),
    grid = await get(page, home);
  try {
    const rows = Array.from({ length: 3 }, (_, i) => ({
      title: "터치 카드 " + (i + 1),
      widget_type: "custom.canvas",
      layout: { x: 0, y: 4 * i, w: 6, h: 4 },
      config: { blocks: [{ kind: "number", label: "방문", amount: 12 + i }] },
    }));
    const next = await put(page, layout, { ...before, widgets: [...before.widgets, ...rows] });
    const tiles = rows.map((r) => ({
      ...r.layout,
      i: "widget-" + next.widgets.find((w) => w.title === r.title).id,
    }));
    await put(page, home, { revision: grid.revision, tiles });
    await page.setViewportSize({ width: 390, height: 640 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    await page.goto("/");
    const heading = page.locator(".startpage-content:not([inert]) .startpage-heading h1");
    const panel = page.locator(".startpage-panel");
    const trigger = button(page, "터치 카드 1 상세 보기");
    await expect(trigger).toBeVisible();
    const initial = await heading.textContent();
    const touch = async (type, x, y) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    async function start() {
      await trigger.scrollIntoViewIfNeeded();
      const box = await trigger.boundingBox();
      const x = box.x + box.width * 0.8,
        y = box.y + box.height * 0.5;
      await touch("touchStart", x, y);
      return { x, y };
    }
    const { x, y } = await start();
    for (const offset of [16, 42, 80, 110]) await touch("touchMove", x - offset, y);
    await expect(panel).toHaveAttribute("data-swiping", "next", { timeout: 2000 });
    await expect.poll(() => panel.evaluate((el) => parseFloat(el.style.getPropertyValue("--swipe")))).toBeCloseTo(
      -110,
      0,
    );
    await touch("touchEnd");
    await expect(heading).not.toHaveText(initial);
    await expect(page.getByRole("dialog", { name: "터치 카드 1 상세 정보" })).toHaveCount(0);
    await expect(panel.locator(".startpage-content[inert]")).toHaveCount(0);
    const moved = await heading.textContent();
    const pt = await start();
    // A tap during momentum scrolling stops the scroll instead of opening the card.
    const scroll = await trigger.evaluateHandle(el => ({
      finished: new Promise(resolve => {
        function onEnd(event) {
          if (!event.target.contains(el)) return;
          el.ownerDocument.removeEventListener("scrollend", onEnd, true);
          resolve();
        }
        el.ownerDocument.addEventListener("scrollend", onEnd, true);
      }),
    }));
    for (const offset of [24, 48, 94, 116]) await touch("touchMove", pt.x, pt.y - offset);
    await touch("touchEnd");
    await scroll.evaluate(state => state.finished);
    await scroll.dispose();
    await expect(heading).toHaveText(moved);
    await expect(panel).not.toHaveAttribute("data-swiping", "next");
    await expect.poll(() => trigger.evaluate((el) => el.getBoundingClientRect().y)).toBeLessThan(pt.y - 82);
    const tap = await start();
    await touch("touchEnd", tap.x, tap.y);
    await expect(page.getByRole("dialog", { name: "터치 카드 1 상세 정보" })).toBeVisible();
    await expect(heading).toHaveText(moved);
  } finally {
    const current = await get(page, home);
    if (current.revision !== grid.revision)
      await put(page, home, { revision: current.revision, tiles: grid.tiles });
    const saved = await get(page, layout);
    if (saved.revision !== before.revision)
      await put(page, layout, { widgets: before.widgets, revision: saved.revision });
  }
});

test("widget internal tabs rename all references, merge with undo and navigate inside bookmarks", async ({
  page,
}, testInfo) => {
  const layout = "dashboard/layout",
    home = "dashboard/bookmarks";
  const before = await get(page, layout),
    grid = await get(page, home);
  try {
    if (grid.tiles.length) await put(page, home, { revision: grid.revision, tiles: [] });
    await page.goto("/?edit=1");
    await button(page, "북마크에 배치").click();
    await button(page, "커스텀 위젯 만들기").click();
    const editor = page.locator("dialog.canvas-editor");
    await editor.getByLabel("위젯 이름").fill("장비 요약");
    async function add(label) {
      await button(editor, "숫자 추가").click();
      await editor.getByLabel("표시 이름").fill(label);
    }
    await add("홈 요약");
    await add("백업 상태");
    await editor.locator(".canvas-options summary").click();
    await button(editor, "새 탭").click();
    await editor.getByLabel("새 탭 이름").fill("점검");
    await button(editor, "탭 만들기").click();
    await add("저장소");
    await expect(editor.getByLabel("이 항목의 탭")).toHaveValue("점검");
    await button(editor, "홈 요약 편집").click();
    await editor.getByLabel("이동할 탭").selectOption("점검");
    await button(editor, "백업 상태 편집").click();
    await button(editor, "이름 변경").click();
    await editor.getByLabel("변경할 탭 이름").fill("기본");
    await expect(button(editor, "이름 적용")).toBeDisabled();
    await editor.getByLabel("변경할 탭 이름").fill("서버 현황");
    await button(editor, "이름 적용").click();
    await expect(editor.locator(".canvas-page-badge")).toHaveText(["기본", "서버 현황", "서버 현황"]);
    await button(editor, "탭 합치기").click();
    await button(editor, "합치기 적용").click();
    await expect(editor.locator(".canvas-page-badge")).toHaveCount(0);
    await button(editor, "위젯 편집 실행 취소").click();
    await expect(editor.locator(".canvas-page-badge")).toHaveCount(3);
    await button(editor, "홈 요약 편집").click();
    await expect(editor.getByLabel("이동할 탭")).toHaveValue("서버 현황");
    await page.setViewportSize({ width: 390, height: 844 });
    await editor.locator(".canvas-pages").screenshot({ path: testInfo.outputPath("widget-pages.png") });
    expect(await editor.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await button(editor, "저장하고 북마크에 추가").click();
    await expect(editor).toHaveCount(0);
    const actual = (await get(page, layout)).widgets.find((w) => w.title === "장비 요약");
    expect(actual.config.blocks[0].jump).toBe("서버 현황");
    expect(actual.config.blocks.slice(1).map((b) => b.page)).toEqual(["서버 현황", "서버 현황"]);
    await page.goto("/");
    const card = page.locator(".home-tile .canvas-grid");
    await expect(button(card, "기본")).toHaveAttribute("aria-pressed", "true");
    await button(card, "서버 현황 →").click();
    await expect(card).toContainText("백업 상태");
    await expect(card).toContainText("저장소");
    await expect(button(card, "서버 현황")).toHaveAttribute("aria-pressed", "true");
    await button(card, "기본").click();
    await expect(card).toContainText("홈 요약");
    await expect(page.getByRole("dialog", { name: "장비 요약 상세 정보" })).toHaveCount(0);
  } finally {
    const current = await get(page, home);
    if (current.revision !== grid.revision)
      await put(page, home, { revision: current.revision, tiles: grid.tiles });
    const saved = await get(page, layout);
    if (saved.revision !== before.revision)
      await put(page, layout, { widgets: before.widgets, revision: saved.revision });
  }
});

test("reading queue searches, sorts, handles stale selection, restores only chosen links in order", async ({
  page,
}, testInfo) => {
  const { tabs } = await get(page, "portal");
  const before = await get(page, "today");
  const initial = new Set(before.saved);
  const [a, b, c, d] = tabs[0].categories.flatMap((c) => c.links).filter((l) => !initial.has(l.id));
  const path = "today/later/";
  try {
    for (const l of [a, b, c]) await put(page, path + l.id, {});
    const doc = await get(page, "today");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await button(page, "캘린더").click();
    await button(page, "나중에 보기 목록 열기").click();
    const area = page.locator(".today-workspace.single");
    const items = area.locator(".entry.reading");
    const term = area.getByLabel("나중에 보기 검색");
    await expect(items.first()).toHaveAttribute("data-bookmark-id", c.id);
    await area.getByLabel("나중에 보기 정렬").selectOption("oldest");
    await expect(items.last()).toHaveAttribute("data-bookmark-id", c.id);
    await term.fill("invalid-string-for-empty-results");
    await expect(area).toContainText("일치하는 링크가 없습니다");
    await term.fill(tabs[0].name + " " + a.name);
    await expect(area.locator('[data-bookmark-id="' + a.id + '"]')).toBeVisible();
    await term.fill(tabs[0].name);
    await button(area, "여러 개 선택").click();
    await button(area, "결과 전체 선택").click();
    await expect(button(area, "3개 읽음 처리")).toBeEnabled();
    await page.route(
      "**/api/today/later/read",
      async (route) => {
        await put(page, path + d.id, {});
        await route.continue();
      },
      { times: 1 },
    );
    const first = page.waitForResponse(
      (res) => res.url().endsWith("/today/later/read") && res.request().method() === "POST",
    );
    await button(area, "3개 읽음 처리").click();
    expect((await first).status()).toBe(409);
    await expect(items).toHaveCount(4);
    await expect(button(area, "0개 읽음 처리")).toBeDisabled();
    const updated = await get(page, "today");
    expect(updated.saved).toEqual([d.id, ...doc.saved]);
    for (const l of [a, c]) await area.locator('[data-bookmark-id="' + l.id + '"] input').check();
    expect(await area.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await area
      .locator("section")
      .first()
      .screenshot({ path: testInfo.outputPath("reading-queue.png") });
    await button(area, "2개 읽음 처리").click();
    await expect(items).toHaveCount(2);
    expect((await get(page, "today")).saved).toEqual([d.id, b.id, ...before.saved]);
    await button(area, "읽음 처리 실행 취소").click();
    await expect(items).toHaveCount(4);
    expect((await get(page, "today")).saved).toEqual(updated.saved);
    await expect(area.getByLabel("나중에 보기 정렬")).toHaveValue("oldest");
    await page.reload();
    await expect.poll(async () => (await get(page, "today")).saved).toEqual(updated.saved);
  } finally {
    for (const l of [a, b, c, d]) if (l) await page.request.delete("/api/" + path + l.id, { headers });
  }
});

test.beforeEach(async ({page},info)=>{if(info.title.startsWith("desk journey"))page.setDefaultTimeout(9000)})
const readDesk = async (page) => (await get(page, "hub/desk")).prefs;
const restoreDesk = async (page, before) =>
  put(page, "hub/desk", { ...before, revision: (await readDesk(page)).revision });
async function deskSection(page, area, title) {
  const hub = page.locator("dialog.hub-center");
  if (!(await hub.isVisible())) await button(page, "독 센터").click();
  await button(hub.locator("nav"), area).click();
  const target = hub.locator("summary").filter({ hasText: title }).first();
  await target.click();
  return target.locator("..");
}
test("desk journey mobile smart lists, reminders and calendar command", async ({ page }, info) => {
  const before = await readDesk(page),
    doc = await storage(page, "calendar");
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await button(page, "스마트 목록").click();
    const modal = page.getByRole("dialog", { name: "북마크 모음" });
    await modal.getByLabel("목록 이름").fill("늘 보는 서버");
    await modal.getByLabel("최소 방문 횟수").fill("3");
    await button(modal, "조건 저장").click();
    await expect
      .poll(async () => Object.values((await readDesk(page)).groups).some((g) => g.visits === 3))
      .toBeTruthy();
    await button(modal, "임시 링크").click();
    await modal.getByLabel("제목").fill("테스트 문서");
    await modal.getByLabel("웹 주소").fill("https://example.test/docs");
    await button(modal, "임시 링크 추가").click();
    await expect(modal.getByRole("link", { name: "테스트 문서" })).toBeVisible();
    await button(modal, "리마인더").click();
    await modal.getByLabel("연결할 북마크").selectOption({ index: 1 });
    await button(modal, "리마인더 예약").click();
    await expect(button(modal, "예약 취소").last()).toBeVisible();
    await page.screenshot({ path: info.outputPath("desk-reminder.png") });
    expect(await modal.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(3);
    await page.mouse.click(2, 2);
    await expect(modal).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await button(page, "검색 열기").click();
    const input = page.getByLabel("검색어", { exact: true });
    await input.fill("2098-11-05 오후 3시 서버 점검");
    await expect(page.locator(".dk-command")).toContainText("15:00");
    await input.press("Enter");
    await expect(input).toHaveCount(0);
    await expect
      .poll(async () =>
        (await storage(page, "calendar")).records.some((r) => r.day === "2098-11-05" && r.time === "15:00"),
      )
      .toBeTruthy();
    await button(page, "검색 열기").click();
    await input.fill("30분 뒤 휴식");
    await input.press("Enter");
    await expect
      .poll(async () => Object.values((await readDesk(page)).reminders).some((r) => r.label === "휴식"))
      .toBeTruthy();
  } finally {
    await restoreDesk(page, before);
    await put(page, "workspace/calendar", { ...doc, revision: (await storage(page, "calendar")).revision });
  }
});
test("desk journey task dependencies, time blocks, meeting and weekly report", async ({ page }, info) => {
  const before = await readDesk(page),
    doc = await storage(page, "calendar"),
    created = [];
  try {
    for (const name of ["준비 자료 모으기", "브리핑 작성"]) {
      const res = await page.request.post("/api/today/tasks", { headers, data: { name } });
      created.push((await res.json()).tasks.find((t) => t.name === name).id);
    }
    await page.goto("/");
    await button(page, "캘린더").click();
    await button(page, "할 일 목록 열기").click();
    await button(page, "브리핑 작성 반복 · 선행 작업").click();
    const modal = page.locator("dialog.dk-sheet");
    await modal.getByLabel("반복 주기").selectOption("month");
    await modal.getByLabel("준비 자료 모으기").check();
    await button(modal, "규칙 저장").click();
    await expect(page.getByRole("checkbox", { name: "브리핑 작성" })).toBeDisabled();
    await page.getByText("시간 블록 배치", { exact: true }).click();
    const block = page.locator(".dk-block");
    await block.getByRole("combobox", { name: "할 일", exact: true }).selectOption(created[0]);
    await block.getByLabel("블록 날짜").fill("2098-11-10");
    await button(block, "09:00").click();
    await expect(block).toContainText("등록됨");
    const waiting = page.locator(".entry.task .task-waiting").filter({ hasText:"준비 자료 모으기" });
    await expect(waiting).toBeVisible();
    await expect(page.getByRole("checkbox",{name:"브리핑 작성",exact:true})).toHaveCSS("opacity","0");
    const prerequisite=page.getByRole("checkbox",{name:"준비 자료 모으기",exact:true});
    await prerequisite.scrollIntoViewIfNeeded();
    expect(await prerequisite.evaluate(input=>{
      const a=input.getBoundingClientRect(), b=input.nextElementSibling.getBoundingClientRect();
      return Math.abs(a.x-b.x)<3 && Math.abs(a.y-b.y)<3;
    })).toBe(true);
    await prerequisite.click();
    await expect(prerequisite).toBeChecked();
    await expect(waiting).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: "브리핑 작성" })).toBeEnabled();
    const report = await deskSection(page, "세션", "주간 리포트");
    await expect(report).toContainText("준비 자료 모으기");
    await button(report, "AI 주간 회고").click();
    await expect(page.getByLabel("직접 첨부")).toHaveValue(/준비 자료 모으기/);
    const meeting = (await storage(page, "calendar")).records.find((r) => r.day === "2098-11-10");
    await page.goto("/?app=calendar&day=2098-11-10&record=" + meeting.id);
    await button(page, "준비 자료 모으기 회의 준비").click();
    await modal.getByLabel("회의 메모").fill("논의 순서 정리");
    await modal.getByText(/북마크 선택/).click();
    await modal.locator("input[type=checkbox]").first().check();
    await modal.screenshot({ path: info.outputPath("desk-meeting.png") });
    await button(modal, "준비 내용 저장").click();
    await expect
      .poll(async () =>
        Object.values((await readDesk(page)).meetings).some(
          (m) => m.notes === "논의 순서 정리" && m.links.length === 1,
        ),
      )
      .toBeTruthy();
  } finally {
    for (const key of created) await page.request.delete("/api/today/tasks/" + key, { headers });
    await restoreDesk(page, before);
    await put(page, "workspace/calendar", { ...doc, revision: (await storage(page, "calendar")).revision });
  }
});
test("desk journey operations measurements, TLS, expenses, log and alert groups", async ({ page }, info) => {
  const before = await readDesk(page),
    now = Math.floor(Date.now() / 1000);
  try {
    await page.route("**/api/hub/feed", async (route) => {
      const response = await route.fetch(),
        feed = await response.json();
      feed.services.unshift({ id: "deskserver", name: "테스트 스토리지", provider: "glances" });
      feed.events.unshift(
        ...[0, 1].map((i) => ({
          at: now - i * 10,
          kind: "alarm",
          message: "테스트 스토리지 · 경고 " + i,
          id: "warn" + i,
        })),
      );
      await route.fulfill({ response, json: feed });
    });
    await page.route("**/api/hub/observations", (route) =>
      route.fulfill({
        json: {
          probes: {},
          calendar: {},
          series: {
            deskserver: Array.from({ length: 13 }, (_, i) => [
              now - (12 - i) * 3600,
              { storage: 30 + i, cpu: i === 12 ? 92 : 8 + (i % 2) },
            ]),
          },
        },
      }),
    );
    await page.route("**/api/hub/desk/certificate/deskserver", (route) =>
      route.fulfill({ json: { host: "sample.test", days: 40, expires: now + 40 * 86400 } }),
    );
    await page.goto("/");
    const box = await deskSection(page, "운영", "지표 분석과 장애 전후 비교");
    await expect(box).toContainText("평소 범위를 벗어난 지표");
    await box.getByText(/저장 공간 고갈/).click();
    await expect(box).toContainText("일 후 도달 예상");
    await box.getByLabel("그래프 메모").fill("인덱스 변경");
    await button(box, "기준 시각에 기록").click();
    await expect(box).toContainText("인덱스 변경");
    await box
      .getByText("장애 전후 비교", { exact: true })
      .evaluate((e) => e.scrollIntoView({ block: "start" }));
    await page.locator("dialog.hub-center").screenshot({ path: info.outputPath("desk-metrics.png") });
    const cost = await deskSection(page, "운영", "인프라 비용");
    await button(cost, "비용 설정 저장").click();
    await expect(cost).toContainText("5,400원");
    const tls = await deskSection(page, "운영", "HTTPS 인증서 만료");
    await button(tls, "인증서 확인").first().click();
    await button(tls, "만료 알림 예약").click();
    await expect(tls).toContainText("알림 취소");
    await page.keyboard.press("Escape");
    await button(page, "알림 센터").click();
    if (!before.bundle) await button(page, "관련 알림 묶기").click();
    await expect(page.locator("dialog.hub-center")).toContainText("관련 알림 2개");
  } finally {
    await restoreDesk(page, before);
  }
});

test("desk journey linked server widgets, in-dock history and rewind", async ({ page }, info) => {
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks",
    layout = await get(page, path),
    home = await get(page, grid),
    before = await readDesk(page),
    url = "/api/integrations/proxmox",
    ids = [];
  try {
    for (const n of [1, 2]) {
      const r = await page.request.post(url, {
        headers,
        data: {
          name: "실습 " + n,
          base_url: "https://mock" + n + ".example.test:8006",
          token_id: "dock@pve!portal",
          token: "fixture-only-token",
          controls: false,
        },
      });
      expect(r.ok(), await r.text()).toBeTruthy();
      ids.push((await r.json()).id);
    }
    await page.route("**/api/integrations/proxmox/*/refresh**", (route) => {
      const first = route.request().url().includes(ids[0]);
      return route.fulfill({
        json: {
          config: { name: "실습", enabled: true },
          checked_at: Date.now() / 1000,
          error: "",
          data: {
            summary: { cpu: first ? 20 : 80, memory: first ? 31 : 63, storage: 52 },
            nodes: [],
            guests: [],
          },
        },
      });
    });
    const widgets = ["cpu", "memory"].map((kind, i) => ({
      title: "측정 " + kind,
      widget_type: "proxmox." + kind,
      integration_id: ids[0],
      layout: { x: i * 6, y: 0, w: 6, h: 3 },
      config: {},
    }));
    const result = await put(page, path, { ...layout, widgets: [...layout.widgets, ...widgets] });
    const keys = widgets.map((w) => result.widgets.find((v) => v.title === w.title).id);
    await put(page, grid, {
      revision: home.revision,
      tiles: keys.map((k, j) => ({ i: "widget-" + k, x: j * 6, y: 0, w: 6, h: 4 })),
    });
    await put(page, "hub/desk", { ...before, sync: Object.fromEntries(keys.map((k) => [k, "운영실"])) });
    await page.goto("/");
    const tiles = page.locator(".home-tile");
    await expect(tiles.first()).toContainText("20%");
    await tiles.first().getByLabel("운영실 연결 전환").selectOption(ids[1]);
    await expect(tiles.first()).toContainText("80%");
    await expect(tiles.last()).toContainText("63%");
    await button(page, "측정 cpu 위젯 상세").click();
    await button(page, "연관 기록").click();
    await expect(page.locator(".pd-body")).toContainText("같은 서버");
    await page.keyboard.press("Escape");
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith("dock:widget-history:"));
      const cache = JSON.parse(localStorage.getItem(key));
      for (const row of Object.values(cache))
        row.unshift([Math.floor(Date.now() / 1000) - 21670, { cpu: 44, memory: 36, storage: 52 }]);
      localStorage.setItem(key, JSON.stringify(cache));
    });
    await button(page, "시점 되감기").click();
    await button(page, "6시간 전").click();
    await expect(page.locator(".home-tile .dk-past")).toHaveCount(2);
    await expect(tiles.first()).not.toContainText("80%");
    await expect(tiles.first()).toContainText("44%");
    await expect(tiles.last()).toContainText("36%");
    await page.screenshot({ path: info.outputPath("desk-rewind.png") });
    await button(page, "24시간 전").click();
    await expect(tiles.last()).toContainText("기록 없음");
    await page.mouse.click(2, 2);
    await expect(page.locator(".dk-slider")).toHaveCount(0);
    await button(page, "시점 되감기").click();
    await button(page, "실시간").click();
    await expect(tiles.first()).toContainText("80%");
  } finally {
    await restoreDesk(page, before);
    await put(page, grid, { ...home, revision: (await get(page, grid)).revision });
    await put(page, path, { ...layout, revision: (await get(page, path)).revision });
    for (const id of ids) await page.request.delete(url + "/" + id, { headers });
  }
});
test("desk journey Jellyfin queue with LRC seeking, AB loop and context mix", async ({ page }, info) => {
  const before = await readDesk(page);
  // Reproduce the delayed service list that left the selected id empty.
  const feedGate = Promise.withResolvers();
  try {
    await page.route("**/api/hub/feed", async (route) => {
      await feedGate.promise;
      const response = await route.fetch(),
        feed = await response.json();
      feed.services.unshift({ id: "jelly", name: "우리 집", provider: "jellyfin" });
      await route.fulfill({ response, json: feed });
    });
    await page.route("https://i.ytimg.com/**", (r) => r.abort());
    await page.route("**/api/hub/desk/audio/jelly", (r) =>
      r.fulfill({
        json: [{ id: "jf:jelly:abc", title: "연주 테스트", artist: "테스트", genre: "Jellyfin" }],
      }),
    );
    const audio = Buffer.alloc(44 + 8000 * 12, 128);
    audio.write("RIFF");
    audio.writeUInt32LE(audio.length - 8, 4);
    audio.write("WAVEfmt ", 8);
    audio.writeUInt32LE(16, 16);
    audio.writeUInt16LE(1, 20);
    audio.writeUInt16LE(1, 22);
    audio.writeUInt32LE(8000, 24);
    audio.writeUInt32LE(8000, 28);
    audio.writeUInt16LE(1, 32);
    audio.writeUInt16LE(8, 34);
    audio.write("data", 36);
    audio.writeUInt32LE(audio.length - 44, 40);
    await page.route("**/api/hub/desk/audio/jelly/abc", (r) => {
      const range = r.request().headers().range,
        offset = Number(range?.match(/bytes=(\d+)/)?.[1] || 0);
      return r.fulfill({
        status: range ? 206 : 200,
        headers: {
          "Accept-Ranges": "bytes",
          ...(range
            ? { "Content-Range": "bytes " + offset + "-" + (audio.length - 1) + "/" + audio.length }
            : {}),
        },
        contentType: "audio/wav",
        body: audio.subarray(offset),
      });
    });
    await page.goto("/?app=music");
    const open = button(page, "음악 보관함과 가사"),
      modal = page.locator("dialog.dk-sheet");
    await open.click();
    await expect(modal).toContainText("Jellyfin을 연결하면");
    feedGate.resolve();
    await modal.getByPlaceholder("곡이나 가수 검색").fill("연주");
    await button(modal, "음악 검색").click();
    await button(modal, "재생").click();
    const player = page.locator(".music-local audio");
    await expect(player).toHaveAttribute("src", /audio\/jelly\/abc/);
    await expect.poll(() => player.evaluate((e) => e.readyState)).toBeGreaterThan(1);
    await player.evaluate((e) => {
      e.pause();
      e.currentTime = 1;
    });
    await open.click();
    await modal.getByLabel("시간 태그가 있는 가사").fill("[00:00] 준비\n[00:02] 시작\n[00:06] 반복");
    await modal.locator("button").filter({ hasText: "A 시작" }).click();
    await button(modal, "반복").click();
    await expect(button(modal, "반복")).toHaveAttribute("aria-pressed", "true");
    await modal.locator("button").filter({ hasText: "B 반복" }).click();
    await expect.poll(() => player.evaluate((e) => e.currentTime)).toBeLessThan(2);
    await expect(button(modal, "준비")).toHaveAttribute("aria-pressed", "true");
    await modal.screenshot({ path: info.outputPath("desk-player.png") });
    await button(modal, "상황별 목록").click();
    await modal.getByLabel("재생목록 이름").fill("오전 작업");
    await modal.locator("button").filter({ hasText: "현재 목록 저장" }).click();
    await expect(modal).toContainText("오전 작업 재생");
  } finally {
    feedGate.resolve();
    await restoreDesk(page, before);
  }
});

test("desk journey AI proposals use chosen sources, need review, move only selected items and open drafts", async ({
  page,
}, info) => {
  const ai = await get(page, "hub/ai");
  const link = (await get(page, "portal")).tabs[0].categories[0].links[0];
  const original = (await get(page, "portal")).tabs[0].categories[0];
  const target = (await get(page, "portal")).tabs[0].categories[1];
  const sent = [];
  let undo = "";
  try {
    await page.route("**/api/hub/feed", async (route) => {
      const response = await route.fetch(),
        feed = await response.json();
      feed.services.unshift(
        { id: "model", provider: "ollama", name: "연습 모델" },
        { id: "monitor", provider: "glances", name: "운영 NAS" },
      );
      await route.fulfill({ response, json: feed });
    });
    await page.route("**/api/hub/ai", (r) =>
      r.fulfill({
        json: {
          ...ai,
          settings: {
            ...ai.settings,
            scopes: ["events", "bookmarks", "servers", "tasks"],
            server: "model",
            model: "model-a",
          },
        },
      }),
    );
    await page.route("**/api/hub/remote/model", (r) => r.fulfill({ json: { items: ["model-a"] } }));
    await page.route("**/api/hub/ai/search", (r) =>
      r.fulfill({
        json: {
          engine: "keyword",
          items: [{ app: "bookmark", id: link.id, title: link.name, snippet: "개인 문서의 출처" }],
        },
      }),
    );
    await page.route("**/api/hub/ai/ask", (r) => {
      const body = r.request().postDataJSON();
      sent.push(body);
      const text =
        body.mode === "organize"
          ? JSON.stringify({
              moves: [
                { bookmark: 1, category: 2, reason: "테스트 분류" },
                { bookmark: 999, category: 2 },
                { bookmark: 1, category: 3 },
              ],
            })
          : body.mode === "flow"
            ? JSON.stringify({ name: "점검 알림", nodes: [{ kind: "alert", text: "확인" }] })
            : "검토 결과 [1]";
      return r.fulfill({ json: { text, usage: { input: 10, output: 5, cost: null } } });
    });
    await page.goto("/");
    const panel = page.locator("dialog.hub-center");
    const section = await deskSection(page, "북마크", "AI 북마크 정리");
    await button(section, "AI 분류 제안 받기").click();
    await expect(page.getByLabel("직접 첨부")).toHaveValue(/categories/);
    expect(sent).toHaveLength(0);
    await button(panel, "연습 모델에 전송").click();
    const apply = button(panel, "선택한 항목 이동");
    await expect(apply).toBeDisabled();
    await panel.getByRole("checkbox", { name: /테스트 분류/ }).check();
    await panel.locator(".nova-answer").screenshot({ path: info.outputPath("desk-moves.png") });
    const response = page.waitForResponse((r) => r.url().endsWith("bookmark-tools/bulk"));
    await apply.click();
    undo = (await (await response).json()).undo_id;
    await expect(panel).toContainText("이동 완료");
    expect(
      (await get(page, "portal")).tabs[0].categories
        .find((c) => c.id === target.id)
        .links.some((l) => l.id === link.id),
    ).toBeTruthy();
    const know = await deskSection(page, "자료", "AI 개인 지식 검색");
    await know.getByPlaceholder("내 자료에 질문하기").fill("문서 위치");
    await button(know, "북마크").click();
    await button(know, "개인 자료 검색").click();
    await expect(know.getByRole("link", { name: "원문" })).toHaveAttribute("href", link.url);
    await know.getByText(/선택한 1개로 답변 준비/).click();
    await button(panel, "연습 모델에 전송").click();
    await expect(panel.locator(".nova-answer")).toContainText("검토 결과");
    expect(sent.at(-1).context).toContain("개인 문서의 출처");
    const incident = await deskSection(page, "운영", "AI 장애 분석");
    await incident.getByRole("checkbox", { name: /운영 NAS/ }).check();
    await incident.getByPlaceholder(/민감한 정보/).fill("샘플 로그");
    await button(incident, "AI 장애 분석 준비").click();
    await expect(page.getByLabel("직접 첨부")).toHaveValue(/샘플 로그/);
    await button(panel, "연습 모델에 전송").click();
    await expect(panel.locator(".nova-answer")).toContainText("검토 결과");
    expect(sent.at(-1).mode).toBe("report");
    const auto = await deskSection(page, "자동화", "문장으로 자동화 만들기");
    await auto.locator("textarea").fill("점검 알림 생성");
    await button(auto, "자동화 초안 만들기").click();
    await button(panel, "연습 모델에 전송").click();
    await button(panel, "편집기에서 검토").click();
    await expect(panel).toContainText("흐름");
  } finally {
    if (undo) {
      const restored = await page.request.post("/api/trash/" + undo + "/restore", { headers });
      expect(restored.ok()).toBeTruthy();
    }
    expect(
      (await get(page, "portal")).tabs[0].categories
        .find((c) => c.id === original.id)
        .links.some((l) => l.id === link.id),
    ).toBeTruthy();
  }
});

test("pinned checklist · edit from the dock, retain unsaved changes across diagnostics and share progress",async({page})=>{
  const dashboard="dashboard/layout", grid="dashboard/bookmarks";
  const previous=await get(page,dashboard), layout=await get(page,grid);
  const title="회의실 예약 준비";
  try {
    await page.goto("/");
    await button(page,"메모 작성").click();
    const dialog=page.locator("dialog.note-editor");
    await dialog.getByLabel("메모 제목 (선택)").fill(title);
    await dialog.getByLabel("메모 내용").fill("금요일 오전\n- [x] 확인\n- [ ] 장비 예약\n- [ ] 안건 공유");
    await dialog.getByLabel("북마크에도 표시").check();
    await button(dialog,"메모 저장").click();
    const tile=page.locator(".home-tile").filter({hasText:title});
    await expect(tile.locator(".note-meter")).toContainText("1 / 3");
    await tile.getByRole("checkbox",{name:"장비 예약"}).click();
    await expect(tile.locator(".note-meter")).toContainText("2 / 3");
    await button(tile,"모두 보기").click();
    const full=page.locator(".pd-detail");
    await expect(full.getByRole("checkbox",{name:"장비 예약"})).toBeChecked();
    await button(full,"메모 수정").click();
    const field=full.getByLabel("메모 내용");
    const value=(await field.inputValue())+"\n- [ ] 자료 준비";
    await field.fill(value);
    await button(full,"진단").click();
    await button(full,"내용").click();
    await expect(field).toHaveValue(value);
    await field.press("Control+Enter");
    await expect(full.getByRole("checkbox",{name:"자료 준비"})).toBeVisible();
    await page.reload();
    await expect(tile.locator(".note-meter")).toContainText("2 / 4");
    await button(page,"위젯").first().click();
    await button(page,title+" 상세 보기").click();
    await expect(page.locator(".widget-detail-panel .note-meter")).toContainText("2 / 4");
    const stored=(await get(page,dashboard)).widgets.filter(item=>item.title===title);
    expect(stored).toHaveLength(1);
    expect(stored[0].config.text).toBe(value);
  } finally {
    await put(page,grid,{...layout,revision:(await get(page,grid)).revision});
    await put(page,dashboard,{...previous,revision:(await get(page,dashboard)).revision});
  }
});
