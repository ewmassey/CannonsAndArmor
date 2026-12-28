// End-to-end smoke test: builds must exist (npm run build). Serves dist with `vite preview`,
// then plays a turn at an iPhone-landscape and a laptop viewport in headless Chromium.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const PORT = 4179;
const BASE_URL = `http://localhost:${PORT}/CannonsAndArmor/`;
const shots = new URL('../../screenshots/', import.meta.url).pathname;
mkdirSync(shots, { recursive: true });

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
// Wait until the preview server answers.
for (let i = 0; ; i++) {
  try {
    if ((await fetch(BASE_URL)).ok) break;
  } catch {
    /* not up yet */
  }
  if (i > 100) throw new Error('preview server did not start');
  await new Promise((r) => setTimeout(r, 200));
}

const fail = (msg) => {
  throw new Error(msg);
};

async function run(name, ctxOpts) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto(BASE_URL);
  await page.waitForFunction(() => !document.getElementById('boot'));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}${name}-1-menu.png` });

  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__cna?.session);
  const isActive = (k) => page.evaluate((key) => window.__cna.game.scene.isActive(key), k);
  const state = () =>
    page.evaluate(() => {
      const s = window.__cna.session;
      return { turn: s.state.turn, phase: s.state.phase, busy: s.busy, aim: s.aim, turnNumber: s.state.turnNumber };
    });

  // Shop: buy a light shield and an HE shell, then deploy.
  await page.waitForFunction(() => window.__cna.game.scene.isActive('Shop'), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const s = window.__cna.session;
    s.state.players[0].credits = 5000;
    for (const item of ['shieldLight', 'he', 'scan', 'drone', 'airstrike', 'droneStrike', 'jammer']) s.send({ t: 'buy', player: 0, item });
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}${name}-2-shop.png` });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__cna.session.state.phase === 'aiming', null, { timeout: 10000 });
  const bought = await page.evaluate(() => window.__cna.session.state.tanks[0].items.shieldLight);
  if (bought !== 1) fail(`${name}: shop purchase did not reach the tank`);

  // Wait for the player's turn (the AI may go first).
  const myTurn = () =>
    page.waitForFunction(
      () => {
        const s = window.__cna.session;
        return (s.state.turn === 0 && !s.busy && s.state.phase === 'aiming') || s.state.phase !== 'aiming';
      },
      null,
      { timeout: 60000 },
    );
  await myTurn();
  await page.waitForTimeout(300);

  // Drag to aim
  const vp = page.viewportSize();
  const before = await state();
  const sx = vp.width * 0.5;
  const sy = vp.height * 0.55;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  const dir = 1; // player (ALPHA) starts on the left
  await page.mouse.move(sx + dir * 80, sy - 90, { steps: 8 });
  await page.mouse.up();
  const aimed = await state();
  if (aimed.aim.angle === before.aim.angle && aimed.aim.power === before.aim.power) fail(`${name}: drag did not change aim`);

  // Satellite scan (F): sweep animation, then the enemy is visible
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${shots}${name}-3a-scan.png` });
  await myTurn();
  const seen = await page.evaluate(() => window.__cna.battle.canSee(1));
  if (!seen) fail(`${name}: scan did not reveal the enemy`);

  // Recon drone (G): steer up and toward the enemy for ~1.5 s, then RETURN
  await page.keyboard.press('KeyG');
  await page.waitForTimeout(200);
  const vp0 = page.viewportSize();
  await page.mouse.move(vp0.width * 0.8, vp0.height * 0.2);
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shots}${name}-3b-drone.png` });
  await page.mouse.up();
  await page.evaluate(() => window.__cna.battle.endDroneMode());
  await myTurn();
  const flew = await page.evaluate(() => window.__cna.session.log.some((c) => c.t === 'drone' && c.inputs.length > 20));
  if (!flew) fail(`${name}: drone flight was not recorded`);

  // Jammer on (J), then the drone picker opens from the DRONES button
  await page.keyboard.press('KeyJ');
  await page.waitForTimeout(300);
  if (!(await page.evaluate(() => window.__cna.session.state.tanks[0].jammerOn))) fail(`${name}: jammer did not switch on`);
  await page.evaluate(() => {
    const hud = window.__cna.game.scene.getScene('Hud');
    hud.pickerOpen = true;
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${shots}${name}-3c-drone-picker.png` });
  await page.evaluate(() => (window.__cna.game.scene.getScene('Hud').pickerOpen = false));

  // Raise the shield
  await page.keyboard.press('KeyQ');
  await page.waitForTimeout(600);
  const shield = await page.evaluate(() => window.__cna.session.state.tanks[0].shield?.kind);
  if (shield !== 'shieldLight') fail(`${name}: Q did not raise the shield (got ${shield})`);

  // Drive a little
  await page.keyboard.down(dir === 1 ? 'ArrowRight' : 'ArrowLeft');
  await page.waitForTimeout(300);
  await page.keyboard.up(dir === 1 ? 'ArrowRight' : 'ArrowLeft');

  await page.screenshot({ path: `${shots}${name}-3-aiming.png` });

  // Fire and wait for the turn to pass
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__cna.session.busy, null, { timeout: 10000 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${shots}${name}-4-inflight.png` });
  await page.waitForFunction(
    (t) => {
      const s = window.__cna.session.state;
      return s.turnNumber > t || s.phase !== 'aiming';
    },
    before.turnNumber,
    { timeout: 45000 },
  );
  // AI turn: it should take its shot and hand control back.
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shots}${name}-5-enemy-turn.png` });
  await myTurn();
  // Second turn: call an air strike on the enemy; it must land at the start of our next turn.
  if ((await state()).phase === 'aiming') {
    const marked = await page.evaluate(() => {
      const b = window.__cna.battle;
      const s = window.__cna.session;
      s.state.tanks[1].hp = 5000; // survive the strike so the drone step below runs
      b.startTargeting('airstrike');
      b.targeting.x = Math.round(s.state.tanks[1].x);
      b.endTargeting(true);
      return s.state.pending.length;
    });
    if (marked !== 1) fail(`${name}: air strike was not marked`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${shots}${name}-5b-strike-marked.png` });
    await page.waitForFunction(() => window.__cna.session.state.pending.length === 0 || window.__cna.session.state.phase !== 'aiming', null, { timeout: 60000 });
    await page.waitForTimeout(2600);
    await page.screenshot({ path: `${shots}${name}-5c-strike.png` });
    await myTurn();
  }
  // Third turn: steer a strike drone into the enemy.
  if ((await state()).phase !== 'aiming') fail(`${name}: round ended before the strike-drone step`);
  {
    await page.evaluate(() => {
      const b = window.__cna.battle;
      const s = window.__cna.session;
      b.startDroneMode('strike');
      const steer = () => {
        if (!b.droneMode) return;
        const d = b.droneMode.d;
        const t = s.state.tanks[1];
        const near = Math.abs(t.x - d.x) < 140;
        b.droneSteer = near ? { x: t.x, y: t.y - 10 } : { x: d.x + (t.x > d.x ? 200 : -200), y: Math.min(t.y - 160, d.y) };
        requestAnimationFrame(steer);
      };
      steer();
    });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${shots}${name}-5d-strike-drone.png` });
    await page.waitForFunction(() => !window.__cna.battle.droneMode, null, { timeout: 60000 });
    const launched = await page.evaluate(() => window.__cna.session.log.some((c) => c.t === 'drone' && c.kind === 'strike'));
    if (!launched) fail(`${name}: strike drone was not launched`);
    await myTurn();
  }
  const after = await state();
  if (after.phase === 'aiming' && after.turnNumber < before.turnNumber + 2) fail(`${name}: AI did not take its turn`);
  await page.screenshot({ path: `${shots}${name}-6-back-to-you.png` });

  // Round 2: finish the round with a forced point-blank kill, then the shop must still respond.
  if ((await state()).phase === 'aiming') {
    await page.evaluate(() => {
      const s = window.__cna.session;
      const me = s.state.tanks[0];
      const foe = s.state.tanks[1];
      foe.hp = 1;
      foe.shield = null;
      foe.x = me.x + 60;
      foe.y = me.y;
      me.facing = 1;
      s.send({ t: 'fire', ammo: 'standard', angle: 0, power: 40 });
    });
  }
  await page.waitForFunction(() => window.__cna.game.scene.getScene('Hud').killcam, null, { timeout: 45000, polling: 50 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${shots}${name}-6b-killcam.png` });
  await page.waitForFunction(() => window.__cna.game.scene.isActive('RoundEnd'), null, { timeout: 45000 });
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__cna.game.scene.isActive('Shop'), null, { timeout: 30000 });
  await page.waitForTimeout(600);
  const shopCounts = () =>
    page.evaluate(() =>
      window.__cna.game.scene
        .getScene('Shop')
        .children.list.filter((o) => o.type === 'Text' && /^\d+\/\d+$/.test(o.text))
        .map((o) => o.text)
        .join(','),
    );
  const c0 = await shopCounts();
  await page.evaluate(() => window.__cna.session.send({ t: 'buy', player: 0, item: 'ap' }));
  await page.waitForTimeout(500);
  const c1 = await shopCounts();
  if (c0 === c1) fail(`${name}: round-2 shop did not update after buying (${c0} -> ${c1})`);
  // tap an item name to open its info
  const nameXY = await page.evaluate(() => {
    const t = window.__cna.game.scene.getScene('Shop').children.list.find((o) => o.type === 'Text' && o.text.includes('ⓘ'));
    const z = window.__cna.game.scale.zoom ?? 1;
    return { x: (t.x + 20) * z, y: t.y * z };
  });
  await page.mouse.click(nameXY.x, nameXY.y);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${shots}${name}-7-round2-shop.png` });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__cna.session.state.phase === 'aiming', null, { timeout: 10000 });

  await browser.close();
  if (errors.length) fail(`${name}: console errors:\n${errors.join('\n')}`);
  console.log(`✓ ${name}: shop → scan → drone → jammer → shield → fire → AI → air strike → strike drone → round 2 shop`);
}

/** Phone held upright: the game draws itself turned 90°, and real touches must land correctly. */
async function runUpright(name, device) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices[device] });
  await ctx.addInitScript(() => localStorage.setItem('cna:mode', '1v1'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE_URL);
  await page.waitForFunction(() => !document.getElementById('boot'));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}${name}-menu.png` });
  const cdp = await ctx.newCDPSession(page);
  // game view (landscape CSS px) -> page px
  const toPage = (g) => {
    const v = page.viewportSize();
    return v.height > v.width ? { x: v.width - g.y, y: g.x } : g;
  };
  const touch = (type, g) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: g ? [toPage(g)] : [] });
  const tap = async (g) => {
    await touch('touchStart', g);
    await page.waitForTimeout(80);
    await touch('touchEnd');
    await page.waitForTimeout(250);
  };
  const view = await page.evaluate(() => {
    const c = document.querySelector('#game canvas');
    return { w: c.offsetWidth, h: c.offsetHeight };
  });
  if (view.w <= view.h) fail(`${name}: game view is not landscape (${view.w}x${view.h})`);

  await tap({ x: view.w / 2, y: view.h * 0.76 }); // DEPLOY
  await page.waitForFunction(() => window.__cna?.game.scene.isActive('Shop'), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  const button = (scene, label) =>
    page.evaluate(
      ([sc, l]) => {
        const scn = window.__cna.game.scene.getScene(sc);
        const b = scn.children.list.find((o) => o.type === 'Container' && o.visible && o.text?.text.startsWith(l));
        const z = 1 / Math.min(window.devicePixelRatio, 2);
        return b && { x: b.x * z, y: b.y * z };
      },
      [scene, label],
    );
  await tap(await button('Shop', '+'));
  if ((await page.evaluate(() => window.__cna.session.state.players[0].inventory.he)) !== 1) fail(`${name}: tapping + did not buy`);
  await page.screenshot({ path: `${shots}${name}-shop.png` });
  await tap(await button('Shop', 'DEPLOY'));
  const mine = () =>
    page.waitForFunction(() => {
      const s = window.__cna.session;
      return s.state.turn === 0 && !s.busy && s.state.phase === 'aiming';
    }, null, { timeout: 90000 });
  await mine();
  // drag right and up in the game's own frame: must aim right and up
  const o = { x: view.w * 0.45, y: view.h * 0.55 };
  await touch('touchStart', o);
  for (let i = 1; i <= 8; i++) await touch('touchMove', { x: o.x + i * 10, y: o.y - i * 10 });
  await touch('touchEnd');
  await page.waitForTimeout(200);
  const aim = await page.evaluate(() => window.__cna.session.aim);
  if (Math.abs(aim.angle - 45) > 4) fail(`${name}: 45° drag aimed at ${aim.angle}°`);
  await page.screenshot({ path: `${shots}${name}-battle.png` });
  // turn the phone on its side mid-match: same view, no longer rotated
  const v = page.viewportSize();
  await page.setViewportSize({ width: v.height, height: v.width });
  await page.waitForTimeout(500);
  if (await page.evaluate(() => document.body.classList.contains('rotated'))) fail(`${name}: still rotated after turning the phone`);
  await page.screenshot({ path: `${shots}${name}-turned.png` });
  await tap(await button('Hud', 'FIRE'));
  await page.waitForFunction(() => window.__cna.session.log.some((c) => c.t === 'fire'), null, { timeout: 5000 });
  await browser.close();
  if (errors.length) fail(`${name}: page errors:\n${errors.join('\n')}`);
  console.log(`✓ ${name}: upright phone plays in landscape → tap, buy, drag-aim → turn phone → fire`);
}

let code = 0;
try {
  await run('phone', { ...devices['iPhone 13 landscape'], deviceScaleFactor: 2 });
  await runUpright('upright-iphone', 'iPhone 13');
  await runUpright('upright-android', 'Pixel 7');
  await run('laptop', { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
} catch (e) {
  console.error(e.stack ?? e.message);
  code = 1;
} finally {
  server.kill();
}
process.exit(code);
