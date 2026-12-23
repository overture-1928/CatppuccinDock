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
test("personal controls and shortcut execution survive reload", async ({ page }) => {
  await enter(page);
  const old = await prefs(page);
  try {
    const q = await feature(page, "알림 시간과 우선순위");
    await q.getByLabel("알림 시간 정책 사용").check();
    await q.getByLabel("그 외 시간").selectOption("15");
    await btn(q, "알림 정책 저장").click();
    await expect.poll(async () => (await prefs(page)).utility.quiet.batch).toBe(15);
    const k = await feature(page, "사용자 단축키");
    await k.getByLabel("동작").selectOption("page");
    await k.getByLabel("대상").selectOption("활동");
    await btn(k, "단축키 추가").click();
    await expect(k.locator("kbd")).toHaveText("Alt+1");
    await page.reload();
    await expect(page.locator(".startpage-panel")).toBeVisible();
    await page.waitForLoadState();
    await expect(async () => {
      if (!(await page.locator("dialog.hub-center").isVisible())) await page.keyboard.press("Alt+1");
      await expect(page.locator("dialog.hub-center")).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 8000 });
    await expect(page.locator("dialog.hub-center")).toContainText("통합 변경 이력");
  } finally {
    await restore(page, old);
  }
});
test("device layout edit, preview and change history", async ({ page }, info) => {
  await enter(page);
  const p = "dashboard/bookmarks?device=desktop",
    old = await get(page, p);
  try {
    const d = await feature(page, "기기별 배치 편집");
    await expect(d.locator(".pu-mini")).toHaveCount(3);
    await d.getByLabel("추가할 카드").selectOption("music");
    await btn(d, "배치에 추가").click();
    await d.getByLabel("너비").fill("9");
    await btn(d, "PC 배치 저장").click();
    await expect(d).toContainText("배치 저장 완료");
    await expect.poll(async () => (await get(page, p)).tiles.find((t) => t.i === "music")?.w).toBe(9);
    await d.locator(".pu-devices").scrollIntoViewIfNeeded();
    await d.locator(".pu-devices").screenshot({ path: info.outputPath("pulse-devices.png") });
    const preview = await feature(page, "상황별 독 미리보기");
    await preview.getByLabel("상황").selectOption("down");
    await expect(preview.locator(".pu-grid button")).toHaveCount(old.tiles.length + 1);
    const log = await feature(page, "통합 변경 이력");
    await expect(log).toContainText("desktop 배치");
  } finally {
    const next = await get(page, p);
    if (next.revision !== old.revision)
      await put(page, p, {
        revision: next.revision,
        tiles: old.revision ? old.tiles : [],
        follow_common: !old.revision,
        base_revision: old.base_revision,
      });
  }
});
test("integrated menus and mobile media controls", async ({ page }, info) => {
  test.setTimeout(120000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const now = Math.floor(Date.now() / 1000);
  await page.route("**/api/hub/feed", async (route) => {
    const response = await route.fetch(),
      feed = await response.json();
    feed.services.push({ id: "sample", provider: "shelly", name: "서버 전력", at: now });
    await route.fulfill({ response, json: feed });
  });
  await page.route("**/api/hub/observations", (r) =>
    r.fulfill({
      json: {
        series: {
          sample: Array.from({ length: 14 }, (_, i) => [now - i * 1800, { cpu: i * 3, memory: 45 - i }]),
        },
      },
    }),
  );
  await enter(page);
  for (const name of [
    "앱별 데이터 통계",
    "자동화 실행 근거",
    "자동화 충돌 검사",
    "위젯 데이터 전달",
    "데이터 출처와 변경 영향",
    "공유 권한 관리",
    "공동 재생목록",
    "월별 청취 통계",
    "구독 결제 대조",
    "지식 그래프 정리",
    "서비스별 전기요금 배분",
    "장애 지표 상관분석",
  ]) {
    const part = await feature(page, name);
    await expect(part.locator(".pd-stack")).not.toContainText("불러오는 중…");
    if (name === "장애 지표 상관분석") await expect(part).toContainText("memory");
    if (name === "서비스별 전기요금 배분") await btn(part, "CPU·메모리 평균으로 추정").click();
  }
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  const timer = await feature(page, "수면 타이머");
  await btn(timer, "수면 타이머 시작").click();
  await expect(timer).toContainText("후 정지");
  await page.screenshot({ path: info.outputPath("pulse-timer.png") });
  expect(await timer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
  await btn(timer, "타이머 취소").click();
  expect(errors).toEqual([]);
});
test("a selection reaches a live chart without rewriting its saved PromQL", async ({ page }) => {
  await authenticate(page);
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks",
    d = await get(page, path),
    b = await get(page, grid),
    old = await prefs(page);
  const url = "/api/integrations/prometheus";
  const r = await page.request.post(url, {
    headers,
    data: { name: "통합 지표", base_url: "https://prom.example.test" },
  });
  expect(r.ok(), await r.text()).toBe(true);
  const { id } = await r.json(),
    query = 'pve_up{vmid="$vmid"}',
    metrics = [{ name: "VM", query, unit: "", decimals: 0 }];
  const actual = [];
  await page.route(/\/api\/integrations\/prometheus\/[^/]+\/evaluate(?:\?canvas_id=[^&]+)?$/, (route) => {
    actual.push(...route.request().postDataJSON().queries);
    return route.fulfill({ json: { metrics: [{ times: [Math.floor(Date.now() / 1000)], values: [1] }] } });
  });
  await page.route("**/api/integrations/prometheus/*/refresh**", (route) =>
    route.fulfill({ json: { metrics: [{ values: [1] }] } }),
  );
  try {
    const result = await put(page, path, {
      ...d,
      widgets: [
        ...d.widgets,
        {
          title: "상태 지표",
          widget_type: "prometheus.overview",
          integration_id: id,
          layout: { x: 0, y: 0, w: 6, h: 4 },
          config: { metrics, window: "1h" },
        },
      ],
    });
    const key = result.widgets.find((v) => v.title === "상태 지표").id;
    await put(page, grid, { revision: b.revision, tiles: [{ i: "widget-" + key, x: 0, y: 0, w: 6, h: 5 }] });
    await enter(page);
    const bus = await feature(page, "위젯 데이터 전달");
    await bus.getByLabel("보내거나 받을 위젯").selectOption(key);
    await bus.getByLabel("그룹 이름").fill("장비");
    await btn(bus, "그룹 연결").click();
    await bus.getByLabel("VM 번호").fill("307");
    await expect(bus).toContainText('pve_up{vmid="307"}');
    await page.keyboard.press("Escape");
    await expect.poll(() => actual).toContain('pve_up{vmid="307"}');
    expect((await get(page, path)).widgets.find((w) => w.id === key).config.metrics[0].query).toEqual(query);
  } finally {
    await restore(page, old);
    await put(page, grid, { ...b, revision: (await get(page, grid)).revision });
    await put(page, path, { ...d, revision: (await get(page, path)).revision });
    await page.request.delete(url + "/" + id, { headers });
  }
});
async function jelly(page) {
  await page.route("**/api/hub/feed", async (route) => {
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
  const audio = Buffer.alloc(44 + 8000 * 60, 128);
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
}
test("actual audio fades and pauses, listening is opt-in and queue votes are reversible", async ({
  page,
}) => {
  await authenticate(page);
  const old = await prefs(page);
  const r = await page.request.post("/api/hub/rooms", { headers, data: { title: "재생 모임" } });
  expect(r.ok(), await r.text()).toBeTruthy();
  const room = await r.json();
  try {
    await jelly(page);
    await page.clock.install();
    await page.goto("/?app=music");
    const lib = btn(page, "음악 보관함과 가사"),
      modal = page.locator("dialog.dk-sheet");
    await lib.click();
    await btn(modal, "공동 재생목록").click();
    await modal.getByLabel("공유 공간").selectOption(room.key);
    await modal.getByLabel("보관함에서 고르기").selectOption({ index: 1 });
    await btn(modal, "공동 목록에 추가").click();
    await btn(modal, "1표 · 취소").click();
    await expect(btn(modal, "0표 · 추천")).toBeVisible();
    await btn(modal, "월별 청취 통계").click();
    await modal.getByLabel("청취 통계 기록").click();
    await expect.poll(async () => (await prefs(page)).utility.listen).toBe(true);
    await btn(modal, "Jellyfin").click();
    await modal.getByPlaceholder("곡이나 가수 검색").fill("연주");
    await btn(modal, "음악 검색").click();
    await btn(modal, "재생").click();
    const audio = page.locator(".music-local audio");
    await expect(audio).toHaveJSProperty("paused", false);
    await lib.click();
    await btn(modal, "수면 타이머").click();
    await modal.getByLabel("재생 시간 (분)").fill("1");
    await btn(modal, "수면 타이머 시작").click();
    await page.clock.fastForward(32000);
    await expect.poll(() => audio.evaluate((el) => el.volume)).toBeLessThan(0.5);
    await expect
      .poll(async () =>
        Object.values(await get(page, "hub/pulse/listens"))
          .flatMap((d) => d.songs)
          .some((s) => s.title === "연주 테스트" && s.seconds >= 30),
      )
      .toBe(true);
    await page.clock.fastForward(29000);
    await expect(audio).toHaveJSProperty("paused", true);
    await expect(audio).toHaveJSProperty("volume", 0.8);
  } finally {
    await restore(page, old);
    await page.request.delete("/api/hub/rooms/" + room.key, { headers });
  }
});
