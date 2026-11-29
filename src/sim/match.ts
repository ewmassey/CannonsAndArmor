import { AMMO, AmmoId, ROUNDS_TO_WIN, TankClassId, WIND_MAX, WIND_MIN, WIND_STEP, WORLD_W, TANK_CLASSES } from './config';
import { directDamage, distToTank, splashDamage } from './damage';
import { simulateShot } from './projectile';
import { WALK_IN_TOLERANCE } from './ai';
import { Rng } from './rng';
import { COLS, DirtyRect, ROWS, Terrain, carveCircle, collapseTerrain, createEmptyTerrain, fillTerrain, generateHeights } from './terrain';
import { FallResult, Tank, applyDamage, clampAngle, clampPower, createTank, moveTank, restingY, settleTank } from './tank';

export type Phase = 'aiming' | 'roundOver' | 'matchOver';

export interface MatchSetup {
  seed: number;
  classes: [TankClassId, TankClassId];
}

export interface MatchState {
  setup: MatchSetup;
  rng: Rng;
  terrain: Terrain;
  tanks: Tank[];
  round: number;
  scores: number[];
  turn: number;
  turnNumber: number;
  firstPlayer: number;
  wind: number;
  phase: Phase;
}

/** Player inputs. A turn is fully described by its commands, so matches replay exactly. */
export type Command =
  | { t: 'move'; dir: 1 | -1; dist: number }
  | { t: 'aim'; angle: number; power: number }
  | { t: 'selectAmmo'; ammo: AmmoId }
  | { t: 'fire'; ammo: AmmoId; angle: number; power: number }
  | { t: 'skip' }
  | { t: 'nextRound' };

export type SimEvent =
  | { e: 'roundStart'; round: number }
  | { e: 'turnStart'; player: number; wind: number; turnNumber: number }
  | { e: 'moved'; tank: number; x: number; y: number; fuel: number; facing: 1 | -1 }
  | { e: 'aimed'; tank: number; angle: number; power: number }
  | { e: 'ammoSelected'; tank: number; ammo: AmmoId }
  | { e: 'shot'; tank: number; ammo: AmmoId; angle: number; power: number; path: number[]; impact: { x: number; y: number; tankId: number | null } | null }
  | {
      e: 'explosion';
      x: number;
      y: number;
      ammo: AmmoId;
      radius: number;
      crater: number;
      rect: DirtyRect;
      /** Terrain columns c0..c1 (all rows) right after the blast, before loose ground fell. */
      pre?: { c0: number; c1: number; cells: Uint8Array };
    }
  | { e: 'collapse'; rect: DirtyRect }
  | { e: 'damage'; tank: number; amount: number; hp: number; source: 'direct' | 'splash' | 'fall' }
  | ({ e: 'fell'; tank: number } & FallResult)
  | { e: 'destroyed'; tank: number }
  | { e: 'roundEnd'; winner: number | null; scores: number[] }
  | { e: 'matchEnd'; winner: number };

export function createMatch(setup: MatchSetup): { state: MatchState; events: SimEvent[] } {
  const rng = new Rng(setup.seed);
  const state: MatchState = {
    setup,
    rng,
    terrain: createEmptyTerrain(),
    tanks: [],
    round: 0,
    scores: [0, 0],
    turn: 0,
    turnNumber: 0,
    firstPlayer: rng.int(0, 1),
    wind: 0,
    phase: 'aiming',
  };
  const events: SimEvent[] = [];
  startRound(state, events);
  return { state, events };
}

function startRound(s: MatchState, events: SimEvent[]): void {
  s.round += 1;
  const x0 = s.rng.int(350, 650);
  const x1 = WORLD_W - s.rng.int(350, 650);
  fillTerrain(s.terrain, generateHeights(s.rng, [x0, x1]));
  s.tanks = [x0, x1].map((x, i) => {
    const t = createTank(i, s.setup.classes[i], x, 0);
    t.y = restingY(s.terrain, x, 0);
    return t;
  });
  s.wind = s.rng.int(-5, 5);
  s.turn = s.round === 1 ? s.firstPlayer : (s.firstPlayer + s.round - 1) % 2;
  s.turnNumber = 1;
  s.phase = 'aiming';
  events.push({ e: 'roundStart', round: s.round });
  events.push({ e: 'turnStart', player: s.turn, wind: s.wind, turnNumber: s.turnNumber });
}

