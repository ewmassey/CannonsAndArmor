// Renders the app icons with headless Chromium (Playwright) into public/icons/.
import { createRequire } from 'node:module';
// Uses the globally installed Playwright (not a project dependency).
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync } from 'node:fs';

const out = new URL('../public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });

const draw = (size, maskable) => `
<canvas id="c" width="${size}" height="${size}"></canvas>
<script>{
const c = document.getElementById('c').getContext('2d');
const s = ${size}, pad = ${maskable} ? s * 0.12 : 0;
const g = c.createLinearGradient(0, 0, 0, s);
g.addColorStop(0, '#59656d'); g.addColorStop(0.6, '#8e938a'); g.addColorStop(1, '#c4bda4');
c.fillStyle = g; c.fillRect(0, 0, s, s);
c.save(); c.translate(pad, pad); const k = (s - 2 * pad) / 100; c.scale(k, k);
c.fillStyle = '#4c5444'; c.beginPath(); c.moveTo(0, 100); c.lineTo(0, 74);
c.quadraticCurveTo(30, 60, 55, 70); c.quadraticCurveTo(80, 80, 100, 66); c.lineTo(100, 100); c.fill();
c.fillStyle = '#3a3e41'; c.save(); c.translate(48, 52); c.rotate(-0.55); c.fillRect(0, -2.2, 34, 4.4); c.restore();
c.fillStyle = '#737c52'; c.beginPath(); c.moveTo(34, 58); c.lineTo(37, 47); c.lineTo(55, 46); c.lineTo(62, 52); c.lineTo(62, 58); c.fill();
c.fillStyle = '#5b6340'; c.beginPath(); c.moveTo(18, 68); c.lineTo(24, 58); c.lineTo(72, 58); c.lineTo(82, 63); c.lineTo(80, 68); c.fill();
c.strokeStyle = '#58a6ff'; c.lineWidth = 1.6; c.stroke();
c.fillStyle = '#232523'; c.beginPath(); c.roundRect(20, 67, 60, 11, 5.5); c.fill();
c.fillStyle = '#55595a'; for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(27 + i * 9.2, 72.5, 3.4, 0, 7); c.fill(); }
c.fillStyle = '#ffe2a0'; c.beginPath(); c.arc(84, 30, 3, 0, 7); c.fill();
c.restore();
}</script>`;

const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
for (const [name, size, mask] of [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
  ['apple-touch-icon.png', 180, false],
]) {
  await page.goto('about:blank');
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}</style>${draw(size, mask)}`);
  await page.locator('#c').screenshot({ path: new URL(name, out).pathname });
}
await browser.close();
console.log('icons written');
