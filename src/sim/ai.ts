import { AMMO, AmmoId, DRONES, DRONE_FRAMES, GRAVITY, ItemId, SHIELD_ORDER, SHOP_BY_ID, TANK_CLASSES, WORLD_W, costFor } from './config';
import { inSight } from './fog';
import { DroneState, droneStep, isVisible, startDrone } from './fog';
import { surfaceY } from './terrain';
import { directHit, distToTank, hitGeometry } from './damage';
import { areEnemies } from './match';
import type { Command, MatchState } from './match';
import { simulateShot } from './projectile';
import { Rng } from './rng';
import { Tank, clampAngle, moveTank, restingY, settleTank } from './tank';

export type Difficulty = 'recruit' | 'regular' | 'veteran';

/** Moving more than this (world units) breaks the enemy's walk-in. */
export const WALK_IN_TOLERANCE = 25;
/** Error multiplier on the first shot after either tank moves. */
const RELOCATED_ERROR = 1.35;

export const DIFFICULTIES: Difficulty[] = ['recruit', 'regular', 'veteran'];

interface Skill {
  /** Max aim error in degrees / power points (uniform). */
  angleErr: number;
  powerErr: number;
  /** How much the error shrinks per repeat shot at a stationary target, and the floor. */
  focusStep: number;
  focusMin: number;
  /** Candidate drive offsets (world units) to look for a better firing spot. */
  moves: number[];
  /** Chance to pick AP / HE when they fit the situation. */
  useAp: number;
  useHe: number;
}

const SKILL: Record<Difficulty, Skill> = {
  recruit: { angleErr: 4, powerErr: 8, focusStep: 0.08, focusMin: 0.65, moves: [0], useAp: 0, useHe: 0.15 },
  regular: { angleErr: 3, powerErr: 6, focusStep: 0.12, focusMin: 0.55, moves: [0, -50, 50], useAp: 0.4, useHe: 0.25 },
  veteran: { angleErr: 1, powerErr: 2, focusStep: 0.22, focusMin: 0.3, moves: [0, -40, 40, -90, 90], useAp: 0.85, useHe: 0.7 },
};

export interface ShotPlan {
  angle: number;
  power: number;
  /** Distance from the predicted impact to the target hull (0 = direct hit). */
  miss: number;
}

/** Best (angle, power) for `shooter` to hit `target`, searched with the real ballistics. */
export function findShot(s: MatchState, shooter: Tank, target: Tank): ShotPlan {
  const cls = TANK_CLASSES[shooter.cls];
  // The AI only "sees" its belief about the target (a ghost under fog), never real hidden tanks.
  const tanks = s.tanks.map((t) =>
    t.id === shooter.id ? shooter : t.id === target.id ? target : isVisible(s, shooter.id, t) ? t : { ...t, alive: false },
  );
  const mates = s.tanks.filter((t) => t.alive && t.id !== shooter.id && !areEnemies(s, t.id, shooter.id));
  const towards = target.x >= shooter.x ? 1 : -1;
  // Lower is better: distance from the target, with direct hits ranked by expected damage
  // (so a skilled gunner prefers roof and rear hits, and avoids ricochets).
  const score = (angle: number, power: number): number => {
    const r = simulateShot(s.terrain, tanks, shooter, angle, power, s.wind);
    if (!r.impact) return 1e6;
    if (r.impact.tankId === target.id) {
      const g = hitGeometry(target, r.impact.x, r.impact.y, r.impact.vx, r.impact.vy);
      const hit = directHit(AMMO.standard, target.cls, g.face, g.sin, shooter.cls);
      return hit.ricochet ? 30 : -hit.damage / 4;
    }
    let miss = distToTank(target, r.impact.x, r.impact.y);
    // don't blow yourself (or a teammate) up
    if (distToTank(shooter, r.impact.x, r.impact.y) < 70) miss += 400;
    if (r.impact.tankId !== null && mates.some((m) => m.id === r.impact!.tankId)) miss += 600;
    for (const m of mates) if (distToTank(m, r.impact.x, r.impact.y) < 60) miss += 300;
    return miss;
  };
  const toAbs = (elev: number, dir: number) => clampAngle(shooter.cls, dir === 1 ? elev : 180 - elev);

  let best = { angle: toAbs(45, towards), power: 60, miss: Infinity };
  // Coarse grid on the side facing the target (and the other side for very high lobs).
  for (const dir of [towards, -towards]) {
    for (let elev = cls.elevMin; elev <= cls.elevMax; elev += 4) {
      for (let power = 20; power <= cls.maxPower; power += 5) {
        const angle = toAbs(elev, dir);
        const m = score(angle, power);
        if (m < best.miss) best = { angle, power, miss: m };
      }
    }
    if (best.miss < 0) break;
  }
  // Refine around the best.
  const base = { ...best };
  for (let da = -3; da <= 3; da++) {
    for (let dp = -4; dp <= 4; dp++) {
      const angle = clampAngle(shooter.cls, base.angle + da);
      const power = Math.max(5, Math.min(cls.maxPower, base.power + dp));
      const m = score(angle, power);
      if (m < best.miss) best = { angle, power, miss: m };
    }
  }
  return best;
}

