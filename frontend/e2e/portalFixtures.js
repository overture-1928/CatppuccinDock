import { test, expect } from '@playwright/test';

export const username = process.env.E2E_USERNAME;
export const password = process.env.E2E_PASSWORD;
export const headers = { 'X-CatppuccinDock': '1' };

// Each spec owns an isolated stack and registers its own worker hooks.
export function usePortalFixture() {
  const ownerCookies = [];
  let pageErrors;
  test.beforeAll(async ({ request }) => {
    const health = await request.get('/api/health');
    expect(await health.json()).toMatchObject({ status: 'ok', database: 'ok', storage: 's3' });
    const status = await request.get('/api/auth/status');
    if ((await status.json()).setup_required) {
      const setup = await request.post('/api/auth/setup', {
        headers, data: { username, password, setup_code: process.env.E2E_SETUP_CODE },
      });
      expect(setup.status()).toBe(200);
    } else {
      // Playwright restarts a worker after a failure; reuse only this stack's fixture owner.
      expect((await request.post('/api/auth/login', { headers, data: { username, password } })).status()).toBe(200);
    }
    ownerCookies.push(...(await request.storageState()).cookies);
  });

  test.beforeEach(async ({ page }) => {
    pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    // Only optional external data is stubbed. Auth, bookmarks, media and S3 use real services.
    await page.route('**/api/weather**', route => route.fulfill({ json: { available: false } }));
    await page.route('**/api/bookmark-tools/preview', route => route.fulfill({
      json: { name: 'Browser bookmark', icon: 'world', notice: '테스트 미리보기' },
    }));
  });

  test.afterEach(() => {
    expect(pageErrors).toEqual([]);
  });

  async function freshDock({page}) {
    await page.context().addCookies(ownerCookies);
    const data = {username:'dock-check-'+Date.now(), password};
    expect((await page.request.post('/api/admin/users',{headers,data})).ok()).toBeTruthy();
    await page.context().clearCookies();
    const login = await page.request.post('/api/auth/login', {headers, data});
    expect(login.status()).toBe(200);
  }

  return { freshDock, ownerCookies };
}
