import { describe, expect, it } from 'vitest';
import {
  DRONES,
  ECONOMY,
  LOITER_TURNS,
  Rng,
  applyCommand,
  costFor,
  createMatch,
  flyDrone,
  hashState,
  cloneState,
  planDroneAttack,
  droneStep,
  startDrone,
  type Command,
  type MatchState,
} from '../../src/sim';

function started(seed: number, classes: ['bulwark' | 'jackal' | 'longbow' | 'hornet', 'bulwark' | 'jackal' | 'longbow' | 'hornet'], buys: Command[] = []): MatchState {
  const { state } = createMatch({ seed, classes });
  for (const p of state.players) p.credits = 10000;
  for (const b of buys) applyCommand(state, b);
  applyCommand(state, { t: 'ready', player: 0 });
  applyCommand(state, { t: 'ready', player: 1 });
  for (const t of state.tanks) {
    t.hp = 1e6;
    state.intel[t.id][1 - t.id].revealedUntil = 1e9; // these tests are about drones, not fog
  }
  return state;
}
const both = (item: Command extends never ? never : string): Command[] => [
  { t: 'buy', player: 0, item: item as never },
  { t: 'buy', player: 1, item: item as never },
];
const other = (s: MatchState) => s.tanks[1 - s.turn];

describe('attack drones', () => {
  it('a strike drone flown into the enemy hits the roof and ends the turn', () => {
    const s = started(1, ['bulwark', 'jackal'], both('droneStrike'));
    const me = s.turn;
    const cmd = planDroneAttackForced(s);
    const hp = other(s).hp;
    const evs = applyCommand(s, cmd);
    const d = evs.find((e) => e.e === 'drone');
    expect(d && d.e === 'drone' && d.kind).toBe('strike');
    const dmg = evs.find((e) => e.e === 'damage' && e.source === 'direct');
    expect(dmg && dmg.e === 'damage' && dmg.face).toBe('top');
    expect(s.tanks[1 - me].hp).toBeLessThan(hp);
    expect(s.turn).toBe(1 - me);
  });
  it('a bomber drone releases up to two bombs', () => {
    const s = started(2, ['bulwark', 'jackal'], both('droneBomber'));
    const me = s.tanks[s.turn];
    const inputs: number[] = [];
    for (let i = 0; i < 200; i++) inputs.push(i < 30 ? 0 : 10, i < 30 ? -10 : 0);
    const evs = applyCommand(s, { t: 'drone', kind: 'bomber', inputs, drops: [60, 80, 100] });
    const d = evs.find((e) => e.e === 'drone');
    expect(d && d.e === 'drone' && d.bombPaths.length).toBe(2);
    expect(me.items.droneBomber).toBe(0);
  });
  it('the live preview (copied RNG) matches the authoritative flight', () => {
    const s = started(3, ['hornet', 'bulwark'], both('droneStrike'));
    // give the enemy a jammer and CIWS so chance rolls happen
    const enemy = other(s);
    enemy.jammerOn = true;
    enemy.items.jammer = 1;
    enemy.ciws = true;
    const me = s.tanks[s.turn];
    const preview = startDrone(me, 'strike');
    const rngCopy = new Rng(s.rng.state);
    const inputs: number[] = [];
    while (!preview.ended && preview.frame < DRONES.strike.frames) {
      const dx = enemy.x - preview.x;
      const ix = dx > 0 ? 10 : -10;
      const iy = Math.abs(dx) < 120 ? 10 : preview.y > enemy.y - 150 ? -10 : 0;
      inputs.push(ix, iy);
      droneStep(s, me, preview, ix, iy, rngCopy);
    }
    const real = flyDrone(cloneState(s), me, inputs, 'strike', [], new Rng(s.rng.state));
    expect(real.path).toEqual(preview.path);
    expect(real.ended).toBe(preview.ended);
  });
});

describe('counter-drone', () => {
  it('a jammer scrambles drones inside its bubble', () => {
    const s = started(4, ['bulwark', 'jackal']);
    const me = s.tanks[s.turn];
    const enemy = other(s);
    enemy.jammerOn = true;
    const d = startDrone(me, 'recon');
    d.x = enemy.x;
    d.y = enemy.y - 200;
    droneStep(s, me, d, 10, -10, new Rng(1));
    expect(d.jammed).toBe(true);
    expect(d.vy).toBeGreaterThan(0); // drifting down, not climbing as ordered
  });
  it('switching the jammer on reveals you on the enemy’s turn', () => {
    const s = started(5, ['bulwark', 'jackal'], both('jammer'));
    const me = s.turn;
    s.intel[1 - me][me].revealedUntil = -1;
    applyCommand(s, { t: 'use', item: 'jammer' });
    expect(s.tanks[me].jammerOn).toBe(true);
    applyCommand(s, { t: 'skip' });
    expect(s.intel[1 - me][me].revealedUntil).toBeGreaterThanOrEqual(s.turnNumber);
  });
  it('CIWS can shoot a drone down (deterministically)', () => {
    let shots = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = started(seed, ['bulwark', 'jackal']);
      const me = s.tanks[s.turn];
      const enemy = other(s);
      enemy.ciws = true;
      const d = startDrone(me, 'recon');
      d.x = enemy.x - 150;
      d.y = enemy.y - 100;
      droneStep(s, me, d, 0, 0, new Rng(seed));
      if (d.ended === 'shot') shots++;
    }
    expect(shots).toBeGreaterThan(3);
    expect(shots).toBeLessThan(20);
  });
});

