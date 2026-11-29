import Phaser from 'phaser';
import { BattleScene } from './game/scenes/BattleScene';
import { BootScene } from './game/scenes/BootScene';
import { HandoffScene } from './game/scenes/HandoffScene';
import { HudScene } from './game/scenes/HudScene';
import { MenuScene } from './game/scenes/MenuScene';
import { RoundEndScene } from './game/scenes/RoundEndScene';
import { DPR } from './game/style';

// Render at device resolution (capped) and scale the canvas back down with CSS, so text and
// sprites stay crisp on retina phones.
const size = () => ({ w: Math.round(window.innerWidth * DPR), h: Math.round(window.innerHeight * DPR) });
const s = size();

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  // Transparent canvas: the sky gradient is the page's CSS background (free to draw).
  transparent: true,
  width: s.w,
  height: s.h,
  scale: { mode: Phaser.Scale.NONE, zoom: 1 / DPR },
  input: { activePointers: 3 },
  fps: { panicMax: 20 },
  render: { antialias: true, powerPreference: 'high-performance' },
  disableContextMenu: true,
  scene: [BootScene, MenuScene, BattleScene, HudScene, HandoffScene, RoundEndScene],
});

let pending = 0;
const onResize = () => {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(() => {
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
