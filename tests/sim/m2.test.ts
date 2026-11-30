import { describe, expect, it } from 'vitest';
import {
  AMMO,
  ECONOMY,
  SHIELDS,
  applyCommand,
  cellAt,
  cloneState,
  createEmptyTerrain,
  createMatch,
  createTank,
  directHit,
  fillTerrain,
  hashState,
  hitGeometry,
  hitTank,
  hitbox,
  COLS,
  planShop,
  DIFFICULTIES,
  type MatchState,
} from '../../src/sim';

const ready = (s: MatchState) => {
  applyCommand(s, { t: 'ready', player: 0 });
  applyCommand(s, { t: 'ready', player: 1 });
};

describe('shop & economy', () => {
  it('starts in the shop with starting credits', () => {
    const { state } = createMatch({ seed: 1, classes: ['bulwark', 'jackal'] });
    expect(state.phase).toBe('shopping');
    expect(state.players.map((p) => p.credits)).toEqual([ECONOMY.start, ECONOMY.start]);
    // turn commands are ignored while shopping
    expect(applyCommand(state, { t: 'fire', ammo: 'standard', angle: 45, power: 50 })).toEqual([]);
  });
  it('buy/sell respect credits, limits and refunds', () => {
    const { state } = createMatch({ seed: 1, classes: ['bulwark', 'jackal'] });
    const p = state.players[0];
    for (let i = 0; i < 5; i++) applyCommand(state, { t: 'buy', player: 0, item: 'he' });
    expect(p.inventory.he).toBe(3); // limit 3
    expect(p.credits).toBe(ECONOMY.start - 3 * 150);
    applyCommand(state, { t: 'buy', player: 0, item: 'deflector' }); // too expensive now
    expect(p.inventory.deflector).toBe(0);
    applyCommand(state, { t: 'sell', player: 0, item: 'he' });
    expect(p.inventory.he).toBe(2);
    expect(p.credits).toBe(ECONOMY.start - 2 * 150);
  });
  it('deploys bought gear into the tank and carries leftovers to the next round', () => {
    const { state } = createMatch({ seed: 2, classes: ['bulwark', 'jackal'] });
    applyCommand(state, { t: 'buy', player: 0, item: 'ap' });
    applyCommand(state, { t: 'buy', player: 0, item: 'shieldLight' });
    applyCommand(state, { t: 'buy', player: 0, item: 'parachute' });
    ready(state);
    expect(state.phase).toBe('aiming');
    const t0 = state.tanks[0];
    expect(t0.ammo.ap).toBe(1);
    expect(t0.items.shieldLight).toBe(1);
    expect(t0.parachutes).toBe(2);
    // end the round by killing player 1
    state.tanks[1].hp = 1;
    state.tanks[1].x = t0.x + 60;
    state.tanks[1].y = t0.y;
    state.turn = 0;
    t0.facing = 1;
    const before = state.players[0].credits;
    applyCommand(state, { t: 'fire', ammo: 'standard', angle: 0, power: 40 });
    expect(state.phase).toBe('roundOver');
    expect(state.players[0].inventory.ap).toBe(1); // unused, carried over
    expect(state.players[0].inventory.shieldLight).toBe(1);
    expect(state.players[0].credits).toBeGreaterThanOrEqual(before + ECONOMY.kill + ECONOMY.survive);
  });
  it('pays income at the start of each turn', () => {
    const { state, events } = createMatch({ seed: 3, classes: ['bulwark', 'jackal'] });
    void events;
    const evs = [...applyCommand(state, { t: 'ready', player: 0 }), ...applyCommand(state, { t: 'ready', player: 1 })];
    const inc = evs.find((e) => e.e === 'credits');
    expect(inc && inc.e === 'credits' && inc.reason).toBe('turn');
    expect(state.players[state.turn].credits).toBe(ECONOMY.start + ECONOMY.perTurn);
  });
  it('AI shopping stays within its credits and readies up', () => {
    for (const d of DIFFICULTIES) {
      const { state } = createMatch({ seed: 4, classes: ['bulwark', 'longbow'] });
      for (const c of planShop(state, 1, d)) applyCommand(state, c);
      expect(state.players[1].credits).toBeGreaterThanOrEqual(0);
      expect(state.players[1].ready).toBe(true);
    }
  });
});

describe('armor facing', () => {
  const t = createTank(0, 'bulwark', 1000, 800); // faces left (x > world/2 is false -> faces right)
  it('detects front, rear and top', () => {
    t.facing = 1;
    expect(hitGeometry(t, t.x + 19, t.y - 8, -800, 50).face).toBe('front');
    expect(hitGeometry(t, t.x - 19, t.y - 8, 800, 50).face).toBe('rear');
    expect(hitGeometry(t, t.x, t.y - 22, 100, 900).face).toBe('top');
    expect(hitGeometry(t, t.x, t.y - 8, 800, 0).face).toBe('side');
  });
  it('rear and roof hurt more than the front; shallow hits on thick armor ricochet', () => {
    const front = directHit(AMMO.standard, 'bulwark', 'front', 1, 'jackal').damage;
    const rear = directHit(AMMO.standard, 'bulwark', 'rear', 1, 'jackal').damage;
    const top = directHit(AMMO.standard, 'bulwark', 'top', 0.95, 'jackal').damage;
    expect(rear).toBeGreaterThan(front);
    expect(top).toBeGreaterThan(front);
    expect(directHit(AMMO.standard, 'bulwark', 'front', 0.2, 'jackal').ricochet).toBe(true);
    expect(directHit(AMMO.ap, 'jackal', 'front', 0.3, 'jackal').ricochet).toBe(false); // AP punches through
  });
  it('Longbow gets a roof bonus; Hornet hits softer', () => {
    const roof = (shooter: 'longbow' | 'jackal' | 'hornet') => directHit(AMMO.he, 'bulwark', 'top', 1, shooter).damage;
    expect(roof('longbow')).toBeGreaterThan(roof('jackal'));
    expect(roof('hornet')).toBeLessThan(roof('jackal'));
  });
});

