// Dev helper: screenshots the battle HUD at real phone sizes and fails if any controls overlap.
// Usage: npx vite preview --port 4199 & BASE_URL=http://localhost:4199/CannonsAndArmor/ node tests/e2e/hud-shots.mjs <outDir>
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] ?? 'screenshots';
const sizes = [
  ['iphone-chrome-big', 393, 668, 'ffa4', true],
  ['iphone-chrome', 393, 668, 'ffa4', false],
  ['iphone-se-big', 375, 553, 'ffa4', true],
  ['iphone-turned-big', 734, 343, 'ffa4', true],
  ['android-duel-big', 412, 780, '1v1', true],
];
const browser = await chromium.launch();
let bad = 0;
await Promise.all(sizes.map(async ([name, width, height, mode, big]) => {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await ctx.addInitScript(([m, b]) => {
    localStorage.setItem('cna:mode', m);
    localStorage.setItem('cna:profile', JSON.stringify({ bigText: b }));
  }, [mode, big]);
  const page = await ctx.newPage();
  await page.goto(process.env.BASE_URL);
  await page.waitForFunction(() => !document.getElementById('boot'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__cna?.game.scene.isActive('Shop'), null, { timeout: 60000 });
  await page.evaluate(() => {
    const s = window.__cna.session;
    s.state.players[0].credits = 9000;
    for (const item of ['shieldLight', 'fuel', 'he', 'ap', 'cluster', 'scan', 'drone', 'jammer', 'airstrike', 'rod']) s.send({ t: 'buy', player: 0, item });
  });
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => { const s = window.__cna.session; return s.state.turn === 0 && !s.busy && s.state.phase === 'aiming'; }, null, { timeout: 110000 });
  await page.waitForTimeout(4500);
  await page.screenshot({ path: `${out}/${name}.png` });
  const hits = await page.evaluate(() => {
    const h = window.__cna.game.scene.getScene('Hud');
    const boxes = h.children.list
      .filter((o) => o.visible && o.alpha > 0.05 && (o.type === 'Text' ? o.text : o.type === 'Container'))
      .map((o) => { const c = o.type === 'Container'; const x = c ? o.x - o.width / 2 : o.x - o.width * o.originX; const y = c ? o.y - o.height / 2 : o.y - o.height * o.originY;
        return { n: c ? `[${o.text?.text}]` : o.text, x, y, r: x + o.width, b: y + o.height }; });
    const r = [];
    const W = h.scale.width, H = h.scale.height;
    boxes.forEach((a, i) => {
      if (a.x < 0 || a.y < 0 || a.r > W || a.b > H) r.push(`${a.n} off screen`);
      boxes.slice(i + 1).forEach((b) => { if (Math.min(a.r, b.r) - Math.max(a.x, b.x) > 4 && Math.min(a.b, b.b) - Math.max(a.y, b.y) > 4) r.push(`${a.n} x ${b.n}`); });
    });
    return r;
  });
  if (hits.length) bad = 1;
  console.log(hits.length ? '✗' : '✓', name, hits.join(' | '));
  await page.evaluate(() => window.__cna.battle.zoomBy(0.01));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${name}-wide.png` });
}));
await browser.close();
process.exit(bad);
