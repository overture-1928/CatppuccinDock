import { test, expect } from "@playwright/test";
import axe from "axe-core";

const headers = { "X-CatppuccinDock": "1" };
const account = { username:process.env.E2E_USERNAME, password:process.env.E2E_PASSWORD };

async function signIn(page) {
  const info = await (await page.request.get("/api/auth/status")).json();
  const setup = info.setup_required;
  const data = setup ? {...account,setup_code:process.env.E2E_SETUP_CODE} : account;
  expect((await page.request.post("/api/auth/"+(setup?"setup":"login"),{data,headers})).ok()).toBeTruthy();
}

async function audit(page, name) {
  await page.evaluate(axe.source);
  const result = await page.evaluate(async()=>{
    await globalThis.document.fonts.ready;
    const report = await globalThis.axe.run(globalThis.document,{
      runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"]},
    });
    return {
      passes:report.passes.length,
      violations:report.violations.map(({id,nodes})=>[id,nodes.map(n=>n.target)]),
    };
  });
  expect(result.passes,name).toBeGreaterThan(5);
  expect.soft(result.violations,name).toEqual([]);
  expect.soft(await page.locator("html").evaluate(el=>el.scrollWidth-el.clientWidth),name).toBeLessThanOrEqual(1);
}

test("release · sign-out in another tab closes account data and clears local drafts", async({page,context})=>{
  await signIn(page);
  await page.goto("/admin/?section=security");
  const panel=page.locator("#settings-section-panel");
  await expect(panel).toBeVisible();
  await page.evaluate(()=>globalThis.sessionStorage.setItem("dock:app-drafts:v1:/","draft"));
  const second=await context.newPage();
  await second.goto("/admin/");
  await second.locator(".logout-button").first().click();
  await expect(page.locator(".login-reason")).toContainText("다른 탭");
  await expect(panel).toHaveCount(0);
  expect(await page.evaluate(()=>globalThis.sessionStorage.getItem("dock:app-drafts:v1:/"))).toBeNull();
  await expect(second.locator(".login-page")).toBeVisible();
});

test("release · account change closes the previous view without sending a save to the new one",async({page})=>{
  await signIn(page);
  const current=await (await page.request.get("/api/auth/status")).json();
  expect(current.account_context).toBeTruthy();
  const first=page.waitForRequest("**/api/portal");
  await page.goto("/");
  expect((await first).headers()["x-dock-context"]).toBe(current.account_context);
  await expect(page.locator(".startpage-panel")).toBeVisible();
  await page.route("**/api/auth/status",r=>r.fulfill({json:{...current,role:"member",account_context:"fixture.member"}}));
  await page.evaluate(()=>globalThis.dispatchEvent(new globalThis.PageTransitionEvent("pageshow",{persisted:true})));
  await expect(page.getByRole("alert")).toContainText("계정 또는 권한");
  await expect(page.locator(".startpage-panel")).toHaveCount(0);
  await audit(page,"changed account");
});

test("release · a proxy HTML success cannot replace login or silently discard input",async({page})=>{
  await page.setViewportSize({width:320,height:640});
  await page.route("**/api/auth/status",async r=>r.fulfill({json:{...await (await r.fetch()).json(),setup_required:false,password_login_enabled:true}}));
  await page.route("**/api/auth/login",r=>r.fulfill({status:200,contentType:"text/html",body:"<html>proxy error</html>"}));
  await page.goto("/");
  await page.getByRole("button",{name:/^EN .*Switch to English/}).click();
  await expect(page.locator("html")).toHaveAttribute("lang","en");
  await page.reload();
  const name=page.getByLabel("Username",{exact:true});
  await name.fill("demo");
  await page.locator("#password").fill("fixture");
  await page.locator(".login-submit").click();
  await expect(page.getByRole("alert")).toContainText("could not be confirmed");
  await expect(name).toHaveValue("demo");
  await audit(page,"mobile login");
  await page.getByRole("button",{name:"한국어로 전환"}).click();
  await expect(name).toHaveCount(0);
  await expect(page.locator("input[name=username]")).toHaveValue("demo");
});


