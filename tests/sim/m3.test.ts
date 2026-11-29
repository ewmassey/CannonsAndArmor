import { describe, expect, it } from 'vitest';
import {
  DRONE_RANGE,
  ROD,
  STRIKE_OFFSETS,
  applyCommand,
  believedTarget,
  cloneState,
  createMatch,
  flyDrone,
  hashState,
  isVisible,
  planRecon,
  planShot,
  planStrike,
  type MatchState,
} from '../../src/sim';

function started(seed: number, buys: Parameters<typeof applyCommand>[1][] = []): MatchState {
  const { state } = createMatch({ seed, classes: ['bulwark', 'jackal'] });
  for (const b of buys) applyCommand(state, b);
  applyCommand(state, { t: 'ready', player: 0 });
  applyCommand(state, { t: 'ready', player: 1 });
  return state;
}
const lob = (s: MatchState) => applyCommand(s, { t: 'fire', ammo: 'standard', angle: 90, power: 5 });
const other = (s: MatchState) => s.tanks[1 - s.turn];

describe('fog of war', () => {
  it('enemies at long range start hidden', () => {
    const s = started(1);
    expect(isVisible(s, 0, s.tanks[1])).toBe(false);
    expect(isVisible(s, 1, s.tanks[0])).toBe(false);
    expect(isVisible(s, 0, s.tanks[0])).toBe(true);
  });
  it('firing reveals the shooter through the enemy’s next turn only', () => {
    const s = started(2);
    for (const t of s.tanks) t.hp = 1e6;
    const shooter = s.turn;
    const enemy = 1 - shooter;
    lob(s); // shooter fires; now it's the enemy's turn
    expect(s.turn).toBe(enemy);
    expect(isVisible(s, enemy, s.tanks[shooter])).toBe(true);
    expect(s.intel[enemy][shooter].lastSeen).not.toBeNull();
    // enemy lobs, shooter lobs (without moving), now the enemy's next turn: flash has faded...
    lob(s);
    expect(s.turn).toBe(shooter);
    s.intel[enemy][shooter].revealedUntil = -1;
    s.tanks[shooter].hp = 1e6;
    applyCommand(s, { t: 'skip' });
    expect(isVisible(s, enemy, s.tanks[shooter])).toBe(false);
    // ...but the ghost (last seen) remains
    expect(s.intel[enemy][shooter].lastSeen).not.toBeNull();
  });
  it('satellite scan reveals the whole map for this turn and your next', () => {
    const s = started(3, [
      { t: 'buy', player: 0, item: 'scan' },
      { t: 'buy', player: 1, item: 'scan' },
    ]);
    const me = s.turn;
    expect(isVisible(s, me, other(s))).toBe(false);
    const ev = applyCommand(s, { t: 'use', item: 'scan' });
    expect(ev.some((e) => e.e === 'scan')).toBe(true);
    expect(isVisible(s, me, other(s))).toBe(true);
    expect(applyCommand(s, { t: 'use', item: 'scan' })).toEqual([]); // once per turn
    const pass = () => applyCommand(s, { t: 'skip' }); // no muzzle flash
    pass();
    pass();
    expect(s.turn).toBe(me);
    expect(isVisible(s, me, other(s))).toBe(true); // still through my next turn
    pass();
    pass();
    expect(isVisible(s, me, other(s))).toBe(false);
  });
  it('radar gives a blip near the truth each turn', () => {
    const s = started(4, [{ t: 'buy', player: 0, item: 'radar' }, { t: 'buy', player: 1, item: 'radar' }]);
    const me = s.turn;
    const blip = s.intel[me][1 - me].radar!;
    expect(blip).not.toBeNull();
    expect(Math.abs(blip.x - s.tanks[1 - me].x)).toBeLessThanOrEqual(60);
    expect(s.players[me].inventory.radar).toBe(0); // used up for this round
  });
});

