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
    const snap = () => L.enemies.map((x, i) => i + ':' + x.type + (x.alive ? '' : '(dead)') + '@' + Math.round(x.x) + ',' + Math.round(x.y));
    const before = snap();
    const e = L.enemies.find(x => x.alive && x.type === 'walker');
    T.applyPowerup('legend');
    P.x = e.x; P.y = e.y;
    const out = [];
    for (let k = 0; k < 6; k++) { await new Promise(r => requestAnimationFrame(r)); out.push({ eAlive: e.alive, px: Math.round(P.x), py: Math.round(P.y), ex: Math.round(e.x), ey: Math.round(e.y), state: T.state, legend: P.legendTime.toFixed(2) }); }
    return { before, out, after: snap(), eIdx: L.enemies.indexOf(e), w: e.w, h: e.h, pw: P.w, ph: P.h };
  });
  console.log(JSON.stringify(r, null, 1));
  await b.close();
})();
