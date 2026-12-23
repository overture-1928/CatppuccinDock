import { test, expect } from '@playwright/test';
import { headers, usePortalFixture } from './portalFixtures.js';

const { freshDock } = usePortalFixture();

test.describe('dock shortcuts', () => {
  const button = (root, name) => root.getByRole('button', {name, exact:true});
  const portal = async page => (await page.request.get('/api/portal')).json();
  test.beforeEach(freshDock);

  test('bookmark growth never moves a category row, the dock or its footer', async ({page}) => {
    const create = async (path, data) => {
      const response = await page.request.post('/api/'+path,{headers,data});
      expect(response.ok()).toBeTruthy();
      return (await response.json()).id;
    };
    const layout = async () => page.evaluate(() => {
      const bounds = selector => {
        const el = globalThis.document.querySelector(selector);
        return [el.offsetTop,el.offsetHeight,el.scrollHeight];
      };
      return {
        panel: bounds('.startpage-panel'), footer: bounds('.startpage-statusbar'),
        main: bounds('.startpage-main'), browser: bounds('.bookmark-browser'),
        rows: [...globalThis.document.querySelectorAll('.startpage-category:not([hidden])')].map(
          el => [el.offsetTop,el.offsetHeight,el.querySelector('.category-preview').offsetHeight]
        ),
      };
    });
    const path = '/api/dashboard/bookmarks';
    const {revision} = await (await page.request.get(path)).json();
    const tiles = [{i:'shopping',x:0,y:0,w:6,h:3}];
    expect((await page.request.put(path,{headers,data:{revision,tiles}})).ok()).toBeTruthy();
    for (const width of [1440,390]) {
      const name = '고정 '+width;
      const tab_id = await create('tabs',{name,position:width});
      for (let i=0;i<4;i++) {
        const category_id = await create('categories',{tab_id,position:i,name:'분류 '+i});
        await create('bookmarks',{category_id,name:'기본 링크 '+i,url:'https://example.test/start/'+width+'/'+i});
      }
      await page.setViewportSize({width,height:width===1440 ? 900 : 844});
      await page.goto('/');
      await expect(page.locator('[data-tile="shopping"]')).toBeVisible();
      await button(page,name+' 탭').click();
      await expect(page.locator('.startpage-heading h1')).toHaveText(name);
      await page.evaluate(()=>globalThis.document.fonts.ready);
      const before = await layout();
      const group = page.locator('.startpage-category').first();
      const more = group.locator('.category-more');
      await expect(more).toHaveCount(0);
      for (let i=1;i<=3;i++) {
        await button(page,'북마크 빠른 추가').click();
        const form = page.locator('dialog.quick-add-dialog');
        const title = '길이가 긴 북마크 문서 '.repeat(4)+width+'-'+i;
        await form.getByLabel('북마크 URL').fill('example.test/new/'+width+'/'+i);
        await form.getByLabel('북마크 이름').fill(title);
        await button(form,'북마크 저장').click();
        await expect(form).toHaveCount(0);
        await expect(more).toHaveAttribute('aria-expanded','false');
        await expect(more).toContainText('+'+i);
        await expect(group.locator('a[title="'+title+'"]')).toBeHidden();
        expect(await layout()).toEqual(before);
      }
      await more.click();
      await expect(group.locator('.startpage-link').nth(1)).toBeVisible();
      const expanded = await layout();
      expect(expanded.panel).toEqual(before.panel);
      expect(expanded.footer).toEqual(before.footer);
      await more.click();
      expect(await layout()).toEqual(before);
      await button(page,'분류 0 카테고리 접기').click();
      const folded = await layout();
      expect(folded.rows.map(r=>r[0])).toEqual(before.rows.map(r=>r[0]));
      await button(page,'분류 0 카테고리 펼치기').click();
      expect(await layout()).toEqual(before);
    }
  });

  test('rename, reorder and move links and categories without losing IDs, colors or favorites', async ({page}) => {
    const {tabs:[first,second]} = await portal(page);
    const [from,group] = first.categories;
    const link = from.links[0];
    await page.request.put('/api/bookmark-tools/'+link.id+'/favorite',{headers,data:{favorite:true}});
    await page.goto('/?edit=1');
    const dialog = page.locator('.quick-add-dialog');
    const save = () => button(dialog,'변경 저장').click();
    const select = async (label, name) => {
      await dialog.getByRole('combobox',{name:label,exact:true}).click();
      await dialog.getByRole('option',{name,exact:true}).click();
    };
    await button(page,first.name+' 탭 수정').click();
    await dialog.getByLabel('탭 이름').fill('메인 자료');
    await save();
    await expect(page.locator('.startpage-heading h1')).toHaveText('메인 자료');
    const handle = button(page,link.name+' 북마크 순서 변경 · 좌우 방향키');
    await handle.press('ArrowRight');
    await expect(button(page,link.name+' 북마크 수정')).toBeVisible();
    await expect(handle).toBeFocused();
    await button(page,link.name+' 북마크 수정').click();
    await dialog.getByLabel('북마크 이름').fill('독 바로가기');
    await dialog.getByLabel('북마크 URL').fill('example.test/moved');
    await dialog.getByLabel('아이콘 색상 직접 지정').check();
    const palette = dialog.getByRole("group",{name:"아이콘 색상 모음"});
    const peach = button(palette,"복숭아");
    await peach.click();
    await expect(peach).toHaveAttribute("aria-pressed","true");
    const iconColor = dialog.getByLabel("아이콘 색상",{exact:true});
    await iconColor.fill("#ead298");
    await expect(dialog.locator(".icon-picker-current > :first-child")).toHaveCSS("color","rgb(234, 210, 152)");
    await dialog.getByLabel("아이콘 색상 직접 지정").uncheck();
    await dialog.getByLabel("아이콘 색상 직접 지정").check();
    await expect(iconColor).toHaveValue("#ead298");
    await page.route('**/api/bookmarks/'+link.id, route=>route.fulfill({status:409,json:{detail:'다시 시도'}}),{times:1});
    await save();
    await expect(dialog.getByRole('alert')).toHaveText('다시 시도');
    await save();
    await expect(button(page,'독 바로가기 북마크 수정')).toBeVisible();
    const after = (await portal(page)).tabs[0];
    expect(after).toMatchObject({id:first.id,name:'메인 자료',background_id:first.background_id,banner:first.banner});
    expect(after.categories[0].links[1]).toMatchObject({id:link.id,name:'독 바로가기',favorite:true,position:1,url:'https://example.test/moved',icon_color:'#ead298'});

    const collapse = button(page,from.name+' 접기');
    if (await collapse.isVisible()) await collapse.click();
    await page.setViewportSize({width:360,height:790});
    await button(page,group.name+' 카테고리 수정').click();
    await dialog.getByLabel('카테고리 이름').fill('정리 자료');
    await select('저장할 탭',second.name);
    await expect(dialog).toContainText('북마크 '+group.links.length+'개도 함께 이동');
    await save();
    await expect(page.locator('.startpage-heading h1')).toHaveText(second.name);
    await button(page,'메인 자료 탭').click();
    await button(page,'검색 열기').click();
    await page.getByLabel('검색어',{exact:true}).fill('독 바로가기');
    await button(page,'독 바로가기 독에서 위치 보기').click();
    await expect(button(page,'독 바로가기 북마크 수정')).toBeFocused();
    await button(page,'독 바로가기 북마크 수정').click();
    await select('저장할 탭',second.name);
    await select('저장할 카테고리','정리 자료');
    await save();
    await button(page,'위치 보기').click();
    await expect(button(page,'독 바로가기 북마크 수정')).toBeFocused();
    await page.reload();
    const result = await portal(page);
    expect(result.tabs[0].categories.flatMap(c=>c.links).some(l=>l.id===link.id)).toBe(false);
    const target = result.tabs[1].categories.at(-1);
    expect(target).toMatchObject({id:group.id,name:'정리 자료',tab_id:second.id});
    expect(target.links.slice(0,-1)).toEqual(group.links);
    expect(target.links.at(-1)).toMatchObject({id:link.id,category_id:group.id,favorite:true,icon_color:'#ead298'});
  });

  test('search pins, locates a hidden bookmark across tabs and guards recent history', async ({page}) => {
    const {tabs:[first,second]} = await portal(page);
    const category_id = first.categories[0].id;
    for (let i=0;i<16;i++) {
      const data={category_id,name:'검증 문서 '+i,url:'https://example.test/docs/'+i,position:80+i};
      expect((await page.request.post('/api/bookmarks',{headers,data})).ok()).toBeTruthy();
    }
    const link = (await portal(page)).tabs[0].categories[0].links.at(-1);
    await page.request.post('/api/bookmark-tools/'+link.id+'/visit',{headers});
    await page.setViewportSize({width:360,height:820});
    await page.goto('/');
    await button(page,'북마크 접기').click();
    await button(page,second.name+' 탭').click();
    await button(page,'검색 열기').click();
    const search = page.getByLabel('검색어',{exact:true});
    await search.fill('초기화 확인');
    await button(page,'검색어 지우기').click();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('');
    await search.fill(link.name);
    const pin = button(page,link.name+' 즐겨찾기 추가');
    await page.route('**/api/bookmark-tools/*/favorite',route=>route.fulfill({status:409,json:{detail:'저장 실패'}}),{times:1});
    await pin.click();
    await expect(page.getByRole('alert')).toHaveText('저장 실패');
    await pin.click();
    await expect(button(page,link.name+' 즐겨찾기 해제')).toBeEnabled();
    await search.press('Control+Enter');
    const match = page.locator('.bookmark-browser a[title="'+link.name+'"]');
    await expect(match).toBeFocused();
    await expect(match).toBeInViewport();
    await expect(page.locator('.bookmark-browser .category-more:visible')).toHaveText('접기');
    await page.keyboard.press('Escape');
    await expect(match).toBeHidden();
    await expect(page.locator('.shelf-links a[title="'+link.name+'"]')).toBeVisible();
    await button(page,'최근 사용').click();
    const clear = button(page,'기록 지우기');
    await clear.click();
    await page.mouse.click(3,3);
    await expect(clear).toBeVisible();
    expect((await portal(page)).recentBookmarks).toEqual([link.id]);
    await clear.click();
    await button(page,'모두 지우기').click();
    expect((await portal(page)).recentBookmarks).toEqual([link.id]);
    await button(page,'삭제 확정').click();
    await expect(clear).toBeHidden();
    const result = await portal(page);
    expect(result.recentBookmarks).toEqual([]);
    expect(result.tabs[0].categories[0].links.at(-1).favorite).toBe(true);
  });
});