function cloneTank(t: Tank): Tank {
  return { ...t, ammo: { ...t.ammo } };
}

/** Pick where to drive (if anywhere): returns the drive command and the tank's expected position. */
export function planMove(s: MatchState, me: Tank, target: Tank, skill: Skill): { dir: 1 | -1; dist: number } | null {
  let best: { dir: 1 | -1; dist: number; miss: number } | null = null;
  for (const off of skill.moves) {
    const probe = cloneTank(me);
    if (off !== 0) {
      const dir: 1 | -1 = off > 0 ? 1 : -1;
      const moved = moveTank(s.terrain, probe, dir, Math.abs(off));
      if (moved < Math.abs(off) * 0.5) continue;
      settleTank(s.terrain, probe, s.wind);
      if (!probe.alive) continue;
    }
    const shot = findShot(s, probe, target);
    // small preference for staying put
    const miss = shot.miss + (off === 0 ? 0 : 6);
    if (!best || miss < best.miss) best = { dir: off >= 0 ? 1 : -1, dist: Math.abs(off), miss };
    if (shot.miss < 0 && off === 0) break;
  }
  if (!best || best.dist === 0) return null;
  return { dir: best.dir, dist: best.dist };
}

function aiRng(s: MatchState, salt: number): Rng {
  // Independent of the match RNG so AI thinking never changes the world's randomness.
  return new Rng((s.setup.seed ^ Math.imul(s.round * 7919 + s.turnNumber * 104729 + salt, 2654435761)) >>> 0);
}

export type Certainty = 'visible' | 'lastSeen' | 'radar' | 'guess';
const CERTAINTY_ERROR: Record<Certainty, number> = { visible: 1, lastSeen: 1.3, radar: 1.6, guess: 2.2 };

/**
 * Where the AI believes the enemy is, using only what fog of war lets it know: the real tank if it
 * is visible, otherwise a ghost at the last sighting, the radar blip, or a guess at the far side.
 */
export function believedTarget(s: MatchState, me: Tank): { tank: Tank; certainty: Certainty } {
  const enemies = s.tanks.filter((t) => t.alive && areEnemies(s, me.id, t.id));
  if (!enemies.length) return { tank: s.tanks.find((t) => t.id !== me.id) ?? me, certainty: 'guess' };
  const rank: Record<Certainty, number> = { visible: 0, lastSeen: 1, radar: 2, guess: 3 };
  let best: { tank: Tank; certainty: Certainty; score: number } | null = null;
  for (const real of enemies) {
    const b = beliefAbout(s, me, real);
    // prefer what we know best, then the closest, then the most damaged
    const score = rank[b.certainty] * 10000 + Math.abs(b.tank.x - me.x) + (isVisible(s, me.id, real) ? real.hp * 2 : 0);
    if (!best || score < best.score) best = { ...b, score };
  }
  return { tank: best!.tank, certainty: best!.certainty };
}

