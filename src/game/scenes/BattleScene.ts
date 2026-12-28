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
  DRONES,
  DRONE_REVEAL,
  DroneKind,
  LOITER_CAP,
  Rng,
  inSight,
  jammerRadius,
  planDroneAttack,
  planJammer,
  DroneState,
  StrikeKind,
  droneStep,
  isVisible,
  planDrive,
  planRecon,
  planShield,
  planShot,
  planStrike,
  areEnemies,
  startDrone,
  surfaceY,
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
import { THEMES, applySky } from '../themes';
import { camoById, profile, recordMatch, textScale } from '../profile';
import { makeRidges } from '../textures';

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
const DRONE_TEX: Record<DroneKind, string> = { recon: 'drone', strike: 'droneStrike', bomber: 'droneBomber', loiter: 'droneLoiter' };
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
  private lastPaths: (number[] | null)[] = [];
  /** The human player on this device (-1 = AI vs AI: show everything). */
  viewer = -1;
  private fogG!: Phaser.GameObjects.Graphics;
  private ghosts: Phaser.GameObjects.Image[] = [];
  private ghostLabels: Phaser.GameObjects.Text[] = [];
  private markerLabels = new Map<number, Phaser.GameObjects.Text>();
  /** Live recon-drone flight (the human steering it). */
  droneMode: {
    d: DroneState;
    inputs: number[];
    drops: number[];
    rng: Rng;
    sprite: Phaser.GameObjects.Image;
    acc: number;
    fx: boolean;
  } | null = null;
  /** Bomber: the player tapped DROP. */
  dropRequested = false;
  private loiterSprites = new Map<number, Phaser.GameObjects.Image>();
  /** World point the player's finger is steering the drone toward. */
  droneSteer: { x: number; y: number } | null = null;
  /** Picking a target for fire support. */
  targeting: { kind: StrikeKind; x: number | null } | null = null;
  private localDrone = false;
  /** Scores as shown (updated when the round-end animation plays, not before). */
  displayScores: number[] = [0, 0];
  private ridgeImgs: Phaser.GameObjects.Image[] = [];
  /** Path of the most recent projectile shown (for the kill cam). */
  private lastProjectile: number[] | null = null;
  private killPath: number[] | null = null;
  private humanKills = 0;
  private weather?: Phaser.GameObjects.Particles.ParticleEmitter;
  /** Tap-to-skip: speeds up the current animation. */
  private fast = false;

  constructor() {
    super('Battle');
  }

  create(): void {
    this.session = this.registry.get('session') as Session;
    this.views = [];
    this.queue = Promise.resolve();

    // Parallax ridges (world space, horizontal parallax). The sky is the page's CSS background.
    const ridgeY = WORLD_H * 0.78;
    this.ridgeImgs = [
      this.add.image(-600, ridgeY, 'ridgeFar').setOrigin(0, 1).setScale(2.3).setScrollFactor(0.25, 0.9),
      this.add.image(-600, ridgeY + 80, 'ridgeMid').setOrigin(0, 1).setScale(2.3).setScrollFactor(0.45, 0.95),
      this.add.image(-600, ridgeY + 170, 'ridgeNear').setOrigin(0, 1).setScale(2.4).setScrollFactor(0.7, 1),
    ];

    this.terrainR = new TerrainRenderer(this);
    this.add.image(0, 0, this.terrainR.key).setOrigin(0);

    this.preview = this.add.graphics().setDepth(20);
    this.overlay = this.add.graphics().setDepth(30);
    this.tracer = this.add.graphics().setDepth(21);
    this.fogG = this.add.graphics().setDepth(29);
    this.viewer = this.session.ai.findIndex((a) => a == null);
    this.displayScores = [...this.session.state.scores];
    this.ghosts = [];
    this.ghostLabels = [];
    this.markerLabels = new Map();
    this.droneMode = null;
    this.droneSteer = null;
    this.targeting = null;
    this.localDrone = false;
    this.fast = false;
    this.dropRequested = false;
    this.loiterSprites = new Map();
    this.lastProjectile = null;
    this.killPath = null;
    this.humanKills = 0;
    // Reduce Screen Shake setting: soften every camera shake.
    const cam0 = this.cameras.main;
    const shake = cam0.shake.bind(cam0);
    cam0.shake = ((duration: number, intensity?: number | Phaser.Math.Vector2, force?: boolean) =>
      shake(duration, typeof intensity === 'number' && profile().reduceShake ? intensity * 0.2 : intensity, force)) as typeof cam0.shake;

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
    const W = this.scale.width;
    // Show ~640 units of height, but never less than ~560 units of width (portrait phones).
    this.baseZoom = Math.min(H / 640, W / 560);
    // Leave enough sky that the fully zoomed-out view never shows past the bottom of the map.
    const top = Math.max(900, Math.ceil(H / this.clampZoom(0)) - WORLD_H);
    this.cameras.main.setBounds(0, -top, WORLD_W, WORLD_H + top);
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
      // Resolve when the pan completes, or after its duration if another camera move interrupts it.
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      cam.pan(x, y, duration, 'Sine.easeInOut', true, (_c: Phaser.Cameras.Scene2D.Camera, p: number) => {
        if (p >= 1) finish();
      });
      this.time.delayedCall(duration + 80, finish);
    });
  }

  /** Tap to speed through the current animation. */
  skip(): void {
    if (!this.session.busy || this.droneMode || this.targeting) return;
    this.fast = true;
    this.tweens.timeScale = 5;
  }

  private get speed(): number {
    // In 3-4 tank games, AI turns play faster so you aren't left waiting.
    const s = this.session.state;
    const boost = s.tanks.length > 2 && this.session.isAi(this.displayTurn) ? 2.2 : 1;
    return (this.fast ? 5 : 1) * boost;
  }

  private wait(ms: number): Promise<void> {
    ms /= this.speed;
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
        this.fast = false;
        this.tweens.timeScale = 1;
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
      case 'scan':
        if (this.viewer < 0 || !areEnemies(this.session.state, ev.player, this.viewer)) await this.playScan(ev.revealed);
        else this.events.emit('radio', 'ENEMY SATELLITE PASS — YOU ARE EXPOSED');
        break;
      case 'drone': {
        const local = this.localDrone && ev.tank === this.viewer;
        if (local) this.localDrone = false;
        else await this.playDroneReplay(ev.tank, ev.path, ev.revealed, ev.kind);
        const ex = ev.path[ev.path.length - 2];
        const ey = ev.path[ev.path.length - 1];
        if (ev.ended === 'shot') {
          this.sparkFx.explode(24, ex, ey);
          sfx.ricochet();
          this.floatText(ex, ey - 24, 'SHOT DOWN BY CIWS', '#ffe08a', 1.1);
        } else if (ev.ended === 'jammed') {
          this.sparkFx.explode(12, ex, ey);
          this.floatText(ex, ey - 24, 'JAMMED — DRONE LOST', '#bfe6ff', 1.1);
        }
        if (ev.kind === 'strike') this.lastProjectile = ev.path.slice(-240);
        if (ev.bombPaths.length) {
          this.lastProjectile = ev.bombPaths[ev.bombPaths.length - 1];
          await this.playCluster(ev.tank, ev.bombPaths, 'bomb');
        }
        break;
      }
      case 'loiterPlaced': {
        const sp = this.add.image(ev.x, ev.y, 'droneLoiter').setDepth(23).setScale(1.5);
        this.loiterSprites.set(ev.id, sp);
        if (ev.owner === this.viewer) this.floatText(ev.x, ev.y - 30, 'LOITERING · 3 TURNS', '#ffd36a', 0.9);
        break;
      }
      case 'loiterExpired': {
        const sp = this.loiterSprites.get(ev.id);
        if (sp) {
          this.floatText(sp.x, sp.y - 20, 'BATTERY DEAD', PAL.hudDim, 0.8);
          sp.destroy();
          this.loiterSprites.delete(ev.id);
        }
        break;
      }
      case 'droneDown': {
        const sp = this.loiterSprites.get(ev.id);
        sp?.destroy();
        this.loiterSprites.delete(ev.id);
        this.sparkFx.explode(30, ev.x, ev.y);
        this.smokeFx.explode(6, ev.x, ev.y);
        sfx.explosion(20);
        this.floatText(ev.x, ev.y - 24, 'DRONE DOWN', '#ffe08a', 1.1);
        break;
      }
      case 'loiterStrike': {
        const sp = this.loiterSprites.get(ev.id);
        this.loiterSprites.delete(ev.id);
        const p = ev.path;
        this.lastProjectile = p;
        const dive = sp ?? this.add.image(p[0], p[1], 'droneLoiter').setDepth(23).setScale(1.5);
        dive.setVisible(true);
        this.events.emit('radio', ev.owner === this.viewer ? 'LOITERING DRONE ENGAGING' : 'INCOMING DRONE!');
        await this.panTo(p[0], p[1] + 80, 350);
        sfx.shriek();
        const end = ev.outcome === 'hit' ? p.length - 2 : Math.floor(p.length / 2 / 2) * 2;
        await this.tween({ targets: dive, x: p[end], y: p[end + 1], duration: 420 / this.speed, ease: 'Quad.easeIn' });
        if (ev.outcome !== 'hit') {
          this.sparkFx.explode(24, dive.x, dive.y);
          this.floatText(dive.x, dive.y - 24, ev.outcome === 'shot' ? 'SHOT DOWN BY CIWS' : 'JAMMED', '#ffe08a', 1.1);
        }
        dive.destroy();
        break;
      }
      case 'jammer': {
        const v = this.views[ev.tank];
        if (v && this.canSee(ev.tank)) this.floatText(v.root.x, v.root.y - 80, ev.on ? 'JAMMER ON' : 'JAMMER OFF', '#bfe6ff', 0.9);
        break;
      }
      case 'strikeMarked': {
        const label = this.add
          .text(ev.x, 0, ev.kind === 'rod' ? 'ROD FROM GOD' : 'AIR STRIKE', { fontFamily: FONT_MONO, fontSize: '16px', color: '#ff6b5a', stroke: '#0d0f0b', strokeThickness: 4 })
          .setOrigin(0.5, 1)
          .setDepth(31);
        this.markerLabels.set(ev.player, label);
        sfx.radio();
        if (ev.player === this.viewer || (this.viewer >= 0 && !areEnemies(this.session.state, ev.player, this.viewer))) {
          this.events.emit('radio', `${ev.kind === 'rod' ? 'ROD' : 'STRIKE'} CALLED — LANDS NEXT TURN`);
        } else {
          this.events.emit('radio', `WARNING: ${ev.kind === 'rod' ? 'ORBITAL STRIKE' : 'AIR STRIKE'} MARKED — MOVE!`);
          await this.panTo(ev.x, surfaceY(this.session.state.terrain, ev.x) - 150, 700);
          await this.wait(700);
        }
        break;
      }
      case 'strikeIncoming':
        this.lastProjectile = ev.paths[Math.floor(ev.paths.length / 2)];
        this.markerLabels.get(ev.player)?.destroy();
        this.markerLabels.delete(ev.player);
        if (ev.kind === 'rod') await this.playRod(ev.x, ev.paths[0]);
        else await this.playAirstrike(ev.x, ev.paths);
        break;
      case 'mound':
        this.playMound(ev);
        await this.wait(350);
        break;
      case 'turnStart': {
        this.fast = false;
        this.tweens.timeScale = 1;
        await this.wait(350);
        this.displayTurn = ev.player;
        if (this.weather) this.weather.accelerationX = ev.wind * 6;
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
        if (this.viewer >= 0 && areEnemies(this.session.state, ev.tank, this.viewer)) this.humanKills += 1;
        this.killPath = this.lastProjectile;
        await this.playDestroyed(ev.tank);
        break;
      case 'roundEnd': {
        if (ev.winner !== null && this.killPath) await this.playKillCam(this.killPath);
        this.killPath = null;
        this.displayScores = [...ev.scores];
        await this.wait(900);
        this.roundOver = true;
        this.session.busy = true;
        const matchOver = this.session.state.phase === 'matchOver';
        let unlocks: string[] = [];
        if (matchOver && this.viewer >= 0) {
          const myTeam = this.session.state.teams[this.viewer];
          unlocks = recordMatch(ev.winner === myTeam, ev.scores[myTeam] ?? 0, this.humanKills).map((c) => c.name);
        }
        this.scene.launch('RoundEnd', { winner: ev.winner, scores: ev.scores, matchOver, unlocks });
        break;
      }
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
    this.lastPaths = s.tanks.map(() => null);
    for (const l of this.markerLabels.values()) l.destroy();
    this.markerLabels.clear();
    for (const sp of this.loiterSprites.values()) sp.destroy();
    this.loiterSprites.clear();
    for (const gh of this.ghosts) gh.destroy();
    for (const gl of this.ghostLabels) gl.destroy();
    this.ghosts = s.tanks.map((t) =>
      this.add.image(0, 0, `hull_${t.cls}_${this.session.colorIdx(t.id)}`).setOrigin(0.5, 1).setTint(0x9aa0a6).setAlpha(0).setDepth(9).setFlipX(t.facing === -1),
    );
    this.ghostLabels = s.tanks.map(() =>
      this.add.text(0, 0, 'LAST SEEN', { fontFamily: FONT_MONO, fontSize: '14px', color: '#c9cfd4', stroke: '#0d0f0b', strokeThickness: 4 }).setOrigin(0.5, 1).setDepth(31).setVisible(false),
    );
    this.displayTurn = s.turn;
    // battlefield look: sky, ridges, ground palette, weather
    const th = THEMES[s.map];
    applySky(th);
    makeRidges(this, s.map);
    ['ridgeFar', 'ridgeMid', 'ridgeNear'].forEach((k, i) => this.ridgeImgs[i]?.setTexture(k));
    this.terrainR.setTheme(th);
    this.setWeather(th.weather);
    this.terrainR.resetScorch();
    this.terrainR.drawAll(s.terrain);
    for (const t of s.tanks) {
      const root = this.add.container(t.x, t.y).setDepth(10);
      const hull = this.add.image(0, 0, `hull_${t.cls}_${this.session.colorIdx(t.id)}`).setOrigin(0.5, 1);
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
      if (t.id === this.viewer) {
        const tint = camoById(profile().camo).tint;
        hull.setTint(tint);
        turret.setTint(tint);
      }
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

  /** Slow-motion replay of the shot that won the round. */
  private async playKillCam(path: number[]): Promise<void> {
    if (path.length < 4) return;
    const cam = this.cameras.main;
    this.events.emit('killcam', true);
    await this.wait(300);
    const z0 = cam.zoom;
    cam.zoomTo(this.clampZoom(this.baseZoom * 1.45), 400 / this.speed);
    const shell = this.add.image(path[0], path[1], 'shell').setDepth(22).setScale(1.8);
    const glow = this.add.image(path[0], path[1], 'flash').setDepth(21).setTint(0xffa63d).setBlendMode(Phaser.BlendModes.ADD).setScale(0.8);
    const trail = this.add.graphics().setDepth(21);
    this.following = true;
    cam.startFollow(shell, false, 0.18, 0.18);
    const frames = path.length / 2;
    // slow motion, but never longer than ~4.5 s
    const durMs = Math.min(4500, ((frames / FPS) * 1000) / 0.4) / this.speed;
    const start = this.time.now;
    await new Promise<void>((resolve) => {
      const tick = () => {
        const f = Math.min(frames - 1, ((this.time.now - start) / durMs) * (frames - 1));
        const i = Math.floor(f);
        shell.setPosition(path[i * 2], path[i * 2 + 1]);
        glow.setPosition(shell.x, shell.y);
        const j = Math.min(frames - 1, i + 1);
        shell.setRotation(Math.atan2(path[j * 2 + 1] - path[i * 2 + 1], path[j * 2] - path[i * 2]));
        trail.clear().lineStyle((3 * DPR) / cam.zoom, 0xffd27a, 0.7).beginPath().moveTo(path[0], path[1]);
        for (let q = 0; q <= i; q += 2) trail.lineTo(path[q * 2], path[q * 2 + 1]);
        trail.strokePath();
        if (f >= frames - 1) {
          this.events.off('update', tick);
          resolve();
        }
      };
      this.events.on('update', tick);
    });
    cam.stopFollow();
    this.following = false;
    const ex = shell.x;
    const ey = shell.y;
    shell.destroy();
    glow.destroy();
    sfx.explosion(45);
    cam.flash(160, 255, 220, 160);
    this.sparkFx.explode(30, ex, ey);
    this.smokeFx.explode(10, ex, ey);
    await this.wait(1000);
    trail.destroy();
    cam.zoomTo(z0, 400 / this.speed);
    this.events.emit('killcam', false);
  }

  private setWeather(kind: 'none' | 'snow' | 'dust' | 'ash'): void {
    this.weather?.destroy();
    this.weather = undefined;
    if (kind === 'none') return;
    const cfg: Record<string, Phaser.Types.GameObjects.Particles.ParticleEmitterConfig> = {
      snow: {
        x: { min: -300, max: WORLD_W + 300 },
        y: -350,
        lifespan: 16000,
        speedY: { min: 45, max: 95 },
        speedX: { min: -25, max: 25 },
        scale: { min: 0.35, max: 0.8 },
        alpha: { start: 0.9, end: 0.6 },
        frequency: 35,
        quantity: 2,
      },
      dust: {
        x: -300,
        y: { min: -300, max: WORLD_H - 200 },
        lifespan: 22000,
        speedX: { min: 90, max: 170 },
        speedY: { min: -6, max: 6 },
        scale: { min: 0.6, max: 1.6 },
        alpha: { start: 0.22, end: 0 },
        tint: 0xe8cfa0,
        frequency: 70,
      },
      ash: {
        x: { min: -300, max: WORLD_W + 300 },
        y: -300,
        lifespan: 20000,
        speedY: { min: 20, max: 45 },
        speedX: { min: -15, max: 30 },
        scale: { min: 0.25, max: 0.55 },
        alpha: { start: 0.7, end: 0.2 },
        tint: [0x8a8580, 0x6e6a66, 0xd9743a],
        frequency: 90,
      },
    };
    this.weather = this.add.particles(0, 0, 'dot', cfg[kind]).setDepth(27);
    // pre-warm so the sky isn't empty at round start
    this.weather.fastForward(12000);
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
    const color = this.session.color(ev.tank);
    this.following = true;
    cam.startFollow(shell, false, 0.12, 0.12);
    const frames = path.length / 2;
    const durMs = (((frames - 1) / FPS) * 1000) / PLAYBACK / this.speed;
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
    this.lastProjectile = path;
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
  private async playCluster(tank: number, paths: number[][], texture = 'shell'): Promise<void> {
    this.lastProjectile = paths[Math.floor(paths.length / 2)];
    const cam = this.cameras.main;
    const px = DPR / cam.zoom;
    const color = this.session.color(tank);
    sfx.chute();
    const shells = paths.map((p) => this.add.image(p[0], p[1], texture).setDepth(22).setScale(Math.max(0.8, (7 * px) / 7)));
    const focus = this.add.zone(paths[0][0], paths[0][1], 1, 1);
    this.following = true;
    cam.startFollow(focus, false, 0.15, 0.15);
    const maxFrames = Math.max(...paths.map((p) => p.length / 2));
    const durMs = (((maxFrames - 1) / FPS) * 1000) / PLAYBACK / this.speed;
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
      .text(x, y, s, { fontFamily: FONT_MONO, fontSize: `${Math.round(((24 * scale * textScale()) / this.cameras.main.zoom) * DPR)}px`, color, stroke: '#111', strokeThickness: 5 })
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
    this.stepDrone();
    this.drawFog(sw);
    for (const t of s.tanks) {
      const v = this.views[t.id];
      if (!v) continue;
      const seen = this.canSee(t.id);
      v.root.setVisible(seen || v.wreck);
      if (!seen && !v.wreck) {
        v.hint.setVisible(false);
        continue;
      }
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
      const showHint = s.phase === 'aiming' && !this.session.busy && !this.session.isAi(s.turn) && areEnemies(s, t.id, s.turn) && !v.wreck && this.cameras.main.zoom > this.baseZoom * 0.7; // zoomed out, labels would pile up
      v.hint.setVisible(showHint);
      if (showHint) {
        const cls = TANK_CLASSES[t.cls];
        const facingMe = t.facing * (me.x - t.x) > 0;
        const fs = Math.round(((15 * textScale()) / this.cameras.main.zoom) * DPR);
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
      g.fillStyle(this.session.color(t.id), 1).fillRect(bx, by - 3 - sw, 8, 2);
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
        g.fillStyle(this.session.color(t.id), own ? 0.55 : 0.3);
        // an enemy's trail starts 30% in, so it doesn't point straight back at a hidden tank
        const start = this.viewer < 0 || !areEnemies(s, t.id, this.viewer) ? 0 : Math.floor((p.length / 2) * 0.3);
        for (let i = start; i < p.length / 2; i += 4) g.fillCircle(p[i * 2], p[i * 2 + 1], 2.2 * sw);
      }
    }
    this.drawPreview();
  }

  private drawPreview(): void {
    const s = this.session.state;
    const g = this.preview;
    g.clear();
    if (this.session.busy || s.phase !== 'aiming' || this.session.isAi(s.turn) || this.targeting || this.droneMode) return;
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
    await this.wait(sess.state.tanks.length > 2 ? 350 : 700);
    const jam = planJammer(sess.state, diff);
    if (jam) {
      sess.send(jam);
      await this.queue;
      sess.busy = true;
    }
    const shield = planShield(sess.state, diff);
    if (shield) {
      sess.send(shield);
      await this.queue;
      sess.busy = true;
    }
    const recon = planRecon(sess.state, diff);
    if (recon) {
      sess.send(recon);
      await this.queue;
      sess.busy = true;
    }
    const strike = planStrike(sess.state, diff);
    if (strike) {
      sess.send(strike);
      return;
    }
    const droneAttack = planDroneAttack(sess.state, diff);
    if (droneAttack) {
      sess.send(droneAttack);
      return;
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

  // ---------------------------------------------------------------------------------------
  // Fog of war

  /** Can the person on this device see tank `id` right now? */
  canSee(id: number): boolean {
    const s = this.session.state;
    const t = s.tanks[id];
    if (!t || this.viewer < 0 || id === this.viewer) return true;
    if (this.droneMode && this.droneMode.d.revealed.includes(id)) return true;
    return isVisible(s, this.viewer, t);
  }

  private drawFog(sw: number): void {
    const s = this.session.state;
    const g = this.fogG;
    g.clear();
    const t = this.time.now;
    if (this.viewer >= 0) {
      const me = s.tanks[this.viewer];
      const mv = this.views[this.viewer];
      if (me && mv && !mv.wreck) {
        // dashed sight ring
        const r = TANK_CLASSES[me.cls].sight;
        g.lineStyle(2 * sw, 0xdfe2cc, 0.22);
        for (let a = 0; a < 64; a += 2) {
          const a0 = (a / 64) * Math.PI * 2;
          const a1 = ((a + 1) / 64) * Math.PI * 2;
          g.beginPath();
          g.arc(mv.root.x, mv.root.y - 12, r, a0, a1);
          g.strokePath();
        }
      }
      s.tanks.forEach((e) => {
        if (!areEnemies(s, e.id, this.viewer)) return;
        const intel = s.intel[this.viewer]?.[e.id];
        const gh = this.ghosts[e.id];
        const gl = this.ghostLabels[e.id];
        const hidden = !this.canSee(e.id) && e.alive;
        // ghost at last sighting, fading over two of your turns
        if (gh && gl) {
          if (hidden && intel?.lastSeen) {
            const age = s.turnNumber - intel.lastSeen.turn;
            const a = Math.max(0, 0.55 - age * 0.12);
            gh.setPosition(intel.lastSeen.x, intel.lastSeen.y).setAlpha(a);
            gl.setVisible(a > 0.05).setPosition(intel.lastSeen.x, intel.lastSeen.y - 30).setAlpha(a * 1.6);
            gl.setFontSize(Math.round((14 / this.cameras.main.zoom) * DPR));
          } else {
            gh.setAlpha(0);
            gl.setVisible(false);
          }
        }
        // radar blip
        if (hidden && intel?.radar) {
          const pulse = 0.5 + 0.5 * Math.sin(t / 260);
          g.fillStyle(PAL.amberHex, 0.08 + 0.1 * pulse).fillCircle(intel.radar.x, intel.radar.y - 10, intel.radar.r);
          g.lineStyle(2 * sw, PAL.amberHex, 0.5 + 0.3 * pulse).strokeCircle(intel.radar.x, intel.radar.y - 10, intel.radar.r);
          g.fillStyle(PAL.amberHex, 0.9).fillCircle(intel.radar.x, intel.radar.y - 10, 3 * sw);
        }
      });
    }
    // jammer bubbles (visible when you can see the tank)
    for (const tk of s.tanks) {
      if (!tk.alive || !this.canSee(tk.id)) continue;
      const jr = jammerRadius(tk);
      if (jr <= 0) continue;
      const v = this.views[tk.id];
      if (!v) continue;
      const pulse = 0.5 + 0.5 * Math.sin(t / 300 + tk.id);
      g.lineStyle(2 * sw, 0x7fc8ff, tk.jammerOn ? 0.25 + 0.25 * pulse : 0.12);
      g.strokeCircle(v.root.x, v.root.y - 12, jr);
    }
    // parked loitering drones: owners always see theirs; enemies only within sight
    for (const l of s.loiterers) {
      const sp = this.loiterSprites.get(l.id);
      if (!sp) continue;
      const seen = this.viewer < 0 || l.owner === this.viewer || inSight(s, this.viewer, l.x, l.y);
      sp.setVisible(seen).setPosition(l.x + Math.sin(t / 400 + l.id) * 10, l.y + Math.cos(t / 300 + l.id) * 4);
      if (seen) g.lineStyle(1.5 * sw, l.owner === this.viewer ? 0xffd36a : 0xff6b5a, 0.35).strokeCircle(l.x, l.y, 120);
    }
    // fire-support markers (visible to everyone)
    for (const p of s.pending) {
      const gy = surfaceY(s.terrain, p.x);
      const pulse = 0.5 + 0.5 * Math.sin(t / 120);
      g.lineStyle(2 * sw, 0xff3b2f, 0.35 + 0.4 * pulse).lineBetween(p.x, gy - 900, p.x, gy);
      g.lineStyle(2 * sw, 0xff3b2f, 0.8).strokeCircle(p.x, gy - 2, p.kind === 'rod' ? 26 : 100);
      g.fillStyle(0xff3b2f, 0.9).fillCircle(p.x, gy - 2, 4 * sw);
      const label = this.markerLabels.get(p.player);
      label?.setPosition(p.x, gy - 110).setFontSize(Math.round((16 / this.cameras.main.zoom) * DPR));
    }
    // target being picked
    if (this.targeting && this.targeting.x !== null) {
      const x = this.targeting.x;
      const gy = surfaceY(s.terrain, x);
      g.lineStyle(3 * sw, PAL.amberHex, 0.9).lineBetween(x, gy - 900, x, gy);
      g.lineStyle(3 * sw, PAL.amberHex, 1).strokeCircle(x, gy - 2, this.targeting.kind === 'rod' ? 26 : 100);
    }
    // the drone's reveal radius while flying
    if (this.droneMode) {
      const d = this.droneMode.d;
      g.lineStyle(2 * sw, 0xbfe6ff, 0.35).strokeCircle(d.x, d.y, DRONE_REVEAL);
    }
  }

  private async playScan(revealed: number[]): Promise<void> {
    const cam = this.cameras.main;
    const s = this.session.state;
    sfx.ping();
    this.events.emit('scanFx');
    const z0 = cam.zoom;
    cam.pan(WORLD_W / 2, WORLD_H * 0.55, 500 / this.speed, 'Sine.easeInOut');
    cam.zoomTo(this.clampZoom(0), 500 / this.speed);
    await this.wait(1300);
    const g = this.add.graphics().setDepth(32);
    const sw = DPR / cam.zoom;
    const labels: Phaser.GameObjects.Text[] = [];
    for (const id of revealed) {
      const t = s.tanks[id];
      g.lineStyle(3 * sw, 0x7dff9a, 1).strokeRect(t.x - 40, t.y - 50, 80, 60);
      labels.push(
        this.add
          .text(t.x, t.y - 56, 'CONTACT', { fontFamily: FONT_MONO, fontSize: `${Math.round((16 / cam.zoom) * DPR)}px`, color: '#7dff9a', stroke: '#0d0f0b', strokeThickness: 4 })
          .setOrigin(0.5, 1)
          .setDepth(32),
      );
    }
    await this.wait(1400);
    g.destroy();
    for (const l of labels) l.destroy();
    cam.zoomTo(z0, 500 / this.speed);
    await this.focusCurrent(500);
  }

  private async playDroneReplay(tank: number, path: number[], revealed: number[], kind: DroneKind = 'recon'): Promise<void> {
    const cam = this.cameras.main;
    const sprite = this.add.image(path[0], path[1], DRONE_TEX[kind]).setDepth(23).setScale(1.4);
    if (kind !== 'recon') this.events.emit('radio', tank === this.viewer ? `${DRONES[kind].name.toUpperCase()} AWAY` : `ENEMY ${DRONES[kind].name.toUpperCase()} INBOUND`);
    this.following = true;
    cam.startFollow(sprite, false, 0.15, 0.15);
    const frames = path.length / 2;
    const durMs = ((frames / FPS) * 1000) / this.speed;
    const start = this.time.now;
    await new Promise<void>((resolve) => {
      const tick = () => {
        const f = Math.min(frames - 1, Math.floor(((this.time.now - start) / durMs) * frames));
        sprite.setPosition(path[f * 2], path[f * 2 + 1] + Math.sin(this.time.now / 90) * 1.5);
        if (f % 10 === 0) sfx.droneWhir();
        if (f >= frames - 1) {
          this.events.off('update', tick);
          resolve();
        }
      };
      this.events.on('update', tick);
    });
    cam.stopFollow();
    this.following = false;
    this.smokeFx.explode(4, sprite.x, sprite.y);
    sprite.destroy();
    if (this.viewer >= 0 && areEnemies(this.session.state, tank, this.viewer) && revealed.includes(this.viewer)) this.events.emit('radio', 'ENEMY DRONE HAS SPOTTED YOU');
  }

  private async playAirstrike(x: number, paths: number[][]): Promise<void> {
    const s = this.session.state;
    const cam = this.cameras.main;
    const gy = surfaceY(s.terrain, x);
    this.events.emit('radio', 'STRIKE INBOUND');
    sfx.siren();
    await this.panTo(x, gy - 160, 600);
    await this.wait(500);
    const dir = x < WORLD_W / 2 ? 1 : -1;
    const jetY = gy - 300;
    const jet = this.add.image(x - dir * 1100, jetY, 'jet').setDepth(24).setFlipX(dir < 0).setScale(2.2);
    const shadow = this.add.ellipse(jet.x, gy, 150, 14, 0x000000, 0.3).setDepth(8);
    sfx.jet();
    const flyMs = 1700 / this.speed;
    this.tweens.add({
      targets: jet,
      x: x + dir * 1100,
      duration: flyMs,
      ease: 'Linear',
      onUpdate: () => shadow.setPosition(jet.x, surfaceY(s.terrain, Math.max(0, Math.min(WORLD_W - 1, jet.x)))),
      onComplete: () => {
        jet.destroy();
        shadow.destroy();
      },
    });
    cam.shake(flyMs, 0.002);
    await this.wait(1700 / 2 - 150);
    // release the bombs as the jet passes overhead
    const drops = paths.map((p, i) => {
      const end = p.length - 2;
      const b = this.add.image(p[0] - dir * 40, jetY, 'bomb').setDepth(23).setRotation(Math.PI / 2).setScale(1.4);
      sfx.whistle(i * 0.09);
      return this.tween({ targets: b, x: p[end], y: p[end + 1], delay: (i * 90) / this.speed, duration: 520 / this.speed, ease: 'Quad.easeIn' }).then(() => b.destroy());
    });
    await Promise.all(drops);
  }

  private async playRod(x: number, path: number[]): Promise<void> {
    const cam = this.cameras.main;
    const end = path.length - 2;
    const ix = path[end];
    const iy = path[end + 1];
    this.events.emit('radio', 'ORBITAL STRIKE');
    await this.panTo(ix, iy - 200, 600);
    await this.wait(400);
    sfx.shriek();
    const top = cam.worldView.y - 80;
    const rod = this.add.image(ix, top, 'rod').setOrigin(0.5, 1).setDepth(26).setScale(2.5, 4);
    const glow = this.add.image(ix, top, 'flash').setDepth(25).setTint(0xcfe8ff).setBlendMode(Phaser.BlendModes.ADD).setScale(1.6);
    await this.tween({
      targets: rod,
      y: iy,
      duration: 520 / this.speed,
      ease: 'Quad.easeIn',
      onUpdate: () => glow.setPosition(ix, rod.y - 20),
    });
    rod.destroy();
    glow.destroy();
    cam.flash(300, 255, 255, 255);
    await this.wait(260);
    sfx.deepBoom();
    cam.shake(700, 0.022);
    for (let k = 0; k < 6; k++) this.dustFx.explode(14, ix, iy - k * 30);
    this.smokeFx.explode(18, ix, iy - 20);
    this.sparkFx.explode(40, ix, iy);
    void x;
  }

  // ---------------------------------------------------------------------------------------
  // Recon drone (player-steered)

  /** Can the current player launch this kind of drone right now? */
  canLaunch(kind: DroneKind): boolean {
    const s = this.session.state;
    const me = s.tanks[s.turn];
    if (me.items[DRONES[kind].item] <= 0) return false;
    if (kind === 'recon' && me.usedDroneThisTurn) return false;
    if (kind === 'loiter' && s.loiterers.filter((l) => l.owner === me.id).length >= LOITER_CAP) return false;
    return true;
  }

  startDroneMode(kind: DroneKind = 'recon'): void {
    const s = this.session.state;
    const me = s.tanks[s.turn];
    if (this.droneMode || !this.canLaunch(kind)) return;
    this.session.busy = true;
    const d = startDrone(me, kind);
    const sprite = this.add.image(d.x, d.y, DRONE_TEX[kind]).setDepth(23).setScale(1.6);
    let fx = false;
    const cam = this.cameras.main;
    if (this.game.renderer.type === Phaser.WEBGL && cam.postFX) {
      // thermal-camera look: monochrome, punchy contrast
      const cm = cam.postFX.addColorMatrix();
      cm.grayscale(1);
      cm.contrast(0.35, true);
      fx = true;
    }
    // Chance rolls (enemy jammer/CIWS) use a copy of the match RNG so the replay matches exactly.
    this.droneMode = { d, inputs: [], drops: [], rng: new Rng(s.rng.state), sprite, acc: 0, fx };
    this.droneSteer = null;
    this.dropRequested = false;
    this.following = true;
    cam.startFollow(sprite, false, 0.2, 0.2);
    cam.zoomTo(this.clampZoom(this.baseZoom * (kind === 'recon' ? 1.1 : 0.9)), 300);
    sfx.droneWhir();
  }

  /** Fixed 60 Hz steps, independent of the display's refresh rate. */
  private stepDrone(): void {
    const m = this.droneMode;
    if (!m) return;
    const s = this.session.state;
    const me = s.tanks[s.turn];
    m.acc += Math.min(100, this.game.loop.delta);
    while (m.acc >= 1000 / FPS && !m.d.ended) {
      m.acc -= 1000 / FPS;
      let ix = 0;
      let iy = 0;
      if (this.droneSteer) {
        const dx = this.droneSteer.x - m.d.x;
        const dy = this.droneSteer.y - m.d.y;
        const len = Math.hypot(dx, dy);
        if (len > 4) {
          const k = Math.min(1, len / 60) * 10;
          ix = Math.round((dx / len) * k);
          iy = Math.round((dy / len) * k);
        }
      }
      let drop = false;
      if (this.dropRequested) {
        this.dropRequested = false;
        if (m.d.kind === 'bomber' && m.d.bombs.length < 2) {
          drop = true;
          m.drops.push(m.d.frame);
          sfx.whistle();
        }
      }
      m.inputs.push(ix, iy);
      droneStep(s, me, m.d, ix, iy, m.rng, drop);
      if (m.d.frame % 12 === 0) sfx.droneWhir();
    }
    m.sprite.setPosition(m.d.x, m.d.y + Math.sin(this.time.now / 90) * 1.5);
    if (m.d.ended) this.endDroneMode();
  }

  /** Battery (0..1), signal (0..1) and kind for the drone HUD. */
  droneStatus(): { battery: number; signal: number; kind: DroneKind; bombsLeft: number; jammed: boolean } | null {
    const m = this.droneMode;
    if (!m) return null;
    const me = this.session.state.tanks[this.session.state.turn];
    const def = DRONES[m.d.kind];
    const dist = Math.hypot(m.d.x - me.x, m.d.y - me.y);
    const range = def.range * TANK_CLASSES[me.cls].droneRangeMult;
    return {
      battery: 1 - m.d.frame / def.frames,
      signal: Math.max(0, 1 - dist / range),
      kind: m.d.kind,
      bombsLeft: 2 - m.d.bombs.length,
      jammed: m.d.jammed,
    };
  }

  endDroneMode(): void {
    const m = this.droneMode;
    if (!m) return;
    this.droneMode = null;
    this.droneSteer = null;
    const cam = this.cameras.main;
    cam.stopFollow();
    this.following = false;
    if (m.fx) cam.postFX.clear();
    const kind = m.d.kind;
    if (m.d.ended === 'crash') {
      this.sparkFx.explode(16, m.d.x, m.d.y);
      sfx.thud();
    }
    const msg: Record<string, string> = {
      crash: 'DRONE LOST',
      signal: 'SIGNAL LOST',
      battery: kind === 'loiter' ? 'PARKED' : 'BATTERY DEAD',
      hit: '',
      shot: '',
      jammed: '',
    };
    const text = m.d.ended ? msg[m.d.ended] ?? '' : kind === 'loiter' ? '' : kind === 'recon' ? 'DRONE RECOVERED' : 'ABORTED';
    if (text) this.floatText(m.d.x, m.d.y - 20, text, '#bfe6ff', 0.9);
    m.sprite.destroy();
    this.localDrone = true;
    cam.zoomTo(this.clampZoom(this.baseZoom), 300);
    const major = DRONES[kind].major;
    if (!major) {
      this.session.send({ t: 'drone', kind, inputs: m.inputs, drops: m.drops });
      void this.focusCurrent(400);
      if (this.session.state.phase === 'aiming' && !this.session.isAi(this.session.state.turn)) this.session.busy = false;
    } else {
      // attack drones end the turn: their results play out as normal events
      this.session.busy = false;
      this.session.send({ t: 'drone', kind, inputs: m.inputs, drops: m.drops });
    }
  }

  // ---------------------------------------------------------------------------------------
  // Fire-support targeting

  startTargeting(kind: StrikeKind): void {
    this.targeting = { kind, x: null };
    this.session.busy = true;
    const cam = this.cameras.main;
    cam.zoomTo(this.clampZoom(0), 400);
    cam.pan(WORLD_W / 2, WORLD_H * 0.55, 400, 'Sine.easeInOut');
  }

  setTarget(screenX: number, screenY: number): void {
    if (!this.targeting) return;
    const p = this.cameras.main.getWorldPoint(screenX, screenY);
    this.targeting.x = Math.max(20, Math.min(WORLD_W - 20, Math.round(p.x)));
    sfx.click();
  }

  endTargeting(confirm: boolean): void {
    const tg = this.targeting;
    if (!tg) return;
    this.targeting = null;
    this.cameras.main.zoomTo(this.clampZoom(this.baseZoom), 400);
    if (confirm && tg.x !== null) {
      this.session.busy = false;
      this.session.send({ t: 'callStrike', kind: tg.kind, x: tg.x });
    } else {
      void this.focusCurrent(400).then(() => (this.session.busy = false));
    }
  }

  /** HP as currently displayed (lags the sim while a shot is being animated). */
  displayHp(id: number): number {
    return this.views[id]?.hp ?? this.session.state.tanks[id].hp;
  }
}
