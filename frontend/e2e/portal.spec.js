import { test, expect } from '@playwright/test';
import { controlContrast } from './controlContrast.js';
import { headers, username, password, usePortalFixture } from './portalFixtures.js';

const { ownerCookies } = usePortalFixture();

async function login(page) {
  await page.goto('/');
  await page.getByLabel('아이디', { exact: true }).fill(username);
  await page.getByLabel('비밀번호', { exact: true }).fill(password);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page.getByRole('link', { name: '설정', exact: true })).toBeVisible();
}

test('login rejects a wrong password, accepts the owner and logout revokes access', async ({ page }) => {
  expect((await page.request.get('/api/portal')).status()).toBe(401);
  await page.goto('/');
  await page.getByLabel('아이디', { exact: true }).fill(username);
  await page.getByLabel('비밀번호', { exact: true }).fill('incorrect-browser-password');
  const failure = page.waitForResponse(response => response.url().endsWith('/api/auth/login'));
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  expect((await failure).status()).toBe(401);
  await expect(page.getByRole('alert')).toBeVisible();
  await login(page);
  await page.getByRole('button', { name: '로그아웃', exact: true }).click();
  await expect(page.getByRole('button', { name: '로그인', exact: true })).toBeVisible();
  expect((await page.request.get('/api/portal')).status()).toBe(401);
});

test('quick-add saves a bookmark and it survives a full page reload', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: '화면 순서 편집', exact: true }).click();
  await page.getByRole('button', { name: '북마크 빠른 추가', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '북마크 빠른 추가', exact: true });
  await dialog.getByLabel('북마크 URL', { exact: true }).fill('https://bookmark.example.test/browser');
  await expect(dialog.getByText('테스트 미리보기', { exact: true })).toBeVisible();
  await dialog.getByLabel('북마크 이름', { exact: true }).fill('E2E 북마크');
  await dialog.locator('.icon-picker-current').click();
  const icons=page.locator('.icon-browser');
  await icons.getByLabel('아이콘 검색',{ exact:true }).fill('서버');
  await icons.locator('.icon-choice[title="server"]').first().click();
  await dialog.getByLabel('아이콘 색상 직접 지정').check();
  await dialog.getByLabel('아이콘 색상 코드').fill('A5b');
  await dialog.getByRole('button', { name: '북마크 저장', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.quick-add-notice')).toContainText('E2E 북마크');
  await page.getByRole('button', { name: '화면 편집 완료', exact: true }).click();
  async function verifyBookmark() {
    // The last row can be folded when the runner uses a wider fallback font.
    const link = page.locator('.startpage-links a[title="E2E 북마크"]');
    await expect(link).toHaveCount(1);
    if (await link.evaluate(node => Boolean(node.closest('[inert]')))) {
      const group = page.locator('.startpage-category').filter({has:link});
      await group.locator('.category-more[aria-expanded="false"]').click();
      const next = group.getByRole('button', { name: '다음 북마크 페이지' });
      while (await next.isVisible() && await next.isEnabled()) await next.click();
    }
    const bookmark = page.getByRole('link', { name: 'E2E 북마크', exact: true });
    await expect(bookmark).toHaveAttribute('href', 'https://bookmark.example.test/browser');
    await expect(bookmark).toBeInViewport();
  }
  await verifyBookmark();
  await page.reload();
  await verifyBookmark();
  await page.getByRole('link', { name: '설정', exact: true }).click();
  await page.getByRole('button', { name: 'E2E 북마크 수정', exact: true }).click();
  const edit = page.getByRole('dialog');
  await expect(edit.locator('.icon-picker-current')).toHaveCount(1);
  await expect(edit.locator('.icon-picker-current')).toContainText('server');
  await expect(edit.getByLabel('아이콘 색상 코드')).toHaveValue('#aa55bb');
  await edit.locator('.icon-picker-current').click();
  await icons.getByLabel('아이콘 검색',{ exact:true }).fill('도커');
  await icons.locator('.icon-choice[title*="docker"]').first().click();
  await expect(edit.locator('.icon-picker-current')).toContainText('docker');
  await edit.getByLabel('이름', { exact: true }).fill('편집한 북마크');
  await edit.getByRole('button', { name: '저장', exact: true }).click();
  await expect(edit).not.toBeVisible();
  await page.goto('/');
  await page.getByRole('button', { name: '검색 열기' }).click();
  await page.getByRole('combobox', { name: '검색어' }).fill('편집한 북마크');
  await expect(page.getByRole('option', { name: /편집한 북마크/ }).first())
    .toHaveAttribute('href', 'https://bookmark.example.test/browser');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
});

test('search preserves Korean IME composition, the caret and the submitted query', async ({ page }) => {
  await page.context().addCookies(ownerCookies);
  const queries = [];
  await page.route('**/api/search/suggestions', route => {
    queries.push(route.request().postDataJSON().query);
    return route.fulfill({json:{available:true, suggestions:['한글 검색']}});
  });
  await page.route('https://google.com/search**', route => route.fulfill({body:'Search result'}));
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', {name:'검색 열기'}).click();
  const input = page.getByRole('combobox', {name:'검색어'});
  await expect(input).toBeFocused();
  await input.pressSequentially('!g ');

  // fill() inserts complete text and does not exercise the IME replacement range.
  const cdp = await page.context().newCDPSession(page);
  async function compose(...steps) {
    for (const text of steps) {
      await cdp.send('Input.imeSetComposition', {text, selectionStart:text.length, selectionEnd:text.length});
    }
  }
  await compose('ㅎ', '하', '한');
  await cdp.send('Input.insertText', {text:'한'});
  await compose('ㄱ', '그', '글');
  await expect(input).toHaveValue('!g 한글');
  await input.dispatchEvent('keydown', {key:'Enter', isComposing:true});
  await page.clock.fastForward(500);
  await expect(input).toBeFocused();
  expect(queries).toEqual([]);
  await cdp.send('Input.insertText', {text:'글'});
  await page.clock.fastForward(500);
  await expect(page.getByRole('option', {name:'한글 검색', exact:true})).toBeVisible();
  expect(queries).toEqual(['한글']);

  await input.press('ArrowLeft');
  await input.pressSequentially('ab');
  await expect(input).toHaveValue('!g 한ab글');
  await input.press('Backspace');
  await input.press('Backspace');
  await input.press('Shift+ArrowRight');
  await compose('ㄱ', '구', '국');
  await cdp.send('Input.insertText', {text:'국'});
  await expect(input).toHaveValue('!g 한국');
  await input.press('Enter');
  await expect(page).toHaveURL('https://google.com/search?q=' + encodeURIComponent('한국'));
});

