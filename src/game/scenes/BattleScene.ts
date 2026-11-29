import Phaser from 'phaser';
import {
  COLS,
  FPS,
  POWER_TO_SPEED,
  ROWS,
  SimEvent,
  Terrain,
  SHIELDS,
  SHIELD_RADIUS,
  ShieldId,
  planDrive,
  planShield,
  planShot,
  TANK_CLASSES,
  TANK_H,
  WORLD_H,
  WORLD_W,
  restingY,
  simulateShot,
} from '../../sim';
import { Session } from '../session';
import { sfx } from '../sfx';
import { DPR, FONT_MONO, PAL } from '../style';
import { TerrainRenderer } from '../terrainRenderer';

interface TankView {
  root: Phaser.GameObjects.Container;
  hull: Phaser.GameObjects.Image;
  turret: Phaser.GameObjects.Image;
  barrel: Phaser.GameObjects.Image;
  chute: Phaser.GameObjects.Image;
  bubble: Phaser.GameObjects.Image;
  hint: Phaser.GameObjects.Text;
  /** Displayed force field (lags the sim during playback). */
  shield: { kind: ShieldId; hp: number } | null;
  smoke?: Phaser.GameObjects.Particles.ParticleEmitter;
  /** Displayed HP (lags the sim during playback). */
  hp: number;
  wreck: boolean;
}

/** Shell playback speed relative to real time. */
const PLAYBACK = 1.35;

const SHIELD_TINT: Record<ShieldId, number> = { shieldLight: 0x9fd3ff, shieldHeavy: 0xffc46b, deflector: 0x6ff0d0 };
const FACE_LABEL = { front: 'FRONT', side: 'SIDE', rear: 'REAR', top: 'ROOF' } as const;

export class BattleScene extends Phaser.Scene {
  session!: Session;
  private terrainR!: TerrainRenderer;
  private views: TankView[] = [];
  private overlay!: Phaser.GameObjects.Graphics;
  private preview!: Phaser.GameObjects.Graphics;
  private queue: Promise<void> = Promise.resolve();
  private smokeFx!: Phaser.GameObjects.Particles.ParticleEmitter;
  private sparkFx!: Phaser.GameObjects.Particles.ParticleEmitter;
  private dustFx!: Phaser.GameObjects.Particles.ParticleEmitter;
  private trailFx!: Phaser.GameObjects.Particles.ParticleEmitter;
  /** Base zoom that shows ~640 world units of height. */
  baseZoom = 1;
  private following = false;
  /** Round-end overlay is up: input stays locked until the next round starts. */
  private roundOver = false;
  /** An AI turn should start once the current playback finishes. */
  private pendingAi = false;
  /** Whose turn the screen is showing (lags the sim while a shot is animated). */
  displayTurn = 0;
  private tracer!: Phaser.GameObjects.Graphics;
  /** Each tank's most recent shell path, drawn faintly to help adjust aim. */
  private lastPaths: (number[] | null)[] = [null, null];

  constructor() {
    super('Battle');
  }

