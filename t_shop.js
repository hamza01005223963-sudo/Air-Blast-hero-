const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const URL = 'http://localhost:8766/index.html';
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args: ['--no-sandbox'] });
  const R = []; const ok = (n, c, d) => R.push((c ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : ''));
  const KEY = 'airBlastHero_save_v2';
  async function fresh(saveJson) {
    const ctx = await b.newContext({ viewport: { width: 900, height: 480 } });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    if (saveJson !== undefined) await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, saveJson]);
    await page.goto(URL); await page.waitForFunction(() => window.__T);
    return { page, errs, ctx };
  }
  const play = (page, n = 3) => page.evaluate((n) => { const T = window.__T; T.loadLevel(n); T.state = T.STATE.PLAYING; T.showScreen(null); T.player.invuln = 0; }, n);

  // ---- SHOP ----
  let { page, errs } = await fresh();
  let r = await page.evaluate(async () => {
    const T = window.__T, S = T.saveData, out = {};
    S.coins = 100; S.inventory = T.sanitizeInventory(null);
    const wait = () => new Promise(r => setTimeout(r, 380));
    out.buy1 = T.buyPowerup('shield'); out.c1 = S.coins; out.q1 = S.inventory.shield;           // 40
    out.buyBusy = T.buyPowerup('shield'); out.cBusy = S.coins;                                   // lock
    await wait();
    S.coins = 10; out.noFunds = T.buyPowerup('shield'); out.cNF = S.coins;
    S.coins = 9999; S.inventory.shield = 5; await wait(); out.full = T.buyPowerup('shield'); out.cFull = S.coins;
    await wait(); out.invalid = T.buyPowerup('__proto__'); await wait(); out.invalid2 = T.buyPowerup('toString'); await wait(); out.invalid3 = T.buyPowerup(null);
    return out;
  });
  console.log(JSON.stringify(r));
  ok('buy deducts exactly price once', r.buy1.ok && r.c1 === 60 && r.q1 === 1);
  ok('rapid double-buy blocked', r.buyBusy.reason === 'busy' && r.cBusy === 60);
  ok('insufficient coins blocked', r.noFunds.reason === 'funds' && r.cNF === 10);
  ok('stack limit blocks, no charge', r.full.reason === 'full' && r.cFull === 9999);
  ok('invalid ids rejected', r.invalid.reason === 'invalid' && r.invalid2.reason === 'invalid' && r.invalid3.reason === 'invalid');

  // ---- BAG ----
  await play(page);
  r = await page.evaluate(async () => {
    const T = window.__T, S = T.saveData, P = T.player, out = {};
    const wait = (ms = 450) => new Promise(r => setTimeout(r, ms));
    S.inventory = T.sanitizeInventory(null);
    out.notOwned = T.useInventoryItem('shield'); await wait();
    S.inventory.shield = 2;
    out.use1 = T.useInventoryItem('shield'); out.q = S.inventory.shield; out.t = P.shieldTime;
    out.rapid = T.useInventoryItem('shield'); out.qAfterDouble = S.inventory.shield; await wait();
    out.active = T.useInventoryItem('shield'); out.qActive = S.inventory.shield; await wait();
    S.inventory.heal = 1; P.health = P.maxHealth;
    out.healFull = T.useInventoryItem('heal'); out.qHealFull = S.inventory.heal; await wait();
    P.health = 20; out.healOk = T.useInventoryItem('heal'); out.hp = P.health; out.qHeal = S.inventory.heal;
    S.inventory.legend = 3; await wait(); out.legend = T.useInventoryItem('legend'); out.legT = P.legendTime; out.qLeg = S.inventory.legend;
    T.mp.active = true; await wait(); S.inventory.rapid = 2; out.mp = T.useInventoryItem('rapid'); out.qMp = S.inventory.rapid; T.mp.active = false;
    T.state = T.STATE.PAUSED; await wait(); out.paused = T.useInventoryItem('rapid'); T.state = T.STATE.PLAYING;
    return out;
  });
  console.log(JSON.stringify(r));
  ok('not owned -> empty, nothing consumed', r.notOwned.reason === 'empty');
  ok('use consumes exactly one', r.use1.ok && r.q === 1 && r.t > 0);
  ok('double-tap within cooldown does not consume', r.rapid.reason === 'busy' && r.qAfterDouble === 1);
  ok('already-active refuses & keeps item', r.active.reason === 'active' && r.qActive === 1);
  ok('heal at full HP refused, kept', r.healFull.reason === 'fullHealth' && r.qHealFull === 1);
  ok('heal works & consumes one', r.healOk.ok && r.qHeal === 0);
  ok('legend via bag activates', r.legend.ok && r.legT > 0 && r.qLeg === 2);
  ok('bag use blocked in multiplayer', r.mp.reason === 'mp' && r.qMp === 2);
  ok('bag use blocked while paused', r.paused.ok === false);

  // keyboard + click open/close
  await page.keyboard.press('i'); await page.waitForTimeout(100);
  let open1 = await page.evaluate(() => window.__T.bagOpen);
  await page.keyboard.press('i'); await page.waitForTimeout(100);
  let open2 = await page.evaluate(() => window.__T.bagOpen);
  ok('I key opens then closes bag', open1 === true && open2 === false, `${open1}/${open2}`);
  await page.click('#bagBtn', { force: true }).catch(() => {}); await page.waitForTimeout(100);
  let open3 = await page.evaluate(() => window.__T.bagOpen);
  await page.click('#bagCloseBtn', { force: true }).catch(() => {}); await page.waitForTimeout(100);
  let open4 = await page.evaluate(() => window.__T.bagOpen);
  ok('bag button opens, close button closes', open3 === true && open4 === false, `${open3}/${open4}`);

  // ---- COINS restrictions ----
  r = await page.evaluate(() => { const T = window.__T, S = T.saveData; S.coins = 0; const a = T.addCoins(5); T.practiceMode = true; const b2 = T.addCoins(5); T.practiceMode = false; T.mp.active = true; const c = T.addCoins(5); T.mp.active = false; const d = T.addCoins(-5), e = T.addCoins(NaN), f = T.addCoins(1e12); return { a, b2, c, d, e, coins: S.coins, f }; });
  console.log(JSON.stringify(r));
  ok('coins: solo only, capped, sanitized', r.a === 5 && r.b2 === 0 && r.c === 0 && r.d === 0 && r.e === 0 && r.coins === 999999);
  console.log('page errors:', errs.filter(e => !/TUNNEL/.test(e)));
  await page.context().close();

  // ---- SAVE MIGRATION ----
  const old = { unlockedLevel: 17, soundEnabled: false, medals: { 1: 'gold', 2: 's' }, goldSkinUnlocked: true, legendarySkinUnlocked: true, trailColor: 'red', bestScore: 12345, upgradePoints: 7, upgrades: { energy: 2, health: 9, damage: 1 }, timeAttackUnlocked: true, timeAttackBest: { 3: 41.2 }, tutorialDone: true, perfectRuns: { 4: true }, hardcoreBestLevel: 6, scoreAttackBest: { 2: 900 }, survivalBestWave: 8, weapon: 'laser' };
  let c = await fresh(JSON.stringify(old));
  r = await c.page.evaluate(() => { const T = window.__T, S = T.saveData; return { S: JSON.parse(JSON.stringify(S)), stored: JSON.parse(localStorage.getItem('airBlastHero_save_v2')), backup: localStorage.getItem('airBlastHero_save_v2_backup_pre_v3') }; });
  ok('v2 save: progress preserved', r.S.unlockedLevel === 17 && r.S.bestScore === 12345 && r.S.medals[2] === 's' && r.S.goldSkinUnlocked && r.S.legendarySkinUnlocked && r.S.trailColor === 'red' && r.S.upgradePoints === 7 && r.S.upgrades.energy === 2 && r.S.upgrades.health === 4 && r.S.survivalBestWave === 8 && r.S.weapon === 'laser' && r.S.perfectRuns[4] === true && r.S.timeAttackBest[3] === 41.2 && r.S.soundEnabled === false, JSON.stringify(r.S).slice(0, 200));
  ok('v2 save: stamped v3 + coins/inventory defaults + backup', r.stored.saveVersion === 3 && r.S.coins === 0 && r.S.inventory.shield === 0 && r.backup && JSON.parse(r.backup).unlockedLevel === 17);
  await c.ctx.close();

  const evil = { coins: 'abc', inventory: { shield: 999, rapid: -4, magnet: 'x', legend: 1e9, heal: 2.7, bogus: 5 }, forms: { dragon: 'true', wolf: true }, form: 'dragon', unlockedLevel: 9999, upgrades: null, medals: 'str', weapon: 'nuke' };
  c = await fresh(JSON.stringify(evil));
  r = await c.page.evaluate(() => JSON.parse(JSON.stringify(window.__T.saveData)));
  ok('malformed save sanitized', r.coins === 0 && r.inventory.shield === 5 && r.inventory.rapid === 0 && r.inventory.magnet === 0 && r.inventory.legend === 3 && r.inventory.heal === 2 && r.inventory.bogus === undefined && r.forms.dragon === false && r.forms.wolf === true && r.form === 'default' && r.unlockedLevel === 30 && r.weapon === 'gun' && typeof r.medals === 'object', JSON.stringify(r).slice(0, 300));
  await c.ctx.close();

  c = await fresh('{not json');
  r = await c.page.evaluate(() => window.__T.saveData.unlockedLevel);
  ok('corrupt JSON falls back safely', r === 1, String(r));
  await c.ctx.close();
  c = await fresh('null');
  r = await c.page.evaluate(() => window.__T.saveData.unlockedLevel);
  ok('"null" JSON save falls back safely', r === 1, String(r));
  await c.ctx.close();

  // repeated load/save idempotent
  c = await fresh(JSON.stringify(old));
  r = await c.page.evaluate(() => { const T = window.__T; const a = JSON.stringify(T.loadSave()); T.writeSave(); const b = JSON.stringify(T.loadSave()); T.writeSave(); const d = JSON.stringify(T.loadSave()); return [a === b, b === d]; });
  ok('repeated save/load is stable', r[0] && r[1], JSON.stringify(r));
  await c.ctx.close();

  console.log(R.join('\n'));
  await b.close();
})().catch(e => { console.error('HARNESS FAIL', e); process.exit(1); });
