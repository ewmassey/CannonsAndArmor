import Phaser from 'phaser';
import {
  FPS,
  SimEvent,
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
  smoke?: Phaser.GameObjects.Particles.ParticleEmitter;
  /** Displayed HP (lags the sim during playback). */
  hp: number;
  wreck: boolean;
}

/** Shell playback speed relative to real time. */
const PLAYBACK = 1.35;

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
      });
  }

  private async play(ev: SimEvent): Promise<void> {
    switch (ev.e) {
      case 'roundStart':
        this.roundOver = false;
        this.buildRound();
        break;
      case 'turnStart': {
        await this.wait(350);
        sfx.radio();
        this.events.emit('turn', ev);
        await this.focusCurrent(700);
        if (this.session.handoff) {
          this.session.busy = true;
          await new Promise<void>((resolve) => this.scene.launch('Handoff', { player: ev.player, wind: ev.wind, onClose: resolve }));
        }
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
      case 'damage': {
        const v = this.views[ev.tank];
        v.hp = ev.hp;
        this.floatText(v.root.x, v.root.y - 50, `-${ev.amount}`, ev.source === 'fall' ? '#d9c27a' : '#ff8a6a');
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
      v.root.destroy();
    }
    this.views = [];
    this.terrainR.resetScorch();
    this.terrainR.drawAll(s.terrain);
    for (const t of s.tanks) {
      const root = this.add.container(t.x, t.y).setDepth(10);
      const hull = this.add.image(0, 0, `hull_${t.cls}_${t.id}`).setOrigin(0.5, 1);
      const turret = this.add.image(-1, -TANK_H + 6, `turret_${t.cls}`).setOrigin(0.5, 1);
      const barrel = this.add.image(0, -TANK_H + 1, 'barrel').setOrigin(0, 0.5);
      const chute = this.add.image(0, -TANK_H - 30, 'chute').setOrigin(0.5, 1).setVisible(false);
      root.add([barrel, turret, hull, chute]);
      hull.setFlipX(t.facing === -1);
      turret.setFlipX(t.facing === -1);
      this.views.push({ root, hull, turret, barrel, chute, hp: t.hp, wreck: false });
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

    const shell = this.add.image(mx, my, 'shell').setDepth(22);
    const cam = this.cameras.main;
    this.following = true;
    cam.startFollow(shell, false, 0.12, 0.12);
    const frames = path.length / 2;
    const durMs = ((frames - 1) / FPS) * 1000 / PLAYBACK;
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
        if (this.time.now - lastTrail > 24) {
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
    if (!ev.impact) {
      this.floatText(Phaser.Math.Clamp(path[path.length - 2], 40, WORLD_W - 40), Phaser.Math.Clamp(path[path.length - 1], 40, WORLD_H - 60), 'OFF MAP', PAL.hudDim);
      await this.wait(500);
    }
  }

  private playExplosion(ev: Extract<SimEvent, { e: 'explosion' }>): void {
    const s = this.session.state;
    this.terrainR.addScorch(s.terrain, ev.x, ev.y, ev.crater);
    this.terrainR.drawRect(s.terrain, ev.rect);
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

  private floatText(x: number, y: number, s: string, color: string): void {
    const t = this.add
      .text(x, y, s, { fontFamily: FONT_MONO, fontSize: `${Math.round(18 / this.cameras.main.zoom * DPR * 0.9)}px`, color, stroke: '#111', strokeThickness: 4 })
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
      if (isTurn && !this.session.busy) {
        // active-unit marker
        const bob = Math.sin(this.time.now / 220) * 3;
        g.fillStyle(PAL.amberHex, 1).fillTriangle(v.root.x - 6, by - 14 + bob, v.root.x + 6, by - 14 + bob, v.root.x, by - 6 + bob);
      }
    }
    this.drawPreview();
  }

  private drawPreview(): void {
    const s = this.session.state;
    const g = this.preview;
    g.clear();
    if (this.session.busy || s.phase !== 'aiming') return;
    const t = this.session.current;
    const { angle, power } = this.session.aim;
    // Only the first ~15% of the arc is shown (GDD §8): estimate flight time, show a slice of it.
    const v = power * 10;
    const tFlight = Math.max(0.6, (2 * v * Math.abs(Math.sin((angle * Math.PI) / 180))) / 600);
    const frames = Math.max(6, Math.round(tFlight * 0.15 * FPS));
    const res = simulateShot(s.terrain, s.tanks, t, angle, power, s.wind, false, frames);
    const p = res.path;
    const step = Math.max(1, Math.floor(frames / 10));
    for (let i = 0, n = 0; i < p.length / 2; i += step, n++) {
      const a = 1 - i / (p.length / 2);
      g.fillStyle(0xf3e6b5, 0.85 * a).fillCircle(p[i * 2], p[i * 2 + 1], 2.4);
    }
  }

  /** HP as currently displayed (lags the sim while a shot is being animated). */
  displayHp(id: number): number {
    return this.views[id]?.hp ?? this.session.state.tanks[id].hp;
  }
}
