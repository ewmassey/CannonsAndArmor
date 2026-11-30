import Phaser from 'phaser';
import { CLASS_ORDER, DIFFICULTIES, Difficulty, MAPS, MAP_ORDER, MapId, TANK_CLASSES, TankClassId } from '../../sim';
import { CAMOS, camoById, profile, saveProfile, textScale, unlockedCamos } from '../profile';
import { Session } from '../session';
import { DPR, FONT_HEAD, FONT_MONO, PAL, TEAM_NAMES, loadPref, savePref } from '../style';
import { Button } from '../ui';
import { THEMES, applySky } from '../themes';
import { makeRidges } from '../textures';
import { isMuted, setMuted, unlockAudio } from '../sfx';


type Mode = '1v1' | 'ffa3' | 'ffa4' | '2v2';
const MODES: Mode[] = ['1v1', 'ffa3', 'ffa4', '2v2'];
const MODE_INFO: Record<Mode, { label: string; tanks: number; teams?: number[]; foes: string }> = {
  '1v1': { label: '1 VS 1', tanks: 2, foes: 'ENEMY AI · BRAVO' },
  ffa3: { label: 'FREE-FOR-ALL · 3', tanks: 3, foes: '2 ENEMY AI' },
  ffa4: { label: 'FREE-FOR-ALL · 4', tanks: 4, foes: '3 ENEMY AI' },
  // you + AI ally (CHARLIE) vs BRAVO + DELTA
  '2v2': { label: '2 VS 2 (AI ALLY)', tanks: 4, teams: [0, 1, 0, 1], foes: '2 ENEMY AI' },
};

const HOW_TO = [
  'You command ALPHA (blue) against the AI (orange). Win 2 rounds.',
  '',
  'AIM: drag on the battlefield (direction = angle, length = power).',
  'DRIVE: hold ◀ ▶.  SHOP before each round with credits you earn.',
  'ARMOR: hit the REAR or come down on the ROOF. Shallow hits RICOCHET.',
  'FOG: enemies outside your sight ring are hidden. Firing reveals you.',
  'RECON: scan, drones and radar find hidden enemies.',
  'DRONES: kamikaze, bomber and loiter drones; jammers and CIWS stop them.',
  'FIRE SUPPORT: mark an Air Strike or Rod from God; it lands next turn.',
  'Tap during an animation to speed it up.',
];

export class MenuScene extends Phaser.Scene {
  private classes: [TankClassId, TankClassId] = ['bulwark', 'jackal'];
  private difficulty: Difficulty = 'regular';
  private map: MapId | 'random' = 'random';
  private mode: Mode = '1v1';
  private settings?: Phaser.GameObjects.Container;
  private objs: Phaser.GameObjects.GameObject[] = [];
  private help?: Phaser.GameObjects.Container;

  constructor() {
    super('Menu');
  }

