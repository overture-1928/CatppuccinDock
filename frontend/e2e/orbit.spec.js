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
test("passkey registration, discoverable login, replay rejection and deletion", async ({ page, baseURL }) => {
  const base = baseURL.replace("127.0.0.1", "localhost");
  await authenticate(page, base);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const settings = async () => {
    await page.goto(base + "/admin/");
    await page.getByText("계정 · 보안", { exact: true }).first().click();
    return page.locator(".settings-card").filter({ hasText: "패스키 등록" });
  };
  const card = await settings();
  await card.getByLabel("현재 비밀번호").fill(account.password);
  await card.getByLabel("패스키 이름").fill("가상 기기");
  await btn(card, "패스키 등록").click();
  await expect(card).toContainText("패스키를 등록했습니다.");
  await page.request.post(base + "/api/auth/logout", { headers });
  await page.goto(base + "/");
  const login = page.waitForRequest((r) => r.url().endsWith("passkeys/login"), { timeout: 9000 });
  await btn(page, "패스키로 로그인").click();
  const body = (await login).postDataJSON();
  await expect(page.locator(".startpage-panel")).toBeVisible();
  expect(
    (
      await page.request.post(base + "/api/auth/passkeys/login", {
        headers: { ...headers, Origin: base },
        data: body,
      })
    ).status(),
  ).toBe(409);
  await settings();
  await card.getByLabel("현재 비밀번호").fill(account.password);
  await btn(card, "등록 해제").first().click();
  await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
  await expect(card).toContainText("패스키를 해제했습니다.");
});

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
test("orbit journey conditions, feature search, real transfers, analysis and sync", async ({
  page,
}, info) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const now = Math.floor(Date.now() / 1000);
  await page.route("**/api/hub/feed", async (route) => {
    const r = await route.fetch(),
      feed = await r.json();
    feed.services.unshift({ id: "orbit1", name: "거실 계량기", provider: "shelly", at: now });
    await route.fulfill({ response: r, json: feed });
  });
  await page.route("**/api/hub/ops", async (route) => {
    const r = await route.fetch(),
      body = await r.json();
    body.services.orbit1 = { at: now, metrics: { loss: 0.015 } };
    await route.fulfill({ response: r, json: body });
  });
  await page.route("**/api/hub/graphs", async (r) => {
    const response = await r.fetch();
    await r.fulfill({
      response,
      json: {
        ...(await response.json()),
        graphs: [
          {
            id: "sample",
            name: "검증 예제",
            nodes: [
              { id: "limit", kind: "if", number: 39, next: "create" },
              { id: "create", kind: "task", text: "검증 중에는 생성 금지" },
            ],
          },
        ],
      },
    });
  });
  await page.route("**/api/hub/observations", (r) =>
    r.fulfill({
      json: {
        probes: {},
        calendar: {},
        comparisons: { orbit1: { at: now - 60, before: [[now - 3600, { cpu: 25, memory: 75 }]] } },
        series: {
          orbit1: Array.from({ length: 14 }, (_, i) => [
            now - (13 - i) * 3600,
            { cpu: 30 + i, memory: 85 - i, energy: 420 + i * 0.125 },
          ]),
        },
      },
    }),
  );
  await enter(page);
  const old = await prefs(page);
  try {
    const sync = await feature(page, "위젯 기록 동기화", "ㅇㅈㄱㄹㄷㄱㅎ");
    if (!old.history_sync) {
      const toggle = sync.getByRole("checkbox");
      await toggle.click();
      await expect(toggle).toBeChecked();
      await expect(toggle).toBeFocused();
    }
    await expect.poll(async () => (await prefs(page)).history_sync).toBeTruthy();
    const bg = await feature(page, "실시간 배경");
    await bg.getByLabel("배경에 반영할 정보").selectOption("time");
    await expect(page.locator(".or-scene")).toBeAttached();
    const compare = await feature(page, "변경 전후 성능 요약");
    await expect(compare).toContainText("memory");
    await expect(compare.getByLabel("변경 기록")).toHaveValue("revision");
    await expect(compare.locator("tbody tr").filter({ hasText: "cpu" })).toContainText("25");
    await compare.getByLabel("변경 기록").selectOption("");
    await expect(compare.getByLabel("변경 시각")).toBeVisible();
    const usage = await feature(page, "서비스 사용량 분석");
    await expect(usage).toContainText("거실 계량기");
    await expect(usage).toContainText("cpu 36.5");
    const before = (await get(page, "today")).tasks;
    const replay = await feature(page, "자동화 백테스트");
    await replay.getByLabel("입력 지표").selectOption("cpu");
    await replay.getByLabel("재실행 제한 (분)").fill("120");
    await btn(replay, "과거 표본 14개로 검증").click();
    await expect(replay).toContainText("작동 2회 · 제한 2회 · 오류 0회");
    expect((await get(page, "today")).tasks).toEqual(before);
    const cost = await feature(page, "실측 전력과 전기요금");
    await cost.getByLabel("원 / kWh").fill("200");
    await expect(cost).toContainText("325원");
    await btn(cost, "계량 설정 저장").click();
    await expect.poll(async () => (await prefs(page)).meters.orbit1?.rate).toBe(200);
    const net = await feature(page, "인터넷 품질 측정");
    await net.getByLabel("접속 위치").fill("테스트 회선");
    await net.getByText("패킷 손실 센서 연결").click();
    await net.getByLabel("손실률 지표").selectOption("orbit1:loss");
    await net.getByLabel("센서 값 범위").selectOption("fraction");
    await btn(net, "위치와 센서 기억").click();
    await net.getByText("패킷 손실 센서 연결").click();
    await btn(net, "연결 품질 측정").click();
    await expect(net.locator("tbody tr").first()).toContainText("0/10", { timeout: 30000 });
    await expect(net.locator("tbody tr").first().locator("td").nth(1)).not.toHaveText("—");
    await expect(net.locator("tbody tr").first()).toContainText("1.5%");
    await expect(net.getByLabel("측정 위치 필터")).toHaveValue("@테스트 회선");
    await net.scrollIntoViewIfNeeded();
    await page.locator("dialog.hub-center").screenshot({ path: info.outputPath("orbit-net.png") });
    const reloaded = await feature(page, "인터넷 품질 측정");
    await expect(reloaded.getByLabel("접속 위치")).toHaveValue("테스트 회선");
    await expect(reloaded).toContainText("loss · 1.5%");
    await reloaded.getByLabel("측정 위치 필터").selectOption("@테스트 회선");
    await btn(reloaded, "선택 위치 기록 삭제").click();
    await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
    await expect
      .poll(async () => (await get(page, "hub/orbit/quality")).some((v) => v.label === "테스트 회선"))
      .toBe(false);
    expect(errors).toEqual([]);
  } finally {
    await restore(page, old);
  }
});

