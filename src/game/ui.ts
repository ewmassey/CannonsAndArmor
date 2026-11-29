import Phaser from 'phaser';
import { FONT_HEAD, PAL } from './style';
import { sfx, unlockAudio } from './sfx';

export interface ButtonOpts {
  w: number;
  h: number;
  label: string;
  size?: number;
  font?: string;
  fill?: number;
  stroke?: number;
  textColor?: string;
  onClick?: () => void;
  /** Called every frame while held (for move buttons). */
  hold?: boolean;
}

/** Military-HUD style button: dark panel, olive outline, stencil-ish label. */
export class Button extends Phaser.GameObjects.Container {
  private bg: Phaser.GameObjects.Graphics;
  readonly text: Phaser.GameObjects.Text;
  private _enabled = true;
  private _active = false;
  held = false;
  private opts: ButtonOpts;

  constructor(scene: Phaser.Scene, x: number, y: number, opts: ButtonOpts) {
    super(scene, x, y);
    this.opts = opts;
    this.bg = scene.add.graphics();
    this.text = scene.add
      .text(0, 0, opts.label, {
        fontFamily: opts.font ?? FONT_HEAD,
        fontSize: `${opts.size ?? Math.round(opts.h * 0.42)}px`,
        color: opts.textColor ?? PAL.hudText,
      })
      .setOrigin(0.5);
    this.add([this.bg, this.text]);
    this.setSize(opts.w, opts.h);
    this.setInteractive({ useHandCursor: true });
    this.on('pointerdown', () => {
      if (!this._enabled) return;
      unlockAudio();
      this.held = true;
      this.redraw();
      if (!opts.hold) {
        sfx.click();
        opts.onClick?.();
      }
    });
    const release = () => {
      this.held = false;
      this.redraw();
    };
    this.on('pointerup', release);
    this.on('pointerout', release);
    this.redraw();
    scene.add.existing(this);
  }

  resize(w: number, h: number, size?: number): this {
    this.opts.w = w;
    this.opts.h = h;
    this.setSize(w, h);
    if (this.input) {
      (this.input.hitArea as Phaser.Geom.Rectangle).setTo(0, 0, w, h);
    }
    this.text.setFontSize(size ?? Math.round(h * 0.42));
    this.redraw();
    return this;
  }

  setLabel(s: string): this {
    this.text.setText(s);
    return this;
  }

  setEnabled(on: boolean): this {
    if (on === this._enabled) return this;
    this._enabled = on;
    if (!on) this.held = false;
    this.redraw();
    return this;
  }

  get enabled(): boolean {
    return this._enabled;
  }

  /** Highlight state (e.g. selected ammo). */
  setActive(on: boolean): this {
    if (on !== this._active) {
      this._active = on;
      this.redraw();
    }
    return this;
  }

  private redraw(): void {
    const { w, h } = this.opts;
    const g = this.bg;
    g.clear();
    const fill = this.opts.fill ?? PAL.hudPanel;
    g.fillStyle(this.held ? 0x2b3324 : fill, this._enabled ? 0.86 : 0.45);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, Math.min(8, h / 4));
    g.lineStyle(this._active ? 3 : 1.5, this._active ? PAL.amberHex : (this.opts.stroke ?? PAL.hudLine), this._enabled ? 1 : 0.35);
    g.strokeRoundedRect(-w / 2, -h / 2, w, h, Math.min(8, h / 4));
    // corner ticks for the tactical look
    const t = Math.min(8, h / 4);
    g.lineStyle(1, PAL.hudLine, this._enabled ? 0.6 : 0.2);
    g.lineBetween(-w / 2 + 3, -h / 2 + 3 + t, -w / 2 + 3, -h / 2 + 3);
    g.lineBetween(w / 2 - 3, h / 2 - 3 - t, w / 2 - 3, h / 2 - 3);
    this.text.setAlpha(this._enabled ? 1 : 0.4);
  }
}

export function panel(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number): void {
  g.fillStyle(PAL.hudPanel, PAL.hudPanelAlpha).fillRoundedRect(x, y, w, h, 6);
  g.lineStyle(1, PAL.hudLine, 0.7).strokeRoundedRect(x, y, w, h, 6);
}
