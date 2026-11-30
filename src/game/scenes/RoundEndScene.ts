import Phaser from 'phaser';
import { Session } from '../session';
import { DPR, FONT_HEAD, FONT_MONO, PAL } from '../style';
import { Button } from '../ui';
import { textScale } from '../profile';

interface RoundEndData {
  winner: number | null;
  scores: number[];
  matchOver: boolean;
  unlocks?: string[];
}

export class RoundEndScene extends Phaser.Scene {
  constructor() {
    super('RoundEnd');
  }

  create(data: RoundEndData): void {
    const session = this.registry.get('session') as Session;
    const W = this.scale.width;
    const H = this.scale.height;
    const u = DPR * Math.max(0.8, Math.min(1.4, Math.min(W, H) / DPR / 400)) * textScale();
    this.add.rectangle(0, 0, W, H, 0x0b0d09, 0.8).setOrigin(0).setInteractive();

    // `winner` is a team id (the player id in free-for-all)
    const viewer = session.ai.findIndex((x) => x == null);
    const myTeam = viewer >= 0 ? session.state.teams[viewer] : -1;
    const won = data.winner !== null && data.winner === myTeam;
    const color = data.winner === null ? PAL.hudText : session.teamColorCss(data.winner);
    const who = data.winner === null ? '' : won ? (session.teamsMode ? 'YOUR TEAM' : 'YOU') : session.teamName(data.winner);
    const headline =
      data.winner === null
        ? 'ROUND DRAWN'
        : data.matchOver
          ? won
            ? `VICTORY — ${who} WIN${session.teamsMode || who === 'YOU' ? '' : 'S'} THE MATCH`
            : `DEFEAT — ${who} WINS THE MATCH`
          : `${who} TAKE${who === 'YOU' || who === 'YOUR TEAM' ? '' : 'S'} ROUND ${session.state.round}`;
    this.add
      .text(W / 2, H / 2 - 70 * u, data.matchOver ? '▮ MISSION COMPLETE' : '▮ ROUND OVER', { fontFamily: FONT_MONO, fontSize: `${Math.round(12 * u)}px`, color: PAL.hudDim })
      .setOrigin(0.5);
    this.add
      .text(W / 2, H / 2 - 36 * u, headline, { fontFamily: FONT_HEAD, fontSize: `${Math.round(34 * u)}px`, color, stroke: '#0d0f0b', strokeThickness: 6 })
      .setOrigin(0.5)
      .setScale(1);
    const hl = this.children.list[this.children.list.length - 1] as Phaser.GameObjects.Text;
    if (hl.width > W * 0.94) hl.setScale((W * 0.94) / hl.width);
    this.add
      .text(W / 2, H / 2 + 8 * u, session.scoreLine(data.scores), {
        fontFamily: FONT_MONO,
        fontSize: `${Math.round(18 * u)}px`,
        color: PAL.hudText,
      })
      .setOrigin(0.5);

    if (data.unlocks?.length) {
      this.add
        .text(W / 2, H / 2 + 34 * u, `NEW CAMO UNLOCKED: ${data.unlocks.join(', ').toUpperCase()}`, {
          fontFamily: FONT_MONO,
          fontSize: `${Math.round(15 * u)}px`,
          color: '#9bdc7a',
        })
        .setOrigin(0.5);
    }
    const by = H / 2 + 80 * u;
    if (data.matchOver) {
      new Button(this, W / 2 - 110 * u, by, { w: 190 * u, h: 50 * u, label: 'REMATCH', stroke: PAL.amberHex, onClick: () => this.rematch(session) });
      new Button(this, W / 2 + 110 * u, by, { w: 190 * u, h: 50 * u, label: 'MENU', onClick: () => this.toMenu() });
      this.input.keyboard?.once('keydown-ENTER', () => this.rematch(session));
    } else {
      const next = () => {
        this.scene.stop();
        session.send({ t: 'nextRound' });
      };
      new Button(this, W / 2, by, { w: 220 * u, h: 52 * u, label: 'NEXT ROUND', stroke: PAL.amberHex, onClick: next });
      this.input.keyboard?.once('keydown-ENTER', next);
    }
  }

  private rematch(old: Session): void {
    const session = new Session({ seed: (Math.random() * 2 ** 32) >>> 0, classes: old.setup.classes, teams: old.setup.teams, map: old.setup.map }, old.ai);
    this.registry.set('session', session);
    this.scene.stop('Hud');
    this.scene.stop('Battle');
    this.scene.start('Battle');
  }

  private toMenu(): void {
    this.scene.stop('Hud');
    this.scene.stop('Battle');
    this.scene.start('Menu');
  }
}