test('calendar selection and theme switching work across a reload', async ({ page }) => {
  await page.context().addCookies(ownerCookies);
  await page.goto('/');
  await page.getByRole('button', { name: '시계 · 달력 열기' }).click();
  const calendar = page.getByRole('dialog', { name: '달력', exact: true });
  await expect(calendar.locator('[aria-current="date"]')).toHaveCount(1);
  const month = calendar.getByRole('combobox', { name: '달력 월' });
  const initial = await month.innerText();
  await calendar.getByRole('button', { name: '다음 달' }).click();
  await expect(month).not.toHaveText(initial);
  await calendar.getByRole('button', { name: '오늘로 돌아가기' }).click();
  await expect(month).toHaveText(initial);
  await page.keyboard.press('Escape');
  await expect(calendar).not.toBeVisible();
  await page.getByRole('button', { name: '다크 테마로 변경' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'mocha');
  await page.getByRole('button', { name: '라이트 테마로 변경' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'latte');
});

test('every registered admin settings section loads directly', async ({ page }) => {
  await page.context().addCookies(ownerCookies);
  const { order } = await (await page.request.get('/api/navigation')).json();
  expect(order).toContain('import');
  // This scenario loads a full document for each registered provider.
  test.setTimeout(45000 + order.length * 1800);
  for (const section of order) {
    await page.goto('/admin/?section=' + encodeURIComponent(section));
    const panel = page.locator('#settings-section-panel');
    await expect(panel, section).toHaveAttribute('data-section', section);
    await expect(panel.locator('.settings-section').first(), section).toBeVisible();
  }
});

test('uploaded GIF is stored in Garage and displayed as a new tab background', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { name: '설정', exact: true }).click();
  await page.getByRole('button', { name: '탭 추가', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('이름', { exact: true }).fill('E2E GIF');
  // A tiny valid GIF is sufficient to exercise browser upload and the real media/S3 path.
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAAAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  await dialog.getByLabel('GIF 파일 선택', { exact: true }).setInputFiles({
    name: 'browser-fixture.gif', mimeType: 'image/gif', buffer: gif,
  });
  await expect(dialog.getByText('GIF를 선택했어요. 아래 저장 버튼을 누르면 메인에 적용됩니다.', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '저장', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const portal = await (await page.request.get('/api/portal')).json();
  const tab = portal.tabs.find(item => item.name === 'E2E GIF');
  expect(tab.background_id).toBeTruthy();
  const mediaPath = `/api/backgrounds/${tab.background_id}/content`;
  const media = await page.request.get(mediaPath);
  expect(media.status()).toBe(200);
  expect(media.headers()['content-type']).toContain('image/gif');
  expect(await media.body()).toEqual(gif);
  await page.goto('/');
  await page.getByRole('button', { name: 'E2E GIF 탭', exact: true }).click();
  const art = page.locator('.startpage-art');
  await expect(art).toHaveCSS('background-image', new RegExp(tab.background_id));
});

test('account dashboard persists edits, drag, resize and duplication across bookmark tabs', async ({ page }) => {
  await login(page);
  const name = '위젯 테스트 ' + Date.now();
  const tab = await page.request.post('/api/tabs', { headers, data: { name, position: 100 } });
  expect(tab.ok()).toBe(true);
  const { id } = await tab.json();
  await page.reload();
  const tabs = (await (await page.request.get('/api/portal')).json()).tabs;
  const path = '/api/dashboard/layout';
  const widgets = async () => (await (await page.request.get(path)).json()).widgets;
  const cards = page.locator('.dashboard-widget');
  const button = name => page.getByRole('button', { name, exact: true });
  const edit = () => button('화면 순서 편집').click();
  await button(name + ' 탭').click();
  await edit();
  await button('위젯 추가').click();
  const dialog = page.getByRole('dialog', { name: '위젯 추가' });
  await dialog.getByText('북마크 서비스 상태', { exact: false }).click();
  await dialog.getByLabel('위젯 제목').fill('서비스 현황');
  await dialog.getByRole('button', { name: '위젯 추가', exact: true }).click();
  await expect(cards).toHaveCount(1);
  const other = await page.context().newPage();
  await other.route('**/api/weather**', route => route.fulfill({ json: { available: false } }));
  await other.goto('/');
  await expect(other.locator('.startpage-heading h1')).toHaveText('위젯');
  await other.getByRole('button', { name: '화면 순서 편집', exact: true }).click();
  await other.getByRole('button', { name: '서비스 현황 설정', exact: true }).click();
  await other.getByLabel('위젯 제목').fill('덮어쓰면 안 되는 제목');

  await button('서비스 현황 설정').click();
  await page.getByLabel('새로고침 간격 (초)').fill('120');
  await button('설정 저장').click();
  await expect.poll(async () => (await widgets())[0].config.refresh_interval).toBe(120);

  const conflict = other.waitForResponse(response =>
    response.url().endsWith(path) && response.request().method() === 'PUT');
  await other.getByRole('button', { name: '설정 저장', exact: true }).click();
  expect((await conflict).status()).toBe(409);
  await expect(other.getByText(/다른 화면에서 위젯을 변경했습니다/)).toBeVisible();
  expect((await widgets())[0].title).toBe('서비스 현황');
  await other.close();
  await page.bringToFront();

  async function drag(selector, dx, dy) {
    const handle = cards.first().locator(selector);
    // Refocusing the tab can refresh the board, temporarily disabling edits.
    await handle.hover();
    await expect(button('서비스 현황 설정')).toBeEnabled();
    const initial = await cards.first().boundingBox();
    const box = await handle.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    try {
      await page.mouse.move(x + dx, y + dy, { steps: 15 });
      // Release only after the grid has painted the new position or width.
      const field = selector === '.widget-grip' ? 'x' : 'width';
      await expect.poll(async () => (await cards.first().boundingBox())[field]).toBeGreaterThan(initial[field]);
    } finally {
      await page.mouse.up();
    }
  }
  await drag('.react-resizable-handle-se', 104, 0);
  await expect.poll(async () => (await widgets())[0].layout.w).toBeGreaterThan(4);
  await drag('.widget-grip', 212, 0);
  await expect.poll(async () => (await widgets())[0].layout.x).toBeGreaterThan(0);
  await button('서비스 현황 복제').click();
  await expect(cards).toHaveCount(2);
  const saved = await widgets();
  await button(tabs[1].name + ' 탭').click();
  await expect(cards).toHaveCount(0);
  await expect(page.locator('.startpage-heading h1')).toHaveText(tabs[1].name);
  await page.getByRole('group', {name:'독 보기'}).getByRole('button',{name:/위젯/}).click();
  await expect(cards).toHaveCount(2);
  await expect(page.locator('.startpage-heading h1')).toHaveText('위젯');
  await expect(page.locator('.panel-navigation-next')).not.toBeVisible();
  await page.reload();
  await expect(cards).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(cards.first()).toBeVisible();
  expect(await page.locator('body').evaluate(body => body.scrollWidth <= body.clientWidth)).toBe(true);
  expect(await widgets()).toEqual(saved);
  await edit();
  for (const count of [1, 0]) {
    await button('서비스 현황 삭제').first().click();
    await page.getByRole('dialog',{name:'변경 확인'}).getByRole('button',{name:'확인'}).click();
    await expect(cards).toHaveCount(count);
  }
  expect(await widgets()).toEqual([]);
  expect((await page.request.delete('/api/tabs/' + id, { headers })).ok()).toBe(true);
});

test('settings discovers module editors, supports keyboard navigation and saves menu order', async ({ page }) => {
  await login(page);
  await page.goto('/admin/?section=proxmox');
  await expect(page.locator('[data-settings-anchor="proxmox"]')).toBeVisible();
  await page.getByRole('button', { name: '서비스 목록', exact: true }).click();
  const service = page.getByRole('searchbox', { name: '서비스 및 서버 검색' });
  await service.fill('프록시 변경');
  await service.press('ArrowDown');
  await expect(page.locator('[data-service="sync"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#settings-section-panel')).toHaveAttribute('data-section', 'sync');
  const search = page.getByRole('searchbox', { name: '설정 기능 검색' });
  await search.fill('크롬 앱 설치');
  await search.press('Enter');
  await expect(page.locator('[data-settings-anchor="install"]')).toBeVisible();
  const nav = page.getByRole('navigation', { name: '설정 메뉴' });
  const first = nav.locator('.nav-item').first();
  await expect(first).toHaveText('내 북마크');
  await page.getByRole('button', { name: '메뉴 순서 편집', exact: true }).click();
  await nav.getByRole('button', { name: /내 북마크 메뉴 순서 변경/ }).press('ArrowDown');
  await expect(first).toHaveText('개인 설정 · 앱 설치');
  await page.reload();
  await expect(first).toHaveText('개인 설정 · 앱 설치');
  await page.getByRole('button', { name: '메뉴 순서 편집', exact: true }).click();
  await page.getByRole('button', { name: '메뉴 기본 순서 복원' }).click();
  await expect(first).toHaveText('내 북마크');
});

test('original dock proportions, category columns, mouse and touch swipes and edit mode', async ({ page }) => {
  await page.context().addCookies(ownerCookies);
  await page.goto('/');
  const heading = page.locator('.startpage-heading h1');
  await expect(heading).toBeVisible();
  const initial = await heading.textContent();
  const categories = page.locator('.startpage-category');
  const first = await categories.first().boundingBox();
  const second = await categories.nth(1).boundingBox();
  expect(second.y).toBeCloseTo(first.y);
  expect(second.x).toBeGreaterThan(first.x);
  const panel = await page.locator('.startpage-panel').boundingBox();
  const footer = await page.locator('.startpage-statusbar').boundingBox();
  const art = page.locator('.startpage-art');
  const title = page.locator('.startpage-art-title');
  const artBox = await art.boundingBox();
  const textBox = await title.boundingBox();
  expect(panel.width).toBeCloseTo(1440 * 0.84, 1);
  expect(footer.width).toBeCloseTo(panel.width, 1);
  const top = await page.locator('.dock-topbar').boundingBox();
  expect(top.width).toBeCloseTo(panel.width, 1);
  expect(top.y + top.height).toBeCloseTo(panel.y, 1);
  expect(footer.height).toBeGreaterThan(top.height);
  expect(footer.y - panel.y - panel.height).toBeCloseTo(22, 1);
  expect(textBox.x + textBox.width / 2).toBeCloseTo(artBox.x + (artBox.width - 1) / 2, 1);
  await expect(page.locator('.statusbar-tabs .active')).toHaveText(initial);
  // An unread priority notice precedes the five permanent actions on a used account.
  const bar = page.locator('.dock-topbar .dock-actions');
  const actions = bar.locator('button:not(.at-urgent)');
  await expect(actions).toHaveText(['', '', '독 센터', '할 일', '메모 작성']);
  const urgent = bar.locator('button.at-urgent');
  if (await urgent.count()) {
    await expect(urgent).toHaveCount(1);
    await expect(bar.locator('button').first()).toHaveText(/^중요 [1-9]\d*$/);
    await expect(urgent).toHaveAttribute('title', /\S/);
  }
  await expect(actions.nth(0)).toHaveAccessibleName('보관함과 서비스 분석');
  await expect(actions.nth(1)).toHaveAccessibleName('알림 센터');
  await expect(actions.nth(2)).toHaveAccessibleName('독 센터');
  await expect(page.locator('.category-add')).toHaveCount(0);
  await page.getByRole('button', { name: '화면 순서 편집' }).click();
  const category = await categories.nth(1).locator('h2 span').textContent();
  await categories.nth(1).locator('.category-add').click();
  await expect(page.getByRole('combobox', { name: '빠른 추가 카테고리' })).toHaveText(category);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '화면 편집 완료' }).click();
  async function drag(dx) {
    const box = await art.boundingBox();
    const x = box.x + box.width * .5, y = box.y + box.height * .6;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 12 });
    if(Math.abs(dx)===150 && await page.locator('.startpage-panel[data-swipeable=true]').count()){
      const current=await page.locator('.startpage-content:not([inert])').boundingBox();
      const adjacent=await page.locator('.startpage-content[inert]').boundingBox();
      expect(current.x-box.x).toBeCloseTo(dx,0);
      expect(adjacent.x-current.x).toBeCloseTo(-Math.sign(dx)*current.width,0);
    }
    await page.mouse.up();
  }
  await drag(-25);
  await expect(heading).toHaveText(initial);
  await drag(-150);
  await expect(heading).not.toHaveText(initial);
  await drag(150);
  await expect(heading).toHaveText(initial);
  await page.getByRole('button', { name: '화면 순서 편집' }).click();
  await drag(-150);
  await expect(heading).toHaveText(initial);
  await page.getByRole('button', { name: '화면 편집 완료' }).click();
  await page.setViewportSize({width: 390, height: 844});
  await art.scrollIntoViewIfNeeded();
  const box = await art.boundingBox();
  const content = await page.locator('.startpage-main').boundingBox();
  expect(box.x + box.width).toBeCloseTo(content.x, 1);
  expect(box.height).toBeCloseTo(content.height, 1);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', {enabled: true});
  for (const x of [280, 240, 200, 160, 120]) {
    await cdp.send('Input.dispatchTouchEvent', {type: x === 280 ? 'touchStart' : 'touchMove', touchPoints: [{x, y: box.y + box.height * .65}]});
  }
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await expect(heading).not.toHaveText(initial);
  expect(await page.locator('body').evaluate(el => el.scrollWidth <= el.ownerDocument.documentElement.clientWidth)).toBe(true);
});

test('recent bookmarks stay selected across tabs, views, editing and reloads', async ({page}) => {
  await page.context().addCookies(ownerCookies);
  await page.goto('/');
  const button = name => page.getByRole('button', {name, exact:true});
  const recent = button('최근 사용');
  await expect(button('즐겨찾기')).toHaveAttribute('aria-pressed', 'true');
  await recent.click();
  await button('chill 탭').click();
  await expect(page.locator('.startpage-heading h1')).toHaveText('chill');
  await expect(recent).toHaveAttribute('aria-pressed', 'true');
  await button('dev 탭').click();
  await expect(recent).toHaveAttribute('aria-pressed', 'true');
  await button('위젯').click();
  await button('북마크').click();
  await expect(recent).toHaveAttribute('aria-pressed', 'true');
  await button('화면 순서 편집').click();
  await button('화면 편집 완료').click();
  await expect(recent).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(recent).toHaveAttribute('aria-pressed', 'true');
  await button('즐겨찾기').click();
  await page.reload();
  await expect(button('즐겨찾기')).toHaveAttribute('aria-pressed', 'true');
});