/** What `me` knows about one enemy tank under fog of war. */
function beliefAbout(s: MatchState, me: Tank, real: Tank): { tank: Tank; certainty: Certainty } {
  if (isVisible(s, me.id, real)) return { tank: real, certainty: 'visible' };
  const intel = s.intel[me.id][real.id];
  const ghost = (x: number, y: number | null): Tank => {
    const gx = Math.max(40, Math.min(WORLD_W - 40, x));
    return { ...real, x: gx, y: y ?? restingY(s.terrain, gx, 0), shield: null, ammo: { ...real.ammo }, items: { ...real.items } };
  };
  if (intel.lastSeen && s.turnNumber - intel.lastSeen.turn <= 2 * s.tanks.length) return { tank: ghost(intel.lastSeen.x, intel.lastSeen.y), certainty: 'lastSeen' };
  if (intel.radar) return { tank: ghost(intel.radar.x, null), certainty: 'radar' };
  if (intel.lastSeen) return { tank: ghost(intel.lastSeen.x, intel.lastSeen.y), certainty: 'radar' };
  // deployment zones are public: guess they're still near where they started
  return { tank: ghost(s.spawnXs[real.id] ?? (me.x < WORLD_W / 2 ? WORLD_W - 500 : 500), null), certainty: 'guess' };
}

/** Choose the shot (with skill-based error) for the current player's tank. */
export function planShot(s: MatchState, difficulty: Difficulty): Command {
  const me = s.tanks[s.turn];
  // Flak at an enemy loitering drone we can see, if it's within reach.
  if (me.ammo.flak > 0 && difficulty !== 'recruit') {
    const threat = s.loiterers.find((l) => areEnemies(s, l.owner, me.id) && inSight(s, me.id, l.x, l.y));
    if (threat) {
      const ghost: Tank = { ...me, id: threat.owner, x: threat.x, y: threat.y + 20, shield: null, ammo: { ...me.ammo }, items: { ...me.items } };
      const shot = findShot(s, me, ghost);
      if (shot.miss < 60) return { t: 'fire', ammo: 'flak', angle: shot.angle, power: shot.power };
    }
  }
  const belief = believedTarget(s, me);
  const target = belief.tank;
  const skill = SKILL[difficulty];
  const shot = findShot(s, me, target);
  const rng = aiRng(s, 1);
  // "Walking in" fire: repeat shots at a target that hasn't moved get more accurate, like a gunner
  // adjusting. If either tank has moved since, the AI has to find the range again.
  const sameSpot = Math.abs(target.x - me.walkInX) < WALK_IN_TOLERANCE && Math.abs(me.x - me.walkInSelfX) < WALK_IN_TOLERANCE;
  const shotsSoFar = sameSpot ? me.walkIn : 0;
  // Right after someone relocates, the gunner is less sure than on a fresh first shot.
  const relocated = me.walkIn > 0 && !sameSpot;
  const focus = relocated ? RELOCATED_ERROR : Math.max(skill.focusMin, 1 - shotsSoFar * skill.focusStep);
  const unsure = CERTAINTY_ERROR[belief.certainty];
  const aErr = skill.angleErr * focus * unsure;
  const pErr = (skill.powerErr * focus + (unsure - 1) * 4) * unsure;
  const angle = clampAngle(me.cls, shot.angle + Math.round(rng.range(-aErr, aErr)));
  const power = Math.max(5, Math.min(TANK_CLASSES[me.cls].maxPower, shot.power + Math.round(rng.range(-pErr, pErr))));

  let ammo: AmmoId = 'standard';
  const direct = shot.miss <= 0;
  if (target.shield && me.ammo.cluster > 0 && rng.next() < skill.useHe) ammo = 'cluster';
  else if (direct && me.ammo.ap > 0 && rng.next() < skill.useAp) ammo = 'ap';
  else if (!direct && shot.miss < 60 && me.ammo.he > 0 && rng.next() < skill.useHe) ammo = 'he';
  else if (me.ammo.he > 0 && rng.next() < skill.useHe * 0.3) ammo = 'he';
  else if (me.ammo.cluster > 0 && rng.next() < skill.useHe * 0.3) ammo = 'cluster';
  return { t: 'fire', ammo, angle, power };
}

/** Optional drive for the current player's tank. */
export function planDrive(s: MatchState, difficulty: Difficulty): { dir: 1 | -1; dist: number } | null {
  const me = s.tanks[s.turn];
  const belief = believedTarget(s, me);
  if (belief.certainty === 'guess' || belief.certainty === 'radar') return null;
  return planMove(s, me, belief.tank, SKILL[difficulty]);
}

