import {
  AMMO_ORDER,
  AmmoId,
  DroneItem,
  ShieldId,
  StrikeKind,
  DOWNHILL_MULT,
  EDGE_MARGIN,
  FALL_DMG_PER_10,
  FALL_SAFE,
  FUEL_PER_UNIT,
  FUEL_TURN_COST,
  MAX_SLOPE_RISE,
  PARACHUTE_DRIFT,
  TANK_CLASSES,
  TANK_H,
  TANK_W,
  TankClassId,
  UPHILL_EXTRA_MULT,
  WORLD_H,
  WORLD_W,
} from './config';
import { Terrain, groundBelow } from './terrain';

export interface Tank {
  id: number;
  cls: TankClassId;
  /** Center x of the hull, world units. */
  x: number;
  /** Bottom of the tracks (resting surface), world units. */
  y: number;
  hp: number;
  alive: boolean;
  facing: 1 | -1;
  fuel: number;
  /** Parachutes left this round (the free one plus any bought extras). */
  parachutes: number;
  /** How many of `parachutes` are bought extras (used last, carried to the next round). */
  chuteExtra: number;
  autoChute: boolean;
  /** Owned gear (not yet used). */
  items: Record<ShieldId | 'fuel' | 'scan' | StrikeKind | DroneItem | 'jammer', number>;
  /** EW jammer switched on (scrambles enemy drones, reveals you). */
  jammerOn: boolean;
  /** CIWS anti-drone turret fitted for this round. */
  ciws: boolean;
  /** Radar is fitted for this round. */
  radar: boolean;
  /** Turns this tank has started this round (fire support is locked on the first). */
  turnsThisRound: number;
  usedScanThisTurn: boolean;
  usedDroneThisTurn: boolean;
  /** Active force field. */
  shield: { kind: ShieldId; hp: number } | null;
  usedShieldThisTurn: boolean;
  usedFuelThisTurn: boolean;
  /** Absolute aim angle in whole degrees: 0 = right, 90 = up, 180 = left. */
  angle: number;
  power: number;
  ammo: Record<AmmoId, number>;
  ammoSel: AmmoId;
  /**
   * Gunner's "walking in" memory: how many shots in a row this tank has fired with both it and
   * its target staying put, and where they were. Moving (either tank) resets it.
   */
  walkIn: number;
  walkInX: number;
  walkInSelfX: number;
}

export interface FallResult {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  parachute: boolean;
  damage: number;
}

const FOOT_HALF = 16;
const FOOT_STEP = 4;
/** Highest bump (world units) a tank can roll over in one 2-unit step. */
const STEP_UP = 7;
/** Overall slope is judged over this many units so small grit doesn't block movement. */
const SLOPE_WINDOW = 16;
const MOVE_STEP = 2;
const SNAP_DROP = 10;

export function createTank(id: number, cls: TankClassId, x: number, y: number): Tank {
  const c = TANK_CLASSES[cls];
  const facing: 1 | -1 = x < WORLD_W / 2 ? 1 : -1;
  const ammo = {} as Record<AmmoId, number>;
  for (const a of AMMO_ORDER) ammo[a] = a === 'standard' ? Infinity : 0;
  return {
    id,
    cls,
    x,
    y,
    hp: c.hp,
    alive: true,
    facing,
    fuel: c.fuel,
    parachutes: 1,
    chuteExtra: 0,
    autoChute: true,
    items: {
      shieldLight: 0,
      shieldHeavy: 0,
      deflector: 0,
      fuel: 0,
      scan: 0,
      drone: 0,
      droneStrike: 0,
      droneBomber: 0,
      droneLoiter: 0,
      jammer: 0,
      airstrike: 0,
      rod: 0,
    },
    jammerOn: false,
    ciws: false,
    radar: false,
    turnsThisRound: 0,
    usedScanThisTurn: false,
    usedDroneThisTurn: false,
    shield: null,
    usedShieldThisTurn: false,
    usedFuelThisTurn: false,
    angle: facing === 1 ? 45 : 135,
    power: 65,
    ammo,
    ammoSel: 'standard',
    walkIn: 0,
    walkInX: -1e9,
    walkInSelfX: -1e9,
  };
}

/** Highest supporting ground under the tank's footprint, scanning down from `fromY`. */
export function restingY(t: Terrain, x: number, fromY: number): number {
  let best = WORLD_H;
  for (let dx = -FOOT_HALF; dx <= FOOT_HALF; dx += FOOT_STEP) {
    const g = groundBelow(t, x + dx, fromY);
    if (g < best) best = g;
  }
  return best;
}

