import {
  AMMO,
  AMMO_ORDER,
  Ammo,
  AmmoId,
  BOMBLET,
  CLUSTER_COUNT,
  CLUSTER_SPREAD,
  ECONOMY,
  FUEL_CANISTER,
  Inventory,
  ItemId,
  ROUNDS_TO_WIN,
  DRONES,
  DRONE_BOMB,
  DRONE_WARHEAD,
  DroneKind,
  FLAK_RADIUS,
  LOITER_CAP,
  LOITER_TRIGGER,
  LOITER_TURNS,
  LOITER_WARHEAD,
  CIWS_CHANCE,
  JAM_CRASH_CHANCE,
  ROD,
  ROD_SHAFT,
  costFor,
  SHIELDS,
  SHOP_BY_ID,
  STRIKE_BOMB,
  STRIKE_OFFSETS,
  STRIKE_SHIELD_MULT,
  ShieldId,
  StrikeKind,
  TANK_CLASSES,
  TankClassId,
  WIND_MAX,
  WIND_MIN,
  WORLD_W,
  emptyInventory,
} from './config';
import { ArmorFace, directHit, distToTank, hitGeometry, hitTank, splashDamage } from './damage';
import { FlightResult, Impact, ShellState, flyShell, muzzle } from './projectile';
import { WALK_IN_TOLERANCE } from './ai';
import { Rng } from './rng';
import { Intel, flyDrone, jammerRadius, newIntel, radarSweep, reveal, updateSightings } from './fog';
import {
  COLS,
  DirtyRect,
  ROWS,
  Terrain,
  addDirtCircle,
  carveCircle,
  collapseTerrain,
  createEmptyTerrain,
  fillTerrain,
  generateHeights,
  MAPS,
  MAP_ORDER,
  MapId,
  addMapFeatures,
} from './terrain';
import { FallResult, Tank, clampAngle, clampPower, createTank, hitbox, moveTank, restingY, settleTank } from './tank';
import { POWER_TO_SPEED } from './config';

export type Phase = 'shopping' | 'aiming' | 'roundOver' | 'matchOver';

export interface MatchSetup {
  seed: number;
  /** One class per player (2-4 players). */
  classes: TankClassId[];
  /** Team of each player; defaults to everyone on their own team (free-for-all). */
  teams?: number[];
  /** Battlefield; 'random' picks a new one each round. Defaults to Ridgeline. */
  map?: MapId | 'random';
}

export interface PlayerState {
  credits: number;
  inventory: Inventory;
  ready: boolean;
}

export interface PendingStrike {
  player: number;
  kind: StrikeKind;
  x: number;
}

export interface Loiterer {
  id: number;
  owner: number;
  x: number;
  y: number;
  /** Owner turns left before it runs out of battery. */
  turnsLeft: number;
}

export interface MatchState {
  setup: MatchSetup;
  rng: Rng;
  terrain: Terrain;
  tanks: Tank[];
  players: PlayerState[];
  /** intel[observer][enemy]: what each player knows about each enemy tank. */
  intel: Intel[][];
  /** Fire support called in, landing at the start of the caller's next turn. */
  pending: PendingStrike[];
  /** Parked loitering drones waiting to dive on an enemy that drives near. */
  loiterers: Loiterer[];
  nextDroneId: number;
  /** This round's battlefield. */
  map: MapId;
  /** Team of each player (index = player id). Scores are kept per team. */
  teams: number[];
  /** Where each tank deployed this round (public knowledge). */
  spawnXs: number[];
  round: number;
  scores: number[];
  turn: number;
  turnNumber: number;
  firstPlayer: number;
  wind: number;
  phase: Phase;
}

/** Player inputs. A match is fully described by its seed + commands, so it replays exactly. */
export type Command =
  // shopping (both players at once, so they name the player)
  | { t: 'buy'; player: number; item: ItemId }
  | { t: 'sell'; player: number; item: ItemId }
  | { t: 'ready'; player: number }
  // the current player's turn
  | { t: 'move'; dir: 1 | -1; dist: number }
  | { t: 'aim'; angle: number; power: number }
  | { t: 'selectAmmo'; ammo: AmmoId }
  | { t: 'use'; item: ShieldId | 'fuel' | 'scan' | 'jammer' }
  | { t: 'drone'; kind?: DroneKind; inputs: number[]; drops?: number[] }
  | { t: 'callStrike'; kind: StrikeKind; x: number }
  | { t: 'fire'; ammo: AmmoId; angle: number; power: number }
  | { t: 'skip' }
  | { t: 'nextRound' };

export interface FlightMark {
  /** Frame index into the shot path where it happened. */
  frame: number;
  kind: 'ricochet' | 'deflect';
  x: number;
  y: number;
  tankId: number;
}