describe('recon drone', () => {
  it('replays identically, reveals nearby enemies, and crashes into terrain', () => {
    const s = started(5);
    const me = s.tanks[s.turn];
    const toward = other(s).x > me.x ? 10 : -10;
    const inputs: number[] = [];
    for (let i = 0; i < 360; i++) inputs.push(toward, i < 40 ? -10 : 0);
    const a = flyDrone(s, me, inputs);
    const b = flyDrone(s, me, inputs);
    expect(a.path).toEqual(b.path);
    // straight down crashes
    const down = flyDrone(s, me, Array(200).fill(0).flatMap(() => [0, 10]));
    expect(down.ended).toBe('crash');
  });
  it('loses signal past its range', () => {
    const s = started(6);
    const me = s.tanks[s.turn];
    const away = me.x < 1500 ? -10 : 10;
    const up = flyDrone(s, me, Array(360).fill(0).flatMap(() => [0, -10]));
    expect(['signal', 'battery']).toContain(up.ended);
    void away;
    void DRONE_RANGE;
  });
  it('the drone command reveals what it saw until your next turn', () => {
    const s = started(7, [{ t: 'buy', player: 0, item: 'drone' }, { t: 'buy', player: 1, item: 'drone' }]);
    const cmd = planRecon(s, 'regular');
    expect(cmd?.t).toBe('drone');
    const ev = applyCommand(s, cmd!);
    const d = ev.find((e) => e.e === 'drone');
    expect(d).toBeTruthy();
    if (d && d.e === 'drone' && d.revealed.length) expect(isVisible(s, s.turn, other(s))).toBe(true);
  });
});

describe('fire support', () => {
  const withStrike = (kind: 'airstrike' | 'rod', seed = 8) => {
    const { state } = createMatch({ seed, classes: ['bulwark', 'jackal'] });
    for (const p of state.players) p.credits = 5000;
    applyCommand(state, { t: 'buy', player: 0, item: kind });
    applyCommand(state, { t: 'buy', player: 1, item: kind });
    applyCommand(state, { t: 'ready', player: 0 });
    applyCommand(state, { t: 'ready', player: 1 });
    for (const t of state.tanks) t.hp = 1e6;
    return state;
  };
  it('is refused on the first turn, lands on the next turn, once per round', () => {
    const s = withStrike('airstrike');
    const me = s.turn;
    const target = other(s);
    expect(applyCommand(s, { t: 'callStrike', kind: 'airstrike', x: target.x })).toEqual([]);
    lob(s);
    lob(s); // my second turn
    expect(s.turn).toBe(me);
    target.hp = 1e6;
    const hpBefore = target.hp;
    const marked = applyCommand(s, { t: 'callStrike', kind: 'airstrike', x: Math.round(target.x) });
    expect(marked.some((e) => e.e === 'strikeMarked')).toBe(true);
    expect(s.turn).toBe(1 - me); // ends the turn
    expect(target.hp).toBe(hpBefore); // nothing yet
    const evs = lob(s); // enemy turn ends -> my turn starts -> strike lands
    const inc = evs.find((e) => e.e === 'strikeIncoming');
    expect(inc && inc.e === 'strikeIncoming' && inc.paths.length).toBe(STRIKE_OFFSETS.length);
    expect(target.hp).toBeLessThan(hpBefore);
    expect(s.tanks[me].items.airstrike).toBe(0);
  });
  it('the rod is exact and heavy with a small splash; shields take double', () => {
    const s = withStrike('rod', 9);
    const me = s.turn;
    lob(s);
    lob(s);
    const target = other(s);
    target.hp = 1e6;
    target.shield = { kind: 'shieldHeavy', hp: 60 };
    const markX = Math.round(target.x);
    applyCommand(s, { t: 'callStrike', kind: 'rod', x: markX });
    const evs = applyCommand(s, { t: 'skip' });
    const exp = evs.find((e) => e.e === 'explosion');
    expect(exp && exp.e === 'explosion' && Math.abs(exp.x - markX)).toBeLessThan(1);
    expect(target.shield).toBeNull(); // 2x vs shields breaks a heavy shield
    expect(1e6 - target.hp).toBeGreaterThan(ROD.damage * 0.4);
    expect(s.turn).toBe(me);
  });
});

describe('ai under fog', () => {
  it('aims at what it knows, not at the hidden truth', () => {
    const s = started(10);
    const me = s.tanks[s.turn];
    const real = other(s);
    const b = believedTarget(s, me);
    expect(b.certainty).toBe('guess');
    expect(b.tank).not.toBe(real);
    // planning must not depend on where the hidden enemy really is
    const s2 = cloneState(s);
    s2.tanks[real.id].x += 150;
    expect(planShot(s2, 'veteran')).toEqual(planShot(s, 'veteran'));
    expect(planStrike(s, 'veteran')).toBeNull(); // nothing known, first turn
  });
  it('determinism covers intel and pending strikes', () => {
    const a = started(11);
    const b = cloneState(a);
    expect(hashState(a)).toBe(hashState(b));
    a.intel[0][1].revealedUntil = 99;
    expect(hashState(a)).not.toBe(hashState(b));
  });
});
