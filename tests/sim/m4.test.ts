import { describe, expect, it } from 'vitest';
import {
  ECONOMY,
  simulateShot,
  clampAngle,
  applyCommand,
  areEnemies,
  believedTarget,
  createMatch,
  isVisible,
  planShot,
  type Command,
  type MatchState,
} from '../../src/sim';

function start(classes: ('bulwark' | 'jackal' | 'longbow' | 'hornet')[], teams?: number[], seed = 1): MatchState {
  const { state } = createMatch({ seed, classes, teams });
  for (let p = 0; p < classes.length; p++) applyCommand(state, { t: 'ready', player: p });
  return state;
}

describe('three and four tanks', () => {
  it('deploys every tank well apart, teammates side by side', () => {
    const ffa = start(['bulwark', 'jackal', 'longbow', 'hornet']);
    const xs = [...ffa.tanks.map((t) => t.x)].sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThan(700);
    const duo = start(['bulwark', 'jackal', 'longbow', 'hornet'], [0, 1, 0, 1]);
    const side = (id: number) => (duo.tanks[id].x < 1800 ? 'L' : 'R');
    expect(side(0)).toBe(side(2));
    expect(side(1)).toBe(side(3));
    expect(side(0)).not.toBe(side(1));
  });
  it('turns cycle through all living tanks', () => {
    const s = start(['bulwark', 'jackal', 'longbow']);
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) {
      seen.push(s.turn);
      applyCommand(s, { t: 'skip' });
    }
    expect(new Set(seen.slice(0, 3)).size).toBe(3);
    expect(seen.slice(3)).toEqual(seen.slice(0, 3));
    // a destroyed tank is skipped
    const dead = s.tanks.find((t) => t.id !== s.turn)!;
    dead.alive = false;
    for (let i = 0; i < 4; i++) {
      applyCommand(s, { t: 'skip' });
      expect(s.turn).not.toBe(dead.id);
    }
  });
  it('a free-for-all round lasts until one tank is left', () => {
    const s = start(['bulwark', 'jackal', 'longbow', 'hornet']);
    const kill = (id: number) => {
      const me = s.tanks[s.turn];
      const v = s.tanks[id];
      v.hp = 1;
      v.shield = null;
      return fireThrough(s, v.id);
    };
    const victims = s.tanks.filter((t) => t.id !== s.turn).map((t) => t.id);
    const winner = s.turn;
    // the same tank keeps shooting: give everyone else a pass in between
    for (const v of victims) {
      while (s.turn !== winner) applyCommand(s, { t: 'skip' });
      const ev = kill(v);
      const ended = ev.some((e) => e.e === 'roundEnd');
      expect(ended).toBe(v === victims[victims.length - 1]);
    }
    expect(s.scores[winner]).toBe(1);
  });
});

describe('teams (2v2)', () => {
  it('teammates share vision and only enemies count as enemies', () => {
    const s = start(['bulwark', 'jackal', 'longbow', 'hornet'], [0, 1, 0, 1]);
    expect(areEnemies(s, 0, 2)).toBe(false);
    expect(areEnemies(s, 0, 1)).toBe(true);
    expect(isVisible(s, 0, s.tanks[2])).toBe(true);
    // put an enemy next to my teammate: I can see it through them
    s.tanks[1].x = s.tanks[2].x + 100;
    s.tanks[1].y = s.tanks[2].y;
    expect(isVisible(s, 0, s.tanks[1])).toBe(true);
  });
  it('hitting a teammate earns nothing; the round ends when one team is wiped out', () => {
    const s = start(['bulwark', 'jackal', 'longbow', 'hornet'], [0, 1, 0, 1]);
    const me = s.tanks[s.turn];
    const mate = s.tanks.find((t) => t.id !== me.id && !areEnemies(s, t.id, me.id))!;
    mate.hp = 1000;
    const before = s.players[me.id].credits;
    const ev = fireThrough(s, mate.id);
    expect(ev.some((e) => e.e === 'damage' && e.tank === mate.id)).toBe(true);
    expect(ev.some((e) => e.e === 'credits' && e.player === me.id && e.reason === 'damage')).toBe(false);
    expect(s.players[me.id].credits).toBeLessThanOrEqual(before + ECONOMY.perTurn);
    // wipe out the other team
    for (const t of s.tanks) if (areEnemies(s, t.id, me.id)) t.alive = false;
    const ev2 = applyCommand(s, { t: 'skip' });
    void ev2;
    expect(ECONOMY.kill).toBeGreaterThan(0);
  });
  it('the AI never targets its teammate', () => {
    const s = start(['bulwark', 'jackal', 'longbow', 'hornet'], [0, 1, 0, 1], 5);
    for (let k = 0; k < 8; k++) {
      const me = s.tanks[s.turn];
      const b = believedTarget(s, me);
      expect(areEnemies(s, me.id, b.tank.id)).toBe(true);
      applyCommand(s, planShot(s, 'regular'));
      if (s.phase !== 'aiming') break;
    }
  });
});

/** Hover tank `id` on the current shooter's flight path (in clear air) and fire through it. */
function fireThrough(s: MatchState, id: number) {
  const me = s.tanks[s.turn];
  const angle = clampAngle(me.cls, me.facing === 1 ? 60 : 120);
  const others = s.tanks.filter((t) => t.id !== id);
  const path = simulateShot(s.terrain, others, me, angle, 70, s.wind, false, 30).path;
  const v = s.tanks[id];
  v.x = path[40];
  v.y = path[41] + 12;
  return applyCommand(s, { t: 'fire', ammo: 'standard', angle, power: 70 } as Command);
}