export type SimEvent =
  | { e: 'roundStart'; round: number; map: MapId }
  | { e: 'shop'; player: number; credits: number; inventory: Inventory }
  | { e: 'deploy' }
  | { e: 'turnStart'; player: number; wind: number; turnNumber: number }
  | { e: 'credits'; player: number; amount: number; total: number; reason: 'turn' | 'damage' | 'kill' | 'survive' }
  | { e: 'moved'; tank: number; x: number; y: number; fuel: number; facing: 1 | -1 }
  | { e: 'aimed'; tank: number; angle: number; power: number }
  | { e: 'ammoSelected'; tank: number; ammo: AmmoId }
  | { e: 'shieldUp'; tank: number; kind: ShieldId; hp: number }
  | { e: 'refuel'; tank: number; fuel: number }
  | { e: 'scan'; player: number; revealed: number[] }
  | { e: 'drone'; tank: number; kind: DroneKind; path: number[]; revealed: number[]; ended: string; bombPaths: number[][] }
  | { e: 'loiterPlaced'; id: number; owner: number; x: number; y: number }
  | { e: 'loiterStrike'; id: number; owner: number; path: number[]; outcome: 'hit' | 'jammed' | 'shot' }
  | { e: 'loiterExpired'; id: number }
  | { e: 'droneDown'; id: number; x: number; y: number }
  | { e: 'jammer'; tank: number; on: boolean }
  | { e: 'strikeMarked'; player: number; kind: StrikeKind; x: number }
  | { e: 'strikeIncoming'; player: number; kind: StrikeKind; x: number; paths: number[][] }
  | {
      e: 'shot';
      tank: number;
      ammo: AmmoId;
      angle: number;
      power: number;
      path: number[];
      impact: Impact | null;
      marks: FlightMark[];
    }
  | { e: 'cluster'; tank: number; paths: number[][] }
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
  | { e: 'mound'; x: number; y: number; radius: number; rect: DirtyRect }
  | { e: 'collapse'; rect: DirtyRect }
  | { e: 'shield'; tank: number; absorbed: number; hp: number; broke: boolean }
  | {
      e: 'damage';
      tank: number;
      amount: number;
      hp: number;
      source: 'direct' | 'splash' | 'fall';
      face?: ArmorFace;
      mult?: number;
    }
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
    players: setup.classes.map(() => ({ credits: ECONOMY.start, inventory: emptyInventory(), ready: false })),
    intel: setup.classes.map(() => setup.classes.map(() => newIntel())),
    pending: [],
    loiterers: [],
    nextDroneId: 1,
    map: 'ridgeline',
    teams: setup.teams && setup.teams.length === setup.classes.length ? [...setup.teams] : setup.classes.map((_, i) => i),
    spawnXs: [],
    round: 0,
    scores: [],
    turn: 0,
    turnNumber: 0,
    firstPlayer: rng.int(0, setup.classes.length - 1),
    wind: 0,
    phase: 'shopping',
  };
  state.scores = new Array(Math.max(...state.teams) + 1).fill(0);
  const events: SimEvent[] = [];
  startRound(state, events);
  return { state, events };
}

/** Are two players enemies (on different teams)? */
export function areEnemies(s: MatchState, a: number, b: number): boolean {
  return a !== b && s.teams[a] !== s.teams[b];
}

/**
 * Deployment spots. Two tanks keep the classic ~2100-unit duel distance; three or four spread out
 * across the map, with teammates deploying next to each other.
 */
function spawnPositions(s: MatchState): number[] {
  const n = s.tanks.length || s.setup.classes.length;
  if (n === 2) {
    const half = s.rng.int(950, 1150);
    return [WORLD_W / 2 - half, WORLD_W / 2 + half];
  }
  const margin = 380;
  const step = (WORLD_W - 2 * margin) / (n - 1);
  const slots = Array.from({ length: n }, (_, i) => Math.round(margin + i * step + s.rng.int(-70, 70)));
  // order players so teammates sit side by side (free-for-all: by player id)
  const order = s.setup.classes.map((_, i) => i).sort((a, b) => s.teams[a] - s.teams[b] || a - b);
  const xs = new Array<number>(n);
  order.forEach((p, k) => (xs[p] = slots[k]));
  return xs;
}