test.describe('dock deletion', () => {
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const tabs = async page => (await (await page.request.get('/api/portal')).json()).tabs;
  const modal = page => page.locator('dialog.dock-delete-dialog');
  async function confirm(page) {
    await button(modal(page), '휴지통으로 이동').click();
    await expect(modal(page)).toHaveCount(0);
  }

  test.beforeEach(freshDock);

  test('an edit-only bookmark button supports cancel, retry, undo and persistent deletion', async ({page}) => {
    const original = await tabs(page);
    const link = original[0].categories[0].links[0];
    await page.goto('/');
    await expect(button(page,'화면 순서 편집')).toBeVisible();
    await expect(page.locator('.dock-delete')).toHaveCount(0);
    await button(page,'화면 순서 편집').click();
    const remove = button(page,link.name+' 북마크 삭제');
    await remove.click();
    await expect(modal(page)).toContainText(link.name);
    await page.mouse.click(5,5);
    await expect(modal(page)).toHaveCount(0);
    await remove.click();
    await page.keyboard.press('Escape');
    await expect(modal(page)).toHaveCount(0);
    expect(await tabs(page)).toEqual(original);

    await page.route('**/api/bookmarks/'+link.id, route=>route.fulfill({status:409,json:{detail:'다시 시도해 주세요.'}}),{times:1});
    await remove.click();
    await button(modal(page),'휴지통으로 이동').click();
    await expect(modal(page).getByRole('alert')).toHaveText('다시 시도해 주세요.');
    expect(await tabs(page)).toEqual(original);
    await confirm(page);
    await expect(remove).toHaveCount(0);
    expect((await tabs(page))[0].categories[0].links).toEqual(original[0].categories[0].links.slice(1));
    await button(page,'삭제 취소').click();
    await expect(remove).toBeVisible();
    await expect(button(page,'화면 편집 완료')).toBeVisible();
    expect(await tabs(page)).toEqual(original);
    await remove.click();
    await confirm(page);
    await button(page,'화면 편집 완료').click();
    await button(page,'되돌리기').click();
    await expect(page.locator('.bookmark-browser [data-bookmark-id="'+link.id+'"]')).toBeVisible();
    await button(page,'화면 순서 편집').click();
    await remove.click();
    await confirm(page);
    await page.reload();
    await expect(button(page,'화면 순서 편집')).toBeVisible();
    await expect(page.locator('[data-bookmark-id="'+link.id+'"]')).toHaveCount(0);
    const trash=await (await page.request.get('/api/trash')).json();
    expect(trash).toContainEqual(expect.objectContaining({kind:'bookmark',label:link.name}));
  });

  test('deleting an expanded category or active tab preserves navigation and restores children on mobile', async ({page}) => {
    const group = (await tabs(page))[0].categories[0];
    for(let i=0;i<6;i++) {
      const data={category_id:group.id,name:'테스트 북마크 '+i,position:50+i,url:'https://example.test/'+i};
      expect((await page.request.post('/api/bookmarks',{headers,data})).ok()).toBeTruthy();
    }
    const original=await tabs(page);
    const [active, next] = original;
    await page.setViewportSize({width:320,height:740});
    await page.goto('/?edit=1');
    const browser=page.locator('.bookmark-browser');
    await browser.locator('.category-more').first().click();
    const remove=button(page,group.name+' 카테고리 삭제');
    await remove.click();
    await expect(modal(page)).toContainText('북마크 '+active.categories[0].links.length+'개');
    expect(await modal(page).evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await confirm(page);
    await expect(remove).toHaveCount(0);
    await expect(browser.locator('.startpage-category:visible').first()).toBeVisible();
    expect((await tabs(page))[0].categories).toEqual(active.categories.slice(1));
    await button(page,'삭제 취소').click();
    await expect(remove).toBeVisible();
    expect(await tabs(page)).toEqual(original);

    await button(page,active.name+' 탭 삭제').click();
    const total=active.categories.reduce((n,c)=>n+c.links.length,0);
    await expect(modal(page)).toContainText('카테고리 '+active.categories.length+'개와 북마크 '+total+'개');
    await confirm(page);
    await expect(button(page,next.name+' 탭')).toHaveAttribute('aria-current','page');
    expect(await tabs(page)).toEqual(original.slice(1));
    await button(page,'삭제 취소').click();
    await expect(button(page,active.name+' 탭')).toHaveAttribute('aria-current','page');
    expect(await tabs(page)).toEqual(original);
    for (const tab of original.slice(1)) {
      await button(page,tab.name+' 탭 삭제').click();
      await confirm(page);
      await expect(button(page,active.name+' 탭')).toHaveAttribute('aria-current','page');
    }
    await expect(button(page,active.name+' 탭 삭제')).toBeDisabled();
    expect(await tabs(page)).toEqual([active]);
    for(const selector of ['.startpage-main','.startpage-statusbar','.bookmark-browser']) {
      expect(await page.locator(selector).evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    }
  });
});

test.describe('dock routines', () => {
  test.beforeEach(freshDock);
  const button = (root, name) => root.getByRole('button',{name,exact:true});
  const get = async (page,key) => (await page.request.get('/api/'+key)).json();

  test('context actions, linked edits, undo history, drag registration and internal routes',async ({page})=>{
    const {tabs:[{categories:[first,second]}]}=await get(page,'portal');
    const link=first.links[0];
    const anchor=page.locator('a[data-bookmark-id="'+link.id+'"]');
    const menu=page.getByRole('dialog',{name:'북마크 빠른 메뉴'});
    const editor=page.locator('.quick-add-dialog');
    const center=page.locator('.hub-center');
    for (let i=0;i<12;i++) {
      const r=await page.request.post('/api/bookmarks',{headers,data:{name:'미리보기 항목 '+i,url:'https://example.test/'+i,category_id:first.id,position:100+i}});
      expect(r.ok()).toBeTruthy();
    }
    await page.goto('/');
    await expect(button(page,'독 센터')).toBeVisible();
    await page.locator('.category-more').first().hover();
    const popover=page.getByRole('group',{name:'숨겨진 북마크'});
    await expect(popover.getByRole('link',{name:'미리보기 항목 11'})).toHaveAttribute('href','https://example.test/11');
    await popover.getByRole('link',{name:'미리보기 항목 11'}).click({button:'right'});
    await expect(menu).toContainText('미리보기 항목 11');
    await page.keyboard.press('Escape');
    await page.mouse.move(0,0);
    await expect(popover).toHaveCount(0);
    await anchor.dispatchEvent('pointerdown',{pointerType:'touch',isPrimary:true,button:0,pointerId:7,clientX:80,clientY:100});
    await expect(menu).toBeVisible();
    await anchor.dispatchEvent('pointerup',{pointerType:'touch',isPrimary:true,pointerId:7});
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await anchor.click({button:'right'});
    await button(menu,'다른 위치에 별칭 만들기').click();
    await menu.locator('input[type=radio][value="'+second.id+'"]').check();
    await button(menu,'별칭 추가').click();
    await expect(menu).toHaveCount(0);
    for(const title of ['링크 변경 1','링크 변경 2']){
      await anchor.click({button:'right'});
      await button(menu,'수정').click();
      await editor.getByLabel('북마크 이름').fill(title);
      await button(editor,'변경 저장').click();
      await expect(anchor).toContainText(title);
      expect((await get(page,'portal')).tabs[0].categories[1].links.at(-1).name).toBe(title);
    }
    for(const title of ['링크 변경 1',link.name]){
      await page.keyboard.press('Control+z');
      await expect(anchor).toContainText(title);
    }
    await button(page,'독 센터').click();
    await button(center.locator('nav'),'북마크').click();
    await center.getByText('내부망 · 외부망 주소 전환',{exact:true}).click();
    await center.getByLabel('주소를 전환할 북마크').selectOption(link.id);
    await center.getByLabel('내부 주소',{exact:true}).fill('https://nas.example.test/');
    await button(center,'주소 저장').click();
    await expect(anchor).toHaveAttribute('href','https://nas.example.test/');
    await button(center,'독 센터 닫기').click();
    await page.reload();
    await expect(anchor).toHaveAttribute('href','https://nas.example.test/');
    await anchor.click({button:'right'});
    await button(menu,'즐겨찾기 추가').click();
    await expect(menu).toHaveCount(0);
    await button(page,'dev 탭').click();
    const shelfLink=page.locator('.shelf-links a[data-bookmark-id="'+link.id+'"]');
    await expect(shelfLink).toHaveAttribute('href','https://nas.example.test/');
    await shelfLink.click({button:'right'});
    await button(menu,'복사 옵션').click();
    await expect(menu).toContainText('nas.example.test');
    await expect(menu.getByRole('button',{name:/저장된 주소 복사/})).toContainText(new URL(link.url).hostname);
    await button(menu,'뒤로').click();
    await button(menu,'수정').click();
    await expect(editor.getByLabel('북마크 URL')).toHaveValue(link.url);
    await editor.getByLabel('북마크 이름').fill('다른 탭에서 수정');
    await button(editor,'변경 저장').click();
    await expect(button(page,'myself 탭')).toHaveAttribute('aria-current','page');
    await expect(shelfLink).toContainText('다른 탭에서 수정');
    await button(page,'dev 탭').click();
    await shelfLink.click({button:'right'});
    await button(menu,'삭제').click();
    await button(page,'휴지통으로 이동').click();
    await expect(shelfLink).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(shelfLink).toBeVisible();
    const transfer=await page.evaluateHandle(()=>{
      const dt=new globalThis.DataTransfer();
      dt.setData('text/uri-list','https://dropped.example.test/docs');
      return dt;
    });
    const group=page.locator('.startpage-category').first();
    await group.dispatchEvent('dragover',{dataTransfer:transfer});
    await group.dispatchEvent('drop',{dataTransfer:transfer});
    await expect(editor.getByLabel('북마크 URL')).toHaveValue('https://dropped.example.test/docs');
    await expect(editor.getByLabel('북마크 이름')).toHaveValue('Browser bookmark');
  });

  test('fixed pages, lock and undo, sessions, scheduled and paired layouts',async({page})=>{
    const path='dashboard/bookmarks';
    const grid=await get(page,path);
    const tiles=['shopping','habits','music','kanban'].map((i,j)=>({i,w:6,h:4,x:j%2*6,y:Math.floor(j/2)*4}));
    const result=await page.request.put('/api/'+path,{headers,data:{...grid,tiles}});
    expect(result.ok(),await result.text()).toBeTruthy();
    await page.goto('/');
    const b=name=>button(page,name);
    const hub=page.locator('dialog.hub-center');
    const close=()=>button(hub,'독 센터 닫기').click();
    await b('독 센터').click();
    await hub.getByLabel(/독 높이 고정/).click();
    await expect(hub.getByLabel(/독 높이 고정/)).toBeChecked();
    await hub.getByLabel(/집중 모드/).click();
    await expect(hub.getByLabel(/집중 모드/)).toBeChecked();
    await hub.getByLabel('프리셋 이름').fill('기본');
    await button(hub,'현재 배치 저장').click();
    await hub.getByText(/시간별 자동 배치/).click();
    await hub.getByLabel('배치 선택',{exact:true}).selectOption('기본');
    await button(hub,'시간 추가').click();
    await expect(hub.getByText('09:00 – 18:00 · 기본')).toBeVisible();
    await hub.getByText(/위젯 연결 ·/).click();
    await hub.getByLabel('기준 위젯').selectOption('shopping');
    await hub.getByLabel('함께 볼 위젯').selectOption('calendar');
    await button(hub,'연결 저장').click();
    await expect(hub.getByText(/장보기 →/)).toBeVisible();
    await button(hub.locator('nav'),'세션').click();
    await hub.getByLabel('세션 이름').fill('업무');
    await button(hub,'현재 세션 저장').click();
    await expect(button(hub,'세션 복원')).toBeVisible();
    await close();
    await expect(page.locator('.startpage')).toHaveAttribute('data-focus','true');
    await page.mouse.click(5,5);
    await expect(page.locator('.dock-topbar')).toHaveCSS('opacity','0');
    await page.locator('.dock-topbar').hover();
    await expect(page.locator('.dock-topbar')).toHaveCSS('opacity','1');
    const height=()=>page.locator('.startpage-panel').evaluate(el=>el.offsetHeight);
    for(const width of [1440,390]){
      await page.setViewportSize({width,height:900});
      await expect(page.locator('.widget-pages')).toBeVisible();
      await page.waitForTimeout(350);
      const base=await height();
      while(await b('다음 위젯 페이지').isEnabled()){
        await b('다음 위젯 페이지').click();
        await expect.poll(height).toBe(base);
      }
      while(await b('이전 위젯 페이지').isEnabled())await b('이전 위젯 페이지').click();
    }
    await page.setViewportSize({width:1440,height:900});
    await b('화면 순서 편집').click();
    await b('장보기 배치 잠금').click();
    await expect(b('장보기 배치 잠금 해제')).toBeVisible();
    await expect(b('장보기 배치 해제')).toBeDisabled();
    await page.keyboard.press('Control+z');
    await expect(b('장보기 배치 잠금')).toBeVisible();
    await b('화면 편집 완료').click();
    await b('dev 탭').click();
    await b('독 센터').click();
    await button(hub.locator('nav'),'세션').click();
    await button(hub,'세션 복원').click();
    await expect(b('myself 탭')).toHaveAttribute('aria-current','page');
  });
});

test('operations compare two servers and configure maintenance and renewal alerts',async({page})=>{
  await freshDock({page});
  const create=async(kind,name,params={})=>{
    const r=await page.request.post('/api/integrations/'+kind,{headers,data:{
      name,base_url:'https://example.test',...params,
    }});
    expect(r.ok(),await r.text()).toBeTruthy();
    return (await r.json()).id;
  };
  const cert=await create('certificate','웹 인증서');
  const a=await create('jsonapi','서버 A',{scope:'value'});
  const b=await create('jsonapi','서버 B',{scope:'value'});
  const layout='/api/dashboard/layout';
  const data=await (await page.request.get(layout)).json();
  data.widgets.push({title:'웹 인증서',widget_type:'certificate.summary',integration_id:cert,layout:{x:0,y:0,w:4,h:3}});
  expect((await page.request.put(layout,{headers,data})).ok()).toBeTruthy();
  await page.route('**/api/integrations/jsonapi/*/refresh**',route=>route.fulfill({json:{metrics:{value:route.request().url().includes(a)?12:58},details:[]}}));
  await page.goto('/');
  const hub=page.locator('.hub-center');
  const button=(root,name)=>root.getByRole('button',{name,exact:true});
  await button(page,'독 센터').click();
  await button(hub.locator('nav'),'운영').click();
  await hub.locator('summary').filter({hasText:'서비스 의존 관계'}).click();
  await hub.getByLabel('상위 서비스',{exact:true}).selectOption(a);
  await hub.getByLabel('의존하는 서비스').selectOption(b);
  await button(hub,'관계 추가').click();
  await expect(hub.getByText('서버 A → 서버 B')).toBeVisible();
  await hub.locator('summary').filter({hasText:'점검 시간'}).click();
  await hub.getByLabel('점검 대상').selectOption(a);
  await button(hub,'점검 예약').click();
  await expect(hub.locator('summary').filter({hasText:'점검 시간 · 1'})).toBeVisible();
  await hub.locator('summary').filter({hasText:'인증서 갱신 알림'}).click();
  await button(hub,'갱신 알림 추가').click();
  await expect(button(hub,'갱신 알림 추가')).toBeDisabled();
  await hub.locator('summary').filter({hasText:'서버 비교 위젯'}).click();
  await hub.getByLabel('비교할 서비스').selectOption('jsonapi');
  for(const name of ['서버 A','서버 B','조회 값']) await hub.getByRole('checkbox',{name,exact:true}).check();
  await button(hub,'비교 위젯 만들기 · 2/6').click();
  const dialog=page.locator('dialog.canvas-editor');
  await expect(dialog.locator('.canvas-label')).toHaveText(['서버 A · 조회 값','서버 B · 조회 값']);
  await button(dialog,'저장하고 북마크에 추가').click();
  await expect(page.locator('.home-tile .canvas-cell strong')).toHaveText([/^12(?:\.00)?$/,/^58(?:\.00)?$/]);
});
