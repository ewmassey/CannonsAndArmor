import Phaser from 'phaser';
import { AMMO, AMMO_ORDER, areEnemies, AmmoId, DRONES, DRONE_KINDS, DroneKind, SHIELDS, SHIELD_ORDER, TANK_CLASSES, clampAngle, clampPower } from '../../sim';
import { Session } from '../session';
import { sfx, unlockAudio } from '../sfx';
import { DPR, FONT_HEAD, FONT_MONO, PAL } from '../style';
import { safeInsets } from '../viewport';
import { Button, panel } from '../ui';
import { textScale } from '../profile';
import type { BattleScene } from './BattleScene';

interface Touch {
  id: number;
  x: number;
  y: number;
}

/** Screen-space overlay: readouts, touch controls, keyboard input. Runs on top of BattleScene. */
export class HudScene extends Phaser.Scene {
  private session!: Session;
  private battle!: BattleScene;
  private u = 1;

  private gfx!: Phaser.GameObjects.Graphics;
  private nameText: Phaser.GameObjects.Text[] = [];
  private hpText: Phaser.GameObjects.Text[] = [];
  private roundText!: Phaser.GameObjects.Text;
  private windText!: Phaser.GameObjects.Text;
  private callout!: Phaser.GameObjects.Text;
  private aimText!: Phaser.GameObjects.Text;
  private fuelText!: Phaser.GameObjects.Text;
  private creditsText!: Phaser.GameObjects.Text;
  private btnShield!: Button;
  private btnFuel!: Button;
  private btnScan!: Button;
  private btnDrone!: Button;
  private btnJammer!: Button;
  private btnDrop!: Button;
  private pickerOpen = false;
  private droneBtns: Partial<Record<DroneKind, Button>> = {};
  private pickerAt = { x: 0, y: 0, step: 0 };
  private btnStrike!: Button;
  private btnRod!: Button;
  private actionSlots: { x: number; y: number }[] = [];
  /** Overlays: drone camera feed, target picking, satellite sweep. */
  private fx!: Phaser.GameObjects.Graphics;
  private fxText!: Phaser.GameObjects.Text;
  private batteryLbl!: Phaser.GameObjects.Text;
  private signalLbl!: Phaser.GameObjects.Text;
  private btnReturn!: Button;
  private btnConfirm!: Button;
  private btnCancel!: Button;
  private scanUntil = 0;
  private killcam = false;
  private chips = { cw: 0, ch: 0, y: 0, right: 0, gap: 0, left: 0 };
  private stacked = false;
  private pwrText!: Phaser.GameObjects.Text;

  private btnLeft!: Button;
  private btnRight!: Button;
  private btnFire!: Button;
  private nudges: Button[] = [];
  private ammoBtns: Partial<Record<AmmoId, Button>> = {};
  private btnPause!: Button;
  private pauseLayer?: Phaser.GameObjects.Container;

  private layoutRects = {
    hp: [] as { x: number; y: number; w: number; h: number }[],
    fuel: { x: 0, y: 0, w: 0, h: 0 },
    wind: { x: 0, y: 0 },
  };

  // pointer state
  private touches = new Map<number, Touch>();
  private aimStart: { x: number; y: number } | null = null;
  private aimChanged = false;
  private gesture: { dist: number; mx: number; my: number } | null = null;
  private panMouse: { x: number; y: number } | null = null;
  private lastTap = 0;

  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private keyRepeat = 0;
  private engineTick = 0;

  constructor() {
    super('Hud');
  }

