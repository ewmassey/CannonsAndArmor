import Phaser from 'phaser';
import { AMMO, AMMO_ORDER, AmmoId, SHIELDS, SHIELD_ORDER, SHOP_BY_ID, TANK_CLASSES, clampAngle, clampPower } from '../../sim';
import { Session } from '../session';
import { sfx, unlockAudio } from '../sfx';
import { DPR, FONT_HEAD, FONT_MONO, PAL, TEAM_NAMES, safeInsets } from '../style';
import { Button, panel } from '../ui';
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
  private ammoInfo!: Phaser.GameObjects.Text;
  private creditsText!: Phaser.GameObjects.Text;
  private btnShield!: Button;
  private btnFuel!: Button;
  private chips = { cw: 0, ch: 0, y: 0, right: 0, gap: 0 };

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
    for (const p of [0, 1]) {
      this.nameText.push(txt(12, PAL.teamCss[p]));
      this.hpText.push(txt(12));
    }
    this.roundText = txt(12, PAL.hudDim).setOrigin(0.5, 0);
    this.windText = txt(16, PAL.amber).setOrigin(0.5, 0);
    this.callout = txt(22, PAL.hudText, FONT_HEAD).setOrigin(0.5).setAlpha(0).setStroke('#0d0f0b', 6);
    this.aimText = txt(14).setOrigin(0.5);
    this.fuelText = txt(11, PAL.hudDim);
    this.ammoInfo = txt(12, PAL.hudText).setOrigin(1, 1).setStroke('#0d0f0b', 4);
    this.creditsText = txt(14, PAL.amber).setStroke('#0d0f0b', 4);
    this.btnShield = new Button(this, 0, 0, { w: 10, h: 10, label: 'SHIELD', font: FONT_MONO, onClick: () => this.useShield() });
    this.btnFuel = new Button(this, 0, 0, { w: 10, h: 10, label: 'FUEL', font: FONT_MONO, onClick: () => this.useFuel() });

    this.btnLeft = new Button(this, 0, 0, { w: 10, h: 10, label: '◀', hold: true });
    this.btnRight = new Button(this, 0, 0, { w: 10, h: 10, label: '▶', hold: true });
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
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.layout, this);
      this.battle.events.off('turn', this.onTurn, this);
      this.battle.events.off('aiThinking', this.onAiThinking, this);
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
    const u = (this.u = DPR * Math.max(0.8, Math.min(1.35, css / 400)) * (portrait ? 0.9 : 1));
    const m = 10 * u;
    const fs = (px: number) => `${Math.round(px * u)}px`;

    // Top: HP panels
    const pw = Math.min(210 * u, (W - L - R) / 2 - 70 * u);
    const ph = 42 * u;
    this.layoutRects.hp = [
      { x: L + m, y: T + m, w: pw, h: ph },
      { x: W - R - m - pw - 44 * u, y: T + m, w: pw, h: ph },
    ];
    for (const p of [0, 1]) {
      const r = this.layoutRects.hp[p];
      this.nameText[p].setFontSize(fs(11)).setPosition(r.x + 8 * u, r.y + 5 * u);
      this.hpText[p].setFontSize(fs(11)).setPosition(r.x + r.w - 8 * u, r.y + 5 * u).setOrigin(1, 0);
    }
    this.btnPause.resize(36 * u, ph, Math.round(14 * u)).setPosition(W - R - m - 18 * u, T + m + ph / 2);

    // Top center: round + wind
    const cx = W / 2;
    this.roundText.setFontSize(fs(11)).setPosition(cx, T + m);
    this.windText.setFontSize(fs(15)).setPosition(cx, T + m + 15 * u);
    this.layoutRects.wind = { x: cx, y: T + m + 40 * u };
    this.callout.setFontSize(fs(24)).setPosition(cx, H * (portrait ? 0.24 : 0.3));

    // Bottom controls
    const bh = 54 * u;
    const by = H - B - m - bh / 2;
    const mw = 62 * u;
    this.btnLeft.resize(mw, bh, Math.round(22 * u)).setPosition(L + m + mw / 2, by);
    this.btnRight.resize(mw, bh, Math.round(22 * u)).setPosition(L + m + mw * 1.5 + 8 * u, by);
    this.layoutRects.fuel = { x: L + m, y: by - bh / 2 - 22 * u, w: mw * 2 + 8 * u, h: 8 * u };
    this.fuelText.setFontSize(fs(10)).setPosition(L + m, by - bh / 2 - 38 * u);
    const iy = by - bh / 2 - 66 * u;
    this.btnShield.resize(mw, 36 * u, Math.round(11 * u)).setPosition(L + m + mw / 2, iy);
    this.btnFuel.resize(mw, 36 * u, Math.round(11 * u)).setPosition(L + m + mw * 1.5 + 8 * u, iy);
    const hp0 = this.layoutRects.hp[0];
    this.creditsText.setFontSize(fs(14)).setPosition(hp0.x + 4 * u, hp0.y + hp0.h + 6 * u);

    const fw = 96 * u;
    const fireX = W - R - m - fw / 2;
    this.btnFire.resize(fw, bh * 1.15, Math.round(24 * u)).setPosition(fireX, by - bh * 0.075);

    // Nudges: two columns (angle, power) left of FIRE
    const nb = 38 * u;
    const ncol0 = fireX - fw / 2 - 12 * u - nb * 3.4;
    const ncol1 = fireX - fw / 2 - 12 * u - nb * 0.5;
    const rowA = by - nb * 0.55;
    const rowB = by + nb * 0.55;
    // angle: −  [readout]  +   ; power: −  [readout]  +
    this.nudges[0].resize(nb, nb, Math.round(18 * u)).setPosition(ncol0, rowA);
    this.nudges[1].resize(nb, nb, Math.round(18 * u)).setPosition(ncol1, rowA);
    this.nudges[2].resize(nb, nb, Math.round(18 * u)).setPosition(ncol0, rowB);
    this.nudges[3].resize(nb, nb, Math.round(18 * u)).setPosition(ncol1, rowB);
    this.aimText.setFontSize(fs(13)).setPosition((ncol0 + ncol1) / 2, by).setLineSpacing(nb * 0.45);

    // Ammo chips above FIRE
    const cw = 64 * u;
    const ch = 32 * u;
    const chipsY = by - bh / 2 - nb * 0.6 - ch / 2 - 14 * u;
    this.chips = { cw, ch, y: chipsY, right: W - R - m, gap: 6 * u };
    for (const a of AMMO_ORDER) this.ammoBtns[a]!.resize(cw, ch, Math.round(12 * u)).setPosition(-1000, -1000);
    this.ammoInfo
      .setFontSize(fs(12))
      .setPosition(W - R - m, chipsY - ch / 2 - 6 * u)
      .setWordWrapWidth(Math.min(W * 0.5, 330 * u))
      .setAlign('right');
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
    this.keys = kb.addKeys('LEFT,RIGHT,UP,DOWN,W,S,A,D,SPACE,ONE,TWO,THREE,FOUR,FIVE,Q,E,PLUS,MINUS,C,ESC') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-FOUR', () => this.canAct() && this.session.send({ t: 'selectAmmo', ammo: 'cluster' }));
    kb.on('keydown-FIVE', () => this.canAct() && this.session.send({ t: 'selectAmmo', ammo: 'earthmover' }));
    kb.on('keydown-Q', () => this.useShield());
    kb.on('keydown-E', () => this.useFuel());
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

  private onAiThinking(player: number): void {
    this.callout.setText(`${TEAM_NAMES[player]} — TARGETING…`).setColor(PAL.teamCss[player]).setAlpha(1);
    this.tweens.killTweensOf(this.callout);
    this.tweens.add({ targets: this.callout, alpha: 0, delay: 900, duration: 500 });
  }

  private onTurn(ev: { player: number }): void {
    const label = this.session.isAi(ev.player) ? `${TEAM_NAMES[ev.player]} — ENEMY TURN` : `${TEAM_NAMES[ev.player]} — YOUR SHOT`;
    this.callout.setText(label).setColor(PAL.teamCss[ev.player]).setAlpha(1);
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
    for (const a of AMMO_ORDER) {
      const b = this.ammoBtns[a]!;
      const i = owned.indexOf(a);
      if (i < 0) {
        b.setVisible(false);
        continue;
      }
      const left = cur.ammo[a];
      b.setVisible(true).setPosition(c.right - c.cw / 2 - (owned.length - 1 - i) * (c.cw + c.gap), c.y);
      b.setLabel(`${AMMO[a].short} ${left === Infinity ? '∞' : left}`);
      b.setEnabled(act && left > 0);
      b.setActive(cur.ammoSel === a);
    }
    const shieldKind = SHIELD_ORDER.find((k) => cur.items[k] > 0);
    const shieldCount = SHIELD_ORDER.reduce((n, k) => n + cur.items[k], 0);
    this.btnShield.setVisible(shieldCount > 0 || !!cur.shield);
    this.btnShield.setLabel(cur.shield ? `${SHIELDS[cur.shield.kind].name.split(' ')[0].toUpperCase()} ${Math.ceil(cur.shield.hp)}` : `SHIELD ×${shieldCount}`);
    this.btnShield.setEnabled(act && !!shieldKind && !cur.usedShieldThisTurn);
    this.btnFuel.setVisible(cur.items.fuel > 0);
    this.btnFuel.setLabel(`FUEL ×${cur.items.fuel}`);
    this.btnFuel.setEnabled(act && cur.items.fuel > 0 && !cur.usedFuelThisTurn);
    const human = this.session.ai.findIndex((a) => a == null);
    this.creditsText.setText(human >= 0 ? `₵ ${s.players[human].credits}` : '');

    const info: Record<AmmoId, string> = {
      standard: 'STD · Standard shell. Unlimited, reliable.',
      he: `HE · ${SHOP_BY_ID.he.desc}`,
      ap: `AP · ${SHOP_BY_ID.ap.desc} Best vs the heavy Bulwark.`,
      cluster: `CLU · ${SHOP_BY_ID.cluster.desc}`,
      earthmover: `DIRT · ${SHOP_BY_ID.earthmover.desc}`,
    };
    this.ammoInfo.setText(act ? info[cur.ammoSel] : '').setVisible(act);

    // readouts
    const u = this.u;
    const g = this.gfx;
    g.clear();
    for (const t of s.tanks) {
      const r = this.layoutRects.hp[t.id];
      panel(g, r.x, r.y, r.w, r.h);
      if (t.id === this.battle.displayTurn && s.phase === 'aiming') {
        g.lineStyle(2, PAL.team[t.id], 1).strokeRoundedRect(r.x, r.y, r.w, r.h, 6);
      }
      const cls = TANK_CLASSES[t.cls];
      const hp = this.battle.displayHp(t.id);
      const frac = Math.max(0, hp / cls.hp);
      const bx = r.x + 8 * u;
      const bw = r.w - 16 * u;
      const by = r.y + r.h - 14 * u;
      g.fillStyle(0x0b0d09, 1).fillRect(bx, by, bw, 7 * u);
      g.fillStyle(frac > 0.5 ? PAL.hpGood : frac > 0.25 ? PAL.amberHex : PAL.danger, 1).fillRect(bx, by, bw * frac, 7 * u);
      for (let i = 1; i < 10; i++) g.fillStyle(0x0b0d09, 0.6).fillRect(bx + (bw * i) / 10, by, 1, 7 * u);
      this.nameText[t.id].setText(`${TEAM_NAMES[t.id]} · ${cls.name.toUpperCase()}`);
      this.hpText[t.id].setText(`${Math.max(0, Math.round(hp))} HP${t.parachutes > 0 ? '  ⛉' : ''}`);
    }

    this.roundText.setText(`ROUND ${s.round}   ${TEAM_NAMES[0]} ${s.scores[0]} – ${s.scores[1]} ${TEAM_NAMES[1]}`);
    const w = s.wind;
    const arrows = w === 0 ? '' : (w > 0 ? '▶' : '◀').repeat(Math.ceil(Math.abs(w) / 3.4));
    this.windText.setText(w === 0 ? 'WIND · CALM' : w > 0 ? `WIND ${Math.abs(w)} ${arrows}` : `${arrows} ${Math.abs(w)} WIND`);

    const { angle, power } = this.session.aim;
    const elev = angle <= 90 ? angle : 180 - angle;
    this.aimText.setText(`ANG ${String(elev).padStart(2, ' ')}°${angle > 90 ? '◀' : '▶'}\nPWR ${String(power).padStart(3, ' ')}`);

    // fuel gauge
    const fr = this.layoutRects.fuel;
    const maxFuel = TANK_CLASSES[cur.cls].fuel;
    this.fuelText.setText(`FUEL ${Math.floor(cur.fuel)}/${maxFuel}`);
    g.fillStyle(0x0b0d09, 0.85).fillRect(fr.x, fr.y, fr.w, fr.h);
    g.fillStyle(PAL.amberHex, 1).fillRect(fr.x, fr.y, (fr.w * Math.min(cur.fuel, maxFuel)) / maxFuel, fr.h);
    g.lineStyle(1, PAL.hudLine, 0.8).strokeRect(fr.x, fr.y, fr.w, fr.h);
  }
}
