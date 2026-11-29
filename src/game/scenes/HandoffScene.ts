import Phaser from 'phaser';
import { DPR, FONT_HEAD, FONT_MONO, PAL, TEAM_NAMES } from '../style';
import { sfx, unlockAudio } from '../sfx';

interface HandoffData {
  player: number;
  wind: number;
  onClose: () => void;
}

/** Pass-and-play cover screen between turns ("hand the device to Player 2"). */
export class HandoffScene extends Phaser.Scene {
  constructor() {
    super('Handoff');
  }

  create(data: HandoffData): void {
    const W = this.scale.width;
    const H = this.scale.height;
    const u = DPR * Math.max(0.8, Math.min(1.4, Math.min(W, H) / DPR / 400));
    const team = PAL.teamCss[data.player];
    this.add.rectangle(0, 0, W, H, 0x0d100b, 0.94).setOrigin(0);
    const g = this.add.graphics();
    // tactical grid
    g.lineStyle(1, PAL.hudLine, 0.08);
    for (let x = 0; x < W; x += 40 * u) g.lineBetween(x, 0, x, H);
    for (let y = 0; y < H; y += 40 * u) g.lineBetween(0, y, W, y);
    g.lineStyle(2, PAL.team[data.player], 0.9).strokeRect(W / 2 - 170 * u, H / 2 - 95 * u, 340 * u, 190 * u);

    const t = (y: number, s: string, size: number, color: string, font = FONT_MONO) =>
      this.add.text(W / 2, y, s, { fontFamily: font, fontSize: `${Math.round(size * u)}px`, color, align: 'center' }).setOrigin(0.5);
    t(H / 2 - 70 * u, '▮ INCOMING TRANSMISSION', 12, PAL.hudDim);
    t(H / 2 - 30 * u, `${TEAM_NAMES[data.player]} — YOUR SHOT`, 32, team, FONT_HEAD);
    t(H / 2 + 10 * u, `Hand the device to Player ${data.player + 1}`, 14, PAL.hudText);
    const w = data.wind;
    t(H / 2 + 36 * u, w === 0 ? 'WIND CALM' : `WIND ${Math.abs(w)} ${w > 0 ? '▶' : '◀'}`, 13, PAL.amber);
    const go = t(H / 2 + 70 * u, 'TAP TO DEPLOY', 15, PAL.hudText, FONT_HEAD);
    this.tweens.add({ targets: go, alpha: 0.35, duration: 650, yoyo: true, repeat: -1 });

    let armed = false;
    this.time.delayedCall(300, () => (armed = true));
    const close = () => {
      if (!armed) return;
      armed = false;
      unlockAudio();
      sfx.click();
      this.scene.stop();
      data.onClose();
    };
    this.input.on('pointerdown', close);
    this.input.keyboard?.on('keydown', close);
  }
}