test("release · member permissions hide administrative views and reject a stale administrator request",async({page})=>{
  await signIn(page);
  const initial=await (await page.request.get("/api/auth/status")).json();
  const member={username:"trial-"+Date.now(),password:account.password};
  const added=await page.request.post("/api/admin/users",{headers,data:member});
  expect(added.ok()).toBeTruthy();
  const login=await page.request.post("/api/auth/login",{headers,data:member});
  expect(login.ok()).toBeTruthy();
  const status=await (await page.request.get("/api/auth/status")).json();
  expect(status.role).toBe("member");
  const stale=await page.request.post("/api/today/tasks",{
    headers:{...headers,"X-Dock-Context":initial.account_context},data:{name:"stale administrator draft"},
  });
  expect(stale.status()).toBe(409);
  expect(stale.headers()["x-dock-issue"]).toBe("account-changed");
  expect((await page.request.get("/api/admin/users")).status()).toBe(403);
  expect((await (await page.request.get("/api/today")).json()).tasks).toEqual([]);
  await page.setViewportSize({width:360,height:680});
  await page.goto("/admin/?section=users");
  const panel=page.locator("#settings-section-panel");
  await expect(panel).toBeVisible();
  await expect(panel).not.toHaveAttribute("data-section","users");
  await expect(page.getByText(initial.username,{exact:true})).toHaveCount(0);
  await audit(page,"member settings");
});

test("release · keyboard focus for MFA and recovery from a failed module download",async({page})=>{
  await page.route("**/api/auth/status",async r=>r.fulfill({json:{
    ...await (await r.fetch()).json(),authenticated:false,mfa_required:true,setup_required:false,
  }}));
  await page.goto("/");
  await expect(page.locator("input[name=mfa_code]")).toBeFocused();
  await audit(page,"two-factor sign-in");
  await page.unroute("**/api/auth/status");
  await signIn(page);
  await page.route(/\/assets\/Admin-[\w-]+\.js$/,r=>r.abort());
  await page.goto("/admin/");
  await expect(page.getByRole("alert")).toContainText("화면을 열지 못했습니다");
  await audit(page,"failed module");
  await page.unrouteAll({behavior:"wait"});
  await page.getByRole("button",{name:"새로고침",exact:true}).click();
  await expect(page.locator("#settings-section-panel")).toBeVisible();
});

test("release · accessibility across settings, the dock and each app",async({page})=>{
  const {apps}=await import("../src/features/apps/catalog.ts");
  const sections=["bookmarks","preferences","security","sso","users","groups","shared","library",
    "backup","trash","settings","backgrounds","monitoring","footer","import","sync","proxmox","prometheus","jellyfin","integrations"];
  const routes=[...sections.map(id=>"/admin/?section="+id),"/","/#calendar","/#widgets","/?app=all",...apps.map(app=>"/?app="+app.id)];
  test.setTimeout(routes.length*8000);
  await signIn(page);
  await page.route("**/api/weather**",route=>route.fulfill({json:{available:false}}));
  await page.route("https://**",route=>route.abort());
  for(const path of routes) await test.step(path,async()=>{
    await page.setViewportSize({width:1440,height:900});
    await page.goto(path,{waitUntil:"domcontentloaded"});
    if(path.startsWith("/admin/")){
      const id=path.split("=")[1];
      await expect(page.locator('#settings-section-panel[data-section="'+id+'"] .settings-section, #settings-section-panel[data-section="'+id+'"] .integration-browser').first()).toBeVisible();
    } else {
      await expect(page.locator(".startpage-panel")).toBeVisible();
      if(path.startsWith("/#")){
        const target=page.locator(".dock-views button").nth(path==="/#calendar"?1:2);
        await target.click();
        await expect(target).toHaveAttribute("aria-pressed","true");
      }
      const app=apps.find(tool=>path==="/?app="+tool.id);
      if(app) await expect(page.locator(".startpage-heading h1")).toHaveText(app.name);
    }
    await audit(page,path);
  });
});

test("release · expired session returns to sign-in without retaining the protected view",async({page})=>{
  await signIn(page);
  await page.goto("/");
  await expect(page.locator(".startpage-panel")).toBeVisible();
  await expect(page.locator("footer.startpage-statusbar")).toHaveRole("group");
  await page.request.post("/api/auth/logout",{headers});
  await page.evaluate(()=>globalThis.dispatchEvent(new globalThis.PageTransitionEvent("pageshow",{persisted:true})));
  await expect(page.locator(".login-reason")).toContainText("세션이 만료");
  await expect(page.locator(".startpage-panel")).toHaveCount(0);
  await page.setViewportSize({width:320,height:640});
  await expect(page.locator(".login-submit")).toBeInViewport();
  await audit(page,"session expired");
});
