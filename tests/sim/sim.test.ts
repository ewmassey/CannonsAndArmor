import { describe, expect, it } from 'vitest';
import {
  AMMO,
  DIRT,
  EMPTY,
  FALL_SAFE,
  GRAVITY,
  POWER_TO_SPEED,
  Rng,
  TANK_CLASSES,
  WORLD_H,
  applyCommand,
  carveCircle,
  cellAt,
  clampAngle,
  cloneState,
  cosDeg,
  createEmptyTerrain,
  createMatch as createRawMatch,
  createTank,
  directHit,
  fillTerrain,
  hashState,
  moveTank,
  restingY,
  settleTank,
  simulateShot,
  sinDeg,
  splashDamage,
  type Command,
  type MatchState,
} from '../../src/sim';

import { COLS } from '../../src/sim';

/** A match past the round-1 shop (both players ready, nothing bought). */
function createMatch(setup: Parameters<typeof createRawMatch>[0]) {
  const m = createRawMatch(setup);
  applyCommand(m.state, { t: 'ready', player: 0 });
  applyCommand(m.state, { t: 'ready', player: 1 });
  return m;
}
function flatTerrain(y = 800) {
  const t = createEmptyTerrain();
  fillTerrain(t, new Array(COLS).fill(y));
  return t;
}

describe('rng & trig', () => {
  it('rng is reproducible', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const xs = Array.from({ length: 5 }, () => a.next());
    expect(xs).toEqual(Array.from({ length: 5 }, () => b.next()));
    for (const x of xs) expect(x).toBeGreaterThanOrEqual(0);
  });
  it('trig table matches key angles', () => {
    expect(sinDeg(90)).toBe(1);
    expect(cosDeg(0)).toBe(1);
    expect(cosDeg(180)).toBe(-1);
    expect(sinDeg(30)).toBeCloseTo(0.5, 12);
    expect(() => sinDeg(181)).toThrow();
  });
});

describe('terrain', () => {
  it('carving removes dirt but not bedrock', () => {
    const t = flatTerrain(800);
    expect(cellAt(t, 500, 410)).toBe(DIRT);
    carveCircle(t, 1000, 820, 30);
    expect(cellAt(t, 500, 410)).toBe(EMPTY);
    carveCircle(t, 1000, WORLD_H - 5, 30);
    expect(cellAt(t, 500, 598)).not.toBe(EMPTY); // bedrock floor survives
  });
});

describe('projectile', () => {
  it('lands near the analytic range on flat ground with no wind', () => {
    const t = flatTerrain(800);
    const tank = createTank(0, 'bulwark', 300, 800);
    const power = 60;
    const res = simulateShot(t, [tank], tank, 45, power, 0);
    expect(res.impact).not.toBeNull();
    const v = power * POWER_TO_SPEED;
    // Muzzle is ~35 units above ground, so it travels a bit further than v^2/g.
    const flat = (v * v) / GRAVITY;
    const dx = res.impact!.x - 300;
    expect(dx).toBeGreaterThan(flat * 0.98);
    expect(dx).toBeLessThan(flat * 1.1);
  });
  it('tail wind carries the shell further', () => {
    const t = flatTerrain(800);
    const tank = createTank(0, 'bulwark', 300, 800);
    const calm = simulateShot(t, [tank], tank, 45, 60, 0).impact!.x;
    const tail = simulateShot(t, [tank], tank, 45, 60, 8).impact!.x;
    expect(tail).toBeGreaterThan(calm + 50);
  });
  it('hits a tank in the path', () => {
    const t = flatTerrain(800);
    const a = createTank(0, 'bulwark', 300, 800);
    const b = createTank(1, 'jackal', 560, 800);
    const res = simulateShot(t, [a, b], a, 0, 100, 0);
    expect(res.impact?.tankId).toBe(1);
  });
});

