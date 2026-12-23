// Run against an initialized, dedicated local test stack with the same E2E_*
// variables as run_e2e.py. Uses the full Playwright Chromium channel.
import { createRequire } from "node:module";
import { test } from "node:test";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { chromium } = require("playwright");
const base = process.env.E2E_BASE_URL + "/";
if (!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(base) || new URL(base).port === "8090")
  throw Error("Use a dedicated local test stack");
const source = fileURLToPath(new URL("../backend/app/modules/hub/workspace/extension/", import.meta.url));
async function browser(args, action) {
  const context = await chromium.launchPersistentContext("", { channel: "chromium", headless: true, args });
  try {
    const cdp = await context.browser().newBrowserCDPSession();
    const page = context.pages()[0];
    page.setDefaultTimeout(9000);
    await page.goto(base);
    await action({ page, context, cdp });
  } finally {
    await context.close();
  }
}
let testCookies;
async function signIn(context) {
  if (testCookies) return context.addCookies(testCookies);
  const account = { username: process.env.E2E_USERNAME, password: process.env.E2E_PASSWORD };
  assert(account.username && account.password);
  const res = await context.request.post(base + "api/auth/login", {
    headers: { "X-CatppuccinDock": "1" },
    data: account,
  });
  assert(res.ok(), "Test account sign-in failed with HTTP " + res.status());
  testCookies = await context.cookies();
}
test("Installed PWA receives a URL, PNG and text file offline", async () =>
  browser([], async ({ page, context, cdp }) => {
    await signIn(context);

    await page.goto(base);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    const manifestId = base + "catppuccindock";
    await cdp.send("PWA.install", { manifestId, installUrlOrBundleUrl: base });
    try {
      await cdp.send("PWA.changeAppUserSettings", { manifestId, displayMode: "standalone" });
      const [app] = await Promise.all([
        context.waitForEvent("page", { timeout: 6000 }),
        cdp.send("PWA.launch", { manifestId }),
      ]);
      app.setDefaultTimeout(8000);
      await app.locator(".startpage-panel").waitFor();
      assert(await app.evaluate(() => matchMedia("(display-mode: standalone)").matches));
      const btn = (name) => app.getByRole("button", { name, exact: true });
      await btn("검색 열기").click();
      const input = app.getByLabel("검색어", { exact: true });
      await input.fill("!기능 외부 앱 공유 대기열");
      await app.getByRole("option").filter({ hasText: "외부 앱 공유 대기열" }).first().waitFor();
      await input.press("ArrowDown");
      await input.press("Enter");
      await btn("이 계정으로 공유 받기").click();
      await btn("이 계정으로 받기 중지").waitFor();
      const target = await app.evaluate(
        async () =>
          (await (await fetch(document.querySelector("link[rel=manifest]").href)).json()).share_target,
      );
      await context.setOffline(true);
      await app.evaluate(async (t) => {
        const form = document.createElement("form");
        form.action = t.action;
        form.method = t.method;
        form.enctype = t.enctype;
        const input = document.createElement("input");
        input.name = t.params.url;
        input.value = "https://example.test/request";
        const transfer = new DataTransfer();
        const c = document.createElement("canvas");
        const image = await new Promise((resolve) => c.toBlob(resolve));
        transfer.items.add(new File([image], "shared.png", { type: "image/png" }));
        transfer.items.add(new File(["q"], "shared.txt", { type: "text/plain" }));
        const f = document.createElement("input");
        f.type = "file";
        f.multiple = true;
        f.name = t.params.files[0].name;
        f.files = transfer.files;
        form.append(f, input);
        document.body.append(form);
        form.submit();
      }, target);
      await app.waitForURL(/offline.html.*receiving=ok/);
      await context.setOffline(false);
      await app.goto(base + "?receiving=ok");
      await app.locator("dialog.hub-center").getByText("https://example.test/request").waitFor();
      await app.getByText("2개 파일", { exact: false }).first().waitFor();
      await btn("기기 파일로 저장").click();
      await btn("기기 파일로 저장").waitFor({ state: "detached" });
    } finally {
      await cdp.send("PWA.uninstall", { manifestId });
    }
  }));
