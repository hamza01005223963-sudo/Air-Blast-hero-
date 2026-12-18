const { chromium } = require('/opt/npm-tools/node_modules/playwright');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args: ['--no-sandbox'] });
  for (const vp of [{ width: 900, height: 480 }, { width: 390, height: 780, hasTouch: true, isMobile: true }]) {
    const page = await (await b.newContext({ viewport: vp, hasTouch: !!vp.hasTouch, isMobile: !!vp.isMobile })).newPage();
    await page.goto('http://localhost:8766/index.html'); await page.waitForFunction(() => window.__T);
    await page.evaluate(() => { const T = window.__T; T.loadLevel(3); T.state = T.STATE.PLAYING; T.showScreen(null); });
    await page.click('#devNoticeOkBtn').catch(()=>{}); await page.waitForTimeout(1800);
    const info = await page.evaluate(() => { const el = document.getElementById('bagBtn'); const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { rect: [r.x, r.y, r.width, r.height].map(Math.round), disp: cs.display, vis: cs.visibility, pe: cs.pointerEvents, hiddenCls: el.className, top: top && (top.id || top.className || top.tagName), parentHidden: el.closest('.hidden') && el.closest('.hidden').id }; });
    console.log(vp.width, JSON.stringify(info));
    await page.click('#bagBtn', { timeout: 3000 }).catch(e => console.log('click err', e.message.split('\n')[0]));
    await page.waitForTimeout(200);
    console.log('bagOpen after normal click:', await page.evaluate(() => window.__T.bagOpen));
  }
  await b.close();
})();