describe('movement & falling', () => {
  it('spends fuel on flat ground and stops when empty', () => {
    const t = flatTerrain(800);
    const tank = createTank(0, 'bulwark', 300, 800);
    const moved = moveTank(t, tank, 1, 1000);
    // 40 fuel at 0.25/unit = 160 units
    expect(moved).toBe(160);
    expect(tank.fuel).toBeCloseTo(0, 6);
  });
  it('charges extra fuel uphill, and Jackal pays half the surcharge', () => {
    const heights = Array.from({ length: COLS }, (_, c) => 900 - Math.max(0, c - 200) * 0.6);
    const t1 = createEmptyTerrain();
    fillTerrain(t1, heights);
    const bul = createTank(0, 'bulwark', 420, 0);
    bul.y = restingY(t1, 420, 0);
    bul.fuel = 20;
    const jack = createTank(1, 'jackal', 420, 0);
    jack.y = restingY(t1, 420, 0);
    jack.fuel = 20;
    const mb = moveTank(t1, bul, 1, 1000);
    const mj = moveTank(t1, jack, 1, 1000);
    expect(mb).toBeLessThan(80); // flat would be 80 units for 20 fuel
    expect(mj).toBeGreaterThan(mb);
  });
  it('refuses to climb a wall', () => {
    const heights = Array.from({ length: COLS }, (_, c) => (c > 200 ? 700 : 800));
    const t = createEmptyTerrain();
    fillTerrain(t, heights);
    const tank = createTank(0, 'jackal', 350, 800);
    const moved = moveTank(t, tank, 1, 200);
    expect(tank.x).toBeLessThan(400);
    expect(moved).toBeLessThan(60);
  });
  it('parachute prevents fall damage; without it the tank is hurt', () => {
    const mk = (chute: boolean) => {
      const t = flatTerrain(1000);
      const tank = createTank(0, 'bulwark', 500, 700);
      tank.parachutes = chute ? 1 : 0;
      const r = settleTank(t, tank, 0)!;
      return { r, tank };
    };
    const a = mk(true);
    expect(a.r.parachute).toBe(true);
    expect(a.tank.hp).toBe(TANK_CLASSES.bulwark.hp);
    expect(a.tank.parachutes).toBe(0);
    const b = mk(false);
    expect(b.r.parachute).toBe(false);
    expect(b.r.damage).toBe(Math.floor((300 - FALL_SAFE) / 10) * 2);
    expect(b.tank.hp).toBe(TANK_CLASSES.bulwark.hp - b.r.damage);
  });
  it('parachute drifts with the wind', () => {
    const t = flatTerrain(1000);
    const tank = createTank(0, 'bulwark', 500, 700);
    const r = settleTank(t, tank, 10)!;
    expect(r.toX).toBeGreaterThan(500);
  });
  it('clamps aim to the class elevation range', () => {
    expect(clampAngle('bulwark', 85)).toBe(70);
    expect(clampAngle('bulwark', 95)).toBe(110);
    expect(clampAngle('jackal', 30)).toBe(30);
  });
});

describe('damage', () => {
  it('AP beats Standard against heavy armor, HE splashes widest', () => {
    expect(directHit(AMMO.ap, 'bulwark', 'front', 1, 'jackal').damage).toBeGreaterThan(directHit(AMMO.standard, 'bulwark', 'front', 1, 'jackal').damage);
    expect(splashDamage(AMMO.he, 40)).toBeGreaterThan(0);
    expect(splashDamage(AMMO.standard, 40)).toBe(0);
    expect(splashDamage(AMMO.he, 0)).toBe(AMMO.he.splash);
  });
});

// --- match flow ---------------------------------------------------------------------

/** Fire a perfectly flat point-blank shot at the opponent by teleporting it next to us. */
function forceKillShot(s: MatchState): Command {
  const me = s.tanks[s.turn];
  const them = s.tanks[1 - s.turn];
  them.x = me.x + 60 * me.facing;
  them.y = me.y;
  them.hp = 1;
  return { t: 'fire', ammo: 'standard', angle: me.facing === 1 ? 0 : 180, power: 40 };
}

describe('match', () => {
  it('alternates turns and changes wind within limits', () => {
    const { state } = createMatch({ seed: 7, classes: ['bulwark', 'jackal'] });
    const first = state.turn;
    const ev = applyCommand(state, { t: 'fire', ammo: 'standard', angle: 90, power: 5 });
    expect(ev.some((e) => e.e === 'shot')).toBe(true);
    expect(state.turn).toBe(1 - first);
    expect(Math.abs(state.wind)).toBeLessThanOrEqual(10);
  });
  it('ignores out-of-stock ammo', () => {
    const { state } = createMatch({ seed: 3, classes: ['bulwark', 'jackal'] });
    state.tanks[state.turn].ammo.ap = 0;
    const turn = state.turn;
    expect(applyCommand(state, { t: 'fire', ammo: 'ap', angle: 45, power: 50 })).toEqual([]);
    expect(state.turn).toBe(turn);
  });
  it('plays a best-of-3 to completion', () => {
    const { state } = createMatch({ seed: 11, classes: ['bulwark', 'jackal'] });
    let guard = 0;
    while (state.phase !== 'matchOver' && guard++ < 10) {
      const ev = applyCommand(state, forceKillShot(state));
      expect(ev.some((e) => e.e === 'roundEnd')).toBe(true);
      if (state.phase === 'roundOver') {
        applyCommand(state, { t: 'nextRound' });
        applyCommand(state, { t: 'ready', player: 0 });
        applyCommand(state, { t: 'ready', player: 1 });
      }
    }
    expect(state.phase).toBe('matchOver');
    expect(Math.max(...state.scores)).toBe(2);
    expect(state.round).toBeGreaterThanOrEqual(2);
    expect(state.round).toBeLessThanOrEqual(3);
  });
});

