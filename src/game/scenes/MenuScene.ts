import Phaser from 'phaser';
import { TANK_CLASSES, TankClassId } from '../../sim';
import { Session } from '../session';
import { DPR, FONT_HEAD, FONT_MONO, PAL, TEAM_NAMES, loadPref, savePref } from '../style';
import { Button } from '../ui';
import { isMuted, setMuted, unlockAudio } from '../sfx';

const CLASS_ORDER: TankClassId[] = ['bulwark', 'jackal'];

const HOW_TO = [
  'Take turns with a friend on this device.',
  '',
  'DRAG on the battlefield to aim:',
  '  direction = angle, length = power.',
  'Fine-tune with the  − / +  buttons.',
  'Hold  ◀ ▶  to drive (uses fuel each turn).',
  'Pick ammo:  STD (unlimited) · HE (big blast) · AP (pierces armor).',
  'Watch the WIND. It pushes every shell.',
  'Craters can drop tanks: a parachute saves you once.',
  'First to win 2 rounds takes the match.',
  '',
  'Keys: ←/→ drive · ↑/↓ angle · W/S power · 1-3 ammo · Space fire',
  'Pinch / wheel to zoom · two fingers or right-drag to pan',
];

export class MenuScene extends Phaser.Scene {
  private classes: [TankClassId, TankClassId] = ['bulwark', 'jackal'];
  private handoff = true;
  private objs: Phaser.GameObjects.GameObject[] = [];
  private help?: Phaser.GameObjects.Container;

  constructor() {
    super('Menu');
  }

  create(): void {
    this.handoff = loadPref('handoff', true);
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
    const W = this.scale.width;
    const H = this.scale.height;
    const u = DPR * Math.max(0.75, Math.min(1.5, Math.min(W, H) / DPR / 420));
    const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (this.objs.push(o), o);

    // Backdrop: ridges over the CSS sky.
    add(this.add.image(W / 2, H * 0.98, 'ridgeFar').setOrigin(0.5, 1).setDisplaySize(W * 1.4, H * 0.7));
    add(this.add.image(W / 2, H * 1.02, 'ridgeMid').setOrigin(0.5, 1).setDisplaySize(W * 1.3, H * 0.6));
    add(this.add.image(W / 2, H * 1.06, 'ridgeNear').setOrigin(0.5, 1).setDisplaySize(W * 1.2, H * 0.55));
    add(this.add.rectangle(0, 0, W, H, 0x0e110c, 0.45).setOrigin(0));

    const title = add(
      this.add
        .text(W / 2, H * 0.16, 'CANNONS & ARMOR', {
          fontFamily: FONT_HEAD,
          fontSize: `${Math.round(44 * u)}px`,
          color: '#e6e2c8',
          stroke: '#1a1d16',
          strokeThickness: 6 * u,
        })
        .setOrigin(0.5),
    );
    add(
      this.add
        .text(W / 2, title.y + 34 * u, 'TACTICAL TANK ARTILLERY  ·  PASS & PLAY', {
          fontFamily: FONT_MONO,
          fontSize: `${Math.round(12 * u)}px`,
          color: PAL.amber,
          letterSpacing: 3 * u,
        } as Phaser.Types.GameObjects.Text.TextStyle)
        .setOrigin(0.5),
    );

    // Player loadouts.
    const rowY = H * 0.42;
    const colGap = Math.min(W * 0.24, 200 * u);
    for (const p of [0, 1]) {
      const x = W / 2 + (p === 0 ? -colGap : colGap);
      add(
        this.add
          .text(x, rowY - 40 * u, `PLAYER ${p + 1} · ${TEAM_NAMES[p]}`, {
            fontFamily: FONT_MONO,
            fontSize: `${Math.round(13 * u)}px`,
            color: PAL.teamCss[p],
          })
          .setOrigin(0.5),
      );
      const cls = TANK_CLASSES[this.classes[p]];
      const btn = add(
        new Button(this, x, rowY, {
          w: 170 * u,
          h: 46 * u,
          label: `◀  ${cls.name.toUpperCase()}  ▶`,
          size: Math.round(19 * u),
          onClick: () => {
            const i = CLASS_ORDER.indexOf(this.classes[p]);
            this.classes[p] = CLASS_ORDER[(i + 1) % CLASS_ORDER.length];
            this.build();
          },
        }),
      );
      const flip = p === 1;
      const k = 1.6 * u;
      const ty = rowY + 56 * u;
      add(this.add.image(x, ty - 17 * k, 'barrel').setOrigin(0, 0.5).setScale(k).setRotation(flip ? -Math.PI + 0.5 : -0.5));
      add(this.add.image(x - (flip ? -1 : 1) * k, ty - 12 * k, `turret_${cls.id}`).setOrigin(0.5, 1).setScale(k).setFlipX(flip));
      add(this.add.image(x, ty, `hull_${cls.id}_${p}`).setOrigin(0.5, 1).setScale(k).setFlipX(flip));
      add(
        this.add
          .text(x, btn.y + 80 * u, `HP ${cls.hp}  ·  FUEL ${cls.fuel}  ·  ELEV ${cls.elevMax}°`, {
            fontFamily: FONT_MONO,
            fontSize: `${Math.round(11 * u)}px`,
            color: PAL.hudDim,
          })
          .setOrigin(0.5),
      );
    }

    const deployY = H * 0.72;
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

    const smallY = deployY + 60 * u;
    const sw = 120 * u;
    const opts: { label: string; fn: () => void }[] = [
      { label: 'HOW TO PLAY', fn: () => this.showHelp(u) },
      {
        label: `HANDOFF: ${this.handoff ? 'ON' : 'OFF'}`,
        fn: () => {
          this.handoff = !this.handoff;
          savePref('handoff', this.handoff);
          this.build();
        },
      },
      {
        label: `SOUND: ${isMuted() ? 'OFF' : 'ON'}`,
        fn: () => {
          setMuted(!isMuted());
          savePref('muted', isMuted());
          this.build();
        },
      },
    ];
    if (this.scale.fullscreen.available) {
      opts.push({ label: 'FULLSCREEN', fn: () => (this.scale.isFullscreen ? this.scale.stopFullscreen() : this.scale.startFullscreen()) });
    }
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
        }),
      );
    });

    add(
      this.add
        .text(W - 10 * u, H - 8 * u, 'v0.1 · M1 prototype', { fontFamily: FONT_MONO, fontSize: `${Math.round(10 * u)}px`, color: PAL.hudDim })
        .setOrigin(1, 1),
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

  private start(): void {
    unlockAudio();
    const session = new Session({ seed: (Math.random() * 2 ** 32) >>> 0, classes: [...this.classes] as [TankClassId, TankClassId] }, this.handoff);
    this.registry.set('session', session);
    this.scene.start('Battle');
  }
}