export function hitbox(tank: Tank): { x0: number; y0: number; x1: number; y1: number } {
  return { x0: tank.x - TANK_W / 2, y0: tank.y - TANK_H - 6, x1: tank.x + TANK_W / 2, y1: tank.y };
}

export function pivot(tank: Tank): { x: number; y: number } {
  return { x: tank.x, y: tank.y - TANK_H };
}

/** Clamp an absolute aim angle to the class's elevation range on either side. */
export function clampAngle(cls: TankClassId, angle: number): number {
  const c = TANK_CLASSES[cls];
  let a = Math.round(Math.max(0, Math.min(180, angle)));
  const right = a <= 90;
  let elev = right ? a : 180 - a;
  elev = Math.max(c.elevMin, Math.min(c.elevMax, elev));
  a = right ? elev : 180 - elev;
  return a;
}

export function clampPower(cls: TankClassId, power: number): number {
  return Math.round(Math.max(0, Math.min(TANK_CLASSES[cls].maxPower, power)));
}

/**
 * Drive the tank up to `dist` world units in `dir`, paying fuel.
 * Returns the distance actually moved. Large drops stop movement (the caller settles/falls).
 */
export function moveTank(t: Terrain, tank: Tank, dir: 1 | -1, dist: number): number {
  if (!tank.alive) return 0;
  const cls = TANK_CLASSES[tank.cls];
  if (dir !== tank.facing) {
    if (tank.fuel < FUEL_TURN_COST) return 0;
    tank.fuel -= FUEL_TURN_COST;
    tank.facing = dir;
  }
  let moved = 0;
  while (moved + MOVE_STEP <= dist + 1e-9) {
    const nx = tank.x + dir * MOVE_STEP;
    if (nx < EDGE_MARGIN || nx > WORLD_W - EDGE_MARGIN) break;
    const probeFrom = tank.y - STEP_UP;
    const ny = restingY(t, nx, probeFrom);
    if (ny <= probeFrom) break; // a wall taller than a bump
    // Judge steepness over a longer window: ground height under the tank's back vs the new front.
    const backY = restingY(t, nx - dir * SLOPE_WINDOW, tank.y - SLOPE_WINDOW * MAX_SLOPE_RISE);
    const longRise = Math.min(backY, tank.y) - ny;
    if (longRise / SLOPE_WINDOW > MAX_SLOPE_RISE) break;
    const rise = tank.y - ny;
    const slope = Math.max(0, longRise) / SLOPE_WINDOW;
    let mult = 1;
    if (rise > 0) mult = 1 + UPHILL_EXTRA_MULT * Math.min(1, slope / MAX_SLOPE_RISE) * cls.slopeFuelMult;
    else if (rise < 0) mult = DOWNHILL_MULT;
    const cost = MOVE_STEP * FUEL_PER_UNIT * mult;
    if (tank.fuel < cost) break;
    tank.fuel -= cost;
    tank.x = nx;
    moved += MOVE_STEP;
    if (-rise > SNAP_DROP) break; // edge: leave it hanging, settle() makes it fall
    tank.y = ny;
  }
  tank.fuel = Math.max(0, tank.fuel);
  return moved;
}

/** Let the tank fall onto whatever supports it. Returns a FallResult if it moved. */
export function settleTank(t: Terrain, tank: Tank, wind: number): FallResult | null {
  if (!tank.alive) return null;
  const g = restingY(t, tank.x, tank.y);
  const d = g - tank.y;
  if (d < 0.5) return null;
  const res: FallResult = { fromX: tank.x, fromY: tank.y, toX: tank.x, toY: g, parachute: false, damage: 0 };
  if (d > FALL_SAFE && tank.parachutes > 0 && tank.autoChute) {
    tank.parachutes -= 1;
    tank.chuteExtra = Math.min(tank.chuteExtra, tank.parachutes); // the free one goes first
    res.parachute = true;
    const nx = Math.max(EDGE_MARGIN, Math.min(WORLD_W - EDGE_MARGIN, tank.x + (wind * d * PARACHUTE_DRIFT) / 10));
    res.toX = nx;
    res.toY = restingY(t, nx, tank.y);
  } else if (d > FALL_SAFE) {
    res.damage = Math.floor((d - FALL_SAFE) / 10) * FALL_DMG_PER_10;
  }
  tank.x = res.toX;
  tank.y = res.toY;
  if (res.damage > 0) applyDamage(tank, res.damage);
  return res;
}

export function applyDamage(tank: Tank, dmg: number): void {
  tank.hp = Math.max(0, tank.hp - dmg);
  if (tank.hp <= 0) tank.alive = false;
}