  create(): void {
    this.session = this.registry.get('session') as Session;
    this.views = [];
    this.queue = Promise.resolve();

    // Parallax ridges (world space, horizontal parallax). The sky is the page's CSS background.
    const ridgeY = WORLD_H * 0.78;
    this.add.image(-600, ridgeY, 'ridgeFar').setOrigin(0, 1).setScale(2.3).setScrollFactor(0.25, 0.9);
    this.add.image(-600, ridgeY + 80, 'ridgeMid').setOrigin(0, 1).setScale(2.3).setScrollFactor(0.45, 0.95);
    this.add.image(-600, ridgeY + 170, 'ridgeNear').setOrigin(0, 1).setScale(2.4).setScrollFactor(0.7, 1);

    this.terrainR = new TerrainRenderer(this);
    this.add.image(0, 0, this.terrainR.key).setOrigin(0);

    this.preview = this.add.graphics().setDepth(20);
    this.overlay = this.add.graphics().setDepth(30);
    this.tracer = this.add.graphics().setDepth(21);

    this.smokeFx = this.add.particles(0, 0, 'smoke', {
      emitting: false,
      lifespan: { min: 900, max: 2200 },
      speed: { min: 10, max: 70 },
      scale: { start: 0.8, end: 3.2 },
      alpha: { start: 0.55, end: 0 },
      tint: [0x5a5850, 0x6e6a5e, 0x47463f],
      gravityY: -25,
    }).setDepth(25);
    this.sparkFx = this.add.particles(0, 0, 'spark', {
      emitting: false,
      lifespan: { min: 250, max: 700 },
      speed: { min: 120, max: 420 },
      scale: { start: 1, end: 0.2 },
      tint: [0xffe2a0, 0xffb347, 0xff7a2e],
      gravityY: 500,
      blendMode: 'ADD',
    }).setDepth(26);
    this.dustFx = this.add.particles(0, 0, 'dot', {
      emitting: false,
      lifespan: { min: 500, max: 1300 },
      speed: { min: 60, max: 260 },
      angle: { min: 200, max: 340 },
      scale: { start: 0.9, end: 0.3 },
      alpha: { start: 0.9, end: 0 },
      tint: [0x6b5a3e, 0x5a4a32, 0x7d6a4a],
      gravityY: 520,
    }).setDepth(24);
    this.trailFx = this.add.particles(0, 0, 'smoke', {
      emitting: false,
      lifespan: 650,
      speed: 6,
      scale: { start: 0.18, end: 0.6 },
      alpha: { start: 0.4, end: 0 },
      tint: 0xd8d3c0,
    }).setDepth(19);

    const cam = this.cameras.main;
    cam.setBounds(0, -900, WORLD_W, WORLD_H + 900);
    this.fitZoom();
    this.scale.on('resize', this.fitZoom, this);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.fitZoom, this);
      this.session.removeAllListeners();
    });

    this.session.on('events', (evs: SimEvent[]) => this.enqueue(evs));
    this.enqueue(this.session.initialEvents);

    this.scene.launch('Hud');
    (window as unknown as { __cna: unknown }).__cna = { session: this.session, game: this.game, battle: this };
  }

  private fitZoom(): void {
    const H = this.scale.height;
    this.baseZoom = H / 640;
    this.cameras.main.setZoom(this.clampZoom(this.baseZoom));
  }

  clampZoom(z: number): number {
    const W = this.scale.width;
    const H = this.scale.height;
    const min = Math.max(W / WORLD_W, Math.min(W / WORLD_W, H / (WORLD_H + 300)));
    return Math.max(min, Math.min(this.baseZoom * 2.2, z));
  }

  zoomBy(f: number): void {
    const cam = this.cameras.main;
    cam.setZoom(this.clampZoom(cam.zoom * f));
  }

  panBy(dx: number, dy: number): void {
    if (this.following) return;
    const cam = this.cameras.main;
    cam.scrollX -= dx / cam.zoom;
    cam.scrollY -= dy / cam.zoom;
  }

  focusCurrent(duration = 600): Promise<void> {
    const t = this.session.current;
    return this.panTo(t.x, t.y - 120, duration);
  }

  private panTo(x: number, y: number, duration: number): Promise<void> {
    const cam = this.cameras.main;
    return new Promise((resolve) => {
      if (duration <= 0) {
        cam.centerOn(x, y);
        resolve();
        return;
      }
      cam.pan(x, y, duration, 'Sine.easeInOut', true, (_c: Phaser.Cameras.Scene2D.Camera, p: number) => {
        if (p >= 1) resolve();
      });
    });
  }

  private wait(ms: number): Promise<void> {
    return new Promise((r) => this.time.delayedCall(ms, r));
  }

  private tween(cfg: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise((resolve) => {
      this.tweens.add({ ...cfg, onComplete: () => resolve() });
    });
  }

  // ---------------------------------------------------------------------------------------
  // Event playback

  private enqueue(evs: SimEvent[]): void {
    const animated = evs.some((e) => e.e === 'shot' || e.e === 'roundStart' || e.e === 'turnStart' || e.e === 'fell');
    if (animated) this.session.busy = true;
    this.queue = this.queue
      .then(async () => {
        for (const ev of evs) await this.play(ev);
      })
      .catch((err) => console.error(err))
      .finally(() => {
        if (animated && !this.roundOver) this.session.busy = false;
        if (this.pendingAi) {
          this.pendingAi = false;
          void this.runAiTurn();
        }
      });
  }

  private async play(ev: SimEvent): Promise<void> {
    switch (ev.e) {
      case 'roundStart':
        this.roundOver = false;
        this.buildRound();
        if (this.session.state.phase === 'shopping') {
          this.session.busy = true;
          await this.wait(250);
          await new Promise<void>((resolve) => this.scene.launch('Shop', { onClose: resolve }));
        }
        break;
      case 'credits':
        if (ev.reason !== 'turn') {
          const v = this.views[ev.player];
          if (v) this.floatText(v.root.x, v.root.y - 92, `+₵${ev.amount}`, PAL.amber, 0.8);
        }
        break;
      case 'shieldUp': {
        const v = this.views[ev.tank];
        v.shield = { kind: ev.kind, hp: ev.hp };
        sfx.chute();
        v.bubble.setVisible(true).setTint(SHIELD_TINT[ev.kind]).setScale(0.1);
        await this.tween({ targets: v.bubble, scale: (SHIELD_RADIUS * 2) / 96, duration: 320, ease: 'Back.easeOut' });
        this.floatText(v.root.x, v.root.y - 80, SHIELDS[ev.kind].name.toUpperCase(), '#bfe6ff', 0.9);
        break;
      }
      case 'shield': {
        const v = this.views[ev.tank];
        if (ev.broke) {
          v.shield = null;
          this.sparkFx.explode(30, v.root.x, v.root.y - 12);
          this.tweens.add({ targets: v.bubble, alpha: 0, scale: v.bubble.scale * 1.4, duration: 300, onComplete: () => v.bubble.setVisible(false).setAlpha(1) });
          this.floatText(v.root.x, v.root.y - 70, 'SHIELD DOWN', '#bfe6ff');
        } else if (v.shield) {
          v.shield.hp = ev.hp;
          this.tweens.add({ targets: v.bubble, scale: v.bubble.scale * 1.12, duration: 90, yoyo: true });
        }
        if (ev.absorbed > 0) this.floatText(v.root.x + 30, v.root.y - 56, `ABSORBED ${ev.absorbed}`, '#bfe6ff', 0.85);
        break;
      }
      case 'refuel': {
        const v = this.views[ev.tank];
        this.floatText(v.root.x, v.root.y - 70, '+50 FUEL', PAL.amber, 0.9);
        break;
      }
      case 'cluster':
        await this.playCluster(ev.tank, ev.paths);
        break;
      case 'mound':
        this.playMound(ev);
        await this.wait(350);
        break;
      case 'turnStart': {
        await this.wait(350);
        this.displayTurn = ev.player;
        sfx.radio();
        this.events.emit('turn', ev);
        await this.focusCurrent(700);
        if (this.session.isAi(ev.player)) this.pendingAi = true;
        break;
      }
      case 'moved': {
        const v = this.views[ev.tank];
        v.root.setPosition(ev.x, ev.y);
        v.hull.setFlipX(ev.facing === -1);
        v.turret.setFlipX(ev.facing === -1);
        this.updateTilt(ev.tank);
        break;
      }
      case 'shot':
        await this.playShot(ev);
        break;
      case 'explosion':
        this.playExplosion(ev);
        await this.wait(250);
        break;
      case 'collapse':
        await this.playCollapse(ev.rect);
        break;
      case 'damage': {
        const v = this.views[ev.tank];
        v.hp = ev.hp;
        let label = `-${ev.amount}`;
        if (ev.face && ev.mult !== undefined) label = `${FACE_LABEL[ev.face]} HIT ×${ev.mult.toFixed(1)}  -${ev.amount}`;
        this.floatText(v.root.x, v.root.y - 50, label, ev.source === 'fall' ? '#d9c27a' : '#ff8a6a', ev.face ? 1.1 : 1);
        this.events.emit('hp');
        break;
      }
      case 'fell':
        await this.playFall(ev);
        break;
      case 'destroyed':
        await this.playDestroyed(ev.tank);
        break;
      case 'roundEnd':
        await this.wait(1100);
        this.roundOver = true;
        this.session.busy = true;
        this.scene.launch('RoundEnd', { winner: ev.winner, scores: ev.scores, matchOver: this.session.state.phase === 'matchOver' });
        break;
      default:
        break;
    }
  }

  private buildRound(): void {
    const s = this.session.state;
    for (const v of this.views) {
      v.smoke?.destroy();
      v.hint.destroy();
      v.root.destroy();
    }
    this.views = [];
    this.lastPaths = [null, null];
    this.displayTurn = s.turn;
    this.terrainR.resetScorch();
    this.terrainR.drawAll(s.terrain);
    for (const t of s.tanks) {
      const root = this.add.container(t.x, t.y).setDepth(10);
      const hull = this.add.image(0, 0, `hull_${t.cls}_${t.id}`).setOrigin(0.5, 1);
      const turret = this.add.image(-1, -TANK_H + 6, `turret_${t.cls}`).setOrigin(0.5, 1);
      const barrel = this.add.image(0, -TANK_H + 1, t.cls === 'longbow' ? 'barrel_long' : 'barrel').setOrigin(0, 0.5);
      const chute = this.add.image(0, -TANK_H - 30, 'chute').setOrigin(0.5, 1).setVisible(false);
      const bubble = this.add
        .image(0, -12, 'bubble')
        .setScale((SHIELD_RADIUS * 2) / 96)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setVisible(false);
      root.add([barrel, turret, hull, chute, bubble]);
      hull.setFlipX(t.facing === -1);
      turret.setFlipX(t.facing === -1);
      const hint = this.add
        .text(t.x, t.y - 70, '', { fontFamily: FONT_MONO, fontSize: '14px', color: '#ffe08a', stroke: '#0d0f0b', strokeThickness: 4 })
        .setOrigin(0.5, 1)
        .setDepth(31)
        .setVisible(false);
      this.views.push({ root, hull, turret, barrel, chute, bubble, hint, shield: null, hp: t.hp, wreck: false });
      this.updateTilt(t.id);
    }
    this.cameras.main.centerOn(this.session.current.x, this.session.current.y - 120);
    this.events.emit('round');
  }

  private updateTilt(id: number): void {
    const v = this.views[id];
    const s = this.session.state;
    const x = v.root.x;
    const yl = restingY(s.terrain, x - 16, v.root.y - 12);
    const yr = restingY(s.terrain, x + 16, v.root.y - 12);
    v.root.setRotation(Phaser.Math.Clamp(Math.atan2(yr - yl, 32), -0.5, 0.5));
  }

  private async playShot(ev: Extract<SimEvent, { e: 'shot' }>): Promise<void> {
    const v = this.views[ev.tank];
    this.setBarrel(v, ev.angle);
    this.preview.clear();
    const path = ev.path;
    const mx = path[0];
    const my = path[1];
    sfx.cannon();
    const flash = this.add.image(mx, my, 'flash').setDepth(27).setTint(0xffd27a).setBlendMode(Phaser.BlendModes.ADD).setScale(0.9);
    this.tweens.add({ targets: flash, alpha: 0, scale: 1.6, duration: 220, onComplete: () => flash.destroy() });
    this.smokeFx.explode(6, mx, my);
    this.cameras.main.shake(120, 0.003);
    // recoil
    this.tweens.add({ targets: v.root, x: v.root.x - Math.cos((ev.angle * Math.PI) / 180) * 3, duration: 60, yoyo: true });

    const cam = this.cameras.main;
    // Big, bright shell with a glow so it is easy to follow, sized in screen pixels.
    const px = DPR / cam.zoom; // world units per css pixel
    const glow = this.add.image(mx, my, 'flash').setDepth(21).setTint(0xffa63d).setBlendMode(Phaser.BlendModes.ADD).setScale((44 * px) / 64);
    const shell = this.add.image(mx, my, 'shell').setDepth(22).setScale(Math.max(1, (10 * px) / 7));
    const color = PAL.team[ev.tank];
    this.following = true;
    cam.startFollow(shell, false, 0.12, 0.12);
    const frames = path.length / 2;
    const durMs = ((frames - 1) / FPS) * 1000 / PLAYBACK;
    const marks = [...ev.marks];
    await new Promise<void>((resolve) => {
      const start = this.time.now;
      let lastTrail = 0;
      const tick = () => {
        const f = Math.min(frames - 1, ((this.time.now - start) / durMs) * (frames - 1));
        const i = Math.floor(f);
        const k = f - i;
        const j = Math.min(frames - 1, i + 1);
        const x = path[i * 2] + (path[j * 2] - path[i * 2]) * k;
        const y = path[i * 2 + 1] + (path[j * 2 + 1] - path[i * 2 + 1]) * k;
        shell.setRotation(Math.atan2(path[j * 2 + 1] - path[i * 2 + 1], path[j * 2] - path[i * 2]));
        shell.setPosition(x, y);
        glow.setPosition(x, y).setAlpha(0.75 + 0.25 * Math.sin(this.time.now / 40));
        // tracer line behind the shell
        const tg = this.tracer;
        tg.clear();
        tg.lineStyle(3 * px, color, 0.9);
        tg.beginPath();
        tg.moveTo(path[0], path[1]);
        const from = Math.max(0, i - 400);
        for (let q = from; q <= i; q += 2) tg.lineTo(path[q * 2], path[q * 2 + 1]);
        tg.lineTo(x, y);
        tg.strokePath();
        while (marks.length && marks[0].frame <= i) {
          const mk = marks.shift()!;
          if (mk.kind === 'ricochet') {
            sfx.ricochet();
            this.sparkFx.explode(18, mk.x, mk.y);
            this.floatText(mk.x, mk.y - 30, 'RICOCHET', '#ffe08a', 1.1);
          } else {
            sfx.chute();
            const bv = this.views[mk.tankId];
            if (bv) this.tweens.add({ targets: bv.bubble, alpha: 0.3, duration: 80, yoyo: true, repeat: 2 });
            this.floatText(mk.x, mk.y - 30, 'DEFLECTED', '#6ff0d0', 1.1);
          }
        }
        if (this.time.now - lastTrail > 20) {
          this.trailFx.emitParticleAt(x, y, 1);
          lastTrail = this.time.now;
        }
        if (f >= frames - 1) {
          this.events.off('update', tick);
          resolve();
        }
      };
      this.events.on('update', tick);
    });
    cam.stopFollow();
    this.following = false;
    shell.destroy();
    glow.destroy();
    this.tracer.clear();
    this.lastPaths[ev.tank] = path;
    if (!ev.impact) {
      this.floatText(Phaser.Math.Clamp(path[path.length - 2], 40, WORLD_W - 40), Phaser.Math.Clamp(path[path.length - 1], 40, WORLD_H - 60), 'OFF MAP', PAL.hudDim);
      await this.wait(500);
    }
  }

  private playExplosion(ev: Extract<SimEvent, { e: 'explosion' }>): void {
    const s = this.session.state;
    let view: Terrain = s.terrain;
    if (ev.pre) {
      // Show the crater as blasted, before loose ground falls (that's the 'collapse' event).
      const w = ev.pre.c1 - ev.pre.c0;
      view = { cells: new Uint8Array(s.terrain.cells) };
      for (let r = 0; r < ROWS; r++) view.cells.set(ev.pre.cells.subarray(r * w, r * w + w), r * COLS + ev.pre.c0);
      this.terrainR.addScorch(view, ev.x, ev.y, ev.crater);
      this.terrainR.drawRect(view, { c0: ev.pre.c0, r0: 0, c1: ev.pre.c1, r1: ROWS });
    } else {
      this.terrainR.addScorch(s.terrain, ev.x, ev.y, ev.crater);
      this.terrainR.drawRect(s.terrain, ev.rect);
    }
    const size = ev.radius;
    sfx.explosion(size);
    const flash = this.add.image(ev.x, ev.y, 'flash').setDepth(28).setTint(0xffc46b).setBlendMode(Phaser.BlendModes.ADD).setScale(size / 22);
    this.tweens.add({ targets: flash, alpha: 0, scale: size / 12, duration: 320, onComplete: () => flash.destroy() });
    this.sparkFx.explode(Math.round(10 + size / 2), ev.x, ev.y);
    this.dustFx.explode(Math.round(14 + size / 1.5), ev.x, ev.y);
    this.smokeFx.explode(Math.round(6 + size / 6), ev.x, ev.y);
    this.cameras.main.shake(260, Math.min(0.02, 0.004 + size / 6000));
    if (ev.ammo === 'he') this.cameras.main.flash(120, 255, 210, 140, true);
    if (typeof navigator.vibrate === 'function') navigator.vibrate(size > 40 ? 60 : 30);
  }

  /** Five bomblets falling at once; the camera follows their centre. */
  private async playCluster(tank: number, paths: number[][]): Promise<void> {
    const cam = this.cameras.main;
    const px = DPR / cam.zoom;
    const color = PAL.team[tank];
    sfx.chute();
    const shells = paths.map((p) => this.add.image(p[0], p[1], 'shell').setDepth(22).setScale(Math.max(0.8, (7 * px) / 7)));
    const focus = this.add.zone(paths[0][0], paths[0][1], 1, 1);
    this.following = true;
    cam.startFollow(focus, false, 0.15, 0.15);
    const maxFrames = Math.max(...paths.map((p) => p.length / 2));
    const durMs = (((maxFrames - 1) / FPS) * 1000) / PLAYBACK;
    await new Promise<void>((resolve) => {
      const start = this.time.now;
      const tick = () => {
        const f = Math.min(maxFrames - 1, ((this.time.now - start) / durMs) * (maxFrames - 1));
        const tg = this.tracer;
        tg.clear();
        let cx = 0;
        let cy = 0;
        paths.forEach((p, k) => {
          const n = p.length / 2;
          const i = Math.min(n - 1, Math.floor(f));
          const x = p[i * 2];
          const y = p[i * 2 + 1];
          shells[k].setPosition(x, y).setVisible(f < n - 1 || i < n - 1);
          cx += x;
          cy += y;
          tg.lineStyle(2 * px, color, 0.7).beginPath().moveTo(p[0], p[1]);
          for (let q = 0; q <= i; q += 2) tg.lineTo(p[q * 2], p[q * 2 + 1]);
          tg.strokePath();
        });
        focus.setPosition(cx / paths.length, cy / paths.length);
        if (f >= maxFrames - 1) {
          this.events.off('update', tick);
          resolve();
        }
      };
      this.events.on('update', tick);
    });
    cam.stopFollow();
    this.following = false;
    focus.destroy();
    for (const sh of shells) sh.destroy();
    this.tracer.clear();
  }

  private playMound(ev: Extract<SimEvent, { e: 'mound' }>): void {
    const s = this.session.state;
    this.terrainR.drawRect(s.terrain, ev.rect);
    sfx.thud();
    this.dustFx.explode(40, ev.x, ev.y);
    this.smokeFx.explode(8, ev.x, ev.y);
    this.cameras.main.shake(200, 0.004);
    this.floatText(ev.x, ev.y - ev.radius - 20, 'EARTHWORKS', '#d9c27a', 0.9);
  }

  private async playCollapse(rect: { c0: number; r0: number; c1: number; r1: number }): Promise<void> {
    await this.wait(300);
    const s = this.session.state;
    const x0 = rect.c0 * 2;
    const x1 = rect.c1 * 2;
    for (let x = x0; x < x1; x += 12) {
      let y = 0;
      while (y < WORLD_H && !s.terrain.cells[Math.floor(y / 2) * COLS + Math.floor(x / 2)]) y += 2;
      this.dustFx.explode(2, x, y);
    }
    this.smokeFx.explode(4, (x0 + x1) / 2, rect.r1 * 2);
    sfx.thud();
    this.cameras.main.shake(220, 0.005);
    this.terrainR.drawRect(s.terrain, { c0: rect.c0 - 26, r0: 0, c1: rect.c1 + 26, r1: ROWS });
    await this.wait(250);
  }

  private async playFall(ev: Extract<SimEvent, { e: 'fell' }>): Promise<void> {
    const v = this.views[ev.tank];
    const d = ev.toY - ev.fromY;
    v.root.setPosition(ev.fromX, ev.fromY);
    if (ev.parachute) {
      sfx.chute();
      v.chute.setVisible(true).setScale(0.2, 0.2).setAlpha(1);
      this.tween({ targets: v.chute, scaleX: 1, scaleY: 1, duration: 260, ease: 'Back.easeOut' });
      const sway = this.tweens.add({ targets: v.root, rotation: { from: -0.08, to: 0.08 }, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      await this.tween({ targets: v.root, x: ev.toX, y: ev.toY, duration: 400 + d * 7, ease: 'Sine.easeInOut' });
      sway.stop();
      this.tween({ targets: v.chute, alpha: 0, scaleY: 0.3, duration: 300 }).then(() => v.chute.setVisible(false));
      this.dustFx.explode(8, ev.toX, ev.toY);
    } else {
      await this.tween({ targets: v.root, x: ev.toX, y: ev.toY, duration: Math.max(120, Math.sqrt(d) * 45), ease: 'Quad.easeIn' });
      if (d > 10) {
        sfx.thud();
        this.dustFx.explode(Math.min(24, 6 + Math.round(d / 10)), ev.toX, ev.toY);
        if (d > 40) this.cameras.main.shake(150, 0.004);
      }
    }
    this.updateTilt(ev.tank);
  }

  private async playDestroyed(id: number): Promise<void> {
    const v = this.views[id];
    v.wreck = true;
    const { x, y } = v.root;
    sfx.explosion(60);
    this.sparkFx.explode(40, x, y - 12);
    this.smokeFx.explode(16, x, y - 12);
    this.cameras.main.shake(400, 0.012);
    for (const part of [v.hull, v.turret, v.barrel]) part.setTint(0x3a3631);
    this.tweens.add({ targets: v.turret, y: v.turret.y - 30, angle: 40, duration: 300, yoyo: true, ease: 'Quad.easeOut' });
    v.smoke = this.add.particles(x, y - 14, 'smoke', {
      lifespan: 2600,
      frequency: 140,
      speed: { min: 8, max: 26 },
      angle: { min: 250, max: 290 },
      scale: { start: 0.5, end: 2.6 },
      alpha: { start: 0.45, end: 0 },
      tint: [0x2f2d29, 0x45423b],
      gravityY: -18,
    }).setDepth(9);
    this.floatText(x, y - 70, 'TARGET DESTROYED', PAL.amber);
    await this.wait(900);
  }

  private floatText(x: number, y: number, s: string, color: string, scale = 1): void {
    const t = this.add
      .text(x, y, s, { fontFamily: FONT_MONO, fontSize: `${Math.round(((24 * scale) / this.cameras.main.zoom) * DPR)}px`, color, stroke: '#111', strokeThickness: 5 })
      .setOrigin(0.5)
      .setDepth(40);
    this.tweens.add({ targets: t, y: y - 40, alpha: 0, duration: 1400, ease: 'Sine.easeOut', onComplete: () => t.destroy() });
  }

  private setBarrel(v: TankView, angle: number): void {
    v.barrel.setRotation((-angle * Math.PI) / 180 - v.root.rotation);
  }

  // ---------------------------------------------------------------------------------------

  update(): void {
    const s = this.session.state;
    if (!this.views.length) return;
    const g = this.overlay;
    g.clear();
    const z = this.cameras.main.zoom / DPR;
    const sw = 1 / z; // ~1 css px in world units
    for (const t of s.tanks) {
      const v = this.views[t.id];
      if (!v) continue;
      const isTurn = t.id === s.turn && s.phase === 'aiming';
      const angle = isTurn ? this.session.aim.angle : t.angle;
      this.setBarrel(v, angle);
      // force-field look follows its remaining strength
      if (v.shield) {
        const frac = v.shield.hp / SHIELDS[v.shield.kind].hp;
        v.bubble.setVisible(true).setAlpha(0.35 + 0.55 * frac * (0.85 + 0.15 * Math.sin(this.time.now / 120 + t.id)));
      }
      // aim hint: which armor face points at the player who is aiming
      const me = s.tanks[s.turn];
      const showHint = s.phase === 'aiming' && !this.session.busy && !this.session.isAi(s.turn) && t.id !== s.turn && !v.wreck;
      v.hint.setVisible(showHint);
      if (showHint) {
        const cls = TANK_CLASSES[t.cls];
        const facingMe = t.facing * (me.x - t.x) > 0;
        const fs = Math.round((15 / this.cameras.main.zoom) * DPR);
        v.hint
          .setFontSize(fs)
          .setPosition(v.root.x, v.root.y - 52)
          .setText(facingMe ? `FRONT ${cls.armor[0]} · ROOF ${cls.armor[3]}` : `REAR ${cls.armor[2]} · ROOF ${cls.armor[3]}`)
          .setColor(facingMe ? '#d9dcc8' : '#ffd36a');
      }
      if (v.wreck) continue;
      // HP bar + name tag above the tank
      const cls = TANK_CLASSES[t.cls];
      const bw = 46;
      const bx = v.root.x - bw / 2;
      const by = v.root.y - 44;
      const frac = Math.max(0, v.hp / cls.hp);
      g.fillStyle(0x0d0f0b, 0.75).fillRect(bx - sw, by - sw, bw + 2 * sw, 5 + 2 * sw);
      g.fillStyle(frac > 0.5 ? PAL.hpGood : frac > 0.25 ? PAL.amberHex : PAL.danger, 1).fillRect(bx, by, bw * frac, 5);
      g.fillStyle(PAL.team[t.id], 1).fillRect(bx, by - 3 - sw, 8, 2);
      if (isTurn && (!this.session.busy || this.session.isAi(t.id))) {
        // active-unit marker
        const bob = Math.sin(this.time.now / 220) * 3;
        g.fillStyle(PAL.amberHex, 1).fillTriangle(v.root.x - 6, by - 14 + bob, v.root.x + 6, by - 14 + bob, v.root.x, by - 6 + bob);
      }
    }
    // Faint trail of each tank's last shot (helps adjust aim).
    if (s.phase === 'aiming' && !this.following) {
      for (const t of s.tanks) {
        const p = this.lastPaths[t.id];
        if (!p) continue;
        const own = t.id === s.turn;
        g.fillStyle(PAL.team[t.id], own ? 0.55 : 0.3);
        for (let i = 0; i < p.length / 2; i += 4) g.fillCircle(p[i * 2], p[i * 2 + 1], 2.2 * sw);
      }
    }
    this.drawPreview();
  }

  private drawPreview(): void {
    const s = this.session.state;
    const g = this.preview;
    g.clear();
    if (this.session.busy || s.phase !== 'aiming' || this.session.isAi(s.turn)) return;
    const t = this.session.current;
    const sw = DPR / this.cameras.main.zoom;
    const { angle, power } = this.session.aim;
    // Only the first ~15% of the arc is shown (GDD §8): estimate flight time, show a slice of it.
    const v = power * POWER_TO_SPEED;
    const tFlight = Math.max(0.6, (2 * v * Math.abs(Math.sin((angle * Math.PI) / 180))) / 600);
    g.fillStyle(0x0d0f0b, 0.5);
    const frames = Math.max(6, Math.round(tFlight * TANK_CLASSES[t.cls].previewFrac * FPS));
    const res = simulateShot(s.terrain, s.tanks, t, angle, power, s.wind, false, frames);
    const p = res.path;
    const step = Math.max(1, Math.floor(frames / 10));
    for (let i = 0, n = 0; i < p.length / 2; i += step, n++) {
      const a = 1 - i / (p.length / 2);
      g.fillStyle(0x0d0f0b, 0.6 * a).fillCircle(p[i * 2], p[i * 2 + 1], 4.5 * sw);
      g.fillStyle(0xfff0c0, a).fillCircle(p[i * 2], p[i * 2 + 1], 3.2 * sw);
    }
  }

  private nextFrame(): Promise<void> {
    return new Promise((r) => this.events.once('postupdate', () => r()));
  }

  /** Play the AI's turn: think, maybe drive, swing the barrel, fire. */
  private async runAiTurn(): Promise<void> {
    const sess = this.session;
    const me = sess.state.turn;
    const diff = sess.ai[me];
    if (!diff || sess.state.phase !== 'aiming') return;
    sess.busy = true;
    this.events.emit('aiThinking', me);
    await this.wait(700);
    const shield = planShield(sess.state, diff);
    if (shield) {
      sess.send(shield);
      await this.queue;
      sess.busy = true;
    }
    const drive = planDrive(sess.state, diff);
    if (drive) {
      let moved = 0;
      while (moved < drive.dist && sess.state.turn === me && sess.state.phase === 'aiming') {
        const evs = sess.send({ t: 'move', dir: drive.dir, dist: 2 });
        if (!evs.some((e) => e.e === 'moved')) break;
        moved += 2;
        if (moved % 8 === 0) sfx.engine();
        await this.nextFrame();
      }
      await this.queue;
      if (sess.state.turn !== me || sess.state.phase !== 'aiming') return;
      sess.busy = true;
    }
    const cmd = planShot(sess.state, diff);
    if (cmd.t !== 'fire') return;
    // swing the barrel to the firing solution
    const from = { ...sess.aim };
    await this.tween({
      targets: { k: 0 },
      k: 1,
      duration: 700,
      ease: 'Sine.easeInOut',
      onUpdate: (tw) => {
        const k = tw.getValue() ?? 0;
        sess.aim = { angle: Math.round(from.angle + (cmd.angle - from.angle) * k), power: Math.round(from.power + (cmd.power - from.power) * k) };
      },
    });
    sess.aim = { angle: cmd.angle, power: cmd.power };
    await this.wait(250);
    sess.send(cmd);
  }

  /** HP as currently displayed (lags the sim while a shot is being animated). */
  displayHp(id: number): number {
    return this.views[id]?.hp ?? this.session.state.tanks[id].hp;
  }
}
