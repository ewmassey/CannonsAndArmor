import Phaser from 'phaser';
import { SHOP, SHOP_BY_ID, ShopItem, TANK_CLASSES, areEnemies, costFor, planShop } from '../../sim';
import { Session } from '../session';
import { sfx } from '../sfx';
import { DPR, FONT_HEAD, FONT_MONO, PAL } from '../style';
import { Button, panel } from '../ui';
import { textScale } from '../profile';

interface ShopData {
  onClose: () => void;
}

const CATEGORIES: ShopItem['category'][] = ['Ammo', 'Defense', 'Recon', 'Drones', 'Support'];

/** Between-round armory: short names, tap (or hover) a name for details. AI players shop automatically. */
export class ShopScene extends Phaser.Scene {
  private session!: Session;
  private tab: ShopItem['category'] = 'Ammo';
  private objs: Phaser.GameObjects.GameObject[] = [];
  private opts!: ShopData;
  private aiSummary = '';
  private human = 0;
  private rebuildQueued = false;
  private deployed = false;
  private tip?: Phaser.GameObjects.Container;
  private tipItem: string | null = null;

  constructor() {
    super('Shop');
  }

  create(data: ShopData): void {
    // Scene instances are reused between rounds: reset all per-visit state here.
    this.opts = data;
    this.session = this.registry.get('session') as Session;
    this.tab = 'Ammo';
    this.objs = [];
    this.rebuildQueued = false;
    this.deployed = false;
    this.tip = undefined;
    this.tipItem = null;
    this.human = this.session.ai.findIndex((a) => a == null);
    if (this.human < 0) this.human = 0;

    // AI players shop right away; enemies' purchases are shown as intel.
    const lines: string[] = [];
    this.session.ai.forEach((diff, player) => {
      if (!diff) return;
      const counts = new Map<string, number>();
      for (const c of planShop(this.session.state, player, diff)) {
        if (c.t === 'buy') counts.set(SHOP_BY_ID[c.item].short, (counts.get(SHOP_BY_ID[c.item].short) ?? 0) + 1);
        if (c.t !== 'ready') this.session.send(c);
      }
      const bought = [...counts].map(([name, n]) => (n > 1 ? `${name}×${n}` : name));
      const ally = !areEnemies(this.session.state, player, this.human);
      const cls = TANK_CLASSES[this.session.state.setup.classes[player]].name.toUpperCase();
      lines.push(`${ally ? 'ALLY ' : ''}${this.session.name(player)} (${cls}): ${bought.length ? bought.join(' · ') : 'NOTHING'}`);
    });
    this.aiSummary = lines.join('\n');

    this.build();
    this.scale.on('resize', this.build, this);
    this.session.on('events', this.requestBuild, this);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.build, this);
      this.session.off('events', this.requestBuild, this);
    });
    this.input.keyboard?.on('keydown-ENTER', () => this.deploy());
  }

  /** Rebuild on the next tick (never while a button's own handler is running). */
  private requestBuild(): void {
    if (this.rebuildQueued || this.deployed) return;
    this.rebuildQueued = true;
    this.time.delayedCall(0, () => {
      this.rebuildQueued = false;
      if (!this.deployed) this.build();
    });
  }

  private deploy(): void {
    if (this.deployed) return;
    this.deployed = true;
    sfx.radio();
    const s = this.session;
    this.scene.stop();
    this.opts.onClose();
    s.send({ t: 'ready', player: this.human });
    s.ai.forEach((d, p) => d && s.send({ t: 'ready', player: p }));
  }

  private hideTip(): void {
    this.tip?.destroy();
    this.tip = undefined;
    this.tipItem = null;
  }

  private showTip(item: ShopItem, x: number, y: number, w: number, u: number): void {
    this.hideTip();
    this.tipItem = item.id;
    const pad = 12 * u;
    const t = this.add.text(pad, pad, item.desc, {
      fontFamily: FONT_MONO,
      fontSize: `${Math.round(14 * u)}px`,
      color: PAL.hudText,
      wordWrap: { width: w - 2 * pad },
      lineSpacing: 4 * u,
    });
    const h = t.height + 2 * pad;
    const H = this.scale.height;
    const top = y + h > H - 8 * u ? y - h - 8 * u : y;
    const g = this.add.graphics();
    g.fillStyle(0x1d2418, 0.98).fillRoundedRect(0, 0, w, h, 8);
    g.lineStyle(2, PAL.amberHex, 1).strokeRoundedRect(0, 0, w, h, 8);
    this.tip = this.add.container(x, top, [g, t]).setDepth(50);
  }

  private build(): void {
    this.hideTip();
    for (const o of this.objs) o.destroy();
    this.objs = [];
    const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (this.objs.push(o), o);
    const W = this.scale.width;
    const H = this.scale.height;
    const u = DPR * Math.max(0.8, Math.min(1.35, Math.min(W, H) / DPR / 400)) * Math.min(1.12, textScale());
    const s = this.session.state;
    const me = s.players[this.human];

    add(this.add.rectangle(0, 0, W, H, 0x0b0d09, 0.97).setOrigin(0).setInteractive()).on('pointerdown', () => this.hideTip());
    const pw = Math.min(W - 24 * u, 680 * u);
    const px = (W - pw) / 2;
    const top = 14 * u;

    const text = (x: number, y: number, str: string, size: number, color = PAL.hudText, font = FONT_MONO) =>
      add(this.add.text(x, y, str, { fontFamily: font, fontSize: `${Math.round(size * u)}px`, color }));

    text(px, top, `ARMORY · ROUND ${s.round}`, 24, PAL.hudText, FONT_HEAD);
    text(px + pw, top, `₵ ${me.credits}`, 26, PAL.amber, FONT_HEAD).setOrigin(1, 0);
    const intel = text(px, top + 34 * u, this.aiSummary, 12, PAL.hudDim).setWordWrapWidth(pw);
    const narrow = pw < 600 * u;

    // tabs
    const tabY = Math.max(top + 78 * u, intel.y + intel.height + 26 * u);
    const tw = (pw - (CATEGORIES.length - 1) * 8 * u) / CATEGORIES.length;
    CATEGORIES.forEach((c, i) => {
      add(
        new Button(this, px + tw / 2 + i * (tw + 8 * u), tabY, {
          w: tw,
          h: 40 * u,
          label: c.toUpperCase(),
          size: Math.round(14 * u),
          onClick: () => {
            this.tab = c;
            this.requestBuild();
          },
        }).setActive(this.tab === c),
      );
    });

    // rows: NAME ⓘ   ₵price   −  n/limit  +
    const items = SHOP.filter((i) => i.category === this.tab);
    const rowY0 = tabY + 28 * u;
    const footer = 70 * u;
    const rowH = Math.min(narrow ? 84 * u : 66 * u, (H - rowY0 - footer) / items.length);
    const g = add(this.add.graphics());
    items.forEach((item, i) => {
      const y = rowY0 + i * rowH;
      const cy = y + rowH / 2;
      panel(g, px, y + 4 * u, pw, rowH - 8 * u);
      const owned = me.inventory[item.id];
      // narrow (portrait) screens: name on top, price underneath; wide: one line
      const name = text(px + 14 * u, narrow ? cy - 13 * u : cy, `${item.name.toUpperCase()}  ⓘ`, narrow ? 17 : 19, PAL.hudText, FONT_HEAD).setOrigin(0, 0.5);
      // tap (phone) or hover (mouse) the name for details
      name.setInteractive({ useHandCursor: true });
      const tipAt = () => this.showTip(item, px + 10 * u, y + rowH - 2 * u, Math.min(pw - 20 * u, 520 * u), u);
      name.on('pointerdown', (p: Phaser.Input.Pointer) => (p.wasTouch && this.tipItem === item.id ? this.hideTip() : tipAt()));
      name.on('pointerover', (p: Phaser.Input.Pointer) => !p.wasTouch && tipAt());
      name.on('pointerout', (p: Phaser.Input.Pointer) => !p.wasTouch && this.hideTip());

      const cost = costFor(item.id, s.setup.classes[this.human]);
      if (narrow) text(px + 14 * u, cy + 15 * u, `₵${cost}`, 17, cost < item.cost ? '#9bdc7a' : PAL.amber, FONT_HEAD).setOrigin(0, 0.5);
      else text(px + pw - 230 * u, cy, `₵${cost}`, 19, cost < item.cost ? '#9bdc7a' : PAL.amber, FONT_HEAD).setOrigin(0.5);
      const bs = Math.min(46 * u, rowH - 16 * u);
      add(
        new Button(this, px + pw - 160 * u, cy, {
          w: bs,
          h: bs,
          label: '−',
          font: FONT_MONO,
          size: Math.round(22 * u),
          onClick: () => this.session.send({ t: 'sell', player: this.human, item: item.id }),
        }).setEnabled(owned > 0),
      );
      text(px + pw - 98 * u, cy, `${owned}/${item.limit}`, 18).setOrigin(0.5);
      add(
        new Button(this, px + pw - 36 * u, cy, {
          w: bs,
          h: bs,
          label: '+',
          font: FONT_MONO,
          size: Math.round(22 * u),
          onClick: () => this.session.send({ t: 'buy', player: this.human, item: item.id }),
        }).setEnabled(owned < item.limit && me.credits >= cost),
      );
    });

    add(
      new Button(this, px + pw - 105 * u, H - footer / 2 - 4 * u, {
        w: 210 * u,
        h: 52 * u,
        label: 'DEPLOY ▶',
        size: Math.round(24 * u),
        stroke: PAL.amberHex,
        onClick: () => this.deploy(),
      }),
    );
    const inv = SHOP.filter((i) => me.inventory[i.id] > 0).map((i) => `${i.short}×${me.inventory[i.id]}`);
    text(px, H - footer / 2 - 4 * u, inv.length ? inv.join('  ') : '', 15, PAL.hudText)
      .setOrigin(0, 0.5)
      .setWordWrapWidth(pw - 240 * u);
  }
}
