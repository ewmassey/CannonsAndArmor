import Phaser from 'phaser';
import { Command, Difficulty, MatchSetup, MatchState, SimEvent, Tank, applyCommand, createMatch } from '../sim';
import { PAL, TEAM_NAMES } from './style';

/**
 * One match on this device. Wraps the deterministic sim: every input goes through `send`, which
 * records the command log (the future online-multiplayer payload) and broadcasts the resulting events.
 */
export class Session extends Phaser.Events.EventEmitter {
  readonly state: MatchState;
  readonly log: Command[] = [];
  /** True while the battle scene is animating or the AI is taking its turn. */
  busy = false;
  /** Local aim for the current player (sent with the fire command). */
  aim = { angle: 45, power: 65 };
  readonly initialEvents: SimEvent[];

  constructor(
    readonly setup: MatchSetup,
    /** Per player: AI difficulty, or null for a human on this device. */
    readonly ai: (Difficulty | null)[],
  ) {
    super();
    const { state, events } = createMatch(setup);
    this.state = state;
    this.initialEvents = events;
    this.syncAim();
  }

  /** True when some team has more than one tank (2v2). */
  get teamsMode(): boolean {
    const t = this.state.teams;
    return t.some((x, i) => t.indexOf(x) !== i);
  }

  /** Accent colour index for a player (teams share a colour family). */
  colorIdx(id: number): number {
    if (!this.teamsMode) return [0, 1, 4, 5][id] ?? 0;
    const team = this.state.teams[id];
    const nth = this.state.teams.slice(0, id).filter((x) => x === team).length;
    return team === this.state.teams[0] ? [0, 2][nth] ?? 0 : [1, 3][nth] ?? 1;
  }

  color(id: number): number {
    return PAL.team[this.colorIdx(id)];
  }

  colorCss(id: number): string {
    return PAL.teamCss[this.colorIdx(id)];
  }

  name(id: number): string {
    return TEAM_NAMES[id] ?? `P${id + 1}`;
  }

  /** Display name for a team: the player's name in free-for-all, BLUE / ORANGE in 2v2. */
  teamName(team: number): string {
    if (!this.teamsMode) return this.name(team);
    return team === this.state.teams[0] ? 'BLUE TEAM' : 'ORANGE TEAM';
  }

  teamColorCss(team: number): string {
    const first = this.state.teams.indexOf(team);
    return this.colorCss(first < 0 ? 0 : first);
  }

  /** Score line, e.g. "ALPHA 1 – 0 BRAVO" or "BLUE 1 · ORANGE 0" or "A1 B0 C1 D0". */
  scoreLine(scores: number[]): string {
    if (this.teamsMode) return `BLUE ${scores[this.state.teams[0]] ?? 0} – ${scores[1 - this.state.teams[0]] ?? 0} ORANGE`;
    if (scores.length === 2) return `${this.name(0)} ${scores[0]} – ${scores[1]} ${this.name(1)}`;
    return scores.map((v, i) => `${this.name(i)[0]}${v}`).join(' ');
  }

  isAi(player: number): boolean {
    return this.ai[player] != null;
  }

  get current(): Tank {
    return this.state.tanks[this.state.turn];
  }

  syncAim(): void {
    this.aim = { angle: this.current.angle, power: this.current.power };
  }

  send(cmd: Command): SimEvent[] {
    const events = applyCommand(this.state, cmd);
    if (events.length) this.log.push(cmd);
    if (events.some((e) => e.e === 'turnStart')) this.syncAim();
    this.emit('events', events);
    return events;
  }
}