/** New battlefield, then the shop. Tanks deploy once both players are ready. */
function startRound(s: MatchState, events: SimEvent[]): void {
  s.round += 1;
  const choice = s.setup.map ?? 'ridgeline';
  s.map = choice === 'random' ? MAP_ORDER[s.rng.int(0, MAP_ORDER.length - 1)] : choice;
  const xs = spawnPositions(s);
  s.spawnXs = xs;
  fillTerrain(s.terrain, generateHeights(s.rng, xs, s.map));
  addMapFeatures(s.terrain, s.rng, s.map, xs);
  s.tanks = xs.map((x, i) => {
    const t = createTank(i, s.setup.classes[i], x, 0);
    t.y = restingY(s.terrain, x, 0);
    return t;
  });
  s.wind = s.rng.int(-MAPS[s.map].windStart, MAPS[s.map].windStart);
  s.turn = (s.firstPlayer + s.round - 1) % s.tanks.length;
  s.turnNumber = 0;
  s.phase = 'shopping';
  s.intel = s.tanks.map(() => s.tanks.map(() => newIntel()));
  s.pending = [];
  s.loiterers = [];
  for (const p of s.players) p.ready = false;
  events.push({ e: 'roundStart', round: s.round, map: s.map });
  s.players.forEach((p, i) => events.push({ e: 'shop', player: i, credits: p.credits, inventory: { ...p.inventory } }));
}

/** Load each player's inventory into their tank and start the first turn. */
function deploy(s: MatchState, events: SimEvent[]): void {
  s.tanks.forEach((t, i) => {
    const inv = s.players[i].inventory;
    for (const a of AMMO_ORDER) if (a !== 'standard') t.ammo[a] = inv[a as ItemId];
    t.items = {
      shieldLight: inv.shieldLight,
      shieldHeavy: inv.shieldHeavy,
      deflector: inv.deflector,
      fuel: inv.fuel,
      scan: inv.scan,
      drone: inv.drone,
      airstrike: inv.airstrike,
      rod: inv.rod,
      droneStrike: inv.droneStrike,
      droneBomber: inv.droneBomber,
      droneLoiter: inv.droneLoiter,
      jammer: inv.jammer,
    };
    t.jammerOn = false;
    // CIWS is fitted for one round.
    t.ciws = inv.ciws > 0;
    if (t.ciws) inv.ciws -= 1;
    // Radar is fitted for one round.
    t.radar = inv.radar > 0;
    if (t.radar) inv.radar -= 1;
    t.chuteExtra = inv.parachute;
    t.parachutes = 1 + inv.parachute;
  });
  s.phase = 'aiming';
  events.push({ e: 'deploy' });
  updateSightings(s);
  beginTurn(s, events);
}

/** Leftover gear goes back to the player's inventory at the end of a round. */
function stowInventory(s: MatchState): void {
  s.tanks.forEach((t, i) => {
    const inv = s.players[i].inventory;
    for (const a of AMMO_ORDER) if (a !== 'standard') inv[a as ItemId] = Math.max(0, t.ammo[a]);
    inv.shieldLight = t.items.shieldLight;
    inv.shieldHeavy = t.items.shieldHeavy;
    inv.deflector = t.items.deflector;
    inv.fuel = t.items.fuel;
    inv.scan = t.items.scan;
    inv.drone = t.items.drone;
    inv.airstrike = t.items.airstrike;
    inv.rod = t.items.rod;
    inv.droneStrike = t.items.droneStrike;
    inv.droneBomber = t.items.droneBomber;
    inv.droneLoiter = t.items.droneLoiter;
    inv.jammer = t.items.jammer;
    inv.parachute = t.chuteExtra;
  });
}

function addCredits(s: MatchState, player: number, amount: number, reason: 'turn' | 'damage' | 'kill' | 'survive', events: SimEvent[]): void {
  if (amount <= 0) return;
  const p = s.players[player];
  p.credits += amount;
  events.push({ e: 'credits', player, amount, total: p.credits, reason });
}

function beginTurn(s: MatchState, events: SimEvent[]): void {
  s.turnNumber += 1;
  const t = s.tanks[s.turn];
  t.fuel = TANK_CLASSES[t.cls].fuel;
  t.usedShieldThisTurn = false;
  t.usedFuelThisTurn = false;
  t.usedScanThisTurn = false;
  t.usedDroneThisTurn = false;
  t.turnsThisRound += 1;
  if (t.ammo[t.ammoSel] <= 0) t.ammoSel = 'standard';
  // An active jammer is loud: the player starting their turn can see whoever is jamming.
  for (const o of s.tanks) if (o.id !== s.turn && o.alive && o.jammerOn) reveal(s, s.turn, o.id, s.turnNumber);
  // The current player's loitering drones burn battery.
  for (const l of s.loiterers.filter((q) => q.owner === s.turn)) {
    l.turnsLeft -= 1;
    if (l.turnsLeft <= 0) events.push({ e: 'loiterExpired', id: l.id });
  }
  s.loiterers = s.loiterers.filter((q) => q.turnsLeft > 0);
  radarSweep(s, s.turn);
  updateSightings(s);
  events.push({ e: 'turnStart', player: s.turn, wind: s.wind, turnNumber: s.turnNumber });
  addCredits(s, s.turn, ECONOMY.perTurn, 'turn', events);
  resolveStrikes(s, s.turn, events);
}