describe('shields', () => {
  it('absorb damage before HP and break', () => {
    const t = createTank(0, 'jackal', 500, 800);
    t.shield = { kind: 'shieldLight', hp: SHIELDS.shieldLight.hp };
    const r1 = hitTank(t, 10);
    expect(r1).toEqual({ absorbed: 10, hpDamage: 0, shieldBroke: false });
    const r2 = hitTank(t, 30);
    expect(r2.absorbed).toBe(15);
    expect(r2.hpDamage).toBe(15);
    expect(r2.shieldBroke).toBe(true);
    expect(t.shield).toBeNull();
    expect(t.hp).toBe(70 - 15);
  });
  it('heavy shields take extra from cluster bomblets', () => {
    const t = createTank(0, 'jackal', 500, 800);
    t.shield = { kind: 'shieldHeavy', hp: 60 };
    hitTank(t, 20, true);
    expect(t.shield!.hp).toBe(30);
  });
  it('a shield can be raised once per turn from inventory', () => {
    const { state } = createMatch({ seed: 5, classes: ['bulwark', 'jackal'] });
    applyCommand(state, { t: 'buy', player: 0, item: 'shieldLight' });
    applyCommand(state, { t: 'buy', player: 1, item: 'shieldLight' });
    applyCommand(state, { t: 'buy', player: 0, item: 'shieldLight' });
    applyCommand(state, { t: 'buy', player: 1, item: 'shieldLight' });
    ready(state);
    const me = state.tanks[state.turn];
    expect(applyCommand(state, { t: 'use', item: 'shieldLight' }).some((e) => e.e === 'shieldUp')).toBe(true);
    expect(applyCommand(state, { t: 'use', item: 'shieldLight' })).toEqual([]);
    expect(me.shield?.kind).toBe('shieldLight');
    expect(me.items.shieldLight).toBe(1);
  });
  it('deflector outcomes are deterministic', () => {
    const play = () => {
      const { state } = createMatch({ seed: 6, classes: ['bulwark', 'jackal'] });
      ready(state);
      for (const t of state.tanks) t.shield = { kind: 'deflector', hp: 30 };
      for (let i = 0; i < 6; i++) applyCommand(state, { t: 'fire', ammo: 'standard', angle: state.turn === 0 ? 40 : 140, power: 88 });
      return hashState(state);
    };
    expect(play()).toBe(play());
  });
});

describe('special ammo', () => {
  it('cluster drops five bomblets', () => {
    const { state } = createMatch({ seed: 7, classes: ['bulwark', 'jackal'] });
    ready(state);
    const me = state.tanks[state.turn];
    me.ammo.cluster = 1;
    const evs = applyCommand(state, { t: 'fire', ammo: 'cluster', angle: me.facing === 1 ? 50 : 130, power: 70 });
    const cl = evs.find((e) => e.e === 'cluster');
    expect(cl && cl.e === 'cluster' && cl.paths.length).toBe(5);
    expect(evs.filter((e) => e.e === 'explosion').length).toBeGreaterThanOrEqual(3);
    expect(me.ammo.cluster).toBe(0);
  });
  it('earthmover adds dirt but never inside a tank', () => {
    const { state } = createMatch({ seed: 8, classes: ['bulwark', 'jackal'] });
    ready(state);
    const me = state.tanks[state.turn];
    me.ammo.earthmover = 1;
    const before = cloneState(state);
    const evs = applyCommand(state, { t: 'fire', ammo: 'earthmover', angle: 90, power: 25 });
    const mound = evs.find((e) => e.e === 'mound');
    expect(mound).toBeTruthy();
    let added = 0;
    for (let i = 0; i < state.terrain.cells.length; i++) if (state.terrain.cells[i] && !before.terrain.cells[i]) added++;
    expect(added).toBeGreaterThan(100);
    // the shooter's own hull is still clear
    const b = hitbox(me);
    for (let x = b.x0 + 2; x < b.x1 - 2; x += 2) for (let y = b.y0 + 2; y < b.y1 - 2; y += 2) expect(cellAt(state.terrain, Math.floor(x / 2), Math.floor(y / 2))).toBe(0);
  });
});

describe('terrain helpers', () => {
  it('flat test terrain works', () => {
    const t = createEmptyTerrain();
    fillTerrain(t, new Array(COLS).fill(800));
    expect(cellAt(t, 10, 401)).not.toBe(0);
  });
});