  create(): void {
    this.session = this.registry.get('session') as Session;
    this.battle = this.scene.get('Battle') as BattleScene;
    this.input.addPointer(2);
    this.nameText = [];
    this.hpText = [];
    this.nudges = [];
    this.ammoBtns = {};
    this.touches.clear();
    this.pauseLayer = undefined;

    this.gfx = this.add.graphics();
    const txt = (size: number, color = PAL.hudText, font = FONT_MONO) =>
      this.add.text(0, 0, '', { fontFamily: font, fontSize: `${size}px`, color });
    for (const t of this.session.state.tanks) {
      this.nameText.push(txt(12, this.session.colorCss(t.id)));
      this.hpText.push(txt(12));
    }
    this.roundText = txt(12).setOrigin(0.5, 0).setStroke('#0d0f0b', 4);
    this.windText = txt(16, PAL.amber).setOrigin(0.5, 0).setStroke('#0d0f0b', 4);
    this.callout = txt(22, PAL.hudText, FONT_HEAD).setOrigin(0.5).setAlpha(0).setStroke('#0d0f0b', 6);
    this.aimText = txt(14).setOrigin(0.5).setStroke('#0d0f0b', 4);
    this.pwrText = txt(14).setOrigin(0.5).setStroke('#0d0f0b', 4).setVisible(false);
    this.fuelText = txt(11).setStroke('#0d0f0b', 4);
    this.creditsText = txt(14, PAL.amber).setStroke('#0d0f0b', 4);
    this.btnShield = new Button(this, 0, 0, { w: 10, h: 10, label: 'SHIELD', font: FONT_MONO, onClick: () => this.useShield() });
    this.btnFuel = new Button(this, 0, 0, { w: 10, h: 10, label: 'FUEL', font: FONT_MONO, onClick: () => this.useFuel() });
    this.btnScan = new Button(this, 0, 0, { w: 10, h: 10, label: 'SCAN', font: FONT_MONO, onClick: () => this.useScan() });
    this.btnDrone = new Button(this, 0, 0, { w: 10, h: 10, label: 'DRONES ▾', font: FONT_MONO, onClick: () => (this.pickerOpen = !this.pickerOpen) });
    this.btnJammer = new Button(this, 0, 0, { w: 10, h: 10, label: 'JAMMER', font: FONT_MONO, onClick: () => this.canAct() && this.session.send({ t: 'use', item: 'jammer' }) });
    this.btnDrop = new Button(this, 0, 0, { w: 10, h: 10, label: 'DROP', stroke: PAL.amberHex, onClick: () => (this.battle.dropRequested = true) }).setDepth(42);
    this.pickerOpen = false;
    this.droneBtns = {};
    const short: Record<DroneKind, string> = { recon: 'RECON', strike: 'KAMIKAZE', bomber: 'BOMBER', loiter: 'LOITER' };
    for (const k of DRONE_KINDS) {
      this.droneBtns[k] = new Button(this, 0, 0, {
        w: 10,
        h: 10,
        label: short[k],
        font: FONT_MONO,
        stroke: DRONES[k].major ? PAL.amberHex : undefined,
        onClick: () => {
          this.pickerOpen = false;
          if (this.canAct()) this.battle.startDroneMode(k);
        },
      }).setDepth(43);
    }
    this.btnStrike = new Button(this, 0, 0, { w: 10, h: 10, label: 'STRIKE', font: FONT_MONO, stroke: PAL.amberHex, onClick: () => this.canAct() && this.battle.startTargeting('airstrike') });
    this.btnRod = new Button(this, 0, 0, { w: 10, h: 10, label: 'ROD', font: FONT_MONO, stroke: PAL.amberHex, onClick: () => this.canAct() && this.battle.startTargeting('rod') });
    this.fx = this.add.graphics().setDepth(40);
    this.fxText = txt(14, '#bfe6ff').setDepth(41).setStroke('#0d0f0b', 4);
    this.batteryLbl = txt(12, '#bfe6ff').setDepth(41).setStroke('#0d0f0b', 4).setText('BATTERY');
    this.signalLbl = txt(12, '#bfe6ff').setDepth(41).setStroke('#0d0f0b', 4).setText('SIGNAL');
    this.btnReturn = new Button(this, 0, 0, { w: 10, h: 10, label: 'RETURN', font: FONT_MONO, onClick: () => this.battle.endDroneMode() }).setDepth(42);
    this.btnConfirm = new Button(this, 0, 0, { w: 10, h: 10, label: 'CONFIRM', stroke: PAL.amberHex, onClick: () => this.battle.endTargeting(true) }).setDepth(42);
    this.btnCancel = new Button(this, 0, 0, { w: 10, h: 10, label: 'CANCEL', onClick: () => this.battle.endTargeting(false) }).setDepth(42);
    this.scanUntil = 0;

    this.btnLeft = new Button(this, 0, 0, { w: 10, h: 10, label: '◄', hold: true });
    this.btnRight = new Button(this, 0, 0, { w: 10, h: 10, label: '►', hold: true });
    this.btnFire = new Button(this, 0, 0, { w: 10, h: 10, label: 'FIRE', stroke: PAL.amberHex, onClick: () => this.fire() });
    const nudge = (label: string, da: number, dp: number) =>
      new Button(this, 0, 0, { w: 10, h: 10, label, font: FONT_MONO, onClick: () => this.adjust(da, dp) });
    this.nudges = [nudge('−', -1, 0), nudge('+', 1, 0), nudge('−', 0, -1), nudge('+', 0, 1)];
    for (const a of AMMO_ORDER) {
      this.ammoBtns[a] = new Button(this, 0, 0, { w: 10, h: 10, label: a, font: FONT_MONO, onClick: () => this.session.send({ t: 'selectAmmo', ammo: a }) });
    }
    this.btnPause = new Button(this, 0, 0, { w: 10, h: 10, label: 'II', font: FONT_MONO, onClick: () => this.togglePause() });

    this.layout();
    this.scale.on('resize', this.layout, this);
    this.battle.events.on('turn', this.onTurn, this);
    this.battle.events.on('aiThinking', this.onAiThinking, this);
    this.battle.events.on('radio', this.onRadio, this);
    this.battle.events.on('scanFx', this.onScanFx, this);
    this.battle.events.on('killcam', this.onKillcam, this);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.layout, this);
      this.battle.events.off('turn', this.onTurn, this);
      this.battle.events.off('aiThinking', this.onAiThinking, this);
      this.battle.events.off('radio', this.onRadio, this);
      this.battle.events.off('scanFx', this.onScanFx, this);
      this.battle.events.off('killcam', this.onKillcam, this);
    });

    this.setupPointers();
    this.setupKeys();
  }

  // -------------------------------------------------------------------------------------
  // Layout

  private layout(): void {
    const W = this.scale.width;
    const H = this.scale.height;
    const ins = safeInsets();
    const L = ins.left * DPR;
    const R = ins.right * DPR;
    const T = ins.top * DPR;
    const B = ins.bottom * DPR;
    const portrait = H > W;
    const css = Math.min(W, H) / DPR;
    const u = (this.u = DPR * Math.max(0.8, Math.min(1.35, css / 400)) * (portrait ? 0.9 : 1) * textScale());
    // Phones on their side: height is scarce, so everything sits in one slim bottom row. Boxes use
    // `b`, which ignores Large Text: bigger letters should not mean bigger buttons.
    const k = DPR * Math.max(0.8, Math.min(1, css / 400));
    const readW = 64 * u + 8 * k; // room for "ANG 45°►"
    const compact = !portrait && css < 500 && W - L - R >= 2 * 10 * k + 98 * k + 78 * k + 2 * (76 * k + readW) + 34 * k;
    const b = compact ? k : u;
    const m = 10 * b;
    const fs = (px: number) => `${Math.round(px * u)}px`;

    // Top: one HP panel per tank. Classic duel (landscape): panels at the corners with the
    // readouts between them; otherwise the panels share the top (2 per row in portrait with
    // 3-4 tanks) and the readouts sit underneath.
    const n = this.session.state.tanks.length;
    const ph = compact ? 14 * u + 22 * k : 42 * u;
    const duelPw = Math.min(210 * u, (W - L - R) / 2 - 70 * u);
    const duel = n === 2 && !portrait && W - L - R > 2 * duelPw + 44 * u + 2 * m + 330 * u;
    if (duel) {
      const pw = Math.min(210 * u, (W - L - R) / 2 - 70 * u);
      this.layoutRects.hp = [
        { x: L + m, y: T + m, w: pw, h: ph },
        { x: W - R - m - pw - 44 * u, y: T + m, w: pw, h: ph },
      ];
    } else {
      const cols = portrait ? 2 : n;
      const avail = W - L - R - 2 * m - 36 * b - m;
      const pw = (avail - (cols - 1) * m) / cols;
      this.layoutRects.hp = this.session.state.tanks.map((_, i) => ({
        x: L + m + (i % cols) * (pw + m),
        y: T + m + Math.floor(i / cols) * (ph + 6 * u),
        w: pw,
        h: ph,
      }));
    }
    const panelsBottom = Math.max(...this.layoutRects.hp.map((r) => r.y + r.h));
    for (let p = 0; p < n; p++) {
      const r = this.layoutRects.hp[p];
      this.nameText[p].setFontSize(fs(11)).setPosition(r.x + 8 * u, r.y + 5 * u);
      this.hpText[p].setFontSize(fs(11)).setPosition(r.x + r.w - 8 * u, r.y + 5 * u).setOrigin(1, 0);
    }
    this.btnPause.resize(36 * b, ph, Math.round(14 * u)).setPosition(W - R - m - 18 * b, T + m + ph / 2);

    // Top center: round + wind
    const cx = W / 2;
    const readY = duel ? T + m : panelsBottom + 5 * b;
    this.roundText.setFontSize(fs(11)).setPosition(cx, readY);
    this.windText.setFontSize(fs(15)).setPosition(cx, readY + 15 * u);
    this.layoutRects.wind = { x: cx, y: T + m + 40 * u };
    this.callout.setFontSize(fs(24)).setPosition(cx, H * (portrait ? 0.24 : 0.3));

    // Bottom controls. Wide screens: drive | angle/power | FIRE side by side. Narrow (portrait
    // phones, or Large Text): stacked rows so nothing overlaps.
    const bh = compact ? 40 * k : 54 * u;
    const by = H - B - m - bh / 2;
    const mw = compact ? 46 * k : 62 * u;
    const nb = 38 * b;
    const fw = compact ? 78 * k : 96 * u;
    const needed = 2 * mw + 8 * u + 24 * u + nb * 3.9 + 12 * u + fw + 2 * m;
    const stacked = !compact && W - L - R < needed;
    this.stacked = stacked || compact; // angle and power are separate readouts
    this.btnLeft.resize(mw, bh, Math.round(22 * b)).setPosition(L + m + mw / 2, by);
    this.btnRight.resize(mw, bh, Math.round(22 * b)).setPosition(L + m + mw * 1.5 + 6 * b, by);
    // in stacked mode the angle/power row sits above the bottom row
    const nudgeRowY = by - bh / 2 - 10 * u - nb / 2;
    const above = stacked ? nudgeRowY - nb / 2 - 6 * u : by - bh / 2;
    this.layoutRects.fuel = { x: L + m, y: above - (compact ? 13 * k : 22 * u), w: mw * 2 + 6 * b, h: compact ? 7 * k : 8 * u };
    this.fuelText.setFontSize(fs(10)).setPosition(L + m, this.layoutRects.fuel.y - 15 * u);
    // stacked: leave room for a second row of ammo buttons under the action grid
    const ah = compact ? 30 * k : 36 * u;
    const iy = compact ? this.layoutRects.fuel.y - 19 * u - ah / 2 : above - 66 * u - (stacked ? 38 * u : 0);
    const gridStep = ah + 6 * b;
    // action grid: 3 x 3 (2 columns on phones, so it stays clear of your tank), filled bottom-up with whatever gear you own
    this.actionSlots = [];
    const aw = compact ? 61 * u + 6 * k : mw * 0.92; // fits "AIR STRIKE"
    const gridCols = compact ? 2 : 3;
    const gridRows = compact ? 4 : 3;
    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) this.actionSlots.push({ x: L + m + aw / 2 + c * (aw + 6 * b), y: iy - r * gridStep });
    }
    for (const btn of [this.btnShield, this.btnFuel, this.btnScan, this.btnDrone, this.btnJammer, this.btnStrike, this.btnRod]) btn.resize(aw, ah, Math.round(10 * u));
    // drone picker: a row of launch buttons above the grid
    for (const k of DRONE_KINDS) this.droneBtns[k]!.resize(110 * u, 40 * u, Math.round(12 * u));
    this.pickerAt = { x: L + m + 55 * u, y: iy - gridRows * gridStep - 6 * b, step: 116 * u };
    this.btnDrop.resize(130 * b, 52 * b, Math.round(20 * u)).setPosition(W - R - m - 75 * b, H - B - m - 24 * b - 64 * b);
    this.btnReturn.resize(150 * b, 48 * b, Math.round(18 * u)).setPosition(W - R - m - 75 * b, H - B - m - 24 * b);
    this.btnConfirm.resize(170 * b, 52 * b, Math.round(20 * u)).setPosition(W / 2 + 95 * b, H - B - m - 26 * b);
    this.btnCancel.resize(150 * b, 52 * b, Math.round(18 * u)).setPosition(W / 2 - 85 * b, H - B - m - 26 * b);
    const hp0 = this.layoutRects.hp[0];
    this.creditsText.setFontSize(fs(14)).setPosition(hp0.x + 4 * u, duel ? hp0.y + hp0.h + 6 * u : panelsBottom + (compact ? 6 * k : 26 * u));

    const fireX = W - R - m - fw / 2;
    this.btnFire.resize(fw, bh * 1.15, Math.round(compact ? 24 * k : 24 * u)).setPosition(fireX, by - bh * 0.075);

    const ch = compact ? 30 * k : 32 * u;
    if (compact) {
      // one row: ◄ ►      [−] ANG [+]  [−] PWR [+]  FIRE
      const group = 2 * nb + readW;
      const p0 = fireX - fw / 2 - 12 * k - group; // power, next to FIRE
      const a0 = p0 - 10 * k - group;
      const font = Math.round(18 * u);
      this.nudges[0].resize(nb, bh, font).setPosition(a0 + nb / 2, by);
      this.nudges[1].resize(nb, bh, font).setPosition(a0 + group - nb / 2, by);
      this.nudges[2].resize(nb, bh, font).setPosition(p0 + nb / 2, by);
      this.nudges[3].resize(nb, bh, font).setPosition(p0 + group - nb / 2, by);
      this.aimText.setFontSize(fs(13)).setPosition(a0 + group / 2, by).setLineSpacing(0);
      this.pwrText.setVisible(true).setFontSize(fs(13)).setPosition(p0 + group / 2, by);
      this.chips = { cw: 66 * u + 8 * k, ch, y: above - 8 * k - ch / 2, right: W - R - m, gap: 6 * k, left: L + m + 2 * (aw + 6 * k) + 6 * k };
    } else if (stacked) {
      // one full-width row: [−] ANG [+]   [−] PWR [+]
      const half = (W - L - R - 2 * m) / 2;
      const g0 = L + m;
      const g1 = L + m + half;
      this.nudges[0].resize(nb, nb, Math.round(18 * u)).setPosition(g0 + nb / 2, nudgeRowY);
      this.nudges[1].resize(nb, nb, Math.round(18 * u)).setPosition(g0 + half - nb / 2 - 4 * u, nudgeRowY);
      this.nudges[2].resize(nb, nb, Math.round(18 * u)).setPosition(g1 + nb / 2 + 4 * u, nudgeRowY);
      this.nudges[3].resize(nb, nb, Math.round(18 * u)).setPosition(g1 + half - nb / 2, nudgeRowY);
      this.aimText.setFontSize(fs(13)).setPosition(g0 + half / 2, nudgeRowY).setLineSpacing(0);
      this.pwrText.setVisible(true).setFontSize(fs(13)).setPosition(g1 + half / 2 + 2 * u, nudgeRowY);
      // ammo chips share the row with the fuel gauge, right of it
      const left = L + m + 2 * mw + 8 * u + 10 * u;
      this.chips = { cw: 84 * u, ch, y: above - 22 * u, right: W - R - m, gap: 6 * u, left };
    } else {
      // Nudges: two columns (angle, power) left of FIRE
      const ncol0 = fireX - fw / 2 - 12 * u - nb * 3.4;
      const ncol1 = fireX - fw / 2 - 12 * u - nb * 0.5;
      const rowB = by + bh / 2 - nb / 2;
      const rowA = rowB - nb - 6 * u;
      this.nudges[0].resize(nb, nb, Math.round(18 * u)).setPosition(ncol0, rowA);
      this.nudges[1].resize(nb, nb, Math.round(18 * u)).setPosition(ncol1, rowA);
      this.nudges[2].resize(nb, nb, Math.round(18 * u)).setPosition(ncol0, rowB);
      this.nudges[3].resize(nb, nb, Math.round(18 * u)).setPosition(ncol1, rowB);
      this.aimText.setFontSize(fs(13)).setPosition((ncol0 + ncol1) / 2, (rowA + rowB) / 2).setLineSpacing(nb * 0.45);
      this.pwrText.setVisible(false);
      // Ammo chips above FIRE
      const chipsY = by + bh / 2 - 2 * nb - 6 * u - ch / 2 - 12 * u;
      this.chips = { cw: 84 * u, ch, y: chipsY, right: W - R - m, gap: 6 * u, left: L + m + 3 * (mw * 0.92 + 6 * u) + 10 * u };
    }
    for (const a of AMMO_ORDER) this.ammoBtns[a]!.resize(84 * u, ch, Math.round(12 * u)).setPosition(-1000, -1000);
  }

  // -------------------------------------------------------------------------------------
  // Input

  private canAct(): boolean {
    const s = this.session;
    return !s.busy && s.state.phase === 'aiming' && !s.isAi(s.state.turn) && !this.pauseLayer;
  }

  private setAim(angle: number, power: number): void {
    const t = this.session.current;
    this.session.aim = { angle: clampAngle(t.cls, angle), power: clampPower(t.cls, power) };
  }

  private adjust(da: number, dp: number): void {
    if (!this.canAct()) return;
    const { angle, power } = this.session.aim;
    // "+" on angle raises the barrel toward vertical on whichever side it points.
    const a = angle <= 90 ? angle + da : angle - da;
    this.setAim(a, power + dp);
    this.aimChanged = true;
  }

  private commitAim(): void {
    if (!this.aimChanged || !this.canAct()) return;
    this.aimChanged = false;
    this.session.send({ t: 'aim', ...this.session.aim });
  }

  private useShield(): void {
    if (!this.canAct()) return;
    const t = this.session.current;
    const kind = SHIELD_ORDER.find((k) => t.items[k] > 0);
    if (kind && !t.usedShieldThisTurn) this.session.send({ t: 'use', item: kind });
  }

  private useFuel(): void {
    if (!this.canAct()) return;
    this.session.send({ t: 'use', item: 'fuel' });
  }

  private useScan(): void {
    if (!this.canAct()) return;
    this.session.send({ t: 'use', item: 'scan' });
  }

  private onRadio(msg: string): void {
    this.callout.setText(msg).setColor(PAL.amber).setAlpha(1);
    this.tweens.killTweensOf(this.callout);
    this.tweens.add({ targets: this.callout, alpha: 0, delay: 1600, duration: 600 });
  }

  private onKillcam(on: boolean): void {
    this.killcam = on;
  }

  private onScanFx(): void {
    this.scanUntil = this.time.now + 1500;
  }

  private fire(): void {
    if (!this.canAct()) return;
    unlockAudio();
    const t = this.session.current;
    this.aimChanged = false;
    this.session.send({ t: 'fire', ammo: t.ammoSel, angle: this.session.aim.angle, power: this.session.aim.power });
  }

  private setupPointers(): void {
    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      unlockAudio();
      if (over.length) return;
      if (this.battle.droneMode) {
        this.battle.droneSteer = this.battle.cameras.main.getWorldPoint(p.x, p.y);
        return;
      }
      if (this.battle.targeting) {
        this.battle.setTarget(p.x, p.y);
        return;
      }
      if (this.session.busy) this.battle.skip();
      if (p.rightButtonDown() || p.middleButtonDown()) {
        this.panMouse = { x: p.x, y: p.y };
        return;
      }
      this.touches.set(p.id, { id: p.id, x: p.x, y: p.y });
      if (this.touches.size === 1) {
        const now = this.time.now;
        if (now - this.lastTap < 300) {
          void this.battle.focusCurrent(350);
          this.lastTap = 0;
        } else {
          this.lastTap = now;
        }
        this.aimStart = this.canAct() ? { x: p.x, y: p.y } : null;
        if (!this.aimStart) this.panMouse = { x: p.x, y: p.y }; // pan while waiting
      } else if (this.touches.size === 2) {
        this.aimStart = null;
        this.panMouse = null;
        const [a, b] = [...this.touches.values()];
        this.gesture = { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      }
    });

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.battle.droneMode) {
        if (p.isDown) this.battle.droneSteer = this.battle.cameras.main.getWorldPoint(p.x, p.y);
        return;
      }
      if (this.panMouse && (p.isDown || p.rightButtonDown())) {
        this.battle.panBy(p.x - this.panMouse.x, p.y - this.panMouse.y);
        this.panMouse = { x: p.x, y: p.y };
        return;
      }
      const t = this.touches.get(p.id);
      if (!t) return;
      t.x = p.x;
      t.y = p.y;
      if (this.gesture && this.touches.size >= 2) {
        const [a, b] = [...this.touches.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        if (this.gesture.dist > 0) this.battle.zoomBy(dist / this.gesture.dist);
        this.battle.panBy(mx - this.gesture.mx, my - this.gesture.my);
        this.gesture = { dist, mx, my };
        return;
      }
      if (this.aimStart && this.canAct()) {
        const dx = p.x - this.aimStart.x;
        const dy = p.y - this.aimStart.y;
        const len = Math.hypot(dx, dy);
        if (len < 12 * this.u) return;
        let ang = (Math.atan2(-dy, dx) * 180) / Math.PI;
        if (ang < 0) ang = dx >= 0 ? 0 : 180;
        const span = Math.min(this.scale.width, this.scale.height) * 0.42;
        const maxP = TANK_CLASSES[this.session.current.cls].maxPower;
        this.setAim(Math.round(ang), Math.round(Math.min(1, len / span) * maxP));
        this.aimChanged = true;
      }
    });

    const up = (p: Phaser.Input.Pointer) => {
      this.battle.droneSteer = null;
      this.touches.delete(p.id);
      if (this.touches.size < 2) this.gesture = null;
      if (this.touches.size === 0) {
        this.aimStart = null;
        this.panMouse = null;
        this.commitAim();
      }
    };
    this.input.on('pointerup', up);
    this.input.on('pointerupoutside', up);
    this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      this.battle.zoomBy(dy > 0 ? 0.9 : 1.1);
    });
  }

  private setupKeys(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    this.keys = kb.addKeys('LEFT,RIGHT,UP,DOWN,W,S,A,D,SPACE,ONE,TWO,THREE,FOUR,FIVE,SIX,Q,E,F,G,H,J,B,PLUS,MINUS,C,ESC') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-FOUR', () => this.canAct() && this.session.send({ t: 'selectAmmo', ammo: 'cluster' }));
    kb.on('keydown-FIVE', () => this.canAct() && this.session.send({ t: 'selectAmmo', ammo: 'earthmover' }));
    kb.on('keydown-SIX', () => this.canAct() && this.session.send({ t: 'selectAmmo', ammo: 'flak' }));
    kb.on('keydown-Q', () => this.useShield());
    kb.on('keydown-E', () => this.useFuel());
    kb.on('keydown-F', () => this.useScan());
    kb.on('keydown-G', () => this.canAct() && this.battle.startDroneMode('recon'));
    kb.on('keydown-H', () => this.canAct() && this.battle.startDroneMode('strike'));
    kb.on('keydown-J', () => this.canAct() && this.session.send({ t: 'use', item: 'jammer' }));
    kb.on('keydown-B', () => (this.battle.dropRequested = true));
    kb.on('keydown-SPACE', () => this.fire());
    kb.on('keydown-ONE', () => this.canAct() && this.session.send({ t: 'selectAmmo', ammo: 'standard' }));
    kb.on('keydown-TWO', () => this.canAct() && this.session.send({ t: 'selectAmmo', ammo: 'he' }));
    kb.on('keydown-THREE', () => this.canAct() && this.session.send({ t: 'selectAmmo', ammo: 'ap' }));
    kb.on('keydown-PLUS', () => this.battle.zoomBy(1.15));
    kb.on('keydown-MINUS', () => this.battle.zoomBy(0.87));
    kb.on('keydown-C', () => void this.battle.focusCurrent(350));
    kb.on('keydown-ESC', () => this.togglePause());
    kb.on('keyup', (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'KeyW', 'KeyS'].includes(e.code)) this.commitAim();
    });
  }

  /** Drone camera feed, target picking prompt, satellite sweep. */
  private drawOverlays(): void {
    const g = this.fx;
    g.clear();
    const W = this.scale.width;
    const H = this.scale.height;
    const u = this.u;
    const drone = this.battle.droneStatus();
    const tg = this.battle.targeting;
    this.btnReturn.setVisible(!!drone);
    this.btnDrop.setVisible(!!drone && drone.kind === 'bomber');
    if (drone) {
      this.btnReturn.setLabel(drone.kind === 'loiter' ? 'PARK' : drone.kind === 'recon' || drone.kind === 'bomber' ? 'RETURN' : 'ABORT');
      this.btnDrop.setLabel(`DROP ×${drone.bombsLeft}`).setEnabled(drone.bombsLeft > 0);
    }
    this.btnConfirm.setVisible(!!tg);
    this.btnConfirm.setEnabled(!!tg && tg.x !== null);
    this.btnCancel.setVisible(!!tg);
    const normal = !drone && !tg;
    for (const b of [this.btnLeft, this.btnRight, this.btnFire, ...this.nudges]) b.setVisible(normal);
    for (const a of AMMO_ORDER) if (!normal) this.ammoBtns[a]!.setVisible(false);
    this.aimText.setVisible(normal);
    this.pwrText.setVisible(normal && this.stacked);
    this.fuelText.setVisible(normal);
    this.fxText.setText('');
    this.batteryLbl.setVisible(false);
    this.signalLbl.setVisible(false);
    if (drone) {
      // grainy thermal feed: scanlines, vignette, crosshair, battery & signal
      g.fillStyle(0x000000, 0.18);
      for (let y = 0; y < H; y += 4 * u) g.fillRect(0, y, W, 1.2 * u);
      g.lineStyle(14 * u, 0x000000, 0.35).strokeRect(0, 0, W, H);
      const cx = W / 2;
      const cy = H / 2;
      g.lineStyle(2 * u, 0xe8f0e0, 0.8);
      g.lineBetween(cx - 26 * u, cy, cx - 8 * u, cy).lineBetween(cx + 8 * u, cy, cx + 26 * u, cy);
      g.lineBetween(cx, cy - 26 * u, cx, cy - 8 * u).lineBetween(cx, cy + 8 * u, cx, cy + 26 * u);
      const bx = 16 * u;
      const by = H - 60 * u;
      const bar = (y: number, frac: number, color: number) => {
        g.fillStyle(0x0b0d09, 0.8).fillRect(bx, y, 160 * u, 10 * u);
        g.fillStyle(color, 1).fillRect(bx, y, 160 * u * Math.max(0, frac), 10 * u);
      };
      // two labelled bars, each label sitting directly above its bar
      const lh = 18 * u;
      bar(by - 30 * u, drone.battery, drone.battery > 0.25 ? 0x9bbf5a : 0xc8553d);
      bar(by + 14 * u, drone.signal, drone.signal > 0.25 ? 0x7fc8ff : 0xc8553d);
      const hint: Record<DroneKind, string> = {
        recon: 'HOLD & DRAG TO STEER',
        strike: 'STEER INTO THE ENEMY',
        bomber: 'FLY OVER THE ENEMY · DROP',
        loiter: 'FLY TO A SPOT · PARK',
      };
      this.fxText
        .setFontSize(Math.round(13 * u))
        .setPosition(bx, by - 30 * u - 3.4 * lh)
        .setText(`● REC  ${DRONES[drone.kind].name.toUpperCase()}\n${drone.jammed ? '! SIGNAL JAMMED' : hint[drone.kind]}`)
        .setColor(drone.jammed ? '#ff8a6a' : '#bfe6ff');
      this.batteryLbl.setVisible(true).setFontSize(Math.round(12 * u)).setPosition(bx, by - 30 * u - lh);
      this.signalLbl.setVisible(true).setFontSize(Math.round(12 * u)).setPosition(bx, by + 14 * u - lh);
    } else if (tg) {
      g.fillStyle(0x0b0d09, 0.55).fillRect(0, 0, W, 56 * u);
      this.fxText
        .setFontSize(Math.round(18 * u))
        .setPosition(W / 2 - 230 * u, 16 * u)
        .setText(tg.x === null ? `TAP THE MAP TO MARK ${tg.kind === 'rod' ? 'ROD FROM GOD' : 'AIR STRIKE'} TARGET` : 'TARGET MARKED · CONFIRM? (LANDS NEXT TURN)');
    }
    // kill cam letterbox
    if (this.killcam) {
      const bar = H * 0.12;
      g.fillStyle(0x000000, 0.92).fillRect(0, 0, W, bar).fillRect(0, H - bar, W, bar);
      this.fxText.setFontSize(Math.round(20 * u)).setColor('#ffd36a').setPosition(16 * u, bar * 0.3).setText('► KILL CAM');
      for (const b of [this.btnLeft, this.btnRight, this.btnFire, ...this.nudges]) b.setVisible(false);
      for (const a of AMMO_ORDER) this.ammoBtns[a]!.setVisible(false);
      for (const b of [this.btnShield, this.btnFuel, this.btnScan, this.btnDrone, this.btnJammer, this.btnStrike, this.btnRod]) b.setVisible(false);
      this.aimText.setVisible(false);
      this.pwrText.setVisible(false);
      this.fuelText.setVisible(false);
      return;
    }
    // satellite sweep
    const left = this.scanUntil - this.time.now;
    if (left > 0) {
      const k = 1 - left / 1500;
      g.fillStyle(0x3dff7a, 0.12).fillRect(0, 0, W, H);
      const x = k * W;
      g.fillStyle(0x7dff9a, 0.55).fillRect(x - 3 * u, 0, 6 * u, H);
      g.fillStyle(0x7dff9a, 0.15).fillRect(x - 60 * u, 0, 60 * u, H);
      this.fxText.setFontSize(Math.round(14 * u)).setColor('#7dff9a').setPosition(16 * u, H / 2).setText('SATELLITE PASS · ACQUIRING');
    } else {
      this.fxText.setColor('#bfe6ff');
    }
  }

  private onAiThinking(player: number): void {
    this.callout.setText(`${this.session.name(player)} — TARGETING…`).setColor(this.session.colorCss(player)).setAlpha(1);
    this.tweens.killTweensOf(this.callout);
    this.tweens.add({ targets: this.callout, alpha: 0, delay: 900, duration: 500 });
  }

  private onTurn(ev: { player: number }): void {
    const ally = this.battle.viewer >= 0 && !areEnemies(this.session.state, ev.player, this.battle.viewer);
    const label = !this.session.isAi(ev.player)
      ? `${this.session.name(ev.player)} — YOUR SHOT`
      : `${this.session.name(ev.player)} — ${ally ? 'ALLY' : 'ENEMY'} TURN`;
    this.callout.setText(label).setColor(this.session.colorCss(ev.player)).setAlpha(1);
    this.tweens.killTweensOf(this.callout);
    this.tweens.add({ targets: this.callout, alpha: 0, delay: 1300, duration: 700 });
  }

  private togglePause(): void {
    if (this.pauseLayer) {
      this.pauseLayer.destroy();
      this.pauseLayer = undefined;
      return;
    }
    const W = this.scale.width;
    const H = this.scale.height;
    const u = this.u;
    const c = this.add.container(0, 0).setDepth(100);
    const shade = this.add.rectangle(0, 0, W, H, 0x0b0d09, 0.85).setOrigin(0).setInteractive();
    const title = this.add.text(W / 2, H / 2 - 80 * u, 'PAUSED', { fontFamily: FONT_HEAD, fontSize: `${Math.round(30 * u)}px`, color: PAL.hudText }).setOrigin(0.5);
    const resume = new Button(this, W / 2, H / 2 - 10 * u, { w: 200 * u, h: 46 * u, label: 'RESUME', onClick: () => this.togglePause() });
    const quit = new Button(this, W / 2, H / 2 + 50 * u, {
      w: 200 * u,
      h: 46 * u,
      label: 'QUIT TO MENU',
      onClick: () => {
        this.scene.stop('Handoff');
        this.scene.stop('RoundEnd');
        this.scene.stop('Battle');
        this.scene.start('Menu');
      },
    });
    c.add([shade, title, resume, quit]);
    this.pauseLayer = c;
  }

  // -------------------------------------------------------------------------------------

  update(_t: number, dtMs: number): void {
    const s = this.session.state;
    const cur = s.tanks[this.battle.displayTurn] ?? this.session.current;
    const act = this.canAct();

    // keyboard / held buttons
    if (this.keys && act) {
      this.keyRepeat -= dtMs;
      const k = this.keys;
      if (this.keyRepeat <= 0) {
        let da = 0;
        let dp = 0;
        if (k.UP.isDown) da += 1;
        if (k.DOWN.isDown) da -= 1;
        if (k.W.isDown) dp += 1;
        if (k.S.isDown) dp -= 1;
        if (da || dp) {
          this.adjust(da, dp);
          this.keyRepeat = 55;
        }
      }
    }
    let dir: 0 | 1 | -1 = 0;
    if (this.btnLeft.held || this.keys?.LEFT.isDown || this.keys?.A.isDown) dir = -1;
    if (this.btnRight.held || this.keys?.RIGHT.isDown || this.keys?.D.isDown) dir = 1;
    if (dir && act) {
      const evs = this.session.send({ t: 'move', dir, dist: 2 });
      if (evs.length && (this.engineTick -= dtMs) <= 0) {
        sfx.engine();
        this.engineTick = 110;
      }
    }

    // enable states
    this.btnFire.setEnabled(act);
    this.btnLeft.setEnabled(act && cur.fuel > 0);
    this.btnRight.setEnabled(act && cur.fuel > 0);
    for (const n of this.nudges) n.setEnabled(act);
    // only show ammo you actually have
    const owned = AMMO_ORDER.filter((a) => cur.ammo[a] > 0);
    const c = this.chips;
    // chips shrink to fit however many ammo types you own
    const span = c.right - c.left;
    let perRow = Math.max(1, owned.length);
    let cw = Math.min(c.cw, span / perRow - c.gap);
    if (cw < Math.min(62 * this.u, c.cw * 0.85) && owned.length > 3) {
      perRow = Math.ceil(owned.length / 2);
      cw = Math.min(c.cw, span / perRow - c.gap);
    }
    for (const a of AMMO_ORDER) {
      const b = this.ammoBtns[a]!;
      const i = owned.indexOf(a);
      if (i < 0) {
        b.setVisible(false);
        continue;
      }
      const left = cur.ammo[a];
      if (Math.abs(b.width - cw) > 0.5) b.resize(cw, c.ch, Math.round(Math.min(12 * this.u, cw / 6)));
      // fill from the right; a second row (if needed) sits above the first
      const row = Math.floor(i / perRow);
      const inRow = Math.min(perRow, owned.length - row * perRow);
      const col = i - row * perRow;
      const rows = Math.ceil(owned.length / perRow);
      b.setVisible(true).setPosition(c.right - cw / 2 - (inRow - 1 - col) * (cw + c.gap), c.y - (rows - 1 - row) * (c.ch + c.gap));
      b.setLabel(`${AMMO[a].short} ${left === Infinity ? '∞' : left}`);
      b.setEnabled(act && left > 0);
      b.setActive(cur.ammoSel === a);
    }
    const shieldKind = SHIELD_ORDER.find((k) => cur.items[k] > 0);
    const shieldCount = SHIELD_ORDER.reduce((n, k) => n + cur.items[k], 0);
    this.btnShield.setVisible(shieldCount > 0 || !!cur.shield);
    this.btnShield.setLabel(cur.shield ? `${SHIELDS[cur.shield.kind].name.split(' ')[0].toUpperCase()} ${Math.ceil(cur.shield.hp)}` : `SHIELD ×${shieldCount}`);
    this.btnShield.setEnabled(act && !!shieldKind && !cur.usedShieldThisTurn);
    this.btnFuel.setLabel(`FUEL ×${cur.items.fuel}`);
    this.btnFuel.setEnabled(act && cur.items.fuel > 0 && !cur.usedFuelThisTurn);
    this.btnScan.setLabel(`SCAN ×${cur.items.scan}`);
    this.btnScan.setEnabled(act && cur.items.scan > 0 && !cur.usedScanThisTurn);
    const droneCount = DRONE_KINDS.reduce((n, k) => n + cur.items[DRONES[k].item], 0);
    this.btnDrone.setLabel(`DRONES ×${droneCount}`);
    this.btnDrone.setEnabled(act && DRONE_KINDS.some((k) => this.battle.canLaunch(k)));
    if (!act) this.pickerOpen = false;
    let pi = 0;
    for (const k of DRONE_KINDS) {
      const b = this.droneBtns[k]!;
      const n = cur.items[DRONES[k].item];
      const vis = this.pickerOpen && n > 0;
      b.setVisible(vis);
      if (vis) b.setPosition(this.pickerAt.x + pi++ * this.pickerAt.step, this.pickerAt.y);
      b.setLabel(`${b.text.text.split(' ×')[0]} ×${n}`);
      b.setEnabled(act && this.battle.canLaunch(k));
    }
    this.btnJammer.setLabel(cur.jammerOn ? 'JAM: ON' : 'JAM: OFF');
    this.btnJammer.setActive(cur.jammerOn);
    this.btnJammer.setEnabled(act && cur.items.jammer > 0);
    const firstTurn = cur.turnsThisRound <= 1;
    const pendingMine = s.pending.some((p) => p.player === cur.id);
    this.btnStrike.setLabel(firstTurn ? 'STRIKE ⏳' : 'AIR STRIKE');
    this.btnStrike.setEnabled(act && cur.items.airstrike > 0 && !firstTurn && !pendingMine);
    this.btnRod.setLabel(firstTurn ? 'ROD ⏳' : 'ROD');
    this.btnRod.setEnabled(act && cur.items.rod > 0 && !firstTurn && !pendingMine);
    // place owned gear into the action grid
    const show: [Button, boolean][] = [
      [this.btnShield, shieldCount > 0 || !!cur.shield],
      [this.btnFuel, cur.items.fuel > 0],
      [this.btnScan, cur.items.scan > 0],
      [this.btnDrone, droneCount > 0],
      [this.btnJammer, cur.items.jammer > 0],
      [this.btnStrike, cur.items.airstrike > 0],
      [this.btnRod, cur.items.rod > 0],
    ];
    const human = this.battle.viewer;
    const mineShown = human < 0 || cur.id === human;
    let slot = 0;
    for (const [b, on] of show) {
      const vis = on && mineShown && !this.battle.droneMode && !this.battle.targeting && slot < this.actionSlots.length;
      b.setVisible(vis);
      if (vis) {
        const p = this.actionSlots[slot++];
        b.setPosition(p.x, p.y);
      }
    }
    this.drawOverlays();
    this.creditsText.setText(human >= 0 ? `₵ ${s.players[human].credits}` : '');



    // readouts
    const u = this.u;
    const g = this.gfx;
    g.clear();
    for (const t of s.tanks) {
      const r = this.layoutRects.hp[t.id];
      panel(g, r.x, r.y, r.w, r.h);
      if (t.id === this.battle.displayTurn && s.phase === 'aiming') {
        g.lineStyle(2, this.session.color(t.id), 1).strokeRoundedRect(r.x, r.y, r.w, r.h, 6);
      }
      const cls = TANK_CLASSES[t.cls];
      const hidden = !this.battle.canSee(t.id);
      const hp = this.battle.displayHp(t.id);
      const frac = Math.max(0, hp / cls.hp);
      const bx = r.x + 8 * u;
      const bw = r.w - 16 * u;
      const by = r.y + r.h - 14 * u;
      g.fillStyle(0x0b0d09, 1).fillRect(bx, by, bw, 7 * u);
      if (!hidden) g.fillStyle(frac > 0.5 ? PAL.hpGood : frac > 0.25 ? PAL.amberHex : PAL.danger, 1).fillRect(bx, by, bw * frac, 7 * u);
      for (let i = 1; i < 10; i++) g.fillStyle(0x0b0d09, 0.6).fillRect(bx + (bw * i) / 10, by, 1, 7 * u);
      // use the longest wording that fits the panel
      const short = this.session.name(t.id);
      const nm = short + (t.id === this.battle.viewer ? ' (YOU)' : '');
      const num = `${Math.max(0, Math.round(hp))}`;
      const chute = t.parachutes > 0 ? ' ⛉' : '';
      const full = hidden ? 'HIDDEN' : `${num} HP${chute}`;
      for (const [a, b] of [[`${nm} · ${cls.name.toUpperCase()}`, full], [nm, full], [short, full], [short, hidden ? '?' : num + chute]]) {
        this.nameText[t.id].setText(a);
        this.hpText[t.id].setText(b);
        if (this.nameText[t.id].width + this.hpText[t.id].width + 24 * u <= r.w) break;
      }
    }

    const sc = this.battle.displayScores;
    this.roundText.setText(`ROUND ${s.round}   ${this.session.scoreLine(sc)}`);
    const w = s.wind;
    const arrows = w === 0 ? '' : (w > 0 ? '►' : '◄').repeat(Math.ceil(Math.abs(w) / 3.4));
    this.windText.setText(w === 0 ? 'WIND · CALM' : w > 0 ? `WIND ${Math.abs(w)} ${arrows}` : `${arrows} ${Math.abs(w)} WIND`);

    const { angle, power } = this.session.aim;
    const elev = angle <= 90 ? angle : 180 - angle;
    if (this.stacked) {
      this.aimText.setText(`ANG ${String(elev).padStart(2, ' ')}°${angle > 90 ? '◄' : '►'}`);
      this.pwrText.setText(`PWR ${String(power).padStart(3, ' ')}`);
    } else {
      this.aimText.setText(`ANG ${String(elev).padStart(2, ' ')}°${angle > 90 ? '◄' : '►'}\nPWR ${String(power).padStart(3, ' ')}`);
    }

    // fuel gauge
    const fr = this.layoutRects.fuel;
    const maxFuel = TANK_CLASSES[cur.cls].fuel;
    this.fuelText.setText(`FUEL ${Math.floor(cur.fuel)}/${maxFuel}`);
    if (this.battle.droneMode || this.battle.targeting || this.killcam) return;
    g.fillStyle(0x0b0d09, 0.85).fillRect(fr.x, fr.y, fr.w, fr.h);
    g.fillStyle(PAL.amberHex, 1).fillRect(fr.x, fr.y, (fr.w * Math.min(cur.fuel, maxFuel)) / maxFuel, fr.h);
    g.lineStyle(1, PAL.hudLine, 0.8).strokeRect(fr.x, fr.y, fr.w, fr.h);
  }
}