/** Fire support called last turn lands now, before the caller acts. */
function resolveStrikes(s: MatchState, player: number, events: SimEvent[]): void {
  const mine = s.pending.filter((p) => p.player === player);
  if (!mine.length) return;
  s.pending = s.pending.filter((p) => p.player !== player);
  const caller = s.tanks[player];
  const wasAlive = s.tanks.map((t) => t.alive);
  for (const strike of mine) {
    const drops =
      strike.kind === 'rod'
        ? [{ x: strike.x, y: -500, vx: 0, vy: 3000 }]
        : STRIKE_OFFSETS.map((off) => ({ x: strike.x + off, y: -300, vx: 0, vy: 650 }));
    const ammo = strike.kind === 'rod' ? ROD : STRIKE_BOMB;
    const flights = drops.map((d) => flyWithBounces(s, caller, d, ammo, { id: -1, frames: 0 }, false, 0));
    events.push({ e: 'strikeIncoming', player, kind: strike.kind, x: strike.x, paths: flights.map((f) => f.path) });
    for (const f of flights) {
      if (!f.impact) continue;
      explode(s, caller, strike.kind === 'rod' ? 'ap' : 'he', ammo, f.impact.x, f.impact.y, f.direct, false, events, STRIKE_SHIELD_MULT, strike.kind === 'rod' ? ROD_SHAFT : 0);
    }
  }
  settleAll(s, events);
  s.tanks.forEach((t, i) => {
    if (wasAlive[i] && !t.alive) {
      events.push({ e: 'destroyed', tank: t.id });
      if (areEnemies(s, t.id, caller.id)) addCredits(s, caller.id, ECONOMY.kill, 'kill', events);
    }
  });
  updateSightings(s);
  if (!checkRoundEnd(s, events) && !caller.alive) nextTurn(s, events);
}

function settleAll(s: MatchState, events: SimEvent[]): void {
  for (const t of s.tanks) {
    const fall = settleTank(s.terrain, t, s.wind);
    if (!fall) continue;
    events.push({ e: 'fell', tank: t.id, ...fall });
    if (fall.damage > 0) events.push({ e: 'damage', tank: t.id, amount: fall.damage, hp: t.hp, source: 'fall' });
  }
}

function nextTurn(s: MatchState, events: SimEvent[]): void {
  let next = s.turn;
  for (let i = 0; i < s.tanks.length; i++) {
    next = (next + 1) % s.tanks.length;
    if (s.tanks[next].alive) break;
  }
  s.turn = next;
  const step = MAPS[s.map].windStep;
  s.wind = Math.max(WIND_MIN, Math.min(WIND_MAX, s.wind + s.rng.int(-step, step)));
  beginTurn(s, events);
}