async function extension(path, action) {
  return browser(
    [
      "--enable-unsafe-extension-debugging",
      "--enable-automation",
      "--disable-extensions-except=" + path,
      "--load-extension=" + path,
    ],
    async ({ page, cdp, context }) => {
      const { extensions } = await cdp.send("Extensions.getExtensions");
      const id = extensions.find((v) => v.name.includes("CatppuccinDock"))?.id;
      const target = async () =>
        (await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] })).targetInfos.find(
          (t) => t.type === "tab" && t.url.startsWith(base),
        );
      await page.goto(base + "?a=b#test");
      await page.evaluate(() => {
        const link = document.createElement("a");
        link.href = location.origin + "/?article=42";
        link.textContent = "알림 요청";
        document.body.append(link);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.setBaseAndExtent(link.firstChild, 0, link.firstChild, 5);
      });
      const t = await target();
      await cdp.send("Extensions.triggerAction", { id, targetId: t.targetId });
      await page.waitForTimeout(650);
      const pop = (await cdp.send("Target.getTargets")).targetInfos.find(
        (v) => v.url === "chrome-extension://" + id + "/popup.html",
      );
      assert(pop);
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: pop.targetId });
      let idx = 0;
      const run = (expression) =>
        new Promise((resolve, reject) => {
          const n = ++idx;
          const timeout = setTimeout(() => reject(Error("no reply to " + expression.slice(0, 30))), 4000);
          function handler(data) {
            if (data.sessionId !== sessionId) return;
            const message = JSON.parse(data.message);
            if (message.id !== n) return;
            clearTimeout(timeout);
            cdp.off("Target.receivedMessageFromTarget", handler);
            if (message.result?.exceptionDetails)
              reject(Error(message.result.exceptionDetails.exception.description));
            else resolve(message.result?.result?.value);
          }
          cdp.on("Target.receivedMessageFromTarget", handler);
          cdp
            .send("Target.sendMessageToTarget", {
              sessionId,
              message: JSON.stringify({
                id: n,
                method: "Runtime.evaluate",
                params: { expression, userGesture: true, returnByValue: true, awaitPromise: true },
              }),
            })
            .catch(reject);
        });

      await action({ page, context, cdp, run });
    },
  );
}
test("Installed extension passes selection, source and target to the Dock", async () =>
  extension(source, async ({ run, context }) => {
    const result = context.waitForEvent("page", { timeout: 6000 });
    await run('field.value="' + base + '";byId("quote").click()');
    const next = await result;
    await next.waitForURL(/#dock-save=/);
    const received = new URLSearchParams(new URL(next.url()).hash.slice(1));
    assert.equal(received.get("dock-save"), base + "?article=42");
    assert.equal(received.get("source"), base);
    assert.equal(received.get("quote"), "알림 요청");
  }));
test("Installed extension restores missing tabs, windows, order and pins", async (t) => {
  // No interactive permission prompt in headless Chromium. Pre-grant just
  // the optional tabs permission in a throwaway copy for this test.
  const dir = fs.mkdtempSync(tmpdir() + "/dock-session-"),
    path = dir + "/extension";
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(source, path, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path + "/manifest.json"));
  assert.deepEqual(manifest.optional_permissions, ["tabs"]);
  manifest.permissions.push("tabs");
  delete manifest.optional_permissions;
  fs.writeFileSync(path + "/manifest.json", JSON.stringify(manifest));
  await extension(path, async ({ run, page, cdp }) => {
    await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dir });
    assert.equal(await run("permit()"), true);
    await run('byId("job").value="demo";byId("save-session").click()');
    await page.waitForTimeout(600);
    const raw = fs.readFileSync(dir + "/demo.json", "utf8");
    const data = JSON.parse(raw);
    assert.equal(data.windows.length, 1);
    assert.equal(data.windows[0][0].url, base + "?a=b#test");
    data.windows[0][0].pinned = true;
    data.windows[0].push({ url: base + "?new=2", pinned: false });
    data.windows.push([{ url: base + "?second=true", pinned: false }]);
    await run(
      "(()=>{const dt=new DataTransfer(); dt.items.add(new File([" +
        JSON.stringify(JSON.stringify(data)) +
        '],"test.json"));upload.files=dt.files;byId("review-session").click()})()',
    );
    await page.waitForTimeout(450);
    console.log(await run("message.textContent"));
    assert.equal(await run("apply.hidden"), false);
    await run("apply.click()");
    await page.waitForTimeout(1200);
    console.log(await run("message.textContent"));
    const check = (await run("windows()")).map((w) => w.tabs.map((t) => [t.url, t.pinned]));
    assert.equal(check.length, 2);
    assert.deepEqual(
      check.find((v) => v.length === 2),
      [
        [base + "?a=b#test", true],
        [base + "?new=2", false],
      ],
    );
    assert.deepEqual(
      check.find((v) => v.length === 1),
      [[base + "?second=true", false]],
    );
  });
});

