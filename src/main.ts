import Phaser from 'phaser';
import { BattleScene } from './game/scenes/BattleScene';
import { BootScene } from './game/scenes/BootScene';
import { HudScene } from './game/scenes/HudScene';
import { MenuScene } from './game/scenes/MenuScene';
import { RoundEndScene } from './game/scenes/RoundEndScene';
import { ShopScene } from './game/scenes/ShopScene';
import { DPR } from './game/style';
import { installPointerMapping, layoutView, viewSize } from './game/viewport';

// Render at device resolution (capped) and scale the canvas back down with CSS, so text and
// sprites stay crisp on retina phones.
const size = () => {
  const v = viewSize();
  return { w: Math.round(v.w * DPR), h: Math.round(v.h * DPR) };
};
layoutView();
const s = size();

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  // Transparent canvas: the sky gradient is the page's CSS background (free to draw).
  transparent: true,
  width: s.w,
  height: s.h,
  // Fullscreen the whole page, not a wrapper, so the turned view and sky survive.
  scale: { mode: Phaser.Scale.NONE, zoom: 1 / DPR, fullscreenTarget: document.documentElement },
  input: { activePointers: 3 },
  fps: { panicMax: 20 },
  render: { antialias: true, powerPreference: 'high-performance' },
  disableContextMenu: true,
  scene: [BootScene, MenuScene, BattleScene, HudScene, ShopScene, RoundEndScene],
});

installPointerMapping(game, DPR);

// Android can lock landscape while fullscreen; elsewhere the turned view covers it.
document.addEventListener('fullscreenchange', () => {
  const o = screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
  if (document.fullscreenElement) o?.lock?.('landscape').catch(() => undefined);
});

let pending = 0;
const onResize = () => {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(() => {
    layoutView();
    const n = size();
    game.scale.resize(n.w, n.h);
  });
};
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 150));

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      /* offline support is optional */
    });
  });
}