function nextTurn(s: MatchState, events: SimEvent[]): void {
  let next = s.turn;
  for (let i = 0; i < s.tanks.length; i++) {
    next = (next + 1) % s.tanks.length;
    if (s.tanks[next].alive) break;
  }
  s.turn = next;
  s.turnNumber += 1;
  s.wind = Math.max(WIND_MIN, Math.min(WIND_MAX, s.wind + s.rng.int(-WIND_STEP, WIND_STEP)));
  const t = s.tanks[next];
  t.fuel = TANK_CLASSES[t.cls].fuel;
  if (t.ammo[t.ammoSel] <= 0) t.ammoSel = 'standard';
  events.push({ e: 'turnStart', player: s.turn, wind: s.wind, turnNumber: s.turnNumber });
}

function checkRoundEnd(s: MatchState, events: SimEvent[]): boolean {
  const alive = s.tanks.filter((t) => t.alive);
  if (alive.length > 1) return false;
  const winner = alive.length === 1 ? alive[0].id : null;
  if (winner !== null) s.scores[winner] += 1;
  events.push({ e: 'roundEnd', winner, scores: [...s.scores] });
  if (winner !== null && s.scores[winner] >= ROUNDS_TO_WIN) {
    s.phase = 'matchOver';
    events.push({ e: 'matchEnd', winner });
  } else {
    s.phase = 'roundOver';
  }
  return true;
}

function resolveFire(s: MatchState, tank: Tank, ammoId: AmmoId, angle: number, power: number, events: SimEvent[]): void {
  const ammo = AMMO[ammoId];
  if (Number.isFinite(tank.ammo[ammoId])) tank.ammo[ammoId] -= 1;
  // Walk-in memory (used by the AI): count repeat shots while neither tank moves.
  const foe = s.tanks.find((t) => t.id !== tank.id && t.alive);
  if (foe) {
    const same = Math.abs(foe.x - tank.walkInX) < WALK_IN_TOLERANCE && Math.abs(tank.x - tank.walkInSelfX) < WALK_IN_TOLERANCE;
    tank.walkIn = same ? tank.walkIn + 1 : 1;
    tank.walkInX = foe.x;
    tank.walkInSelfX = tank.x;
  }
  const shot = simulateShot(s.terrain, s.tanks, tank, angle, power, s.wind);
  events.push({ e: 'shot', tank: tank.id, ammo: ammoId, angle, power, path: shot.path, impact: shot.impact });
  const wasAlive = s.tanks.map((t) => t.alive);

  if (shot.impact) {
    const { x, y, tankId } = shot.impact;
    const rect = carveCircle(s.terrain, x, y, ammo.crater);
    const pre = snapshotColumns(s.terrain, rect.c0 - 26, rect.c1 + 26);
    const fell = collapseTerrain(s.terrain, rect.c0, rect.c1);
    events.push({ e: 'explosion', x, y, ammo: ammoId, radius: ammo.radius, crater: ammo.crater, rect, pre: fell ? pre : undefined });
    if (fell) events.push({ e: 'collapse', rect: fell });
    for (const t of s.tanks) {
      if (!t.alive) continue;
      let amount: number;
      let source: 'direct' | 'splash';
      if (t.id === tankId) {
        amount = Math.max(directDamage(ammo, t.cls), splashDamage(ammo, 0));
        source = 'direct';
      } else {
        amount = splashDamage(ammo, distToTank(t, x, y));
        source = 'splash';
      }
      if (amount <= 0) continue;
      applyDamage(t, amount);
      events.push({ e: 'damage', tank: t.id, amount, hp: t.hp, source });
    }
  }

  for (const t of s.tanks) {
    const fall = settleTank(s.terrain, t, s.wind);
    if (!fall) continue;
    events.push({ e: 'fell', tank: t.id, ...fall });
    if (fall.damage > 0) events.push({ e: 'damage', tank: t.id, amount: fall.damage, hp: t.hp, source: 'fall' });
  }

  s.tanks.forEach((t, i) => {
    if (wasAlive[i] && !t.alive) events.push({ e: 'destroyed', tank: t.id });
  });

  if (!checkRoundEnd(s, events)) nextTurn(s, events);
}