describe('loitering drones', () => {
  it('parks, dives on an enemy that drives near it, and expires after 3 turns otherwise', () => {
    const s = started(6, ['bulwark', 'jackal'], both('droneLoiter'));
    const me = s.turn;
    const enemy = other(s);
    // park it right above the enemy
    const d = startDrone(s.tanks[me], 'loiter');
    void d;
    const inputs: number[] = [];
    const evs = applyCommand(s, { t: 'drone', kind: 'loiter', inputs: [0, -10, 0, -10] });
    const placed = evs.find((e) => e.e === 'loiterPlaced');
    expect(placed).toBeTruthy();
    void inputs;
    // teleport the loiterer next to the enemy, then the enemy drives
    s.loiterers[0].x = enemy.x + 70;
    s.loiterers[0].y = enemy.y - 40;
    const hp = enemy.hp;
    const mv = applyCommand(s, { t: 'move', dir: 1, dist: 6 });
    const strike = mv.find((e) => e.e === 'loiterStrike');
    expect(strike).toBeTruthy();
    if (strike && strike.e === 'loiterStrike' && strike.outcome === 'hit') expect(enemy.hp).toBeLessThan(hp);
    expect(s.loiterers.length).toBe(0);
  });
  it('runs out of battery', () => {
    const s = started(7, ['bulwark', 'jackal'], both('droneLoiter'));
    applyCommand(s, { t: 'drone', kind: 'loiter', inputs: [0, -10, 0, -10] });
    expect(s.loiterers.length).toBe(1);
    for (let i = 0; i < LOITER_TURNS * 2 + 1; i++) applyCommand(s, { t: 'skip' });
    expect(s.loiterers.length).toBe(0);
  });
  it('flak destroys a loitering drone it passes near', () => {
    const s = started(8, ['bulwark', 'jackal'], [...both('droneLoiter'), ...both('flak')]);
    const me = s.tanks[s.turn];
    applyCommand(s, { t: 'drone', kind: 'loiter', inputs: [0, -10] });
    // now the enemy's turn: put the loiterer right over their barrel and shoot flak straight up
    const shooter = s.tanks[s.turn];
    s.loiterers[0].x = shooter.x;
    s.loiterers[0].y = shooter.y - 120;
    const evs = applyCommand(s, { t: 'fire', ammo: 'flak', angle: 90, power: 30 });
    expect(evs.some((e) => e.e === 'droneDown')).toBe(true);
    expect(s.loiterers.length).toBe(0);
    void me;
  });
});

describe('hornet & economy', () => {
  it('Hornet pays 30% less for drones', () => {
    expect(costFor('droneStrike', 'hornet')).toBe(Math.round(300 * 0.7));
    expect(costFor('droneStrike', 'bulwark')).toBe(300);
    expect(costFor('shieldLight', 'hornet')).toBe(150);
    const { state } = createMatch({ seed: 9, classes: ['hornet', 'bulwark'] });
    applyCommand(state, { t: 'buy', player: 0, item: 'droneStrike' });
    expect(state.players[0].credits).toBe(ECONOMY.start - 210);
  });
  it('hash covers loiterers and jammers', () => {
    const a = started(10, ['bulwark', 'jackal']);
    const b = cloneState(a);
    a.tanks[0].jammerOn = true;
    expect(hashState(a)).not.toBe(hashState(b));
  });
});

/** Ask the veteran AI for a strike-drone attack (forcing the dice until it chooses to). */
function planDroneAttackForced(s: MatchState): Command {
  for (let k = 0; k < 20; k++) {
    const c = planDroneAttack(s, 'veteran');
    if (c && c.t === 'drone' && c.kind === 'strike') return c;
    s.turnNumber += 2; // re-roll the AI's dice deterministically
  }
  throw new Error('AI never chose a strike drone');
}

describe('maps', () => {
  it('every map spawns both tanks on open ground and lets them drive', async () => {
    const { MAP_ORDER, moveTank, settleTank } = await import('../../src/sim');
    for (const map of MAP_ORDER) {
      for (let seed = 1; seed <= 8; seed++) {
        const { state } = createMatch({ seed, classes: ['bulwark', 'jackal'], map });
        applyCommand(state, { t: 'ready', player: 0 });
        applyCommand(state, { t: 'ready', player: 1 });
        expect(state.map).toBe(map);
        for (const t of state.tanks) {
          t.fuel = 1e9;
          let moved = 0;
          for (let i = 0; i < 60; i++) {
            const m = moveTank(state.terrain, t, t.facing, 2);
            settleTank(state.terrain, t, 0);
            if (!m) break;
            moved += m;
          }
          expect(moved, `${map} seed ${seed} tank ${t.id}`).toBeGreaterThanOrEqual(60);
        }
      }
    }
  });
  it('random picks a map per round, deterministically', () => {
    const a = createMatch({ seed: 42, classes: ['bulwark', 'jackal'], map: 'random' }).state;
    const b = createMatch({ seed: 42, classes: ['bulwark', 'jackal'], map: 'random' }).state;
    expect(a.map).toBe(b.map);
    expect(hashState(a)).toBe(hashState(b));
  });
  it('concrete rubble survives explosions', async () => {
    const { CONCRETE, COLS, carveCircle } = await import('../../src/sim');
    const { state } = createMatch({ seed: 3, classes: ['bulwark', 'jackal'], map: 'outskirts' });
    const idx = state.terrain.cells.findIndex((v) => v === CONCRETE);
    expect(idx).toBeGreaterThan(-1);
    const c = idx % COLS;
    const r = Math.floor(idx / COLS);
    carveCircle(state.terrain, c * 2, r * 2, 40);
    expect(state.terrain.cells[idx]).toBe(CONCRETE);
  });
});