function checkRoundEnd(s: MatchState, events: SimEvent[]): boolean {
  const aliveTeams = [...new Set(s.tanks.filter((t) => t.alive).map((t) => s.teams[t.id]))];
  if (aliveTeams.length > 1) return false;
  // `winner` is a team id (in free-for-all, the same as the player id)
  const winner = aliveTeams.length === 1 ? aliveTeams[0] : null;
  if (winner !== null) {
    s.scores[winner] += 1;
    for (const t of s.tanks) if (t.alive && s.teams[t.id] === winner) addCredits(s, t.id, ECONOMY.survive, 'survive', events);
  }
  stowInventory(s);
  events.push({ e: 'roundEnd', winner, scores: [...s.scores] });
  if (winner !== null && s.scores[winner] >= ROUNDS_TO_WIN) {
    s.phase = 'matchOver';
    events.push({ e: 'matchEnd', winner });
  } else {
    s.phase = 'roundOver';
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Firing

interface DirectInfo {
  tankId: number;
  damage: number;
  face: ArmorFace;
  mult: number;
}

/**
 * Fly a shell, handling deflector shields and ricochets (up to 3 bounces). Returns the joined path,
 * the final impact, any direct-hit info, and (for Cluster) the apex.
 */
function flyWithBounces(
  s: MatchState,
  shooter: Tank,
  start: ShellState,
  ammo: Ammo,
  ignore: { id: number; frames: number },
  stopAtApex: boolean,
  wind = s.wind,
): { path: number[]; impact: Impact | null; direct: DirectInfo | null; marks: FlightMark[]; apex: ShellState | null } {
  const path: number[] = [];
  const marks: FlightMark[] = [];
  let cur = start;
  let ign = ignore;
  for (let bounce = 0; bounce < 4; bounce++) {
    const r: FlightResult = flyShell(s.terrain, s.tanks, cur, wind, {
      ignoreTankId: ign.id,
      ignoreFrames: ign.frames,
      rng: s.rng,
      stopAtApex: stopAtApex && bounce === 0,
    });
    const offset = path.length / 2;
    path.push(...(offset === 0 ? r.path : r.path.slice(2)));
    for (const d of r.deflections) marks.push({ frame: offset + d.frame, kind: 'deflect', x: d.x, y: d.y, tankId: d.tankId });
    if (r.apex) return { path, impact: null, direct: null, marks, apex: r.apex };
    const imp = r.impact;
    if (!imp || imp.tankId === null) return { path, impact: imp, direct: null, marks, apex: null };
    const target = s.tanks[imp.tankId];
    const geo = hitGeometry(target, imp.x, imp.y, imp.vx, imp.vy);
    const hit = directHit(ammo, target.cls, geo.face, geo.sin, shooter.cls);
    if (!hit.ricochet || bounce === 3) {
      return { path, impact: imp, direct: { tankId: target.id, damage: hit.damage, face: hit.face, mult: hit.mult }, marks, apex: null };
    }
    // Glance off: reflect off the struck face at half speed and keep flying.
    marks.push({ frame: path.length / 2 - 1, kind: 'ricochet', x: imp.x, y: imp.y, tankId: target.id });
    const vx = geo.face === 'top' ? imp.vx * 0.5 : -imp.vx * 0.5;
    const vy = geo.face === 'top' ? -imp.vy * 0.5 : imp.vy * 0.5;
    cur = { x: imp.x + vx * 0.02, y: imp.y + vy * 0.02, vx, vy };
    ign = { id: target.id, frames: 10 };
  }
  return { path, impact: null, direct: null, marks, apex: null };
}

/** Blast at a point: crater, collapse, damage, credits. */
function explode(
  s: MatchState,
  shooter: Tank,
  ammoId: AmmoId,
  ammo: Ammo,
  x: number,
  y: number,
  direct: DirectInfo | null,
  fromCluster: boolean,
  events: SimEvent[],
  shieldMult = 1,
  shaft = 0,
): void {
  const rect = carveCircle(s.terrain, x, y, ammo.crater);
  // Rod from God: punch a narrow shaft below the crater.
  for (let d = 10; d <= shaft; d += 10) {
    const r2 = carveCircle(s.terrain, x, y + d, Math.max(8, ammo.crater * 0.55));
    rect.r1 = Math.max(rect.r1, r2.r1);
  }
  const pre = snapshotColumns(s.terrain, rect.c0 - 26, rect.c1 + 26);
  const fell = collapseTerrain(s.terrain, rect.c0, rect.c1);
  events.push({ e: 'explosion', x, y, ammo: ammoId, radius: ammo.radius, crater: ammo.crater, rect, pre: fell ? pre : undefined });
  if (fell) events.push({ e: 'collapse', rect: fell });
  for (const t of s.tanks) {
    if (!t.alive) continue;
    let amount: number;
    let source: 'direct' | 'splash';
    let face: ArmorFace | undefined;
    let mult: number | undefined;
    if (direct && t.id === direct.tankId) {
      amount = Math.max(direct.damage, splashDamage(ammo, 0, shooter.cls));
      source = 'direct';
      face = direct.face;
      mult = direct.mult;
    } else {
      amount = splashDamage(ammo, distToTank(t, x, y), shooter.cls);
      source = 'splash';
    }
    if (amount <= 0) continue;
    const r = hitTank(t, amount, fromCluster, shieldMult);
    if (r.absorbed > 0 || r.shieldBroke) events.push({ e: 'shield', tank: t.id, absorbed: r.absorbed, hp: t.shield?.hp ?? 0, broke: r.shieldBroke });
    if (r.hpDamage > 0) events.push({ e: 'damage', tank: t.id, amount: r.hpDamage, hp: t.hp, source, face, mult });
    if (areEnemies(s, t.id, shooter.id)) addCredits(s, shooter.id, (r.hpDamage + r.absorbed) * ECONOMY.perDamage, 'damage', events);
  }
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
  const wasAlive = s.tanks.map((t) => t.alive);
  // Muzzle flash: every enemy sees the shooter until after their next turn.
  for (const o of s.tanks) if (areEnemies(s, o.id, tank.id)) reveal(s, o.id, tank.id, s.turnNumber + s.tanks.length - 1);
  const m = muzzle(tank, angle);
  const speed = power * POWER_TO_SPEED;
  const start = { x: m.x, y: m.y, vx: m.dx * speed, vy: m.dy * speed };
  const main = flyWithBounces(s, tank, start, ammo, { id: tank.id, frames: 8 }, ammo.kind === 'cluster');
  events.push({ e: 'shot', tank: tank.id, ammo: ammoId, angle, power, path: main.path, impact: main.impact, marks: main.marks });
  if (ammoId === 'flak') {
    // Proximity fuse: any enemy loitering drone the shell passes near is destroyed.
    const p = main.path;
    s.loiterers = s.loiterers.filter((l) => {
      if (!areEnemies(s, l.owner, tank.id)) return true;
      for (let i = 0; i < p.length; i += 2) {
        const dx = p[i] - l.x;
        const dy = p[i + 1] - l.y;
        if (dx * dx + dy * dy <= FLAK_RADIUS * FLAK_RADIUS) {
          events.push({ e: 'droneDown', id: l.id, x: l.x, y: l.y });
          return false;
        }
      }
      return true;
    });
  }

  if (ammo.kind === 'cluster') {
    // Split at the apex (or wherever the shell ended if it hit something on the way up).
    const origin: ShellState | null =
      main.apex ?? (main.impact ? { x: main.impact.x, y: main.impact.y - 4, vx: main.impact.vx * 0.3, vy: -60 } : null);
    if (origin) {
      const flights = [];
      for (let k = 0; k < CLUSTER_COUNT; k++) {
        const off = (k - (CLUSTER_COUNT - 1) / 2) * CLUSTER_SPREAD;
        flights.push(flyWithBounces(s, tank, { ...origin, vx: origin.vx + off }, BOMBLET, { id: -1, frames: 0 }, false));
      }
      events.push({ e: 'cluster', tank: tank.id, paths: flights.map((f) => f.path) });
      for (const f of flights) if (f.impact) explode(s, tank, 'cluster', BOMBLET, f.impact.x, f.impact.y, f.direct, true, events);
    }
  } else if (ammo.kind === 'dirt') {
    if (main.impact) {
      const boxes = s.tanks.filter((t) => t.alive).map((t) => hitbox(t));
      const rect = addDirtCircle(s.terrain, main.impact.x, main.impact.y, ammo.radius, boxes);
      events.push({ e: 'mound', x: main.impact.x, y: main.impact.y, radius: ammo.radius, rect });
    }
  } else if (main.impact) {
    explode(s, tank, ammoId, ammo, main.impact.x, main.impact.y, main.direct, false, events);
  }

  settleAll(s, events);

  s.tanks.forEach((t, i) => {
    if (wasAlive[i] && !t.alive) {
      events.push({ e: 'destroyed', tank: t.id });
      if (areEnemies(s, t.id, tank.id)) addCredits(s, tank.id, ECONOMY.kill, 'kill', events);
    }
  });

  if (!checkRoundEnd(s, events)) nextTurn(s, events);
}

/** A tank that drives near an enemy loitering drone gets dived on. Returns true if the round ended. */
function loiterCheck(s: MatchState, tank: Tank, events: SimEvent[]): boolean {
  const near = s.loiterers.find((l) => {
    if (!areEnemies(s, l.owner, tank.id)) return false;
    const dx = l.x - tank.x;
    const dy = l.y - (tank.y - 12);
    return dx * dx + dy * dy <= LOITER_TRIGGER * LOITER_TRIGGER;
  });
  if (!near) return false;
  s.loiterers = s.loiterers.filter((l) => l !== near);
  const owner = s.tanks[near.owner];
  const path: number[] = [];
  const tx = tank.x;
  const ty = tank.y - 16;
  for (let k = 0; k <= 20; k++) path.push(near.x + ((tx - near.x) * k) / 20, near.y + ((ty - near.y) * k) / 20);
  let outcome: 'hit' | 'jammed' | 'shot' = 'hit';
  if (tank.ciws && s.rng.next() < CIWS_CHANCE) outcome = 'shot';
  else if (jammerRadius(tank) > 0 && s.rng.next() < JAM_CRASH_CHANCE) outcome = 'jammed';
  events.push({ e: 'loiterStrike', id: near.id, owner: near.owner, path, outcome });
  if (outcome !== 'hit') return false;
  const wasAlive = s.tanks.map((t) => t.alive);
  const hit = directHit(LOITER_WARHEAD, tank.cls, 'top', 1, 'jackal');
  explode(s, owner, 'ap', LOITER_WARHEAD, tx, ty, { tankId: tank.id, damage: hit.damage, face: 'top', mult: hit.mult }, false, events);
  settleAll(s, events);
  s.tanks.forEach((t, i) => {
    if (wasAlive[i] && !t.alive) {
      events.push({ e: 'destroyed', tank: t.id });
      if (areEnemies(s, t.id, owner.id)) addCredits(s, owner.id, ECONOMY.kill, 'kill', events);
    }
  });
  updateSightings(s);
  if (checkRoundEnd(s, events)) return true;
  if (!tank.alive) {
    nextTurn(s, events);
    return true;
  }
  return false;
}

function snapshotColumns(t: Terrain, c0: number, c1: number): { c0: number; c1: number; cells: Uint8Array } {
  const a = Math.max(0, c0);
  const b = Math.min(COLS, c1);
  const w = b - a;
  const cells = new Uint8Array(w * ROWS);
  for (let r = 0; r < ROWS; r++) cells.set(t.cells.subarray(r * COLS + a, r * COLS + b), r * w);
  return { c0: a, c1: b, cells };
}

// ---------------------------------------------------------------------------------------------

function applyShopCommand(s: MatchState, cmd: Extract<Command, { t: 'buy' | 'sell' | 'ready' }>, events: SimEvent[]): void {
  const p = s.players[cmd.player];
  if (!p || p.ready) return;
  if (cmd.t === 'ready') {
    p.ready = true;
    if (s.players.every((q) => q.ready)) deploy(s, events);
    return;
  }
  const item = SHOP_BY_ID[cmd.item];
  if (!item) return;
  if (cmd.t === 'buy') {
    const cost = costFor(item.id, s.setup.classes[cmd.player]);
    if (p.credits < cost || p.inventory[item.id] >= item.limit) return;
    p.credits -= cost;
    p.inventory[item.id] += 1;
  } else {
    if (p.inventory[item.id] <= 0) return;
    p.credits += costFor(item.id, s.setup.classes[cmd.player]);
    p.inventory[item.id] -= 1;
  }
  events.push({ e: 'shop', player: cmd.player, credits: p.credits, inventory: { ...p.inventory } });
}

/** Apply one command. Invalid commands are ignored (no events). */
export function applyCommand(s: MatchState, cmd: Command): SimEvent[] {
  const events: SimEvent[] = [];
  if (cmd.t === 'nextRound') {
    if (s.phase === 'roundOver') startRound(s, events);
    return events;
  }
  if (cmd.t === 'buy' || cmd.t === 'sell' || cmd.t === 'ready') {
    if (s.phase === 'shopping') applyShopCommand(s, cmd, events);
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
      if (moved > 0 && loiterCheck(s, tank, events)) break;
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
      if (!(cmd.ammo in AMMO) || !(tank.ammo[cmd.ammo] > 0)) break;
      tank.ammoSel = cmd.ammo;
      events.push({ e: 'ammoSelected', tank: tank.id, ammo: cmd.ammo });
      break;
    }
    case 'use': {
      if (cmd.item === 'jammer') {
        if (tank.items.jammer <= 0) break;
        tank.jammerOn = !tank.jammerOn;
        events.push({ e: 'jammer', tank: tank.id, on: tank.jammerOn });
      } else if (cmd.item === 'scan') {
        if (tank.items.scan <= 0 || tank.usedScanThisTurn) break;
        tank.items.scan -= 1;
        tank.usedScanThisTurn = true;
        const revealed: number[] = [];
        for (const t of s.tanks) {
          if (!areEnemies(s, tank.id, t.id) || !t.alive) continue;
          reveal(s, tank.id, t.id, s.turnNumber + s.tanks.length);
          revealed.push(t.id);
        }
        events.push({ e: 'scan', player: tank.id, revealed });
      } else if (cmd.item === 'fuel') {
        if (tank.items.fuel <= 0 || tank.usedFuelThisTurn) break;
        tank.items.fuel -= 1;
        tank.usedFuelThisTurn = true;
        tank.fuel += FUEL_CANISTER;
        events.push({ e: 'refuel', tank: tank.id, fuel: tank.fuel });
      } else if (cmd.item in SHIELDS) {
        if (tank.items[cmd.item] <= 0 || tank.usedShieldThisTurn) break;
        tank.items[cmd.item] -= 1;
        tank.usedShieldThisTurn = true;
        tank.shield = { kind: cmd.item, hp: SHIELDS[cmd.item].hp };
        events.push({ e: 'shieldUp', tank: tank.id, kind: cmd.item, hp: tank.shield.hp });
      }
      break;
    }
    case 'drone': {
      const kind: DroneKind = cmd.kind && cmd.kind in DRONES ? cmd.kind : 'recon';
      const def = DRONES[kind];
      if (tank.items[def.item] <= 0 || !Array.isArray(cmd.inputs)) break;
      if (kind === 'recon' && tank.usedDroneThisTurn) break;
      if (kind === 'loiter' && s.loiterers.filter((l) => l.owner === tank.id).length >= LOITER_CAP) break;
      tank.items[def.item] -= 1;
      if (kind === 'recon') tank.usedDroneThisTurn = true;
      const drops = Array.isArray(cmd.drops) ? cmd.drops.map((v) => Math.floor(Number(v) || 0)) : [];
      const d = flyDrone(s, tank, cmd.inputs.map((v) => Number(v) || 0), kind, drops, s.rng);
      for (const id of d.revealed) reveal(s, tank.id, id, s.turnNumber + s.tanks.length);
      const bombFlights = d.bombs.map((b) => flyWithBounces(s, tank, { x: b.x, y: b.y, vx: b.vx, vy: b.vy }, DRONE_BOMB, { id: tank.id, frames: 4 }, false));
      events.push({
        e: 'drone',
        tank: tank.id,
        kind,
        path: d.path,
        revealed: d.revealed,
        ended: d.ended ?? 'return',
        bombPaths: bombFlights.map((f) => f.path),
      });
      if (!def.major) break;
      const wasAlive = s.tanks.map((t) => t.alive);
      if (kind === 'strike' && d.ended === 'hit' && d.impact) {
        const direct =
          d.impact.tankId !== null
            ? (() => {
                const target = s.tanks[d.impact.tankId!];
                const hit = directHit(DRONE_WARHEAD, target.cls, 'top', 1, 'jackal');
                return { tankId: target.id, damage: hit.damage, face: 'top' as ArmorFace, mult: hit.mult };
              })()
            : null;
        explode(s, tank, 'ap', DRONE_WARHEAD, d.impact.x, d.impact.y, direct, false, events);
      }
      for (const f of bombFlights) if (f.impact) explode(s, tank, 'he', DRONE_BOMB, f.impact.x, f.impact.y, f.direct, false, events);
      if (kind === 'loiter' && (d.ended === 'parked' || d.ended === 'battery' || d.ended === 'return' || d.ended === 'signal')) {
        const l: Loiterer = { id: s.nextDroneId++, owner: tank.id, x: d.x, y: d.y, turnsLeft: LOITER_TURNS + 1 };
        s.loiterers.push(l);
        events.push({ e: 'loiterPlaced', id: l.id, owner: l.owner, x: l.x, y: l.y });
      }
      settleAll(s, events);
      s.tanks.forEach((t, i) => {
        if (wasAlive[i] && !t.alive) {
          events.push({ e: 'destroyed', tank: t.id });
          if (areEnemies(s, t.id, tank.id)) addCredits(s, tank.id, ECONOMY.kill, 'kill', events);
        }
      });
      if (!checkRoundEnd(s, events)) nextTurn(s, events);
      break;
    }
    case 'callStrike': {
      const kind = cmd.kind === 'rod' ? 'rod' : 'airstrike';
      if (tank.items[kind] <= 0 || tank.turnsThisRound <= 1 || s.pending.some((p) => p.player === tank.id)) break;
      tank.items[kind] -= 1;
      const x = Math.max(20, Math.min(WORLD_W - 20, Math.round(Number(cmd.x) || 0)));
      s.pending.push({ player: tank.id, kind, x });
      events.push({ e: 'strikeMarked', player: tank.id, kind, x });
      nextTurn(s, events);
      break;
    }
    case 'fire': {
      if (!(cmd.ammo in AMMO) || !(tank.ammo[cmd.ammo] > 0)) break;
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
  if (events.length) updateSightings(s);
  return events;
}

/** Deep copy (used for save/restore and determinism tests). */
export function cloneState(s: MatchState): MatchState {
  return {
    setup: { seed: s.setup.seed, classes: [...s.setup.classes], teams: s.setup.teams ? [...s.setup.teams] : undefined, map: s.setup.map },
    map: s.map,
    teams: [...s.teams],
    spawnXs: [...s.spawnXs],
    rng: new Rng(s.rng.state),
    terrain: { cells: new Uint8Array(s.terrain.cells) },
    tanks: s.tanks.map((t) => ({ ...t, ammo: { ...t.ammo }, items: { ...t.items }, shield: t.shield ? { ...t.shield } : null })),
    intel: s.intel.map((row) =>
      row.map((i) => ({ revealedUntil: i.revealedUntil, lastSeen: i.lastSeen ? { ...i.lastSeen } : null, radar: i.radar ? { ...i.radar } : null })),
    ),
    pending: s.pending.map((p) => ({ ...p })),
    loiterers: s.loiterers.map((l) => ({ ...l })),
    nextDroneId: s.nextDroneId,
    players: s.players.map((p) => ({ credits: p.credits, inventory: { ...p.inventory }, ready: p.ready })),
    round: s.round,
    scores: [...s.scores],
    turn: s.turn,
    turnNumber: s.turnNumber,
    firstPlayer: s.firstPlayer,
    wind: s.wind,
    phase: s.phase,
  };
}