  create(): void {
    applySky(THEMES.ridgeline);
    makeRidges(this, 'ridgeline');
    try {
      const d = localStorage.getItem('cna:difficulty') as Difficulty | null;
      if (d && DIFFICULTIES.includes(d)) this.difficulty = d;
      const md = localStorage.getItem('cna:mode') as Mode | null;
      if (md && MODES.includes(md)) this.mode = md;
      const m = localStorage.getItem('cna:map') as MapId | 'random' | null;
      if (m && (m === 'random' || MAP_ORDER.includes(m))) this.map = m;
    } catch {
      /* no storage */
    }
    setMuted(loadPref('muted', false));
    this.build();
    this.scale.on('resize', this.build, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.build, this));
    this.input.keyboard?.on('keydown-ENTER', () => this.start());
  }

  private build(): void {
    for (const o of this.objs) o.destroy();
    this.objs = [];
    this.help?.destroy();
    this.help = undefined;
    this.settings?.destroy();
    this.settings = undefined;
    const W = this.scale.width;
    const H = this.scale.height;
    const u = DPR * Math.max(0.75, Math.min(1.5, Math.min(W, H) / DPR / 420)) * Math.min(1.12, textScale());
    const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (this.objs.push(o), o);

    // Backdrop: ridges over the CSS sky.
    add(this.add.image(W / 2, H * 0.98, 'ridgeFar').setOrigin(0.5, 1).setDisplaySize(W * 1.4, H * 0.7));
    add(this.add.image(W / 2, H * 1.02, 'ridgeMid').setOrigin(0.5, 1).setDisplaySize(W * 1.3, H * 0.6));
    add(this.add.image(W / 2, H * 1.06, 'ridgeNear').setOrigin(0.5, 1).setDisplaySize(W * 1.2, H * 0.55));
    add(this.add.rectangle(0, 0, W, H, 0x0e110c, 0.45).setOrigin(0));

    const title = add(
      this.add
        .text(W / 2, H * 0.12, 'CANNONS & ARMOR', {
          fontFamily: FONT_HEAD,
          fontSize: `${Math.round(44 * u)}px`,
          color: '#e6e2c8',
          stroke: '#1a1d16',
          strokeThickness: 6 * u,
        })
        .setOrigin(0.5),
    );
    if (title.width > W * 0.92) title.setScale((W * 0.92) / title.width);
    const portrait = H > W;
    add(
      this.add
        .text(W / 2, title.y + 34 * u, 'TACTICAL TANK ARTILLERY', {
          fontFamily: FONT_MONO,
          fontSize: `${Math.round(12 * u)}px`,
          color: PAL.amber,
          letterSpacing: 3 * u,
        } as Phaser.Types.GameObjects.Text.TextStyle)
        .setOrigin(0.5),
    );

    // Player loadouts.
    const rowY = portrait ? H * 0.3 : H * 0.36;
    const colGap = Math.min(W * 0.24, 200 * u);
    const colW = Math.min(170 * u, W / 2 - 24 * u);
    for (const p of [0, 1]) {
      const x = W / 2 + (p === 0 ? -colGap : colGap);
      add(
        this.add
          .text(x, rowY - 40 * u, p === 0 ? `YOU · ${TEAM_NAMES[p]}` : this.mode === '1v1' ? `ENEMY AI · ${TEAM_NAMES[p]}` : MODE_INFO[this.mode].foes, {
            fontFamily: FONT_MONO,
            fontSize: `${Math.round(13 * u)}px`,
            color: PAL.teamCss[p],
          })
          .setOrigin(0.5),
      );
      const cls = TANK_CLASSES[this.classes[p]];
      const randomFoes = p === 1 && this.mode !== '1v1';
      const btn = add(
        new Button(this, x, rowY, {
          w: colW,
          h: 46 * u,
          label: randomFoes ? 'RANDOM' : `◀  ${cls.name.toUpperCase()}  ▶`,
          size: Math.round(19 * u),
          onClick: () => {
            if (randomFoes) return;
            const i = CLASS_ORDER.indexOf(this.classes[p]);
            this.classes[p] = CLASS_ORDER[(i + 1) % CLASS_ORDER.length];
            this.build();
          },
        }),
      );
      const flip = p === 1;
      const k = 1.6 * u;
      const ty = rowY + 56 * u;
      if (randomFoes) {
        add(this.add.text(x, ty + 2 * k, '?  ?  ?', { fontFamily: FONT_HEAD, fontSize: `${Math.round(26 * u)}px`, color: PAL.hudDim }).setOrigin(0.5, 1));
      }
      if (!randomFoes) add(this.add.image(x, ty - 17 * k, cls.id === 'longbow' ? 'barrel_long' : 'barrel').setOrigin(0, 0.5).setScale(k).setRotation(flip ? -Math.PI + 0.5 : -0.5));
      const tint = p === 0 ? camoById(profile().camo).tint : 0xffffff;
      if (!randomFoes) add(this.add.image(x - (flip ? -1 : 1) * k, ty - 12 * k, `turret_${cls.id}`).setOrigin(0.5, 1).setScale(k).setFlipX(flip).setTint(tint));
      if (!randomFoes) add(this.add.image(x, ty, `hull_${cls.id}_${p}`).setOrigin(0.5, 1).setScale(k).setFlipX(flip).setTint(tint));
      if (p === 0) {
        const camo = camoById(profile().camo);
        const next = CAMOS.find((c) => c.unlock > profile().stats.wins);
        add(
          new Button(this, x, btn.y + 112 * u, {
            w: colW,
            h: 34 * u,
            label: `CAMO: ${camo.name.toUpperCase()}`,
            size: Math.round(13 * u),
            font: FONT_MONO,
            onClick: () => {
              const list = unlockedCamos();
              const i = list.findIndex((c) => c.id === profile().camo);
              profile().camo = list[(i + 1) % list.length].id;
              saveProfile();
              this.build();
            },
          }),
        );
        if (next) {
          add(
            this.add
              .text(x, btn.y + 136 * u, `${next.name.toUpperCase()} UNLOCKS AT ${next.unlock} WIN${next.unlock > 1 ? 'S' : ''}`, {
                fontFamily: FONT_MONO,
                fontSize: `${Math.round(10 * u)}px`,
                color: PAL.hudDim,
              })
              .setOrigin(0.5, 0),
          );
        }
      }
      if (p === 1) {
        add(
          new Button(this, x, btn.y + 112 * u, {
            w: colW,
            h: 34 * u,
            label: `AI: ${this.difficulty.toUpperCase()}`,
            size: Math.round(14 * u),
            font: FONT_MONO,
            onClick: () => {
              const i = DIFFICULTIES.indexOf(this.difficulty);
              this.difficulty = DIFFICULTIES[(i + 1) % DIFFICULTIES.length];
              try {
                localStorage.setItem('cna:difficulty', this.difficulty);
              } catch {
                /* no storage */
              }
              this.build();
            },
          }),
        );
      }
      add(
        this.add
          .text(x, btn.y + 80 * u, randomFoes ? 'MYSTERY TANKS' : `${cls.role.toUpperCase()} · HP ${cls.hp}`, {
            fontFamily: FONT_MONO,
            fontSize: `${Math.round(11 * u)}px`,
            color: PAL.hudDim,
          })
          .setOrigin(0.5),
      );
    }

    const mapLabel = this.map === 'random' ? 'RANDOM' : MAPS[this.map].name.toUpperCase();
    add(
      new Button(this, W / 2, portrait ? rowY + 178 * u : rowY + 112 * u, {
        w: portrait ? Math.min(300 * u, W - 40 * u) : Math.min(190 * u, colGap * 2 - 180 * u),
        h: portrait ? 42 * u : 34 * u,
        label: `MAP: ${mapLabel}`,
        size: Math.round((portrait ? 15 : 12) * u),
        font: FONT_MONO,
        onClick: () => {
          const opts: (MapId | 'random')[] = ['random', ...MAP_ORDER];
          this.map = opts[(opts.indexOf(this.map) + 1) % opts.length];
          try {
            localStorage.setItem('cna:map', this.map);
          } catch {
            /* no storage */
          }
          this.build();
        },
      }),
    );
    add(
      new Button(this, W / 2, portrait ? rowY + 228 * u : rowY, {
        w: portrait ? Math.min(300 * u, W - 40 * u) : Math.min(190 * u, colGap * 2 - 180 * u),
        h: portrait ? 42 * u : 46 * u,
        label: `MODE: ${MODE_INFO[this.mode].label}`,
        size: Math.round((portrait ? 15 : 12) * u),
        font: FONT_MONO,
        stroke: PAL.amberHex,
        onClick: () => {
          this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length];
          try {
            localStorage.setItem('cna:mode', this.mode);
          } catch {
            /* no storage */
          }
          this.build();
        },
      }),
    );
    const deployY = portrait ? Math.max(H * 0.7, rowY + 300 * u) : Math.max(H * 0.74, rowY + 180 * u);
    add(
      new Button(this, W / 2, deployY, {
        w: 240 * u,
        h: 58 * u,
        label: 'DEPLOY',
        size: Math.round(28 * u),
        stroke: PAL.amberHex,
        onClick: () => this.start(),
      }),
    );

    const smallY = deployY + 56 * u;
    const sw = 120 * u;
    const opts: { label: string; fn: () => void }[] = [
      { label: 'HOW TO PLAY', fn: () => this.showHelp(u) },
      { label: 'SETTINGS', fn: () => this.showSettings(u) },
      { label: 'ONLINE: SOON', fn: () => {} },
    ];
    const totalW = opts.length * sw + (opts.length - 1) * 10 * u;
    opts.forEach((o, i) => {
      add(
        new Button(this, W / 2 - totalW / 2 + sw / 2 + i * (sw + 10 * u), smallY, {
          w: sw,
          h: 34 * u,
          label: o.label,
          size: Math.round(12 * u),
          font: FONT_MONO,
          onClick: o.fn,
        }).setEnabled(o.label !== 'ONLINE: SOON'),
      );
    });

    add(
      this.add
        .text(W - 10 * u, H - 8 * u, 'v0.4', { fontFamily: FONT_MONO, fontSize: `${Math.round(10 * u)}px`, color: PAL.hudDim })
        .setOrigin(1, 1),
    );
    const st = profile().stats;
    add(
      this.add
        .text(10 * u, H - 8 * u, `CAREER  ${st.wins}W · ${st.losses}L · ${st.kills} KILLS`, {
          fontFamily: FONT_MONO,
          fontSize: `${Math.round(12 * u)}px`,
          color: PAL.hudText,
        })
        .setOrigin(0, 1),
    );
  }

  private showHelp(u: number): void {
    const W = this.scale.width;
    const H = this.scale.height;
    const c = this.add.container(0, 0);
    const shade = this.add.rectangle(0, 0, W, H, 0x0b0d09, 0.92).setOrigin(0).setInteractive();
    const txt = this.add
      .text(W / 2, H / 2 - 20 * u, HOW_TO.join('\n'), {
        fontFamily: FONT_MONO,
        fontSize: `${Math.round(13 * u)}px`,
        color: PAL.hudText,
        lineSpacing: 5 * u,
        wordWrap: { width: W - 40 * u },
      })
      .setOrigin(0.5);
    const close = new Button(this, W / 2, Math.min(H - 36 * u, txt.y + txt.height / 2 + 40 * u), {
      w: 160 * u,
      h: 42 * u,
      label: 'GOT IT',
      onClick: () => c.destroy(),
    });
    c.add([shade, txt, close]);
    this.help = c;
  }

  private showSettings(u: number): void {
    const W = this.scale.width;
    const H = this.scale.height;
    const c = this.add.container(0, 0);
    const shade = this.add.rectangle(0, 0, W, H, 0x0b0d09, 0.94).setOrigin(0).setInteractive();
    c.add(shade);
    c.add(this.add.text(W / 2, H * 0.18, 'SETTINGS', { fontFamily: FONT_HEAD, fontSize: `${Math.round(30 * u)}px`, color: PAL.hudText }).setOrigin(0.5));
    const pr = profile();
    const rows: { label: string; fn: () => void }[] = [
      {
        label: `SOUND: ${isMuted() ? 'OFF' : 'ON'}`,
        fn: () => {
          setMuted(!isMuted());
          savePref('muted', isMuted());
        },
      },
      {
        label: `LARGE TEXT: ${pr.bigText ? 'ON' : 'OFF'}`,
        fn: () => {
          pr.bigText = !pr.bigText;
          saveProfile();
        },
      },
      {
        label: `REDUCE SCREEN SHAKE: ${pr.reduceShake ? 'ON' : 'OFF'}`,
        fn: () => {
          pr.reduceShake = !pr.reduceShake;
          saveProfile();
        },
      },
    ];
    if (this.scale.fullscreen.available) {
      rows.push({ label: 'FULLSCREEN', fn: () => (this.scale.isFullscreen ? this.scale.stopFullscreen() : this.scale.startFullscreen()) });
    }
    rows.forEach((r, i) => {
      c.add(
        new Button(this, W / 2, H * 0.32 + i * 58 * u, {
          w: 340 * u,
          h: 46 * u,
          label: r.label,
          size: Math.round(16 * u),
          font: FONT_MONO,
          onClick: () => {
            r.fn();
            this.time.delayedCall(0, () => {
              this.build();
              this.showSettings(DPR * Math.max(0.75, Math.min(1.5, Math.min(W, H) / DPR / 420)) * Math.min(1.12, textScale()));
            });
          },
        }),
      );
    });
    c.add(
      new Button(this, W / 2, H * 0.32 + rows.length * 58 * u + 16 * u, {
        w: 180 * u,
        h: 46 * u,
        label: 'DONE',
        stroke: PAL.amberHex,
        onClick: () => this.time.delayedCall(0, () => this.build()),
      }),
    );
    this.settings = c;
  }

  private start(): void {
    unlockAudio();
    const info = MODE_INFO[this.mode];
    const pick = () => CLASS_ORDER[Math.floor(Math.random() * CLASS_ORDER.length)];
    const classes: TankClassId[] = [this.classes[0], ...Array.from({ length: info.tanks - 1 }, (_, i) => (this.mode === '1v1' && i === 0 ? this.classes[1] : pick()))];
    const session = new Session(
      { seed: (Math.random() * 2 ** 32) >>> 0, classes, teams: info.teams, map: this.map },
      classes.map((_, i) => (i === 0 ? null : this.difficulty)),
    );
    this.registry.set('session', session);
    this.scene.start('Battle');
  }
}