test('top menu offers notes immediately, keeps widget setup in edit mode and fits mobile', async ({page}) => {
  await page.context().addCookies(ownerCookies);
  await page.goto('/');
  const button = name => page.getByRole('button', {name, exact:true});
  const bar = page.getByRole('navigation', {name:'상단 메뉴'});
  await button('위젯').click();
  await expect(page.locator('.startpage-heading h1')).toHaveText('위젯');
  await expect(button('위젯 추가')).toHaveCount(0);
  await expect(button('서비스 연동')).toHaveCount(0);
  const write = bar.getByRole('button', {name:'메모 작성'});
  await expect(write.locator('span')).toBeVisible();
  await button('북마크').click();
  await expect(page.locator('.startpage-categories')).toBeVisible();
  await page.setViewportSize({width:320, height:640});
  await expect(write.locator('span')).toBeVisible();
  await write.click();
  await expect(page.getByLabel('메모 내용')).toBeFocused();
  await button('취소').click();
  await button('화면 순서 편집').click();
  await expect(write.locator('span')).toBeVisible();
  await expect(bar.getByRole('button', {name:'위젯 추가'}).locator('span')).toBeVisible();
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const footer = page.locator('.startpage-statusbar');
  expect(await footer.evaluate(el => el.scrollHeight <= el.clientHeight)).toBe(true);
  expect(await page.locator('.startpage-main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button('상단 메뉴 숨기기').click();
  await expect(bar).toHaveCount(0);
  await expect(footer.getByRole('button', {name:'메모 작성'})).toBeVisible();
  await page.reload();
  await button('화면 순서 편집').click();
  await expect(bar).toHaveCount(0);
  await button('상단 메뉴').click();
  await expect(bar).toBeVisible();
  await button('화면 편집 완료').click();
  await expect(write).toBeVisible();
  await expect(button('위젯 추가')).toHaveCount(0);
});

test('bookmark tab previews show real category counts without switching views', async ({ page }) => {
  await page.context().addCookies(ownerCookies);
  const tabs = (await (await page.request.get('/api/portal')).json()).tabs;
  await page.goto('/');
  const first = page.locator('.statusbar-tabs button').first();
  await first.hover();
  const tip = page.getByRole('tooltip');
  const categories = tabs[0].categories;
  await expect(tip).toContainText('카테고리 ' + categories.length + '개');
  await expect(tip).toContainText('북마크 ' + categories.flatMap(group => group.links).length + '개');
  await expect(tip).toContainText(categories[0].name);
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await page.keyboard.press('Tab');
  await first.focus();
  await expect(tip).toBeVisible();
  await first.click();
  await expect(tip).toHaveCount(0);
});

test('footer removal and restore affect the signed-in account across reloads', async ({ page }) => {
  await page.context().addCookies(ownerCookies);
  await page.goto('/');
  const bar = page.locator('.startpage-statusbar');
  const button = name => bar.getByRole('button', {name, exact: true});
  const optional = ['날씨', '시계', '테마', '탭 선택', '빠른 링크'];
  const extras = ['recent', 'rewind', 'indicators', 'tray', 'responses'];
  const core = bar.locator('.footer-item' + extras.map(key => ':not([data-sort-id="'+key+'"])').join(''));
  await button('화면 순서 편집').click();
  for (const label of optional) {
    await button(label + ' 하단바에서 삭제').click();
    await expect(button(label + ' 하단바에 추가')).toBeEnabled();
  }
  await page.reload();
  await button('화면 순서 편집').click();
  for (const label of optional) await expect(button(label + ' 하단바에 추가')).toBeEnabled();
  await expect(core).toHaveCount(3);
  await expect(core.locator('.footer-remove')).toHaveCount(0);
  for (const key of extras) await expect(bar.locator('[data-sort-id="'+key+'"] .footer-remove')).toHaveCount(1);
  await button('시계 하단바에 추가').click();
  await expect(bar.locator('.clock-widget')).toBeVisible();
  await button('하단바 기본 구성 복원').click();
  await expect(core).toHaveCount(8);
  await expect(core.locator('.footer-remove')).toHaveCount(5);
  for (const key of extras) await expect(bar.locator('[data-sort-id="'+key+'"] .footer-remove')).toHaveCount(1);
  await expect(button('타이머 하단바에 추가')).toBeEnabled();
});

test.describe('widget dialog backdrop', () => {
  test.use({ hasTouch: true });

  test('only a click or tap starting and ending outside dismisses the editor', async ({ page }) => {
    await page.context().addCookies(ownerCookies);
    await page.goto('/');
    await page.getByRole('button', {name:'화면 순서 편집', exact:true}).click();
    const menu = page.getByRole('navigation', {name:'상단 메뉴'});
    const dialog = page.getByRole('dialog', {name:'위젯 추가'});
    await menu.getByRole('button', {name:'위젯 추가'}).click();
    await dialog.getByLabel('위젯 검색').fill('Proxmox');
    const title = await dialog.getByRole('heading').boundingBox();
    await page.mouse.move(title.x + 4, title.y + 8);
    await page.mouse.down();
    await page.mouse.move(4, 4, {steps: 6});
    await page.mouse.up();
    await expect(dialog.getByLabel('위젯 검색')).toHaveValue('Proxmox');
    const moved = await dialog.boundingBox();
    expect(moved.x).toBeGreaterThanOrEqual(7);
    expect(moved.x).toBeLessThan(15);
    expect(moved.y).toBeGreaterThanOrEqual(7);
    expect(moved.y).toBeLessThan(15);
    await page.mouse.click(4, 4);
    await expect(dialog).toHaveCount(0);

    await menu.getByRole('button', {name:'위젯 추가'}).click();
    await dialog.getByRole('button', {name:/빠른 메모/}).click();
    const note = page.getByRole('dialog', {name:'메모 작성'});
    await note.getByLabel('메모 내용').fill('저장하지 않는 메모');
    await page.mouse.click(4, 4);
    await expect(note).toHaveCount(0);
    await expect(page.locator('.widget-note')).toHaveCount(0);

    await page.setViewportSize({width:390, height:844});
    await menu.getByRole('button', {name:'위젯 추가'}).tap();
    await dialog.getByRole('button', {name:/Proxmox VE/}).tap();
    await dialog.getByRole('button', {name:'CPU 사용량'}).tap();
    await expect(dialog.getByLabel('연동 서버')).toBeVisible();
    await page.touchscreen.tap(4, 420);
    await expect(dialog).toHaveCount(0);
  });
});

test('service picker groups Proxmox once with an overview and six individual widgets', async ({ page }) => {
  await page.context().addCookies(ownerCookies);
  await page.goto('/');
  const button = name => page.getByRole('button', {name, exact: true});
  await button('화면 순서 편집').click();
  await button('위젯 추가').click();
  const dialog = page.getByRole('dialog', {name:'위젯 추가'});
  const service = dialog.getByRole('button', {name:/Proxmox VE/});
  await expect(service).toHaveCount(1);
  await expect(dialog.getByRole('button', {name:/Jellyfin/})).toHaveCount(1);
  await dialog.getByLabel('위젯 검색').fill('CPU');
  await service.click();
  await expect(dialog.getByRole('heading', {name:'Proxmox VE'})).toBeVisible();
  await expect(dialog.locator('.widget-catalog button')).toHaveCount(7);
  await expect(button('종합 위젯')).toBeVisible();
  await button('CPU 사용량').click();
  await expect(dialog.getByLabel('연동 서버')).toBeVisible();
  await button('목록').click();
  await button('전체 목록 보기').click();
  await expect(service).toHaveCount(1);
});

test('today keeps personal tasks and saved bookmarks across views and surfaces monitored failures', async ({page}) => {
  await page.context().addCookies(ownerCookies);
  const button = name => page.getByRole('button',{name,exact:true});
  const {tabs} = await (await page.request.get('/api/portal')).json();
  const link = tabs[0].categories[0].links[0];
  const statuses = {[link.id]:{state:'down', detail:'응답 시간 초과', checked_at:Date.now()/1000}};
  await page.route('**/api/bookmark-status',route=>route.fulfill({json:statuses}));
  await page.route('**/api/bookmark-status/refresh',route=>route.fulfill({json:{statuses,refreshing:false}}));
  await page.goto('/');
  const anchor = page.locator(`.startpage-categories a[data-bookmark-id="${link.id}"]`);
  const shortcut = button(link.name+' 나중에 보기');
  await page.mouse.move(0,0);
  await expect(shortcut).toBeEnabled();
  await expect(shortcut).toHaveCSS('opacity','0');
  await expect(shortcut).toHaveCSS('pointer-events','none');
  await expect(anchor.locator(".service-status-down")).toBeVisible();
  const initial = await anchor.boundingBox();
  await anchor.hover();
  await expect(shortcut).toHaveCSS('opacity','1');
  expect(await page.locator('.save-later').evaluateAll(nodes =>
    nodes.filter(el=>globalThis.getComputedStyle(el).opacity!=='0').length)).toBe(1);
  expect((await anchor.boundingBox()).width).toBe(initial.width);
  await shortcut.click();
  await page.mouse.move(0,0);
  const saved = button(link.name+' 나중에 보기에서 빼기');
  await expect(saved).toHaveCSS('opacity','0');
  await anchor.focus();
  await page.keyboard.press('Tab');
  await expect(saved).toBeFocused();
  await expect(saved).toHaveCSS('opacity','1');
  await button('나중에 보기 1').click();
  await expect(page.locator('.today-workspace .reading a')).toHaveAttribute('href',link.url);
  await button('할 일').click();
  await page.getByLabel('할 일 내용').fill('주말 점검');
  await button('추가').click();
  const task = page.getByRole('checkbox',{name:'주말 점검'});
  await task.click();
  await expect(task).toBeChecked();
  await expect(button('할 일 0')).toBeVisible();
  await button('dev 탭').click();
  await button('캘린더').click();
  await page.reload();
  await expect(button('캘린더')).toHaveAttribute('aria-pressed','true');
  await expect(task).toBeChecked();
  await button('점검 1').click();
  await page.locator('.service-list button.entry').click();
  await expect(page.getByRole('dialog')).toContainText('응답 시간 초과');
  await button('점검할 일에 추가').click();
  await expect(page.getByLabel('할 일 내용')).toHaveValue(link.name+' 연결 확인하기');
  await page.keyboard.press('Escape');
  await button('캘린더').click();
  await button(link.name+' 나중에 보기에서 빼기').click();
  await expect(button('나중에 보기 0')).toBeVisible();
  await button('주말 점검 삭제').click();
  await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
  await expect(task).toHaveCount(0);
  await button('북마크').click();
  await expect(button(link.name+' 나중에 보기')).toHaveAttribute('aria-pressed','false');
});

test('timer is optional inside the footer', async ({ page }) => {
  await page.context().addCookies(ownerCookies);
  await page.goto('/');
  const button = name => page.getByRole('button', { name, exact: true });
  const timer = page.locator('.startpage-statusbar').getByRole('timer');
  await button('화면 순서 편집').click();
  await expect(page.getByRole('timer')).toHaveCount(0);
  await button('타이머 하단바에 추가').click();
  await button('타이머 시간').click();
  await button('5분').click();
  await button('타이머 시작').click();
  await page.reload();
  await button('타이머 일시 정지').click();
  await button('타이머 초기화').click();
  await expect(timer).toHaveText('05:00');
  await button('화면 순서 편집').click();
  await button('타이머 하단바에서 삭제').click();
  await expect(button('타이머 하단바에 추가')).toBeEnabled();
  await page.reload();
  await button('화면 순서 편집').click();
  await expect(button('타이머 하단바에 추가')).toBeEnabled();
  await expect(page.getByRole('timer')).toHaveCount(0);
  await button('타이머 하단바에 추가').click();
  await expect(timer).toHaveText('25:00');
  await button('하단바 기본 구성 복원').click();
  await expect(timer).toHaveCount(0);
});

test('write a note from bookmarks, retry a failed save and manage it in the dashboard', async ({page}) => {
  await page.context().addCookies(ownerCookies);
  await page.goto('/');
  const button = name => page.getByRole('button', {name, exact:true});
  await button('메모 작성').click();
  const note = page.getByRole('dialog', {name:'메모 작성'});
  const text = note.getByLabel('메모 내용');
  await expect(text).toBeFocused();
  await expect(button('메모 저장')).toBeDisabled();
  await text.fill('점검 목록\n프록시 확인');
  await note.getByLabel('강조색').selectOption('green');
  await page.route('**/api/dashboard/layout', route => route.fulfill({
    status:409, json:{detail:'배치가 변경되었습니다.'},
  }), {times:1});
  await button('메모 저장').click();
  await expect(note.getByRole('alert')).toHaveText('배치가 변경되었습니다.');
  await expect(text).toHaveValue('점검 목록\n프록시 확인');
  await button('메모 저장').click();
  await expect(note).toHaveCount(0);
  await expect(button('위젯 추가')).toHaveCount(0);
  await expect(page.locator('.startpage-panel .widget-note')).toBeVisible();
  await expect(page.locator('.startpage-statusbar ~ .dashboard-slot')).toHaveCount(0);
  await button('북마크').click();
  await page.reload();
  await expect(button('북마크')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.widget-note')).toHaveCount(0);
  await page.getByRole('group', {name:'독 보기'}).getByRole('button', {name:/위젯/}).click();
  await expect(page.locator('.widget-note')).toHaveText('점검 목록\n프록시 확인');
  const trigger = button('빠른 메모 상세 보기');
  const details = page.getByRole('dialog',{name:'빠른 메모 상세 정보'});
  await trigger.hover();
  await expect(details).toContainText('프록시 확인');
  await page.mouse.move(4,4);
  await expect(details).toHaveCount(0);
  await trigger.click();
  await page.mouse.move(4,4);
  await expect(details).toHaveAttribute('data-pinned','true');
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await button('화면 순서 편집').click();
  await button('빠른 메모 설정').click();
  await page.getByLabel('대표 정보').selectOption('first');
  await page.getByLabel('추가 정보').selectOption('lines');
  await button('설정 저장').click();
  await expect(page.locator('.widget-secondary')).toHaveText('2줄');
  await page.reload();
  await expect(page.locator('.widget-note')).toHaveText('점검 목록');
  await expect(page.locator('.widget-secondary')).toHaveText('2줄');
  await trigger.click();
  await expect(details).toContainText('프록시 확인');
  await page.mouse.click(4,4);
  await expect(details).toHaveCount(0);
  await button('화면 순서 편집').click();
  await button('빠른 메모 설정').click();
  const confirm = page.getByRole('dialog', {name:'변경 확인'});
  await button('위젯 삭제').click();
  await confirm.getByRole('button', {name:'취소'}).click();
  await expect(page.locator('.widget-note')).toHaveCount(1);
  await button('위젯 삭제').click();
  await confirm.getByRole('button', {name:'확인'}).click();
  await expect(page.locator('.widget-note')).toHaveCount(0);
});

test.describe('touch controls', () => {
  test.use({hasTouch:true, viewport:{width:390, height:844}});
  test('choose links in Today without permanent ribbons or changes to favorites', async ({page}) => {
    await page.context().addCookies(ownerCookies);
    const {tabs} = await (await page.request.get('/api/portal')).json();
    const link = tabs[0].categories[0].links[0];
    const button = name => page.getByRole('button',{name,exact:true});
    await page.goto('/');
    await expect(button(link.name+' 나중에 보기')).toHaveCSS('pointer-events','none');
    await button('캘린더').tap();
    await button('북마크에서 고르기').tap();
    const dialog = page.getByRole('dialog',{name:'나중에 보기'});
    await dialog.getByLabel('북마크 검색').fill(link.name);
    await button(link.name+' 나중에 보기에 추가').tap();
    await expect(dialog.getByRole('button',{name:link.name+' 나중에 보기에서 빼기'})).toBeEnabled();
    await page.touchscreen.tap(3,3);
    await expect(dialog).not.toBeVisible();
    await expect(page.locator('.today-workspace .reading a')).toHaveAttribute('href',link.url);
    await button('북마크').tap();
    await button('즐겨찾기 관리').tap();
    const favorites = page.getByRole('dialog',{name:'즐겨찾기 관리'});
    await favorites.getByLabel('북마크 검색').fill(link.name);
    await expect(favorites.locator('.shelf-candidate').first()).toHaveAttribute('aria-pressed', String(link.favorite));
    await button('즐겨찾기 관리 닫기').tap();
    await button('캘린더').tap();
    await button('북마크에서 고르기').tap();
    await dialog.getByRole('button',{name:link.name+' 나중에 보기에서 빼기'}).tap();
    await expect(button(link.name+' 나중에 보기에 추가')).toBeEnabled();
    await button('나중에 보기 닫기').tap();
    await expect(page.locator('.today-workspace .reading a')).toHaveCount(0);
  });

  test('tap pins the service list without refetching and outside tap closes it', async ({page}) => {
    await page.context().addCookies(ownerCookies);
    const {tabs} = await (await page.request.get('/api/portal')).json();
    const link = tabs[0].categories[0].links[0];
    let reads = 0;
    await page.route('**/api/bookmark-status',route => {
      reads++;
      return route.fulfill({json:{[link.id]:{state:'down', detail:'응답 시간 초과', checked_at:Date.now()/1000}}});
    });
    await page.route('**/api/dashboard/layout', route => route.fulfill({json:{revision:'fixture',widgets:[{
      id:'status', title:'연결 점검', widget_type:'monitoring.status', enabled:true, schema_version:1,
      integration_id:null, source_id:null, layout:{x:0,y:0,w:4,h:3}, config:{summary_fields:['down','up']},
    }]}}));
    await page.goto('/');
    await page.getByRole('group',{name:'독 보기'}).getByRole('button',{name:/위젯/}).tap();
    const card = page.locator('.dashboard-widget');
    await expect(card.locator('.widget-reading strong')).toHaveText('1응답 없음');
    await expect(card).not.toContainText(link.name);
    const before = reads;
    await card.getByRole('button',{name:'연결 점검 상세 보기'}).tap();
    const dialog = page.getByRole('dialog',{name:'연결 점검 상세 정보'});
    await expect(dialog).toHaveAttribute('data-pinned','true');
    await expect(dialog).toContainText(link.name);
    await expect(dialog).toContainText('응답 시간 초과');
    await expect(dialog).toBeInViewport({ratio:0.99});
    expect(reads).toBe(before);
    await page.touchscreen.tap(4,4);
    await expect(dialog).toHaveCount(0);
  });
});

test('Jellyfin connects on the home screen, persists widget options and opens from settings', async ({ page }) => {
  await page.context().addCookies(ownerCookies);
  await page.route('**/api/integrations/jellyfin/*/refresh**', route => route.fulfill({json: {
    movies:12, series:3, episodes:40, music:9, playing:2, paused:1, transcoding:0,
  }}));
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  const button = name => page.getByRole('button', {name, exact: true});
  const dialog = page.getByRole('dialog', {name:'위젯 추가'});
  await button('화면 순서 편집').click();
  await button('위젯 추가').click();
  await dialog.getByLabel('위젯 검색').fill('Jellyfin');
  await dialog.getByRole('button', {name:/Jellyfin/}).click();
  await dialog.getByRole('button', {name:/미디어 보관함/}).click();
  await dialog.getByLabel('위젯 제목').fill('내 라이브러리');
  await button('서버 연결').click();
  await dialog.getByLabel('연결 이름').fill('테스트 미디어');
  await dialog.getByLabel('서버 주소').fill('https://media.example.test');
  await dialog.getByLabel('API 키').fill('fixture-local-key');
  await button('연결 저장').click();
  await expect(dialog.locator('select[name=integration] option:checked')).toHaveText('테스트 미디어');
  await dialog.getByLabel('대표 항목').selectOption('series');
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole('button', {name:'위젯 추가'}).click();
  const card = page.locator('.dashboard-widget').filter({hasText:'내 라이브러리'});
  await expect(card.locator('.widget-reading strong')).toHaveText('3시리즈');
  await page.reload();
  await expect(card.locator('.widget-reading strong')).toHaveText('3시리즈');
  await button('화면 순서 편집').click();
  await button('내 라이브러리 설정').click();
  const confirm = page.getByRole('dialog', {name:'변경 확인'});
  await button('위젯 삭제').click();
  await confirm.getByRole('button', {name:'확인'}).click();
  await expect(card).toHaveCount(0);
  await page.goto('/admin/?section=integrations');
  await page.getByLabel('서비스 및 서버 검색').fill('테스트 미디어');
  await page.locator('.directory-server').filter({hasText:'테스트 미디어'}).click();
  await expect(page).toHaveURL(/section=jellyfin&anchor=connection-/);
  await expect(page.locator('.service-row')).toContainText('테스트 미디어');
  await page.getByRole('link', {name:'홈에 위젯 추가'}).click();
  await dialog.getByRole('button', {name:/실시간 재생/}).click();
  await expect(dialog.locator('select[name=integration] option:checked')).toHaveText('테스트 미디어');
  await page.goto('/admin/?section=jellyfin');
  await button('테스트 미디어 삭제').click();
  await expect(confirm).toContainText('테스트 미디어');
  await confirm.getByRole('button', {name:'확인'}).click();
  await expect(page.locator('.service-row')).toHaveCount(0);
});

test('module-specific forms save Bearer, basic and public status page connections', async ({ page }) => {
  await page.context().addCookies(ownerCookies);
  await page.goto('/');
  const dialog = page.getByRole('dialog', {name:'위젯 추가'});
  await page.getByRole('button', { name: '화면 순서 편집' }).click();
  for (const [provider, label, config] of [
    ['prometheus', /PromQL 시계열/, {bearer:true}],
    ['adguard', /DNS 요청과 차단 비율/, {username:'demo'}],
    ['kuma', /서비스 가동 현황/, {slug:'office'}],
  ]) {
    const path = '/api/integrations/' + provider;
    await page.getByRole('button', {name:'위젯 추가',exact:true}).click();
    if (provider === 'prometheus') await dialog.getByRole('button', {name:/Prometheus/}).click();
    await dialog.getByRole('button', {name:label}).click();
    await dialog.getByRole('button', {name:'서버 연결'}).click();
    await dialog.getByLabel('서버 주소').fill('https://' + provider + '.example.test');
    if (config.bearer) await dialog.getByLabel('Bearer 토큰으로 인증').check();
    if (config.username) await dialog.getByLabel('사용자 이름').fill(config.username);
    if (config.slug) {
      await dialog.getByLabel(/상태 페이지 슬러그/).fill(config.slug);
      await expect(dialog.locator('input[name=token]')).toHaveCount(0);
    } else {
      await dialog.locator('input[name=token]').fill('fixture-credential');
    }
    const response = page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'POST');
    await dialog.getByRole('button', {name:'연결 저장'}).click();
    const server = await (await response).json();
    expect(server).toMatchObject({config, has_token:!config.slug});
    expect(JSON.stringify(server)).not.toContain('fixture-credential');
    await expect(dialog.locator('select[name=integration]')).toHaveValue(server.id);
    await dialog.getByRole('button', {name:'닫기'}).click();
    expect((await page.request.delete(path + '/' + server.id, {headers})).ok()).toBe(true);
  }
});

test('prioritize, edit, find, export and restore tasks without sending local search to the web', async ({page}) => {
  await page.context().addCookies(ownerCookies);
  const button = name=>page.getByRole('button',{name,exact:true});
  const suggestions = [];
  page.on('request', request => { if (request.url().includes('/suggestions')) suggestions.push(request.url()); });
  await page.goto('/');
  await button('할 일').click();
  const form = page.getByRole('dialog',{name:'할 일 추가'});
  await form.getByLabel('할 일 내용').fill('서버 관리');
  await form.getByLabel('기한').fill('2000-02-29');
  await form.getByLabel('중요').check();
  await form.getByRole('button',{name:'추가',exact:true}).click();
  await expect(button('서버 관리 수정')).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox',{name:'독에서 찾기'}).fill('ㅅㅂㄱㄹ');
  await page.getByRole('listbox',{name:'실행 목록'}).getByRole('option',{name:/서버 관리/}).click();
  const edit = page.getByRole('dialog',{name:'할 일 수정'});
  await expect(edit.getByLabel('중요')).toBeChecked();
  await edit.getByLabel('할 일 내용').fill('서버 점검');
  await edit.getByRole('button',{name:'저장'}).click();
  await button('할 일 목록 열기').click();
  await button('오늘까지').click();
  const task = page.getByRole('checkbox',{name:'서버 점검'});
  await expect(task).toBeVisible();
  const download = page.waitForEvent('download');
  await button('캘린더 저장').click();
  expect((await download).suggestedFilename()).toBe('tasks.ics');
  await page.locator('.task-filter').getByText('전체',{exact:true}).click();
  await task.click();
  await expect(task).toBeChecked();
  await expect(page.getByRole('combobox',{name:'기한 필터'})).toHaveText('2000-02-29');
  await expect(button('완료 항목 정리')).toBeDisabled();
  await button('전체 보기').click();
  await button('완료 항목 정리').click();
  await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
  await expect(task).toHaveCount(0);
  await button('실행 취소').click();
  await expect(task).toBeChecked();
  expect(suggestions).toEqual([]);
});

test('initials in a note open the pinned detail and seed an editable task', async ({page}) => {
  await page.context().addCookies(ownerCookies);
  const button = name=>page.getByRole('button',{name,exact:true});
  await page.goto('/');
  await button('메모 작성').click();
  await page.getByLabel('메모 내용').fill('서버 상태 확인\n지난 주 기록 검토');
  await button('메모 저장').click();
  await expect(page.getByRole('dialog',{name:'메모 작성'})).toHaveCount(0);
  await button('북마크').click();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox',{name:'독에서 찾기'}).fill('ㅅㅂㅅㅌㅎㅇ');
  await page.getByRole('option',{name:/서버 상태 확인/}).click();
  await expect(button('메모 수정')).toBeVisible();
  await button('할 일로 추가').click();
  await expect(page.getByLabel('할 일 내용')).toHaveValue('서버 상태 확인');
  await page.keyboard.press('Escape');
  await button('화면 순서 편집').click();
  await button('위젯 추가').click();
  const dialog = page.getByRole('dialog', {name:'위젯 추가'});
  await dialog.getByRole('button',{name:/디데이/}).click();
  await dialog.getByLabel('위젯 제목').fill('공개일');
  await dialog.getByLabel('목표 날짜',{exact:true}).first().fill('2030-01-01');
  await dialog.getByRole('button',{name:'위젯 추가',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(button('공개일 상세 보기')).toBeVisible();
});

test('pin settings, preview a pasted link and export a filtered bookmark selection',async ({page})=>{
  await page.context().addCookies(ownerCookies);
  const button = name=>page.getByRole('button',{name,exact:true});
  await page.goto('/admin/?section=backup');
  await page.locator('.pin-setting').click();
  await page.reload();
  await expect(page.locator('.settings-pins button')).toHaveCount(1);
  await page.getByRole('combobox',{name:'가져올 파일 종류'}).click();
  await page.getByRole('option',{name:'링크 목록 붙여넣기'}).click();
  await page.getByPlaceholder('https://example.com 참고 문서').fill('https://example.test/many 새 주소');
  await button('내용 미리 보기').click();
  await expect(button('선택한 1개 가져오기')).toBeEnabled();
  await page.goto('/admin/?section=bookmarks');
  const editor = page.locator('.bulk-bookmark-editor');
  await editor.locator('summary').click();
  await editor.getByLabel('도메인').selectOption({index:1});
  await button('검색 결과 전체 선택').click();
  const download = page.waitForEvent('download');
  await button('선택 항목 HTML 저장').click();
  expect((await download).suggestedFilename()).toMatch(/\.html$/);
  await page.locator('.settings-pins button').click();
  await expect(page).toHaveURL(/section=backup/);
  await page.goBack();
  await expect(editor).toHaveCount(1);
});

test('monitor report narrows down failed services and exports only matches',async ({page})=>{
  await page.context().addCookies(ownerCookies);
  const history = [{at:1599980,ms:80,state:'up',code:200,detail:'정상'},
    {at:1600000,ms:120,state:'down',code:502,detail:'게이트웨이 오류'}];
  const items = ['사진 서버','음악 서버'].map((name,index)=>({
    id:String(index+1),name,link_url:'https://sample.test/'+index,enabled:true,history:history.slice(0,2-index),
    state:index?'up':'down',http_status:index?200:502,checked_at:1600000,
  }));
  await page.route('**/api/admin/monitors', r=>r.fulfill({json:items}));
  await page.goto('/admin/?section=monitoring');
  await page.getByLabel('대상 검색').fill('ㅅㅈ 502');
  const checks = page.locator('.check-history');
  await expect(checks).toHaveCount(1);
  await checks.locator('summary').click();
  await expect(checks).toContainText('평균 100 ms · P95 120 ms');
  await checks.getByRole('button',{name:/실패만 보기/}).click();
  await expect(checks.locator('li')).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.getByRole('button',{name:'CSV 저장 (1)'}).click();
  expect((await download).suggestedFilename()).toBe('monitors.csv');
});

test('open the export tools by searching settings and restore a deleted task on mobile', async ({page}) => {
  await page.context().addCookies(ownerCookies);
  await page.goto('/admin/');
  const search = page.getByRole('searchbox',{name:'설정 기능 검색'});
  await search.fill('ㄷㅁㅇ html');
  await search.press('Enter');
  await expect(page.locator('.bulk-bookmark-editor')).toHaveJSProperty('open',true);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  const button = name=>page.getByRole('button',{name,exact:true});
  await button('할 일').click();
  await page.getByLabel('할 일 내용').fill('백업 점검표');
  await button('추가').click();
  await button('백업 점검표 삭제').click();
  await page.locator("dialog.at-confirm").getByRole("button",{name:"확인",exact:true}).click();
  await expect(button('실행 취소')).toBeVisible();
  await page.goto('/admin/?section=trash');
  await page.getByLabel('작업 종류').selectOption('tasks');
  await page.getByLabel('휴지통 검색').fill('백업 점검표');
  await button('백업 점검표 복원').click();
  await expect(button('백업 점검표 복원')).toHaveCount(0);
  await page.goto('/');
  await expect(button('백업 점검표 수정')).toBeVisible();
});

test.describe('dock quick creation', () => {
  const button = (root, name) => root.getByRole('button', {name, exact:true});
  const input = (root, name) => root.getByLabel(name, {exact:true});

  test.beforeEach(async ({page}) => {
    await page.context().addCookies(ownerCookies);
    await page.goto('/');
    await expect(button(page,'북마크 빠른 추가')).toBeVisible();
  });

  test('create a tab, its first category and bookmark without editing or leaving the dock', async ({page}) => {
    const dialog = page.locator('dialog.quick-add-dialog');
    const name = '메인 ' + Date.now().toString().slice(-6);
    await button(page,'북마크 빠른 추가').click();
    await button(dialog,'탭').click();
    await expect(input(dialog,'탭 이름')).toBeFocused();
    await input(dialog,'탭 이름').fill('  '+name+'  ');
    await input(dialog,'탭 이름').press('Enter');
    await expect(button(page,name+' 탭')).toHaveAttribute('aria-current','page');
    await button(page,'카테고리 추가').click();
    await expect(dialog.getByRole('combobox',{name:'빠른 추가 탭',exact:true})).toHaveText(name);
    await input(dialog,'카테고리 이름').fill('연구 자료');
    await button(dialog,'카테고리 저장').click();
    await button(page,'첫 북마크 추가').click();
    await expect(dialog.getByRole('combobox',{name:'빠른 추가 카테고리',exact:true})).toHaveText('연구 자료');
    await input(dialog,'북마크 URL').fill('example.test/read');
    await input(dialog,'북마크 이름').fill('문서 보관함');
    await button(dialog,'북마크 저장').click();
    const link = page.getByRole('link',{name:'문서 보관함',exact:true});
    await expect(link).toHaveAttribute('href','https://example.test/read');
    await expect(page).toHaveURL(/\/$/);
    await page.reload();
    await button(page,name+' 탭').click();
    await expect(link).toBeVisible();
    const {tabs} = await (await page.request.get('/api/portal')).json();
    expect(tabs.at(-1)).toMatchObject({name, categories:[{name:'연구 자료',links:[{name:'문서 보관함'}]}]});
  });

  test('a mobile bookmark draft survives nested creation, cancel and retry', async ({page}) => {
    await page.setViewportSize({width:360,height:780});
    const dialog = page.locator('dialog.quick-add-dialog');
    const name = '이동 '+Date.now().toString().slice(-6);
    await page.keyboard.press('n');
    await input(dialog,'북마크 URL').fill('example.test/mobile');
    await input(dialog,'북마크 이름').fill('모바일 문서');
    await button(dialog,'새 카테고리 만들기').click();
    await input(dialog,'카테고리 이름').fill('읽을거리');
    await button(dialog,'새 탭 만들기').click();
    await page.keyboard.press('Escape');
    await expect(input(dialog,'카테고리 이름')).toHaveValue('읽을거리');
    await button(dialog,'새 탭 만들기').click();
    await input(dialog,'탭 이름').fill(name);
    await button(dialog,'탭 저장').click();
    await expect(dialog.getByRole('combobox',{name:'빠른 추가 탭',exact:true})).toHaveText(name);
    await expect(input(dialog,'카테고리 이름')).toHaveValue('읽을거리');
    await page.route('**/api/categories', route=>route.fulfill({status:409,json:{detail:'다시 시도하세요.'}}),{times:1});
    await button(dialog,'카테고리 저장').click();
    await expect(dialog.getByRole('alert')).toHaveText('다시 시도하세요.');
    await button(dialog,'카테고리 저장').click();
    await expect(dialog.getByRole('combobox',{name:'빠른 추가 탭',exact:true})).toHaveText(name);
    await expect(dialog.getByRole('combobox',{name:'빠른 추가 카테고리',exact:true})).toHaveText('읽을거리');
    await expect(input(dialog,'북마크 이름')).toHaveValue('모바일 문서');
    await expect(input(dialog,'북마크 URL')).toHaveValue('example.test/mobile');
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await button(dialog,'북마크 저장').click();
    await expect(button(page,name+' 탭')).toHaveAttribute('aria-current','page');
    await expect(page.getByRole('link',{name:'모바일 문서'})).toBeVisible();
  });

  test('launcher opens creation forms and a long tab name fits the mobile artwork', async ({page})=>{
    await page.setViewportSize({width:320,height:640});
    const dialog=page.locator('dialog.quick-add-dialog');
    for (const kind of ['카테고리','탭']) {
      await page.keyboard.press('Control+k');
      const search=page.getByRole('combobox',{name:'독에서 찾기'});
      await search.fill(kind+' 추가');
      await search.press('Enter');
      await expect(input(dialog,kind+' 이름')).toBeFocused();
      if(kind==='카테고리') await page.keyboard.press('Escape');
    }
    const name='긴 이름을 가진 탭에서도 전체 이름이 표시됩니다';
    await input(dialog,'탭 이름').fill(name);
    await button(dialog,'탭 저장').click();
    await expect(page.locator('.startpage-heading h1')).toHaveText(name);
    const title=page.locator('.startpage-art-title');
    expect(await title.evaluate(el=>el.scrollHeight<=el.clientHeight+1)).toBe(true);
    expect(await page.locator('.startpage-main').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  });

  test('edit shortcuts and quick-add keep overflow folded with an app widget', async ({page}) => {
    await button(page,'화면 순서 편집').click();
    const dialog=page.locator('dialog.quick-add-dialog');
    await button(page,'탭 추가').click();
    await expect(input(dialog,'탭 이름')).toBeFocused();
    await page.mouse.click(8,8);
    await expect(dialog).not.toBeVisible();
    await button(page,'카테고리 추가').click();
    await expect(input(dialog,'카테고리 이름')).toBeFocused();
    await page.keyboard.press('Escape');
    await button(page,'화면 편집 완료').click();
    await page.route('**/api/dashboard/bookmarks',async route=>{
      const data=await (await route.fetch()).json();
      data.tiles=[{i:'shopping', x:0,y:0,w:6,h:3}];
      await route.fulfill({json:data});
    });
    await page.route('**/api/portal',async route=>{
      const data=await (await route.fetch()).json();
      const category=data.tabs[0].categories[0];
      category.links=Array.from({length:28},(_,i)=>({...category.links[0],id:'demo'+i,name:'테스트 문서 '+i}));
      await route.fulfill({json:data});
    });
    await page.reload();
    await expect(page.locator('.home-tile[data-tile="shopping"]')).toBeVisible();
    const more=page.locator('.startpage-category').first().locator('.category-more');
    const geometry=()=>page.locator('.startpage-panel,.startpage-statusbar').evaluateAll(items=>
      items.map(item=>[item.offsetTop,item.offsetWidth,item.offsetHeight]));
    const before=await geometry();
    await expect(more).toHaveAttribute('aria-expanded','false');
    await button(page,'북마크 빠른 추가').click();
    await input(dialog,'북마크 URL').fill('https://example.test/reveal');
    await input(dialog,'북마크 이름').fill('새 링크');
    await button(dialog,'북마크 저장').click();
    await expect(page.locator('.quick-add-notice')).toContainText('새 링크');
    await expect(more).toHaveAttribute('aria-expanded','false');
    const link=page.locator('.startpage-links a[title="새 링크"]');
    await expect(link).toHaveCount(1);
    await expect(link).toBeHidden();
    expect(await geometry()).toEqual(before);
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded','true');
    const next=button(page,'다음 북마크 페이지');
    while(await next.isEnabled()) await next.click();
    await expect(link).toBeInViewport();
    expect(await geometry()).toEqual(before);
    await more.click();
    await expect(link).toBeHidden();
    expect(await geometry()).toEqual(before);
  });
});

test("service directory · filters, shortcuts, history and mobile layout", async ({page}, info) => {
  await page.context().addCookies(ownerCookies);
  await page.route("**/api/navigation/connections", route => route.fulfill({json:[
    {provider:"grafana", id:"abc", name:"거실 서버", state:"error"},
    {provider:"grafana", id:"def", name:"개발 장비", state:"ok"},
    {provider:"prometheus", id:"ghi", name:"개인 지표", state:"pending"}
  ]}));
  await page.goto("/admin/?section=integrations");
  const root = page.locator(".integration-browser");
  const button = (name) => root.getByRole("button",{name, exact:true});
  const search = root.getByRole("searchbox");
  await expect(root.locator(".directory-server")).toHaveCount(2);
  await expect(root.locator("[data-service]")).toHaveCount(12);
  if (await page.locator(".sidebar-bottom .theme-toggle").textContent() === "다크 모드")
    await page.locator(".sidebar-bottom .theme-toggle").click();
  await page.screenshot({path:info.outputPath("directory-desktop.png")});
  await button("다음 페이지").click();
  await expect(root.getByRole("button",{name:/^페이지 선택 · /})).toHaveText(/^2 \/ /);
  await button(/^확인 필요 \d+$/).click();
  await expect(root.locator("[data-service]")).toHaveCount(1);
  await expect(root.locator(".directory-server")).toContainText("거실 서버");
  await button(/^내 연결 \d+$/).click();
  await search.fill("ㄱㅂ ㅈㅂ");
  await expect(root.locator(".directory-server")).toContainText("개발 장비");
  await button(/^Grafana (?!고정)/).click();
  await expect(page).toHaveURL(/section=grafana/);
  await page.goBack();
  await expect(search).toHaveValue("ㄱㅂ ㅈㅂ");
  await expect(button(/^Grafana (?!고정)/)).toBeFocused();
  await button("필터 초기화").click();
  await root.getByLabel("서비스 분야").selectOption("서버 · 가상화");
  await search.fill("프록스목스");
  await button("내 Proxmox 고정").click();
  await button(/^고정 \d+$/).click();
  await expect(root.locator("[data-service]")).toHaveCount(1);
  await button("내 Proxmox 고정").click();
  await expect(root.locator("[data-service]")).toHaveCount(0);
  await button("전체 서비스 보기").click();
  for (const width of [360,320]) {
    await page.setViewportSize({width,height:800});
    await expect(root.locator("[data-service]").first()).toBeVisible();
    expect(await page.locator('html').evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(width);
    if (width===360) await page.screenshot({path:info.outputPath("directory-mobile.png")});
  }
});

test("security and sharing · consistent controls with wrapped labels",async({page},info)=>{
  await page.context().addCookies(ownerCookies);
  await page.route("**/api/auth/passkeys",r=>r.fulfill({json:{allowed:true,items:[
    {id:"demo", name:"개인 노트북",last:0,created:1770000000}
  ]}}));
  await page.goto("/admin/?section=security");
  const card=page.locator(".passkey-card");
  const action=card.getByRole("button",{name:"패스키 등록"});
  await expect(action).toBeDisabled();
  if (await page.locator(".sidebar-bottom .theme-toggle").textContent() === "다크 모드")
    await page.locator(".sidebar-bottom .theme-toggle").click();
  for (const width of [1440,360,320]) {
    await page.setViewportSize({width,height:800});
    await expect(card).toBeVisible();
    const fields=await card.locator("input").evaluateAll(inputs=>inputs.map(i=>({
      bottom:i.getBoundingClientRect().bottom, radius:parseFloat(i.ownerDocument.defaultView.getComputedStyle(i).borderRadius),height:i.offsetHeight
    })));
    expect(fields.every(i=>i.radius>=6 && i.height>=40)).toBe(true);
    if(width===1440)expect(fields[0].bottom).toBe(fields[1].bottom);
    else expect(fields[1].bottom).toBeGreaterThan(fields[0].bottom);
    expect(await card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await card.screenshot({path:info.outputPath("passkeys-"+width+".png")});
  }
  for (const name of ["shared","library"]) {
    await page.goto("/admin/?section="+name);
    const sections=page.locator("details.hz-family");
    await expect(sections.first()).toBeVisible();
    for(const item of await sections.all()){
      await item.locator(":scope > summary").click();
      await expect(item.locator("[role=combobox],input").first()).toBeVisible();
      await expect(item.locator("select")).toHaveCount(0);
      expect(await item.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    }
  }
});

test("widget directory · grouped results, initials and returning from details",async({page},info)=>{
  await page.context().addCookies(ownerCookies);
  await page.goto("/");
  await page.getByRole("button",{name:"화면 순서 편집",exact:true}).click();
  await page.getByRole("navigation",{name:"상단 메뉴"}).getByRole("button",{name:"위젯 추가"}).click();
  const dialog=page.getByRole("dialog",{name:"위젯 추가"});
  const pages=dialog.getByRole("navigation",{name:"위젯 페이지"});
  await pages.getByRole("button",{name:"다음 페이지"}).click();
  await expect(pages.getByRole("button",{name:"페이지 선택"})).toHaveText(/^2 \/ /);
  await dialog.getByRole("button",{name:"기본 위젯",exact:true}).click();
  await expect(dialog.locator(".widget-catalog")).not.toContainText("Proxmox");
  await dialog.getByLabel("위젯 분야").selectOption("서버 · 가상화");
  await dialog.getByLabel("위젯 검색").fill("ㅍㄹㅅㅁㅅ");
  await dialog.getByRole("button",{name:/Proxmox VE/}).click();
  await dialog.getByRole("button",{name:"전체 목록 보기"}).click();
  await expect(dialog.getByLabel("위젯 검색")).toHaveValue("ㅍㄹㅅㅁㅅ");
  await dialog.getByLabel("위젯 검색").fill("");
  await dialog.getByLabel("위젯 분야").selectOption("");
  await page.setViewportSize({width:360,height:800});
  await dialog.screenshot({path:info.outputPath("widgets-mobile.png")});
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});

test("note checklist · restore draft, choose lines, skip done and undo without modifying the note",async({page})=>{
  await page.context().addCookies(ownerCookies);
  await page.goto("/");
  const button=name=>page.getByRole("button",{name,exact:true});
  await button("메모 작성").click();
  const title="메모에서 선택";
  const input=page.getByLabel("메모 내용");
  await input.fill("서버 점검\n서버 점검\n알림 정리\n- [x] 완료 항목");
  await page.getByLabel("메모 제목 (선택)").fill(title);
  await page.keyboard.press("Escape");
  await button("메모 작성").click();
  await button("작성하던 메모 복원").click();
  await input.evaluate(el=>el.setSelectionRange(0,el.value.indexOf("- [x]")));
  await button("체크리스트").click();
  const original=await input.inputValue();
  expect(original).toContain("- [ ] 알림 정리");
  await input.press("Control+Enter");
  await button(title+" 상세 보기").click();
  await button("여러 줄 선택").click();
  const dialog=page.getByRole("dialog",{name:"메모에서 할 일 선택"});
  await expect(dialog.locator(".note-task-rows label")).toHaveCount(2);
  await dialog.getByLabel("알림 정리").uncheck();
  await dialog.getByLabel("마감일").fill("2031-04-20");
  await dialog.getByRole("button",{name:"선택한 할 일 추가"}).click();
  await expect(dialog.getByRole("status")).toContainText("1개");
  await dialog.getByRole("button",{name:"추가 취소"}).click();
  await expect(dialog).toHaveCount(0);
  const data=await (await page.request.get("/api/today")).json();
  expect(data.tasks.some(task=>task.name==="서버 점검"&&task.due==="2031-04-20")).toBe(false);
  const layout=await (await page.request.get("/api/dashboard/layout")).json();
  expect(layout.widgets.find(widget=>widget.title===title).config.text).toBe(original);
  const card=page.locator(".dashboard-widget").filter({hasText:title});
  await expect(card.locator(".note-summary-count")).toHaveText("1 / 4");
  await expect(card.locator(".widget-note")).toHaveText("서버 점검");
});

test("device appearance · settings search and system changes sync across tabs",async({page})=>{
  await page.context().addCookies(ownerCookies);
  await page.emulateMedia({colorScheme:"light"});
  await page.goto("/admin/?section=bookmarks");
  const search=page.getByRole("searchbox",{name:"설정 기능 검색"});
  await search.fill("다크 모드");
  await search.press("Enter");
  const section=page.locator('[data-settings-anchor="personal-theme"]');
  await expect(page.locator('[data-settings-anchor="personal"]')).toBeVisible();
  await expect(section).toBeInViewport({ratio:1});
  const other=await page.context().newPage();
  try {
    await other.emulateMedia({colorScheme:"light"});
    await other.goto("/");
    await expect(other.locator(".startpage-panel")).toBeVisible();
    await section.getByRole("button",{name:"다크 모드"}).click();
    await expect(other.locator("html")).toHaveAttribute("data-theme","mocha");
    await section.getByRole("button",{name:"시스템 설정"}).click();
    await expect(other.locator("html")).toHaveAttribute("data-theme","latte");
    await page.emulateMedia({colorScheme:"dark"});
    await expect(page.locator("html")).toHaveAttribute("data-theme","mocha");
    await expect(section.getByRole("button",{name:"시스템 설정"})).toHaveAttribute("aria-pressed","true");
  } finally { await other.close(); }
});

test("settings anchors · late content respects a user who moved back to search",async({page})=>{
  await page.context().addCookies(ownerCookies);
  await page.goto("/admin/?section=bookmarks");
  const search=page.getByRole("searchbox",{name:"설정 기능 검색"});
  await search.fill("시스템 설정");
  let release;
  const ready=new Promise(resolve=>{release=resolve;});
  await page.route("**/api/account/preferences",async route=>{
    await ready;
    await route.continue();
  });
  try {
    await search.press("Enter");
    await expect(page.locator('[data-settings-anchor="personal-theme"]')).toBeInViewport();
    await page.keyboard.press("Control+k");
    await expect(search).toBeFocused();
    await page.mouse.wheel(0,-1200);
    await expect.poll(()=>page.evaluate(()=>globalThis.scrollY)).toBe(0);
  } finally { release(); }
  await expect(page.locator('[data-settings-anchor="personal"]')).toBeVisible();
  await page.evaluate(()=>new Promise(resolve=>globalThis.requestAnimationFrame(()=>globalThis.requestAnimationFrame(resolve))));
  await expect(search).toBeFocused();
  expect(await page.evaluate(()=>globalThis.scrollY)).toBe(0);
});

test("layout audit · settings, dock and every app fit the viewport and theme form fields", async ({page})=>{
  const {apps}=await import("../src/features/apps/catalog.ts");
  const sections=[
    "bookmarks","preferences","security","sso","users","groups","shared","library","backup","trash",
    "settings","backgrounds","monitoring","footer","import","sync","proxmox","prometheus","jellyfin","integrations"
  ];
  test.setTimeout((sections.length+apps.length+3)*5000);
  await page.context().addCookies(ownerCookies);
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.route("**/api/auth/passkeys",route=>route.fulfill({json:{allowed:true,items:[]}}));
  const routes=[
    ...sections.map(id=>"/admin/?section="+id),"/","/#widgets","/?app=all",
    ...apps.map(app=>"/?app="+app.id)
  ];
  for (const path of routes) await test.step(path,async()=>{
    await page.setViewportSize({width:1440,height:900});
    await page.goto(path,{waitUntil:"domcontentloaded"});
    if (path.includes("/admin/")) {
      const id=path.split("=")[1];
      const panel=page.locator('#settings-section-panel[data-section="'+id+'"]');
      await expect(panel.locator(".settings-section,.integration-browser").first()).toBeVisible();
      if (id==="security") await expect(panel.locator(".passkey-card")).toBeVisible();
    } else {
      await expect(page.locator(".startpage-panel")).toBeVisible();
      if (path==="/#widgets") await page.locator(".dock-views button").nth(2).click();
      const app=apps.find(tool=>path==="/?app="+tool.id);
      if (app) await expect(page.locator(".startpage-heading h1")).toHaveText(app.name);
    }
    // Include controls normally hidden in advanced sections and nested disclosures.
    await page.locator("html").evaluate(async root=>{
      for(let pass=0;pass<2;pass++) {
        for(const el of root.querySelectorAll("details")) if(!el.closest("[hidden],[inert]")) el.open=true;
        await new Promise(resolve=>root.ownerDocument.defaultView.requestAnimationFrame(resolve));
      }
    });
    for (const width of [1440,360,320]) {
      await page.emulateMedia({colorScheme:width===320?"light":"dark",reducedMotion:"reduce"});
      if(width!==1440) await page.setViewportSize({width,height:width===320?640:780});
      const problems=await page.locator("html").evaluate(async root=>{
        const doc=root.ownerDocument, view=doc.defaultView;
        await doc.fonts.ready;
        await new Promise(resolve=>view.requestAnimationFrame(()=>view.requestAnimationFrame(resolve)));
        const issues=[];
        if(root.scrollWidth>view.innerWidth+1)issues.push("document wider than viewport");
        const controls=root.querySelectorAll("input,textarea,select,button,summary,progress[value]");
        for(const el of controls){
          if(el.matches("input:is([type=checkbox],[type=radio]):not([role=switch])") && el.getClientRects().length
            && !el.closest("[hidden],[inert]") && view.getComputedStyle(el).visibility==="visible" && view.getComputedStyle(el).opacity!=="0"
            && (Math.min(el.offsetWidth,el.offsetHeight)<14 || Math.abs(el.offsetWidth-el.offsetHeight)>3))
            issues.push("collapsed "+el.type+" "+el.offsetWidth+"x"+el.offsetHeight);
          if(!el.clientHeight || !el.clientWidth || el.closest("[hidden],[inert]"))continue;
          const style=view.getComputedStyle(el,el.type==="file"?"::file-selector-button":null);
          if(style.visibility==="hidden" || style.opacity==="0")continue;
          if(el.matches("input[type=color],input[type=range]") && style.cursor!=="pointer" && !el.disabled &&
            !el.closest(".song-time,.music-level") && !view.matchMedia("(forced-colors: active)").matches)
            issues.push("unstyled picker: "+(el.getAttribute("aria-label")||el.type));
          if(el.matches("summary") && style.display==="list-item" && style.listStyleType!=="none")
            issues.push("unstyled disclosure: "+el.textContent.slice(0,40));
          if(el.matches("input:is([type=checkbox],[type=radio]):not([role=switch]), progress[value]") &&
            view.matchMedia("(forced-colors: none)").matches && style.appearance!=="none")
            issues.push("unstyled "+(el.type||el.tagName));
          if(el.matches("select") && style.overflowX==="visible" && el.scrollWidth>el.clientWidth+4)
            issues.push("unclipped select: "+el.value);
          if(parseFloat(style.borderRadius)<3 && parseFloat(style.borderWidth)>0 && /^(inset|outset|ridge)$/.test(style.borderTopStyle))
            issues.push([el.tagName,el.type,el.className,el.parentElement.className].join(" "));
        }
        return issues;
      });
      expect.soft(problems,path+" at "+width+"px").toEqual([]);
      if(width!==360) {
        const contrast = await page.locator("html").evaluate(controlContrast);
        expect.soft(contrast,path+" text contrast at "+width+"px").toEqual([]);
      }
    }
  });
});

test("connection workflow · edit, filter servers, place a widget in bookmarks and retain it on reload",async({page},info)=>{
  await page.context().addCookies(ownerCookies);
  const path="/api/integrations/jellyfin";
  const created=[];
  const button=(root,name)=>root.getByRole("button",{name,exact:true});
  const org=await (await page.request.get("/api/dashboard/layout")).json();
  const grid=await (await page.request.get("/api/dashboard/bookmarks")).json();
  const endpoint=async route=>route.fulfill({json:{movies:4,series:3,episodes:42,music:5,playing:1,paused:0,transcoding:0}});
  await page.route("**/api/integrations/jellyfin/*/refresh**",endpoint);
  try {
    for(const [name,enabled] of [["예비 장비",false],["거실 미디어",true],["작업실 미디어",true]]){
      const stored=await page.request.post(path,{headers,data:{
        base_url:"https://library"+created.length+".example.test",name,enabled,allow_private:false,token:"fixture-only"
      }});
      expect(stored.ok()).toBe(true);
      created.push((await stored.json()).id);
    }
    await page.goto("/admin/?section=integrations");
    await page.locator(".sidebar-bottom .theme-toggle").click();
    const directory=page.locator(".integration-browser");
    await button(directory,/^내 연결 \d+$/).click();
    await directory.getByLabel("서비스 및 서버 검색").fill("Jellyfin");
    await expect(directory.locator(".directory-server")).toHaveCount(3);
    await expect(directory.locator(".directory-add-widget")).toHaveCount(2);
    await page.screenshot({path:info.outputPath("connections-wide.png")});
    await page.setViewportSize({width:360,height:800});
    await page.screenshot({path:info.outputPath("connections-phone.png"),fullPage:true});
    await directory.getByLabel("연결 상태").selectOption("disabled");
    await expect(directory.locator(".directory-server")).toHaveCount(1);
    await expect(directory.locator(".directory-add-widget")).toHaveCount(0);
    await directory.getByLabel("서비스 및 서버 검색").fill("예비");
    await directory.getByLabel("서비스 및 서버 검색").press("Enter");
    await expect(page).toHaveURL(new RegExp("anchor=connection-"+created[0]));
    await expect(page.locator(".service-row")).toHaveCount(3);
    await page.screenshot({path:info.outputPath("service-phone.png"),fullPage:true});
    await button(page,"예비 장비 수정").click();
    const edit=page.getByRole("dialog",{name:"Jellyfin 연결 수정"});
    await expect(edit.getByLabel("연결 이름")).toHaveValue("예비 장비");
    await edit.getByLabel("서버 주소").fill("https://new.example.test");
    await expect(edit.locator("input[name=token]")).toHaveAttribute("required","");
    await edit.screenshot({path:info.outputPath("service-edit-phone.png")});
    await page.keyboard.press("Escape");
    await button(page.getByRole("dialog",{name:"변경 확인"}),"취소").click();
    await expect(edit.getByLabel("서버 주소")).toHaveValue("https://new.example.test");
    await button(edit,"취소").click();
    await button(page.getByRole("dialog",{name:"변경 확인"}),"확인").click();
    await expect(edit).toHaveCount(0);
    await page.setViewportSize({width:1440,height:900});
    await page.screenshot({path:info.outputPath("service-wide.png")});
    const search=page.getByRole("searchbox",{name:"설정 기능 검색"});
    await search.fill("ㅈㅇㅅ ㅁㄷㅇ");
    await page.getByRole("button",{name:/작업실 미디어.*연결 설정 열기/}).click();
    await expect(page).toHaveURL(new RegExp("anchor=connection-"+created[2]));
    await button(page,"서비스 목록").click();
    await button(directory,"필터 초기화").click();
    await button(directory,/^내 연결 \d+$/).click();
    await directory.getByRole("link",{name:"거실 미디어 위젯 추가"}).click();
    const dialog=page.locator("dialog.widget-editor");
    await expect(dialog.getByLabel("사용할 서버")).toHaveValue(created[1]);
    await dialog.getByLabel("북마크에도 표시").check();
    await dialog.screenshot({path:info.outputPath("service-picker.png")});
    await dialog.getByRole("button",{name:/미디어 보관함/}).click();
    await expect(dialog.locator("select[name=integration]")).toHaveValue(created[1]);
    await dialog.getByLabel("위젯 제목").fill("거실 보관함");
    await button(dialog,"북마크에 추가").click();
    await expect(dialog).toHaveCount(0);
    const after=await (await page.request.get("/api/dashboard/layout")).json();
    const added=after.widgets.find(w=>w.title==="거실 보관함");
    expect(added.integration_id).toBe(created[1]);
    const tile=page.locator('[data-tile="widget-'+added.id+'"]');
    await expect(tile).toBeVisible();
    await page.reload();
    await expect(tile).toBeVisible();
    const direct="/?widgets=jellyfin&connection="+created[1];
    await page.goto(direct);
    await dialog.locator(".catalog-existing summary").click();
    await button(dialog,"북마크 열기").click();
    await expect(tile).toBeVisible();
    const saved=await (await page.request.get("/api/dashboard/bookmarks")).json();
    expect((await page.request.put("/api/dashboard/bookmarks",{headers,data:{
      revision:saved.revision,tiles:saved.tiles.filter(t=>t.i!=="widget-"+added.id)
    }})).ok()).toBe(true);
    await page.goto(direct);
    await dialog.locator(".catalog-existing summary").click();
    await dialog.screenshot({path:info.outputPath("widget-reuse.png")});
    await button(dialog,"북마크에 배치").click();
    await expect(dialog).toHaveCount(0);
    await expect(tile).toBeVisible();
    expect((await (await page.request.get("/api/dashboard/layout")).json()).widgets).toHaveLength(org.widgets.length+1);
    await page.goto("/?widgets=jellyfin&connection=deleted-id");
    await expect(dialog.getByLabel("사용할 서버")).toHaveValue("");
    await dialog.getByRole("button",{name:/미디어 보관함/}).click();
    await expect(dialog.locator("select[name=integration]")).toHaveValue("");
    await expect(button(dialog,"위젯 추가")).toBeDisabled();
  } finally {
    const layout=await (await page.request.get("/api/dashboard/layout")).json();
    const current=await (await page.request.get("/api/dashboard/bookmarks")).json();
    if(current.revision!==grid.revision)
      expect((await page.request.put("/api/dashboard/bookmarks",{headers,data:{revision:current.revision,tiles:grid.tiles}})).ok()).toBe(true);
    if(layout.revision!==org.revision)
      expect((await page.request.put("/api/dashboard/layout",{headers,data:{revision:layout.revision,widgets:org.widgets}})).ok()).toBe(true);
    for(const id of created) await page.request.delete(path+"/"+id,{headers});
  }
});

test("placement retry · a missing bookmark layout must not fall back to a widget-only write",async({page})=>{
  await page.context().addCookies(ownerCookies);
  let fail=true;
  const writes=[];
  await page.route("**/api/dashboard/bookmarks**",route=>{
    if(fail&&route.request().method()==="GET")return route.fulfill({status:503,json:{detail:"배치 확인 실패"}});
    return route.continue();
  });
  page.on("request",request=>{
    if(request.method()==="PUT" && request.url().includes("/api/dashboard/"))writes.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("button",{name:"화면 순서 편집",exact:true}).click();
  await page.getByRole("button",{name:"위젯 추가",exact:true}).click();
  const dialog=page.locator("dialog.widget-editor");
  await dialog.getByText("북마크 서비스 상태",{exact:false}).click();
  await dialog.getByLabel("북마크에도 표시").check();
  const save=dialog.getByRole("button",{name:"북마크에 추가",exact:true});
  await expect(save).toBeDisabled();
  fail=false;
  await dialog.getByRole("button",{name:"배치 다시 불러오기"}).click();
  await expect(save).toBeEnabled();
  expect(writes).toEqual([]);
  await page.keyboard.press("Escape");
});

test("page picker · preview, number entry, cancel and small screens", async ({page}, info) => {
  await page.context().addCookies(ownerCookies);
  await page.goto("/admin/?section=integrations");
  const root = page.locator(".integration-browser");
  const jump = root.getByRole("button",{name:/^페이지 선택 · /});
  const menu = root.locator(".page-menu");
  const number = n => menu.getByRole("button",{name:String(n),exact:true});
  const tiles = root.locator(".directory-open strong");
  const first = await tiles.first().innerText();
  await jump.click();
  await expect(number(1)).toBeFocused();
  await expect(menu.locator(".page-preview")).toContainText(first);
  await number(7).hover();
  const preview = await menu.locator(".page-preview span").innerText();
  await expect(tiles.first()).toHaveText(first);
  await page.screenshot({path:info.outputPath("service-pages.png")});
  await number(7).click();
  await expect(jump).toHaveText(/^7 \/ /);
  await expect(tiles.first()).toHaveText(preview.split(" · ")[0]);
  await jump.click();
  await page.keyboard.press("ArrowUp");
  await expect(number(2)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(jump).toBeFocused();
  await expect(jump).toHaveText(/^7 \/ /);
  await jump.press("ArrowDown");
  await page.keyboard.type("12");
  await expect(number(12)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(jump).toHaveText(/^12 \/ /);
  await page.locator(".sidebar-bottom .theme-toggle").click();
  await page.setViewportSize({width:320,height:568});
  await jump.click();
  await expect(number(12)).toHaveAttribute("aria-current","page");
  await expect(menu).toBeInViewport({ratio:1});
  await page.screenshot({path:info.outputPath("service-pages-phone.png")});
  await page.mouse.click(3,4);
  await expect(menu).toHaveCount(0);
  await expect(jump).toHaveText(/^12 \/ /);
});

test("page picker · Escape preserves the widget dialog, themed fields keep keyboard control",async({page},info)=>{
  await page.context().addCookies(ownerCookies);
  await page.goto("/");
  await page.getByRole("button",{name:"화면 순서 편집",exact:true}).click();
  await page.getByRole("navigation",{name:"상단 메뉴"}).getByRole("button",{name:"위젯 추가"}).click();
  const dialog=page.getByRole("dialog",{name:"위젯 추가"});
  const jump=dialog.getByRole("button",{name:"페이지 선택"});
  await jump.click();
  await expect(dialog.locator(".page-menu")).toBeInViewport({ratio:1});
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(jump).toBeFocused();
  await expect(dialog.locator(".page-menu")).toHaveCount(0);
  const group=dialog.getByLabel("위젯 분야");
  await group.click();
  await expect(group).toHaveCSS("appearance","base-select");
  await expect(group.locator("option").first()).toBeInViewport();
  await page.screenshot({path:info.outputPath("widget-fields.png")});
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(group).not.toHaveValue("");
  const saved=await group.inputValue();
  await page.setViewportSize({width:320,height:620});
  await group.click();
  await expect(group.locator("option:checked")).toBeInViewport();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(group).toHaveValue(saved);
  await expect(dialog).toBeVisible();
});

test("layout audit · every service editor fits a narrow phone",async({page})=>{
  test.setTimeout(180000);
  await page.context().addCookies(ownerCookies);
  await page.emulateMedia({reducedMotion:"reduce",colorScheme:"dark"});
  await page.setViewportSize({width:320,height:690});
  await page.goto("/admin/?section=integrations");
  const browser=page.locator(".integration-browser");
  await expect(browser.locator(".directory-open").first()).toBeVisible();
  const services=new Set();
  const next=browser.locator(".page-selector > button:last-child");
  for(;;) {
    const ids=await browser.locator(".directory-open").evaluateAll(rows=>rows.map(row=>row.dataset.service));
    expect(ids.length).toBeGreaterThan(0);
    expect(services.has(ids[0])).toBe(false);
    ids.forEach(id=>services.add(id));
    if(await next.isDisabled()) break;
    await next.click();
  }
  expect(services.size).toBeGreaterThan(200);
  for(const id of services) await test.step(id,async()=>{
    // Use the same history path as the browser back and forward controls.
    await page.locator("html").evaluate((root,service)=>{
      const view=root.ownerDocument.defaultView;
      view.history.replaceState({}, "", "?section="+service);
      view.dispatchEvent(new view.PopStateEvent("popstate"));
    },id);
    const panel=page.locator('#settings-section-panel[data-section="'+id+'"]');
    await panel.locator(".settings-section,.service-details,.settings-card").first().waitFor();
    const add=panel.locator(".service-header .primary-button");
    let root=panel;
    if(await add.count()) {
      await add.click();
      root=page.locator(".service-editor[open]");
      await expect(root).toBeVisible();
    }
    const issues=await root.evaluate(node=>{
      const view=node.ownerDocument.defaultView;
      const found=[];
      if(node.scrollWidth>node.clientWidth+1)found.push("horizontal overflow");
      for(const el of node.querySelectorAll("input,button,textarea,select,summary")){
        if(!el.clientWidth || el.closest("[hidden],[inert]"))continue;
        const style=view.getComputedStyle(el);
        const rect=el.getBoundingClientRect();
        if(rect.left < -1 || rect.right>view.innerWidth+1)found.push("outside "+el.tagName);
        if(parseFloat(style.borderRadius)<3 && /^(outset|inset|ridge)$/.test(style.borderTopStyle))
          found.push("native "+el.tagName);
      }
      return found;
    });
    expect.soft(issues,id).toEqual([]);
  });
});