/** What the AI buys between rounds (within its credits), ending with 'ready'. */
export function planShop(s: MatchState, player: number, difficulty: Difficulty): Command[] {
  const p = s.players[player];
  const enemyId = s.setup.classes.findIndex((_, i) => areEnemies(s, i, player));
  const enemy = s.setup.classes[enemyId >= 0 ? enemyId : (player + 1) % s.setup.classes.length];
  let credits = p.credits;
  const inv = { ...p.inventory };
  const cmds: Command[] = [];
  const myCls = s.setup.classes[player];
  const buy = (item: ItemId, upTo: number) => {
    const cost = costFor(item, myCls);
    const limit = SHOP_BY_ID[item].limit;
    while (inv[item] < Math.min(upTo, limit) && credits >= cost) {
      credits -= cost;
      inv[item] += 1;
      cmds.push({ t: 'buy', player, item });
    }
  };
  const heavyEnemy = TANK_CLASSES[enemy].armor[0] >= 40;
  if (difficulty === 'recruit') {
    buy('he', 2);
  } else if (difficulty === 'regular') {
    buy('drone', 1);
    buy('shieldLight', 1);
    buy(myCls === 'hornet' ? 'droneBomber' : 'droneStrike', 1);
    buy(heavyEnemy ? 'ap' : 'he', 1);
    buy('he', 2);
    buy('parachute', 1);
  } else {
    if (credits >= 1500) buy('rod', 1);
    else if (credits >= 1150) buy('airstrike', 1);
    buy('radar', 1);
    buy('drone', 1);
    buy('jammer', 1);
    buy('droneStrike', myCls === 'hornet' ? 2 : 1);
    if (myCls === 'hornet') buy('droneBomber', 1);
    if (credits >= 1000) buy('ciws', 1);
    if (credits >= 900) buy('deflector', 1);
    buy('shieldHeavy', 1);
    buy(heavyEnemy ? 'ap' : 'he', 2);
    buy('cluster', 1);
    buy('parachute', 1);
    buy('radar', 1);
    buy('he', 2);
  }
  cmds.push({ t: 'ready', player });
  return cmds;
}

/** Raise a force field at the start of the AI's turn if it has one and none is up. */
export function planShield(s: MatchState, difficulty: Difficulty): Command | null {
  const me = s.tanks[s.turn];
  if (difficulty === 'recruit' || me.shield || me.usedShieldThisTurn) return null;
  const kind = SHIELD_ORDER.find((k) => me.items[k] > 0);
  return kind ? { t: 'use', item: kind } : null;
}

function droneInput(s: MatchState, d: DroneState, dir: number): [number, number] {
  // Hug the terrain ~110 units up so enemies come within reveal range.
  let ground = Infinity;
  for (let a = 0; a <= 160; a += 20) ground = Math.min(ground, surfaceY(s.terrain, d.x + dir * a));
  const want = ground - 110;
  const iy = Math.max(-10, Math.min(10, Math.round((want - d.y) / 6)));
  const ix = Math.abs(iy) >= 9 ? dir * 4 : dir * 10;
  return [ix, iy];
}

/** Use recon when the enemy is hidden: a satellite scan first, otherwise fly a drone toward the best guess. */
export function planRecon(s: MatchState, difficulty: Difficulty): Command | null {
  const me = s.tanks[s.turn];
  if (difficulty === 'recruit') return null;
  const belief = believedTarget(s, me);
  if (belief.certainty === 'visible') return null;
  if (me.items.scan > 0 && !me.usedScanThisTurn && (difficulty === 'veteran' || belief.certainty === 'guess')) {
    return { t: 'use', item: 'scan' };
  }
  if (me.items.drone > 0 && !me.usedDroneThisTurn) {
    const dir = belief.tank.x >= me.x ? 1 : -1;
    const d = startDrone(me);
    const rngCopy = new Rng(s.rng.state);
    const inputs: number[] = [];
    let after = -1;
    while (!d.ended && d.frame < DRONE_FRAMES) {
      const [ix, iy] = droneInput(s, d, dir);
      inputs.push(ix, iy);
      droneStep(s, me, d, ix, iy, rngCopy);
      if (d.revealed.length && after < 0) after = d.frame;
      if (after >= 0 && d.frame - after > 15) break;
    }
    return { t: 'drone', inputs };
  }
  return null;
}