function snapshotColumns(t: Terrain, c0: number, c1: number): { c0: number; c1: number; cells: Uint8Array } {
  const a = Math.max(0, c0);
  const b = Math.min(COLS, c1);
  const w = b - a;
  const cells = new Uint8Array(w * ROWS);
  for (let r = 0; r < ROWS; r++) cells.set(t.cells.subarray(r * COLS + a, r * COLS + b), r * w);
  return { c0: a, c1: b, cells };
}

/** Apply one command for the current player. Invalid commands are ignored (no events). */
export function applyCommand(s: MatchState, cmd: Command): SimEvent[] {
  const events: SimEvent[] = [];
  if (cmd.t === 'nextRound') {
    if (s.phase === 'roundOver') startRound(s, events);
    return events;
  }
  if (s.phase !== 'aiming') return events;
  const tank = s.tanks[s.turn];

  switch (cmd.t) {
    case 'move': {
      const dir = cmd.dir === -1 ? -1 : 1;
      const dist = Math.max(0, Math.min(1000, Math.floor(cmd.dist)));
      const facingBefore = tank.facing;
      const moved = moveTank(s.terrain, tank, dir, dist);
      const fall = settleTank(s.terrain, tank, s.wind);
      if (moved > 0 || facingBefore !== tank.facing || fall) {
        events.push({ e: 'moved', tank: tank.id, x: tank.x, y: tank.y, fuel: tank.fuel, facing: tank.facing });
      }
      if (fall) {
        events.push({ e: 'fell', tank: tank.id, ...fall });
        if (fall.damage > 0) events.push({ e: 'damage', tank: tank.id, amount: fall.damage, hp: tank.hp, source: 'fall' });
        if (!tank.alive) {
          events.push({ e: 'destroyed', tank: tank.id });
          if (!checkRoundEnd(s, events)) nextTurn(s, events);
        }
      }
      break;
    }
    case 'aim': {
      tank.angle = clampAngle(tank.cls, cmd.angle);
      tank.power = clampPower(tank.cls, cmd.power);
      events.push({ e: 'aimed', tank: tank.id, angle: tank.angle, power: tank.power });
      break;
    }
    case 'selectAmmo': {
      if (!(cmd.ammo in AMMO) || tank.ammo[cmd.ammo] <= 0) break;
      tank.ammoSel = cmd.ammo;
      events.push({ e: 'ammoSelected', tank: tank.id, ammo: cmd.ammo });
      break;
    }
    case 'fire': {
      if (!(cmd.ammo in AMMO) || tank.ammo[cmd.ammo] <= 0) break;
      tank.angle = clampAngle(tank.cls, cmd.angle);
      tank.power = clampPower(tank.cls, cmd.power);
      tank.ammoSel = cmd.ammo;
      resolveFire(s, tank, cmd.ammo, tank.angle, tank.power, events);
      break;
    }
    case 'skip': {
      nextTurn(s, events);
      break;
    }
  }
  return events;
}

/** Deep copy (used for save/restore and determinism tests). */
export function cloneState(s: MatchState): MatchState {
  return {
    setup: { seed: s.setup.seed, classes: [...s.setup.classes] as [TankClassId, TankClassId] },
    rng: new Rng(s.rng.state),
    terrain: { cells: new Uint8Array(s.terrain.cells) },
    tanks: s.tanks.map((t) => ({ ...t, ammo: { ...t.ammo } })),
    round: s.round,
    scores: [...s.scores],
    turn: s.turn,
    turnNumber: s.turnNumber,
    firstPlayer: s.firstPlayer,
    wind: s.wind,
    phase: s.phase,
  };
}