test("Korean reading queue produces nonempty PCM", { skip: !process.env.E2E_SPEECH_PCM }, async () =>
  browser(["--enable-speech-dispatcher"], async ({ page, context }) => {
    await signIn(context);
    const status = await (await context.request.get(base + "api/auth/status")).json();
    const key = "dock:listen:" + JSON.stringify([status.username, status.role]);
    await page.evaluate(
      (key) =>
        localStorage.setItem(
          key,
          JSON.stringify({
            list: [{ title: "합성", text: "독에서 소리를 읽습니다.\n다음 문장을 읽습니다." }],
            index: 0,
            speed: 1,
          }),
        ),
      key,
    );
    await page.reload();
    await page.locator(".startpage-panel").waitFor();
    await page.evaluate(() => speechSynthesis.getVoices());
    await page.waitForFunction(() => speechSynthesis.getVoices().length > 0);
    console.log("voices", await page.evaluate(() => speechSynthesis.getVoices().length));
    const start = Date.now();
    await page.getByRole("button", { name: "이어 듣기", exact: true }).click();
    await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key)).list.length === 0, key, {
      timeout: 6500,
    });
    const file = process.env.E2E_SPEECH_PCM;
    assert(fs.statSync(file).mtimeMs > start);
    const buf = fs.readFileSync(file);
    assert(buf.length > 2000 && buf.some((v) => v !== 0));
  }),
);

test("Sidebar in installed extension follows active site and writes account tasks", async (t) => {
 const {createServer}=await import("node:http")
 const server=createServer((_req,res)=>{res.writeHead(200,{"Content-Type":"text/html"});res.end("<title>Long page</title><p style='height:4096px'>hello</p>")})
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve))
 t.after(()=>server.close())
 const sampleOrigin="http://127.0.0.1:"+server.address().port
 const dir=fs.mkdtempSync(tmpdir()+"/dock-sidebar-"),path=dir+"/extension"
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 fs.cpSync(source,path,{recursive:true})
 const manifest=JSON.parse(fs.readFileSync(path+"/manifest.json","utf8"))
 manifest.permissions.push("tabs")
 delete manifest.optional_permissions
 manifest.host_permissions=["http://127.0.0.1/*"]
 fs.writeFileSync(path+"/manifest.json",JSON.stringify(manifest))
 await extension(path,async({page,context,run})=>{
  await signIn(context)
  const get=async name=>(await context.request.get(base+"api/hub/wave/"+name)).json()
  const save=async(name,data)=>{
   const r=await context.request.put(base+"api/hub/wave/"+name,{data:{...data,revision:(await get(name)).revision},headers:{"X-CatppuccinDock":"1"}})
   assert.equal(r.status(),200)
  }
  const old=await get("dock"),notes=await get("notes")
  try {
   await save("dock",{...old,sidebar:true})
   const url=await run('chrome.storage.local.set({url:'+JSON.stringify(base)+'}).then(()=>chrome.runtime.getURL("side.html"))')
   await page.goto(base)
   await page.waitForFunction(()=>!!window.dockSide)
   const side=await context.newPage()
   side.setDefaultTimeout(6200)
   await side.goto(url)
   const site=await context.newPage()
   await site.goto(sampleOrigin+"/hello?private=yes")
   await site.bringToFront()
   await side.locator("#refresh").evaluate(el=>el.click())
   await side.locator("#links a").first().waitFor()
   await side.getByText(sampleOrigin,{exact:true}).waitFor()
   await side.evaluate(()=>{
    document.querySelector("textarea").value="사이드바에서 기록"
    document.querySelector("#task").checked=true
    document.querySelector("form").requestSubmit()
   })
   await side.locator("#entries span").getByText("사이드바에서 기록").waitFor()
   const first=(await get("notes")).entries[0]
   assert.equal(first.site,sampleOrigin)
   assert.equal(first.task,true)
   await side.locator("#entries input").first().evaluate(el=>el.click())
   await side.locator("#entries span[style*=line-through]").first().waitFor()
   assert.equal((await get("notes")).entries[0].done,true)
   await site.evaluate(()=>scrollTo(0,920))
   assert.equal(await site.evaluate(()=>scrollY),920)
   await side.locator("#mark-position").evaluate(el=>el.click())
   await side.locator("#positions button").first().waitFor()
   const restored=context.waitForEvent("page",{timeout:6000})
   await side.locator("#positions button").first().evaluate(el=>el.click())
   const reopened=await restored
   await reopened.waitForURL(site.url(),{timeout:6000})
   await reopened.waitForFunction(()=>scrollY===920,null,{timeout:6000})
   assert.equal(reopened.url(),site.url())
   await reopened.close()
   await site.bringToFront()
   await side.locator("#refresh").evaluate(el=>el.click())
   await side.locator("#positions button").last().waitFor()
   await side.locator("#positions button").last().evaluate(el=>el.click())
   await side.locator("#positions button").first().waitFor({state:"detached"})
   await side.locator("#music").evaluate(el=>el.click())
   await page.waitForURL(/app=music/)
   await page.bringToFront()
   await side.locator("#refresh").evaluate(el=>el.click())
   await side.getByText(new URL(base).origin,{exact:true}).waitFor()
   assert.equal(await side.locator("#entries span").getByText("사이드바에서 기록").count(),0)
  }finally{
   await save("notes",notes)
   await save("dock",old)
  }
 })
})
