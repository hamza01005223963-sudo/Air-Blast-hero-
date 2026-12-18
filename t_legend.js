const { chromium } = require('/opt/npm-tools/node_modules/playwright');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args: ['--no-sandbox'] }).catch(async () => chromium.launch({ args: ['--no-sandbox'] }));
  const ctx = await b.newContext({ viewport: { width: 900, height: 480 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  await page.goto('http://localhost:8766/index.html');
  await page.waitForFunction(() => window.__T);
  const R = [];
  const ok = (n, c, d) => { R.push((c ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
  const start = async (n) => page.evaluate((n) => { const T = window.__T; T.loadLevel(n); T.state = T.STATE.PLAYING; T.showScreen(null); T.player.invuln = 0; return T.level.enemies.map(e => e.type).join(','); }, n);
  console.log('lvl3 enemies:', await start(3));
  // 1. normal enemy touch kill, exactly once
  let r = await page.evaluate(async () => {
    const T = window.__T, P = T.player, L = T.level;
    const e = L.enemies.find(x => x.alive && ['walker','fast','chaser','shooter','flyer','shield'].includes(x.type));
    if (!e) return { none: true };
    T.applyPowerup('legend');
    const s0 = T.runScore, c0 = T.comboCount, coins0 = T.saveData.coins;
    e.x = Math.min(Math.max(P.x + 5, e.w0 !== undefined ? e.w0 : 0), e.w1 !== undefined ? e.w1 : 1e9); e.y = P.y; P.vx = 0; P.vy = 0; if (e.w0 !== undefined) { e.w0 = Math.min(e.w0, e.x); e.w1 = Math.max(e.w1, e.x); }
    await new Promise(r => setTimeout(r, 400));
    return { type: e.type, alive: e.alive, dScore: T.runScore - s0, dCombo: T.comboCount - c0, dCoins: T.saveData.coins - coins0, hp: P.health, max: P.maxHealth };
  });
  console.log('touch-kill', JSON.stringify(r));
  ok('touch kill normal enemy', r.alive === false && r.dCombo === 1, JSON.stringify(r));
  // 2. level boss merge (level 30)
  await start(30);
  r = await page.evaluate(async () => {
    const T = window.__T, P = T.player, B = T.level.boss;
    if (!B) return { none: true };
    T.applyPowerup('legend');
    B.dormant = false;
    P.x = B.x; P.y = B.y;
    await new Promise(r => setTimeout(r, 300));
    const merged = B.legendMergeActive, hp = B.health, alive = B.alive;
    // make sure still touching, check no repeat start while active
    await new Promise(r => setTimeout(r, 3400));
    const after = { active: B.legendMergeActive, cd: B.legendMergeCD, alive: B.alive, hp: B.health };
    return { merged, hp, alive, hpMax: B.maxHealth, after, legendLeft: P.legendTime };
  });
  console.log('boss merge', JSON.stringify(r));
  ok('boss merges, not killed', r.merged === true && r.alive && r.hp === r.hpMax, JSON.stringify(r));
  ok('merge ends + cooldown', r.after && r.after.active === false, JSON.stringify(r.after));
  // 3. legend ends mid-merge
  await start(30);
  r = await page.evaluate(async () => {
    const T = window.__T, P = T.player, B = T.level.boss;
    T.applyPowerup('legend'); B.dormant = false; P.x = B.x; P.y = B.y;
    await new Promise(r => setTimeout(r, 300));
    const was = B.legendMergeActive;
    P.legendTime = 0; // lose legend mid-merge
    await new Promise(r => setTimeout(r, 200));
    return { was, now: B.legendMergeActive };
  });
  ok('legend lost mid-merge releases boss', r.was && !r.now, JSON.stringify(r));
  console.log(R.join('\n'));
  console.log('ERRORS:', errs.length ? errs.join('\n') : 'none');
  await b.close();
})().catch(e => { console.error('HARNESS FAIL', e); process.exit(1); });