const doc = (page, app) => get(page, "workspace/" + app);
test("orbit journey receipt OCR, subscription, delivery and planning", async ({ page }, info) => {
  await enter(page);
  const old = await prefs(page);
  const before = {};
  for (const app of ["ledger", "subscriptions", "calendar"]) before[app] = (await doc(page, app)).records;
  let id;
  try {
    const bill = await feature(page, "영수증 인식과 가계부");
    const png = await page.evaluate(() => {
      const c = globalThis.document.createElement("canvas");
      c.width = 940;
      c.height = 520;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = "black";
      ctx.font = "52px sans-serif";
      ctx.fillText("ORBIT MARKET", 60, 100);
      ctx.fillText("2026-12-14", 60, 220);
      ctx.fillText("TOTAL    18,900", 60, 390);
      return c.toDataURL();
    });
    await bill.locator("input[type=file]").setInputFiles({
      name: "receipt.png",
      mimeType: "image/png",
      buffer: Buffer.from(png.split(",")[1], "base64"),
    });
    await expect(bill.getByLabel("합계 (원)")).toHaveValue("18900", { timeout: 18000 });
    await expect(bill.getByLabel("결제일")).toHaveValue("2026-12-14");
    await btn(bill, "가계부에 지출 추가").click();
    await expect(bill).toContainText("가계부에 지출을 기록했습니다.");
    const payments = await feature(page, "구독과 정기결제");
    await payments.getByLabel("구독명").fill("연간 패스");
    await payments.getByLabel("결제 금액").fill("24000");
    await payments.getByLabel("주기").selectOption("연간");
    await btn(payments, "정기결제 저장").click();
    await expect(payments).toContainText("연간 패스");
    const parcel = await feature(page, "택배 배송 관리");
    await parcel.getByLabel("물품명").fill("공유기");
    await parcel.getByLabel("배송사").fill("택배");
    await parcel.getByLabel("운송장 번호").fill("120012");
    await parcel.getByLabel("배송 상태").selectOption("배송 중");
    await btn(parcel, "배송 등록").click();
    await expect(parcel).toContainText("공유기 · 배송 중");
    await page.locator("dialog.hub-center").screenshot({ path: info.outputPath("orbit-delivery.png") });
    const r = await page.request.post("/api/today/tasks", { headers, data: { name: "공유기 설치" } });
    id = (await r.json()).tasks.find((t) => t.name === "공유기 설치").id;
    await page.reload();
    const calendar = await feature(page, "미완료 업무 일정 재계획");
    await expect(calendar).toContainText("공유기 설치");
    await calendar.getByRole("button", { name: /개 일정 추가/ }).click();
    await expect(calendar).toContainText("캘린더에 추가했습니다.");
    await expect
      .poll(async () => (await doc(page, "calendar")).records.some((r) => r.title === "공유기 설치"))
      .toBeTruthy();
  } finally {
    if (id) await page.request.delete("/api/today/tasks/" + id, { headers });
    for (const app of Object.keys(before))
      await put(page, "workspace/" + app, {
        revision: (await doc(page, app)).revision,
        records: before[app],
      });
    await restore(page, old);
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

test("orbit journey rooms in two tabs, visualization and smart tracks", async ({ page }, info) => {
  await authenticate(page);
  const room = await page.context().newPage(),
    errors = [];
  try {
    for (const p of [room, page]) {
      p.on("pageerror", (e) => errors.push(e.message));
      await jelly(p);
      await p.goto("/?app=music");
    }
    const lib = (p) => btn(p, "음악 보관함과 가사");
    const modal = (p) => p.locator("dialog.dk-sheet");
    await lib(room).click();
    await btn(modal(room), "멀티룸").click();
    await modal(room).getByLabel("재생 기기 이름").fill("거실 스피커");
    await btn(modal(room), "이 창에서 수신 허용").click();
    await expect(btn(modal(room), "수신 중지")).toBeVisible();
    await room.keyboard.press("Escape");
    await lib(page).click();
    await modal(page).getByPlaceholder("곡이나 가수 검색").fill("연주");
    await btn(modal(page), "음악 검색").click();
    await btn(modal(page), "재생").click();
    await expect(page.locator(".music-local audio")).toBeVisible();
    await btn(page, "오디오 시각화").click();
    await expect(page.locator(".or-wave canvas")).toBeVisible();
    await btn(page, "오디오 시각화").click();
    await expect(page.locator(".or-wave")).toContainText("파형");
    await lib(page).click();
    await btn(modal(page), "스마트 목록").click();
    await expect(modal(page)).toContainText("건너뜀");
    await btn(modal(page), "멀티룸").click();
    await modal(page)
      .getByLabel(/거실 스피커/)
      .check();
    await modal(page)
      .getByRole("button", { name: /현재 곡과 재생 위치 보내기/ })
      .click();
    await expect(modal(page)).toContainText("1대에 요청을 보냈습니다.");
    await expect(room.locator(".music-local audio")).toBeAttached({ timeout: 12000 });
    await expect(room.locator(".music-now")).toContainText("연주 테스트");
    await btn(modal(page), "일시 중지").click();
    await expect.poll(() => room.locator(".music-local audio").evaluate((e) => e.paused)).toBeTruthy();
    await modal(page).screenshot({ path: info.outputPath("orbit-rooms.png") });
    expect(errors).toEqual([]);
  } finally {
    await room.unrouteAll({ behavior: "wait" });
    await room.close();
  }
});

test("orbit journey responsive metrics, across-device history and conditional visibility", async ({
  page,
  browser,
  baseURL,
}, info) => {
  await authenticate(page);
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks",
    layout = await get(page, path),
    home = await get(page, grid),
    before = await prefs(page),
    url = "/api/integrations/proxmox",
    ids = [];
  try {
    for (const n of [1]) {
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
    await put(page, "hub/desk", {
      ...before,
      history_sync: true,
      displays: { [keys[0]]: { responsive: true, metric: "cpu" }, [keys[1]]: { trigger: "offline" } },
      parcels: { p: { name: "키보드", carrier: "일반", number: "0012345", status: "배송 중" } },
    });
    await page.goto("/");
    const shown = page.locator('[data-tile="widget-' + keys[0] + '"]');
    await expect(shown.locator(".or-auto")).toContainText("20");
    await expect(page.locator('[data-tile="widget-' + keys[1] + '"]')).toHaveCount(0);
    await expect
      .poll(async () => Object.keys((await get(page, "hub/orbit/history")).series).length, { timeout: 14000 })
      .toBeGreaterThan(0);
    const entries = Object.entries((await get(page, "hub/orbit/history")).series);
    const cpu = entries.find(([id]) => id.startsWith(keys[0] + "-"));
    expect(cpu?.[1][0][1].cpu).toEqual(20);
    // A second browser profile has no local samples or live data source.
    const other = await browser.newContext({ baseURL });
    try {
      const receiver = await other.newPage();
      await receiver.route("**/api/integrations/proxmox/*/refresh**", (route) =>
        route.fulfill({ json: { error: "측정 중지", data: null } }),
      );
      await enter(receiver);
      const history = await feature(receiver, "위젯별 기록 관리와 CSV");
      await history.getByLabel("기록을 관리할 위젯").selectOption(keys[0]);
      await expect(btn(history, "이 위젯의 기기 기록 삭제")).toBeDisabled();
      const download = receiver.waitForEvent("download");
      await btn(history, "기간 내 전체 지표 CSV").click();
      const csv = await download;
      const fs = await import("node:fs/promises");
      expect(await fs.readFile(await csv.path(), "utf8")).toContain('"cpu",20');
    } finally {
      await other.close();
    }
    await page.context().setOffline(true);
    await expect(page.locator('[data-tile="widget-' + keys[1] + '"]')).toBeVisible();
    await page.context().setOffline(false);
    const panel = await feature(page, "위젯 표시 조건과 반응형 보기");
    await panel.getByLabel("표시할 위젯").selectOption(keys[1]);
    await btn(panel, "규칙 삭제").click();
    await expect.poll(async () => (await prefs(page)).displays[keys[1]]).toBeUndefined();
    await page.keyboard.press("Escape");
    const next = await get(page, path);
    const view = await put(page, path, {
      revision: next.revision,
      widgets: [
        ...next.widgets,
        {
          title: "택배",
          widget_type: "hub.view",
          layout: { x: 0, y: 4, w: 6, h: 4 },
          config: { source: "orbit_parcels" },
        },
      ],
    });
    const tile = view.widgets.find((w) => w.title === "택배");
    await put(page, grid, {
      revision: (await get(page, grid)).revision,
      tiles: [
        { i: "widget-" + tile.id, x: 0, y: 0, w: 6, h: 4 },
        { i: "widget-" + keys[0], x: 6, y: 0, w: 6, h: 4 },
      ],
    });
    await page.reload();
    await expect(page.locator(".or-mini")).toContainText("키보드");
    await page.screenshot({ path: info.outputPath("orbit-dock.png") });
    await page.locator(".or-mini").click();
    await expect(page.locator("dialog.hub-center")).toContainText("키보드 · 배송 중");
    const sync = await feature(page, "위젯 기록 동기화");
    await sync.getByText("위젯별 기록 관리와 CSV", { exact: true }).click();
    await sync.getByLabel("기록을 관리할 위젯").selectOption(keys[0]);
    await sync.getByLabel("이 위젯은 기기에만 기록").click();
    await expect(sync.getByLabel("이 위젯은 기기에만 기록")).toBeChecked();
    await expect.poll(async () => (await prefs(page)).history_local).toContain(keys[0]);
    const download = page.waitForEvent("download");
    await btn(sync, "기간 내 전체 지표 CSV").click();
    const file = await download;
    const fs = await import("node:fs/promises");
    expect(await fs.readFile(await file.path(), "utf8")).toContain('"cpu",20');
    await sync.getByLabel("조회 기간").selectOption("24");
    await sync.getByLabel("조회 기간").scrollIntoViewIfNeeded();
    await page.locator("dialog.hub-center").screenshot({ path: info.outputPath("orbit-history.png") });
    await btn(sync, "이 위젯의 서버 기록 삭제").click();
    await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
    await expect
      .poll(async () =>
        Object.keys((await get(page, "hub/orbit/history")).series).some((id) => id.startsWith(keys[0] + "-")),
      )
      .toBe(false);
    await expect(btn(sync, "기간 내 전체 지표 CSV")).toBeEnabled();
    await btn(sync, "이 위젯의 기기 기록 삭제").click();
    await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
    await expect(btn(sync, "기간 내 전체 지표 CSV")).toBeDisabled();
  } finally {
    await page.context().setOffline(false);
    await restore(page, before);
    await put(page, grid, { ...home, revision: (await get(page, grid)).revision });
    await put(page, path, { ...layout, revision: (await get(page, path)).revision });
    for (const id of ids) await page.request.delete(url + "/" + id, { headers });
  }
});

test("orbit journey canvas drag and keyboard resize persist independently", async ({ page }) => {
  await authenticate(page);
  const path = "dashboard/layout",
    grid = "dashboard/bookmarks",
    layout = await get(page, path),
    home = await get(page, grid);
  try {
    await page.goto("/?edit=1");
    await btn(page, "북마크에 배치").click();
    await btn(page, "커스텀 위젯 만들기").click();
    const dialog = page.locator("dialog.canvas-editor");
    await dialog.getByLabel("위젯 이름").fill("격자 검증");
    await btn(dialog, "텍스트 추가").click();
    await dialog.getByLabel("텍스트 내용").fill("세로 두 칸");
    const handle = dialog.locator(".canvas-resizer").first();
    await handle.press("ArrowDown");
    await expect(handle).toHaveAttribute("title", /2행/);
    const bounds = await handle.boundingBox();
    await page.mouse.move(bounds.x + 8, bounds.y + 8);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 200, bounds.y + 8, { steps: 8 });
    await page.mouse.up();
    await expect(handle).toHaveAttribute("title", /2열 × 2행/);
    await btn(dialog, "저장하고 북마크에 추가").click();
    await expect(dialog).toHaveCount(0);
    const saved = (await get(page, path)).widgets.find((w) => w.title === "격자 검증");
    expect(saved.config.blocks[0]).toMatchObject({ span: 2, rows: 2 });
    await page.reload();
    await expect(page.locator(".home-tile .canvas-cell").filter({ hasText: "세로 두 칸" })).toHaveCSS(
      "grid-row-start",
      "span 2",
    );
  } finally {
    await put(page, grid, { ...home, revision: (await get(page, grid)).revision });
    await put(page, path, { ...layout, revision: (await get(page, path)).revision });
  }
});

test("orbit journey monthly forecast with a booked subscription and stock alert", async ({ page }, info) => {
  await enter(page);
  const before = await prefs(page);
  const prior = {};
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: before.zone });
  const data = {
    ledger: [
      { id: "expenses", kind: "지출", category: "구독", day: today, title: "도서관", amount: 3500 },
      { id: "cap", kind: "예산", category: "구독", day: today, title: "한도", amount: 4000 },
      { id: "income", kind: "수입", category: "수입", day: today, title: "입금", amount: 8500 },
    ],
    subscriptions: [{ id: "bill", first: today, cycle: "월간", amount: 3500, title: "도서관" }],
    assets: [{ id: "battery", title: "건전지", quantity: 1, minimum: 4, location: "현관" }],
  };
  try {
    for (const [app, records] of Object.entries(data)) {
      const old = await doc(page, app);
      prior[app] = old.records;
      await put(page, "workspace/" + app, { revision: old.revision, records });
    }
    const panel = await feature(page, "생활 알림과 월말 전망");
    await expect(panel).toContainText("5,000원");
    await expect(panel).toContainText("건전지 재고 부족");
    await expect(panel).toContainText("87.5%");
    await panel.getByLabel("재고 부족", { exact: true }).check();
    await panel.getByLabel("매일 알림 시작").fill("00:00");
    await btn(panel, "생활 알림 저장").click();
    await expect.poll(async () => (await prefs(page)).briefing.kinds).toContain("stock");
    expect((await get(page, "hub/briefing")).message).toContain("브리핑");
    expect((await get(page, "hub/orbit/briefing")).available).toBe(5000);
    await expect
      .poll(async () =>
        (await get(page, "hub/feed")).events.some((v) => v.message.includes("건전지 재고 부족")),
      )
      .toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await panel.locator("summary").first().scrollIntoViewIfNeeded();
    const root = page.locator("dialog.hub-center");
    expect(await root.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(3);
    await page.screenshot({ path: info.outputPath("orbit-forecast.png") });
  } finally {
    await restore(page, before);
    for (const [app, records] of Object.entries(prior))
      await put(page, "workspace/" + app, { revision: (await doc(page, app)).revision, records });
  }
});

test("center finder keeps pinned features in order, opens and removes them", async ({ page }, info) => {
  await enter(page);
  const old = await prefs(page);
  const first = "실측 전력과 전기요금",
    second = "미디어 이어보기";
  const panel = page.locator("dialog.hub-center");
  const search = btn(panel, "독 센터 기능 검색");
  const query = panel.getByLabel("독 센터 기능 찾기");
  try {
    await btn(page, "독 센터").first().click();
    await page.setViewportSize({ width: 390, height: 844 });
    await search.click();
    await expect(query).toBeFocused();
    await query.fill("ㅈㄱㅇㄱ");
    await btn(panel, first + " 고정").click();
    await expect(btn(panel, first + " 고정 해제")).toBeVisible();
    await query.fill(second);
    await btn(panel, second + " 고정").click();
    await expect(btn(panel, second + " 앞으로 이동")).toBeVisible();
    await query.fill("");
    await btn(panel, second + " 앞으로 이동").click();
    await expect(panel.locator(".or-found>div").first()).toContainText(second);
    await page.screenshot({ path: info.outputPath("orbit-finder.png") });
    await query.fill(first);
    await query.press("Enter");

    await expect(panel.locator("details[open]>summary").filter({ hasText: first })).toBeVisible();
    await page.reload();
    await btn(page, "독 센터").first().click();
    await btn(panel, second).click();
    await expect(panel.locator("details[open]>summary").filter({ hasText: second })).toBeVisible();
    await search.click();
    await btn(panel, second + " 고정 해제").click();
    await expect(btn(panel, second + " 고정")).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(panel).toBeVisible();
    await expect(query).toHaveCount(0);
    expect((await prefs(page)).feature_pins).toEqual(["운영/" + first]);
  } finally {
    await restore(page, old);
  }
});
test("admin diagnostics expose independently scheduled jobs without account contents", async ({
  page,
}, info) => {
  await enter(page);
  const section = await feature(page, "시스템 자가진단");
  const jobs = section.locator(".or-jobs");
  await jobs.locator("summary").click();
  await expect(jobs).toContainText("팟캐스트와 위젯 기록");
  await expect(jobs).toContainText("일일 브리핑과 규칙");
  await expect
    .poll(async () => (await get(page, "hub/ops")).workers.some((x) => x.runs > 0), { timeout: 36000 })
    .toBe(true);
  await btn(section, "최근 결과 다시 읽기").click();
  await expect(jobs.locator("tbody")).toContainText("완료");
  await jobs.scrollIntoViewIfNeeded();
  await page.locator("dialog.hub-center").screenshot({ path: info.outputPath("orbit-jobs.png") });
  await jobs.getByRole("checkbox").check();
  await expect(jobs.locator("tbody")).toHaveCount(0);
});

test("media retention pauses one source and clears only the selected kind", async ({ page }, info) => {
  await enter(page);
  const path = "hub/orbit/continue",
    read = async () => (await get(page, "hub/plus")).prefs;
  const prior = await read(),
    existing = await get(page, path);
  const film = { id: "jf:test:abcd", title: "여행 기록", kind: "video", position: 120, length: 275 };
  const episode = {
    id: "https://example.org/ep-14.mp3",
    kind: "podcast",
    title: "도시 산책",
    length: 700,
    position: 51,
  };
  try {
    await put(page, path, film);
    await put(page, path, episode);
    await page.reload();
    const area = await feature(page, "미디어 이어보기");
    await area.getByLabel("미디어 종류").selectOption("video");
    const settings = area.locator("details").filter({ hasText: "이어보기 기록 관리" }).last();
    await settings.locator("summary").click();
    const toggle = settings.getByRole("checkbox", { name: "영상 위치 저장", exact: true });
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect.poll(async () => (await read()).paused_media).toContain("video");
    expect((await put(page, path, { ...film, position: 127 })).paused).toBe(true);
    expect((await get(page, path)).find((v) => v.id === film.id).position).toBe(120);
    await settings.scrollIntoViewIfNeeded();
    await page.locator("dialog.hub-center").screenshot({ path: info.outputPath("orbit-privacy.png") });
    await settings.getByRole("button", { name: /영상 기록 .*건 삭제/ }).click();
    await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
    await expect.poll(async () => (await get(page, path)).some((v) => v.id === film.id)).toBe(false);
    expect((await get(page, path)).some((v) => v.id === episode.id)).toBe(true);
    await settings.getByRole("button", { name: /보관 기간/ }).click();
    const days = page.getByLabel("미디어 이어보기 보관 기간", { exact: true });
    await days.selectOption("7");
    await btn(page, "기록 보관 정책 적용").click();
    await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
    await expect.poll(async () => (await read()).retention.media).toBe(7);
    await page.reload();
    const resumed = await feature(page, "미디어 이어보기");
    await expect(resumed).toContainText(episode.title);
    await expect(resumed).not.toContainText(film.title);
  } finally {
    await put(page, "hub/plus", { ...prior, revision: (await read()).revision });
    for (const v of [film, episode]) await put(page, path, { ...v, remove: true });
    for (const { id, title, kind, length, position } of existing.filter((v) => v.kind === "video"))
      await put(page, path, { id, title, kind, length, position });
  }
});

test("feature search reveals nested targets, focuses them and disambiguates headings", async ({
  page,
}, info) => {
  await enter(page);
  const map = await feature(page, "네트워크 지도", "ㄴㅌㅇㅋㅈㄷ");
  await expect(map.locator(":scope > summary")).toBeFocused();
  await expect(map.locator("xpath=ancestor::details[1][@open]/summary")).toContainText(
    "통합 운영 · 인벤토리와 작업",
  );
  await page.screenshot({ path: info.outputPath("orbit-nested.png") });
  for (const name of ["백그라운드 작업 상태", "위젯별 기록 관리와 CSV", "일일 브리핑"]) {
    const opened = await feature(page, name);
    await expect(opened.locator(":scope > summary")).toBeFocused();
  }
  const root = page.locator("dialog.hub-center");
  await btn(root, "독 센터 기능 검색").click();
  const rows = root.locator(".or-found>div>button:first-child");
  await expect(rows.filter({ hasText: "위젯 연결 그룹" })).toBeVisible();
  const keys = await rows.evaluateAll((list) =>
    list.map((b) => [...b.children].map((n) => n.textContent).join("/")),
  );
  expect(new Set(keys).size).toBe(keys.length);
  const input = root.getByLabel("독 센터 기능 찾기");
  await input.fill("위젯 연결");
  await input.press("Enter");
  await expect(root.locator("details[open]>summary").filter({ hasText: "위젯 연결 ·" })).toBeFocused();
});

test("knowledge graph finds an indirect reference deep in a meeting and can exclude tag shortcuts", async ({
  page,
}, info) => {
  await authenticate(page);
  const wiki = await doc(page, "wiki"),
    minutes = await doc(page, "meetings");
  const old = await prefs(page);
  const sent = async (app, data, rows) =>
    put(page, "workspace/" + app, { revision: data.revision, records: rows });
  try {
    await sent("wiki", wiki, [
      { id: "orbitStart", title: "설치 안내", section: "운영", body: "[[주간 회의]] #홈랩" },
      { id: "orbitEnd", title: "백업 정책", section: "운영", body: "#홈랩" },
      ...wiki.records,
    ]);
    await sent("meetings", minutes, [
      {
        id: "orbitMeeting",
        title: "주간 회의",
        day: "2026-12-15",
        people: "나",
        body: "회의 안건 ".repeat(50),
        decisions: "[[백업 정책]]",
        actions: "담당자 확인",
      },
      ...minutes.records,
    ]);
    await page.goto("/");
    await expect(page.locator(".startpage-panel")).toBeVisible();
    const area = await feature(page, "자료 사이 경로 찾기");
    const graph = area.locator("xpath=ancestor::details[1]");
    await graph.getByLabel("중심 항목").selectOption("worbitStart");
    await area.getByLabel("목적지 검색").fill("백업");
    await area.getByLabel("목적지 선택").selectOption("worbitEnd");
    const path = area.getByRole("list", { name: "자료 연결 경로" });
    await expect(path).toContainText("#홈랩");
    await area.getByLabel("공통 태그로 연결된 경로 포함").uncheck();
    await expect(area.getByRole("status")).toContainText("2단계");
    await expect(path.getByRole("listitem")).toHaveCount(3);
    await area.scrollIntoViewIfNeeded();
    await page.locator("dialog.hub-center").screenshot({ path: info.outputPath("orbit-path.png") });
    await path.getByRole("button", { name: /주간 회의/ }).click();
    await expect(graph.getByLabel("중심 항목")).toHaveValue("morbitMeeting");
    await expect(graph.locator(".knowledge-map line")).toHaveCount(2);
    await graph.getByText("직접 연결 추가", { exact: true }).click();
    await graph.getByLabel("관련 자료").selectOption("worbitStart");
    await graph.getByLabel("관계 이름").fill("후속 점검");
    await btn(graph, "자료 연결").click();
    await expect(graph).toContainText("후속 점검");
    await btn(graph, "연결 해제").click();
    await expect(graph).not.toContainText("후속 점검");
  } finally {
    await restore(page, old);
    for (const [app, initial] of [
      ["wiki", wiki],
      ["meetings", minutes],
    ])
      await sent(app, await doc(page, app), initial.records);
  }
});

test("bookmark recommendation shows actual visit counts and keeps the chosen shelf", async ({ page }) => {
  await authenticate(page);
  const portal = await get(page, "portal");
  const link = portal.tabs.flatMap((x) => x.categories.flatMap((c) => c.links))[0];
  expect(link).toBeTruthy();
  const visit = await page.request.post("/api/bookmark-tools/" + link.id + "/visit", { headers });
  expect(visit.ok()).toBeTruthy();
  await page.goto("/");
  const shelf = page.locator(".shelf-modes");
  await btn(shelf, "추천").click();
  const shown = page.locator('[aria-label="추천 링크 목록"] a[data-bookmark-id="' + link.id + '"]');
  await expect(shown).toHaveAttribute("title", /최근 7일 [1-9]\d*회 · 전체 [1-9]\d*회/);
  await page.reload();
  await expect(btn(shelf, "추천")).toHaveAttribute("aria-pressed", "true");
  await expect(shown).toBeVisible();
});

test("horizon audio adjusts local output, seeks uploaded captions, stores a clip and hands off with confirmation",async({page})=>{
 await authenticate(page)
 const other=await page.context().newPage(),before=await get(page,"hub/study"),issues=[]
 try{
 const lib=p=>btn(p,"음악 보관함과 가사"),modal=p=>p.locator("dialog.dk-sheet")
 for(const p of [page,other]){
 p.on("pageerror",e=>issues.push(e.message))
 await jelly(p);await p.goto("/?app=music")
 await lib(p).click()
 }
 await btn(modal(other),"멀티룸").click()
 await modal(other).getByLabel("재생 기기 이름").fill("외부 스피커 테스트")
 await btn(modal(other),"이 창에서 수신 허용").click()
 await other.keyboard.press("Escape")
 await modal(page).getByPlaceholder("곡이나 가수 검색").fill("연주")
 await btn(modal(page),"음악 검색").click()
 await btn(modal(page),"재생").click()
 const audio=page.locator(".music-local audio")
 await expect(audio).toHaveJSProperty("paused",false)
 await btn(page,"오디오 조정실").click()
 await expect(modal(page).locator("input[type=range]")).toHaveCount(6)
 await modal(page).getByLabel(/큰 소리 압축/).check()
 await page.keyboard.press("Escape")
 await lib(page).click()
 const shelf=modal(page)
 await shelf.locator("summary").filter({hasText:"구간 북마크와 자막"}).click()
 await shelf.getByLabel("내 자막").setInputFiles({name:"talk.vtt",mimeType:"text/vtt",buffer:Buffer.from("WEBVTT\n\n00:00:12.000 --> 00:00:15.500\n도서관에서 만납시다")})
 await shelf.getByPlaceholder("발언 검색").fill("도서관")
 await shelf.getByRole("button",{name:/도서관에서/}).click()
 await expect.poll(()=>audio.evaluate(el=>el.currentTime)).toBeGreaterThanOrEqual(12)
 await btn(shelf,"내 구간 저장").click()
 await expect(shelf.getByText(/자료의 미디어 이어보기에서/)).toBeVisible()
 const key=Object.keys((await get(page,"hub/study")).clips).find(k=>!before.clips?.[k])
 expect(key).toBeTruthy()
 await btn(shelf,"멀티룸").click()
 await shelf.getByLabel(/외부 스피커 테스트/).check()
 await btn(shelf,"재생 확인 후 한 방으로 인계").click()
 await expect(other.locator(".music-local audio")).toHaveJSProperty("paused",false,{timeout:14000})
 await expect(audio).toHaveJSProperty("paused",true,{timeout:18000})
 await expect(shelf.getByText(/같은 곡 재생을 확인해/)).toBeVisible()
 await page.goto("/?clip="+key)
 await expect(btn(page,"이 구간 듣기")).toBeVisible()
 await btn(page,"이 구간 듣기").click()
 await expect(page.getByRole("dialog",{name:"구간 재생"})).toContainText("도서관에서")
 await expect(page.getByRole("dialog",{name:"구간 재생"})).toHaveCount(0,{timeout:9000})
 expect(issues).toEqual([])
 }finally{
 await other.unrouteAll({behavior:"wait"});await other.close()
 await put(page,"hub/study",{...before,revision:(await get(page,"hub/study")).revision})
 }
})

