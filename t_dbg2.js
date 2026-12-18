const { chromium } = require('/opt/npm-tools/node_modules/playwright');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args: ['--no-sandbox'] });
  const page = await (await b.newContext({ viewport: { width: 900, height: 480 } })).newPage();
  await page.goto('http://localhost:8766/index.html');
  await page.waitForFunction(() => window.__T);
  const r = await page.evaluate(async () => {
    const T = window.__T, P = T.player;
    T.loadLevel(3); T.state = T.STATE.PLAYING; T.showScreen(null); P.invuln = 0;
    const L = T.level;
    const e = L.enemies.find(x => x.alive && x.type === 'walker');
    T.applyPowerup('legend');
    const out = [{ P: [P.x, P.y, P.w, P.h], e: [e.x, e.y, e.w, e.h, e.w0, e.w1], state: T.state }];
    e.w0 = P.x - 100; e.w1 = P.x + 300; e.x = P.x + 5; e.y = P.y;
    for (let k = 0; k < 8; k++) { await new Promise(r => requestAnimationFrame(r)); out.push({ P: [Math.round(P.x), Math.round(P.y)], e: [Math.round(e.x), Math.round(e.y)], alive: e.alive, kb: e.knockbackTime, st: T.state, combo: T.comboCount }); }
    return out;
  });
  console.log(r.map(x => JSON.stringify(x)).join('\n'));
  await b.close();
})();