/** Call in fire support when the enemy's position is known and it's not our first turn. */
export function planStrike(s: MatchState, difficulty: Difficulty): Command | null {
  const me = s.tanks[s.turn];
  if (difficulty === 'recruit' || me.turnsThisRound <= 1 || s.pending.some((p) => p.player === me.id)) return null;
  const hasRod = me.items.rod > 0;
  const hasAir = me.items.airstrike > 0;
  if (!hasRod && !hasAir) return null;
  const belief = believedTarget(s, me);
  if (belief.certainty !== 'visible' && belief.certainty !== 'lastSeen') return null;
  const rng = aiRng(s, 7);
  if (rng.next() > (difficulty === 'veteran' ? 0.85 : 0.4)) return null;
  const t = belief.tank;
  const heavy = TANK_CLASSES[t.cls].armor[0] >= 40;
  const kind = hasRod && (belief.certainty === 'visible' || heavy || !hasAir) ? 'rod' : 'airstrike';
  return { t: 'callStrike', kind, x: Math.round(t.x) };
}

/** Generate steering inputs (and bomb drops) for an AI attack drone, using the real drone model. */
function steerAttack(s: MatchState, me: Tank, kind: 'strike' | 'bomber', tx: number, ty: number): { inputs: number[]; drops: number[] } {
  const d = startDrone(me, kind);
  const rngCopy = new Rng(s.rng.state);
  const inputs: number[] = [];
  const drops: number[] = [];
  const speed = DRONES[kind].speed;
  let turned = false;
  while (!d.ended && d.frame < DRONES[kind].frames) {
    const dir = tx >= d.x ? 1 : -1;
    let ground = Infinity;
    for (let a = 0; a <= 140; a += 20) ground = Math.min(ground, surfaceY(s.terrain, d.x + dir * a));
    let ix = dir * 10;
    let iy: number;
    const dx = tx - d.x;
    if (kind === 'strike' && Math.abs(dx) < 140) {
      // terminal dive onto the roof
      const dy = ty - d.y;
      const len = Math.hypot(dx, dy) || 1;
      ix = Math.round((dx / len) * 10);
      iy = Math.round((dy / len) * 10);
    } else {
      const cruise = Math.min(ground - 90, ty - (kind === 'bomber' ? 170 : 110));
      iy = Math.max(-10, Math.min(10, Math.round((cruise - d.y) / 6)));
      if (Math.abs(iy) >= 9) ix = dir * 4;
      if (turned) ix = -ix;
    }
    let drop = false;
    if (kind === 'bomber' && d.bombs.length < 2 && !turned) {
      const h = Math.max(1, ty - d.y);
      const t = Math.sqrt((2 * h) / GRAVITY);
      const landX = d.x + d.vx * t;
      if (Math.abs(landX - tx) < 14 + d.bombs.length * 10 && (drops.length === 0 || d.frame - drops[drops.length - 1] > 10)) {
        drop = true;
        drops.push(d.frame);
      }
      if (d.bombs.length >= 1 && drops.length >= 2) turned = true;
    }
    inputs.push(ix, iy);
    droneStep(s, me, d, ix, iy, rngCopy, drop);
    if (kind === 'bomber' && turned && inputs.length > (drops[drops.length - 1] + 40) * 2) break;
    void speed;
  }
  return { inputs, drops };
}

/** Attack with a strike or bomber drone when the target's position is known. */
export function planDroneAttack(s: MatchState, difficulty: Difficulty): Command | null {
  const me = s.tanks[s.turn];
  if (difficulty === 'recruit') return null;
  const hasStrike = me.items.droneStrike > 0;
  const hasBomber = me.items.droneBomber > 0;
  if (!hasStrike && !hasBomber) return null;
  const belief = believedTarget(s, me);
  if (belief.certainty !== 'visible' && belief.certainty !== 'lastSeen') return null;
  const rng = aiRng(s, 11);
  if (rng.next() > (difficulty === 'veteran' ? 0.6 : 0.3)) return null;
  const t = belief.tank;
  const kind = hasStrike && (!hasBomber || rng.next() < 0.5) ? 'strike' : 'bomber';
  const plan = steerAttack(s, me, kind, t.x, t.y - 14);
  return { t: 'drone', kind, inputs: plan.inputs, drops: plan.drops };
}

/** Switch on the EW jammer if we have one. */
export function planJammer(s: MatchState, difficulty: Difficulty): Command | null {
  const me = s.tanks[s.turn];
  if (difficulty === 'recruit' || me.items.jammer <= 0 || me.jammerOn) return null;
  return { t: 'use', item: 'jammer' };
}
