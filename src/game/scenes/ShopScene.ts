import Phaser from 'phaser';
import { SHOP, SHOP_BY_ID, ShopItem, TANK_CLASSES, planShop } from '../../sim';
import { Session } from '../session';
import { sfx } from '../sfx';
import { DPR, FONT_HEAD, FONT_MONO, PAL, TEAM_NAMES } from '../style';
import { Button, panel } from '../ui';

interface ShopData {
  onClose: () => void;
}

const CATEGORIES: ShopItem['category'][] = ['Ammo', 'Defense', 'Utility'];

/** Between-round armory. The human buys here; AI players shop automatically. */
export class ShopScene extends Phaser.Scene {
  private session!: Session;
  private tab: ShopItem['category'] = 'Ammo';
  private objs: Phaser.GameObjects.GameObject[] = [];
  private opts!: ShopData;
  private aiSummary = '';
  private human = 0;
  private rebuildQueued = false;

  constructor() {
    super('Shop');
  }

  create(data: ShopData): void {
    this.opts = data;
    this.session = this.registry.get('session') as Session;
    this.tab = 'Ammo';
    this.human = this.session.ai.findIndex((a) => a == null);
    if (this.human < 0) this.human = 0;

    // AI players shop right away (their purchases are shown as intel).
    const bought: string[] = [];
    this.session.ai.forEach((diff, player) => {
      if (!diff) return;
      const counts = new Map<string, number>();
      for (const c of planShop(this.session.state, player, diff)) {
        if (c.t === 'buy') counts.set(SHOP_BY_ID[c.item].name, (counts.get(SHOP_BY_ID[c.item].name) ?? 0) + 1);
        if (c.t !== 'ready') this.session.send(c);
      }
      for (const [name, n] of counts) bought.push(n > 1 ? `${n}× ${name}` : name);
    });
    this.aiSummary = bought.length ? bought.join(', ') : 'nothing';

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
    if (this.rebuildQueued || !this.scene.isActive()) return;
    this.rebuildQueued = true;
    this.time.delayedCall(0, () => {
      this.rebuildQueued = false;
      this.build();
    });
  }

  private deploy(): void {
    sfx.radio();
    const s = this.session;
    this.scene.stop();
    this.opts.onClose();
    s.send({ t: 'ready', player: this.human });
    s.ai.forEach((d, p) => d && s.send({ t: 'ready', player: p }));
  }

  private build(): void {
    for (const o of this.objs) o.destroy();
    this.objs = [];
    const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (this.objs.push(o), o);
    const W = this.scale.width;
    const H = this.scale.height;
    const u = DPR * Math.max(0.8, Math.min(1.35, Math.min(W, H) / DPR / 400));
    const s = this.session.state;
    const me = s.players[this.human];
    const foe = 1 - this.human;

    add(this.add.rectangle(0, 0, W, H, 0x0b0d09, 0.86).setOrigin(0).setInteractive());
    const pw = Math.min(W - 24 * u, 760 * u);
    const px = (W - pw) / 2;
    const top = 14 * u;

    const text = (x: number, y: number, str: string, size: number, color = PAL.hudText, font = FONT_MONO) =>
      add(this.add.text(x, y, str, { fontFamily: font, fontSize: `${Math.round(size * u)}px`, color }));

    text(px, top, `ARMORY · ROUND ${s.round}`, 22, PAL.hudText, FONT_HEAD);
    text(px + pw, top + 2 * u, `₵ ${me.credits}`, 22, PAL.amber, FONT_HEAD).setOrigin(1, 0);
    const cls = TANK_CLASSES[s.setup.classes[this.human]];
    text(px, top + 32 * u, `${TEAM_NAMES[this.human]} · ${cls.name.toUpperCase()} — ${cls.perk}`, 12, PAL.teamCss[this.human]);
    text(px, top + 50 * u, `Enemy intel: ${TEAM_NAMES[foe]} (${TANK_CLASSES[s.setup.classes[foe]].name}) bought ${this.aiSummary}.`, 12, PAL.hudDim).setWordWrapWidth(pw);

    // tabs
    const tabY = top + 86 * u;
    const tw = (pw - 2 * 8 * u) / 3;
    CATEGORIES.forEach((c, i) => {
      add(
        new Button(this, px + tw / 2 + i * (tw + 8 * u), tabY, {
          w: tw,
          h: 36 * u,
          label: c.toUpperCase(),
          size: Math.round(15 * u),
          onClick: () => {
            this.tab = c;
            this.requestBuild();
          },
        }).setActive(this.tab === c),
      );
    });

    // rows
    const items = SHOP.filter((i) => i.category === this.tab);
    const rowY0 = tabY + 30 * u;
    const footer = 64 * u;
    const rowH = Math.min(78 * u, (H - rowY0 - footer) / items.length);
    const g = add(this.add.graphics());
    items.forEach((item, i) => {
      const y = rowY0 + i * rowH;
      panel(g, px, y + 4 * u, pw, rowH - 8 * u);
      const owned = me.inventory[item.id];
      const cy = y + rowH / 2;
      text(px + 12 * u, y + 8 * u, item.name.toUpperCase(), 15, PAL.hudText, FONT_HEAD);
      text(px + 12 * u, y + 28 * u, item.desc, 11, PAL.hudDim).setWordWrapWidth(pw - 280 * u).setLineSpacing(-1 * u);
      text(px + pw - 220 * u, cy, `₵${item.cost}`, 16, PAL.amber).setOrigin(0.5);
      text(px + pw - 115 * u, cy, `${owned}/${item.limit}`, 16).setOrigin(0.5);
      const bs = Math.min(44 * u, rowH - 20 * u);
      add(
        new Button(this, px + pw - 160 * u, cy, {
          w: bs,
          h: bs,
          label: '−',
          font: FONT_MONO,
          size: Math.round(20 * u),
          onClick: () => this.session.send({ t: 'sell', player: this.human, item: item.id }),
        }).setEnabled(owned > 0),
      );
      add(
        new Button(this, px + pw - 30 * u, cy, {
          w: bs,
          h: bs,
          label: '+',
          font: FONT_MONO,
          size: Math.round(20 * u),
          onClick: () => this.session.send({ t: 'buy', player: this.human, item: item.id }),
        }).setEnabled(owned < item.limit && me.credits >= item.cost),
      );
    });

    // footer
    const inv = SHOP.filter((i) => me.inventory[i.id] > 0).map((i) => `${i.short}×${me.inventory[i.id]}`);
    text(px, H - footer + 12 * u, inv.length ? `Loadout: STD×∞  ${inv.join('  ')}` : 'Loadout: STD×∞ (standard shells only)', 12, PAL.hudText).setWordWrapWidth(pw - 230 * u);
    add(
      new Button(this, px + pw - 100 * u, H - footer / 2 - 4 * u, {
        w: 200 * u,
        h: 48 * u,
        label: 'DEPLOY ▶',
        size: Math.round(22 * u),
        stroke: PAL.amberHex,
        onClick: () => this.deploy(),
      }),
    );
  }
}