describe('determinism', () => {
  const log: Command[] = [
    { t: 'buy', player: 0, item: 'he' },
    { t: 'buy', player: 1, item: 'he' },
    { t: 'buy', player: 1, item: 'shieldLight' },
    { t: 'buy', player: 0, item: 'ap' },
    { t: 'buy', player: 1, item: 'ap' },
    { t: 'ready', player: 0 },
    { t: 'ready', player: 1 },
    { t: 'move', dir: 1, dist: 40 },
    { t: 'selectAmmo', ammo: 'he' },
    { t: 'fire', ammo: 'he', angle: 50, power: 70 },
    { t: 'move', dir: -1, dist: 60 },
    { t: 'fire', ammo: 'ap', angle: 130, power: 80 },
    { t: 'fire', ammo: 'standard', angle: 60, power: 75 },
    { t: 'aim', angle: 120, power: 66 },
    { t: 'fire', ammo: 'standard', angle: 125, power: 72 },
    { t: 'fire', ammo: 'he', angle: 40, power: 90 },
  ];
  const run = (s: MatchState, cmds: Command[]) => {
    for (const c of cmds) applyCommand(s, c);
    return hashState(s);
  };
  it('same seed + same commands => same final state', () => {
    const a = createRawMatch({ seed: 1234, classes: ['bulwark', 'jackal'] }).state;
    const b = createRawMatch({ seed: 1234, classes: ['bulwark', 'jackal'] }).state;
    expect(run(a, log)).toBe(run(b, log));
  });
  it('a cloned mid-match state continues identically', () => {
    const a = createRawMatch({ seed: 99, classes: ['jackal', 'bulwark'] }).state;
    run(a, log.slice(0, 9));
    const b = cloneState(a);
    expect(hashState(b)).toBe(hashState(a));
    expect(run(a, log.slice(9))).toBe(run(b, log.slice(9)));
  });
  it('different seeds give different maps', () => {
    const a = createMatch({ seed: 1, classes: ['bulwark', 'jackal'] }).state;
    const b = createMatch({ seed: 2, classes: ['bulwark', 'jackal'] }).state;
    expect(hashState(a)).not.toBe(hashState(b));
  });
});

describe('collapse', () => {
  it('floating dirt falls and steep walls slump', async () => {
    const { collapseTerrain, surfaceY } = await import('../../src/sim');
    const t = flatTerrain(800);
    // carve a cave under the surface: the roof should fall in
    carveCircle(t, 1000, 860, 40);
    expect(cellAt(t, 500, 405)).toBe(DIRT); // roof still hanging
    const r = collapseTerrain(t, 470, 530);
    expect(r).not.toBeNull();
    expect(cellAt(t, 500, 405)).toBe(EMPTY);
    // no overhangs left in those columns
    for (let c = 470; c < 530; c++) {
      let seenSolid = false;
      for (let row = 0; row < 600; row++) {
        const v = cellAt(t, c, row);
        if (v !== EMPTY) seenSolid = true;
        else expect(seenSolid).toBe(false);
      }
    }
    // the surface around the hole is no steeper than the angle of repose
    for (let x = 900; x < 1100; x += 2) expect(Math.abs(surfaceY(t, x + 2) - surfaceY(t, x))).toBeLessThanOrEqual(2 * 2 + 0.01);
  });
});

describe('ai', () => {
  it('a veteran walks its fire onto a stationary target', async () => {
    const { planShot } = await import('../../src/sim');
    let hits = 0;
    let n = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { state } = createMatch({ seed, classes: ['bulwark', 'jackal'] });
      const me = state.tanks[state.turn];
      const target = state.tanks[1 - state.turn];
      me.hp = target.hp = 1e6;
      state.intel[me.id][target.id].revealedUntil = 1e9; // this test is about aim, not fog
      for (let k = 0; k < 3; k++) {
        state.turn = me.id;
        const before = target.hp;
        applyCommand(state, planShot(state, 'veteran'));
        n++;
        if (target.hp < before) hits++;
      }
    }
    expect(hits).toBeGreaterThanOrEqual(Math.ceil(n * 0.5));
  });
  it('plans are deterministic', async () => {
    const { planShot } = await import('../../src/sim');
    const a = createMatch({ seed: 5, classes: ['bulwark', 'jackal'] }).state;
    const b = createMatch({ seed: 5, classes: ['bulwark', 'jackal'] }).state;
    expect(planShot(a, 'regular')).toEqual(planShot(b, 'regular'));
  });
});

describe('ai walk-in', () => {
  it('repeat shots build up, moving resets them', () => {
    const { state } = createMatch({ seed: 21, classes: ['bulwark', 'jackal'] });
    const ai = state.tanks[state.turn];
    const human = state.tanks[1 - state.turn];
    ai.hp = human.hp = 9999; // the straight-up test shots land on the shooter
    const lob = (s: MatchState) => applyCommand(s, { t: 'fire', ammo: 'standard', angle: 90, power: 5 });
    lob(state); // ai shot 1
    lob(state); // human
    lob(state); // ai shot 2, nobody moved
    expect(ai.walkIn).toBe(2);
    const hx = human.x;
    applyCommand(state, { t: 'move', dir: human.facing, dist: 60 }); // human relocates
    expect(Math.abs(human.x - hx)).toBeGreaterThan(30);
    lob(state);
    lob(state); // ai shot 3, target moved
    expect(ai.walkIn).toBe(1);
  });
});
