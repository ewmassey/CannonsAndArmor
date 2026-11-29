// All gameplay tunables. Values follow docs/GAME_DESIGN.md (starting points for playtesting).

export const WORLD_W = 3000;
export const WORLD_H = 1200;
/** Terrain mask cell size in world units. */
export const CELL = 2;

export const FPS = 60;
export const DT = 1 / FPS;
export const SUBSTEPS = 4;

export const GRAVITY = 600; // units/s^2, downward (+y)
export const POWER_TO_SPEED = 13; // muzzle speed = power * this (full power reaches across the map)
export const WIND_ACCEL = 8; // units/s^2 per wind point
export const WIND_MIN = -10;
export const WIND_MAX = 10;
export const WIND_STEP = 3; // max change per turn
export const MAX_FLIGHT_S = 20;

export const FUEL_PER_UNIT = 0.25; // flat ground
export const FUEL_TURN_COST = 5;
export const MAX_SLOPE_RISE = 2.05; // ~64°: steepest drivable slope (loose dirt slumps to ~63°)
export const DOWNHILL_MULT = 0.5;
export const UPHILL_EXTRA_MULT = 2; // uphill cost = flat * (1 + extra * slopeFraction), up to 3x

export const FALL_SAFE = 40; // units fallen before damage / parachute
export const FALL_DMG_PER_10 = 2;
export const PARACHUTE_DRIFT = 0.4; // horizontal drift = wind * fallDistance * this / 10

export const TANK_W = 40;
export const TANK_H = 18;
export const BARREL_LEN = 24;
export const EDGE_MARGIN = 30;

export const ROUNDS_TO_WIN = 2; // best of 3

export type TankClassId = 'bulwark' | 'jackal';

export interface TankClass {
  id: TankClassId;
  name: string;
  hp: number;
  /** Front / Side / Rear / Top. M1 uses the average; M2 enables facing. */
  armor: [number, number, number, number];
  fuel: number;
  elevMin: number;
  elevMax: number;
  maxPower: number;
  sight: number;
  /** Multiplier on the uphill surcharge (Jackal: half fuel on slopes). */
  slopeFuelMult: number;
}

export const TANK_CLASSES: Record<TankClassId, TankClass> = {
  bulwark: {
    id: 'bulwark',
    name: 'Bulwark',
    hp: 120,
    armor: [60, 40, 25, 20],
    fuel: 40,
    elevMin: 0,
    elevMax: 70,
    maxPower: 100,
    sight: 400,
    slopeFuelMult: 1,
  },
  jackal: {
    id: 'jackal',
    name: 'Jackal',
    hp: 70,
    armor: [30, 20, 15, 10],
    fuel: 120,
    elevMin: 0,
    elevMax: 80,
    maxPower: 95,
    sight: 650,
    slopeFuelMult: 0.5,
  },
};

export type AmmoId = 'standard' | 'he' | 'ap';

export interface Ammo {
  id: AmmoId;
  name: string;
  short: string;
  /** Direct-hit damage. */
  damage: number;
  penetration: number;
  /** Splash damage at the impact point, falling off linearly to 0 at `radius`. */
  splash: number;
  radius: number;
  crater: number;
  /** Per-round stock; Infinity = unlimited. */
  stock: number;
}

export const AMMO: Record<AmmoId, Ammo> = {
  standard: { id: 'standard', name: 'Standard 105', short: 'STD', damage: 30, penetration: 40, splash: 15, radius: 30, crater: 28, stock: Infinity },
  he: { id: 'he', name: 'High-Explosive', short: 'HE', damage: 20, penetration: 15, splash: 40, radius: 65, crater: 55, stock: 3 },
  ap: { id: 'ap', name: 'Armor-Piercing', short: 'AP', damage: 55, penetration: 90, splash: 5, radius: 10, crater: 10, stock: 3 },
};

export const AMMO_ORDER: AmmoId[] = ['standard', 'he', 'ap'];
