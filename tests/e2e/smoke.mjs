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
    s.send({ t: 'buy', player: 0, item: 'shieldLight' });
    s.send({ t: 'buy', player: 0, item: 'he' });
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
  const after = await state();
  if (after.phase === 'aiming' && after.turnNumber < before.turnNumber + 2) fail(`${name}: AI did not take its turn`);
  const aiShots = await page.evaluate(() => window.__cna.session.log.filter((c) => c.t === 'fire').length);
  if (after.phase === 'aiming' && aiShots < 2) fail(`${name}: expected the AI to fire (fires logged: ${aiShots})`);
  await page.screenshot({ path: `${shots}${name}-6-back-to-you.png` });

  await browser.close();
  if (errors.length) fail(`${name}: console errors:\n${errors.join('\n')}`);
  console.log(`✓ ${name}: menu → shop → shield → aim → drive → fire → AI turn → back to player`);
}

let code = 0;
try {
  await run('phone', { ...devices['iPhone 13 landscape'], deviceScaleFactor: 2 });
  await run('laptop', { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
} catch (e) {
  console.error(e.message);
  code = 1;
} finally {
  server.kill();
}
process.exit(code);
