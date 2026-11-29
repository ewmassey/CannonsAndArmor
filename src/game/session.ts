import Phaser from 'phaser';
import { Command, Difficulty, MatchSetup, MatchState, SimEvent, Tank, applyCommand, createMatch } from '../sim';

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
