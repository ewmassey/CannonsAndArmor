// All gameplay tunables. Values follow docs/GAME_DESIGN.md (starting points for playtesting).

/** Wide enough for four tanks, but under the 4096 px texture limit of many phones. */
export const WORLD_W = 3600;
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

export type TankClassId = 'bulwark' | 'jackal' | 'longbow' | 'hornet';

export interface TankClass {
  id: TankClassId;
  name: string;
  role: string;
  hp: number;
  /** Front / Side / Rear / Top. */
  armor: [number, number, number, number];
  fuel: number;
  elevMin: number;
  elevMax: number;
  maxPower: number;
  sight: number;
  /** Multiplier on the uphill surcharge (Jackal: half fuel on slopes). */
  slopeFuelMult: number;
  /** Damage multiplier for this tank's own shells. */
  gunMult: number;
  /** Extra multiplier when this tank's shell hits a TOP face (Longbow). */
  topBonus: number;
  /** Fraction of the arc shown in the aim preview (Hornet's sensor suite). */
  previewFrac: number;
  /** Price multiplier on drones in the shop (Hornet: 0.7). */
  droneCostMult: number;
  /** Multiplier on drone control range (Hornet: 1.5). */
  droneRangeMult: number;
  /** Built-in always-on jammer radius (Hornet: 200), 0 = none. */
  jammer: number;
  perk: string;
}

export const TANK_CLASSES: Record<TankClassId, TankClass> = {
  bulwark: {
    id: 'bulwark', name: 'Bulwark', role: 'Heavy', hp: 120, armor: [60, 40, 25, 20], fuel: 40,
    elevMin: 0, elevMax: 70, maxPower: 100, sight: 400, slopeFuelMult: 1,
    gunMult: 1, topBonus: 1, previewFrac: 0.15, droneCostMult: 1, droneRangeMult: 1, jammer: 0, perk: 'Thick front armor. Slow, thirsty.',
  },
  jackal: {
    id: 'jackal', name: 'Jackal', role: 'Scout', hp: 70, armor: [30, 20, 15, 10], fuel: 120,
    elevMin: 0, elevMax: 80, maxPower: 95, sight: 650, slopeFuelMult: 0.5,
    gunMult: 1, topBonus: 1, previewFrac: 0.15, droneCostMult: 1, droneRangeMult: 1, jammer: 0, perk: 'Fast. Half fuel on slopes.',
  },
  longbow: {
    id: 'longbow', name: 'Longbow', role: 'Howitzer', hp: 85, armor: [35, 25, 20, 15], fuel: 50,
    elevMin: 20, elevMax: 88, maxPower: 110, sight: 400, slopeFuelMult: 1,
    gunMult: 1, topBonus: 1.2, previewFrac: 0.15, droneCostMult: 1, droneRangeMult: 1, jammer: 0, perk: '+20% on roof hits. Cannot fire flat.',
  },
  hornet: {
    id: 'hornet', name: 'Hornet', role: 'Sensors / EW', hp: 80, armor: [30, 25, 20, 15], fuel: 80,
    elevMin: 0, elevMax: 75, maxPower: 90, sight: 450, slopeFuelMult: 1,
    gunMult: 0.75, topBonus: 1, previewFrac: 0.3, droneCostMult: 0.7, droneRangeMult: 1.5, jammer: 200, perk: 'Drone operator: drones -30%, +50% range, built-in jammer. Gun -25%.',
  },
};

export const CLASS_ORDER: TankClassId[] = ['bulwark', 'jackal', 'longbow', 'hornet'];

export type AmmoId = 'standard' | 'he' | 'ap' | 'cluster' | 'earthmover' | 'flak';

export interface Ammo {
  id: AmmoId;
  name: string;
  short: string;
  /** 'shell' explodes on impact; 'cluster' splits at the apex; 'dirt' builds a mound. */
  kind: 'shell' | 'cluster' | 'dirt';
  /** Direct-hit damage. */
  damage: number;
  penetration: number;
  /** Splash damage at the impact point, falling off linearly to 0 at `radius`. */
  splash: number;
  radius: number;
  crater: number;
  /** Glances off below this impact angle (as sin) if it can't penetrate. AP: 12°, others: 20°. */
  ricochetSin?: number;
}

export const AMMO: Record<AmmoId, Ammo> = {
  standard: { id: 'standard', name: 'Standard 105', short: 'STD', kind: 'shell', damage: 30, penetration: 40, splash: 15, radius: 30, crater: 28 },
  he: { id: 'he', name: 'High-Explosive', short: 'HE', kind: 'shell', damage: 20, penetration: 15, splash: 40, radius: 65, crater: 55 },
  ap: { id: 'ap', name: 'Armor-Piercing', short: 'AP', kind: 'shell', damage: 55, penetration: 90, splash: 5, radius: 10, crater: 10, ricochetSin: 0.208 },
  cluster: { id: 'cluster', name: 'Cluster', short: 'CLUSTER', kind: 'cluster', damage: 0, penetration: 0, splash: 0, radius: 0, crater: 0 },
  flak: { id: 'flak', name: 'Flak', short: 'FLAK', kind: 'shell', damage: 10, penetration: 10, splash: 10, radius: 30, crater: 10 },
  earthmover: { id: 'earthmover', name: 'Earthmover', short: 'EARTH', kind: 'dirt', damage: 0, penetration: 0, splash: 0, radius: 55, crater: 0 },
};

/** The five bomblets a Cluster shell releases at the top of its arc. */
export const BOMBLET: Ammo = { id: 'cluster', name: 'Bomblet', short: 'CLU', kind: 'shell', damage: 15, penetration: 20, splash: 15, radius: 25, crater: 18 };
export const CLUSTER_COUNT = 5;
export const CLUSTER_SPREAD = 55; // horizontal speed added per bomblet step

export const AMMO_ORDER: AmmoId[] = ['standard', 'he', 'ap', 'cluster', 'earthmover', 'flak'];

// --- Defense ----------------------------------------------------------------------------

export type ShieldId = 'shieldLight' | 'shieldHeavy' | 'deflector';

export interface ShieldDef {
  id: ShieldId;
  name: string;
  hp: number;
  /** Multiplier on damage the shield takes from Cluster bomblets. */
  clusterMult: number;
  /** Chance to bend an incoming shell instead of being hit. */
  deflectChance: number;
}

export const SHIELDS: Record<ShieldId, ShieldDef> = {
  shieldLight: { id: 'shieldLight', name: 'Light Shield', hp: 25, clusterMult: 1, deflectChance: 0 },
  shieldHeavy: { id: 'shieldHeavy', name: 'Heavy Shield', hp: 60, clusterMult: 1.5, deflectChance: 0 },
  deflector: { id: 'deflector', name: 'Deflector', hp: 30, clusterMult: 1, deflectChance: 0.4 },
};
export const SHIELD_ORDER: ShieldId[] = ['shieldHeavy', 'deflector', 'shieldLight'];
export const SHIELD_RADIUS = 36;
export const DEFLECT_DEG = 25;

// --- Shop & economy ------------------------------------------------------------------------

export type StrikeKind = 'airstrike' | 'rod';
export type DroneItem = 'drone' | 'droneStrike' | 'droneBomber' | 'droneLoiter';
export type ItemId = Exclude<AmmoId, 'standard'> | ShieldId | 'parachute' | 'fuel' | 'scan' | 'radar' | StrikeKind | DroneItem | 'jammer' | 'ciws';

export interface ShopItem {
  id: ItemId;
  name: string;
  short: string;
  category: 'Ammo' | 'Defense' | 'Recon' | 'Drones' | 'Support';
  cost: number;
  limit: number;
  desc: string;
}

export const SHOP: ShopItem[] = [
  { id: 'he', name: 'High-Explosive', short: 'HE', category: 'Ammo', cost: 150, limit: 3, desc: 'Huge blast that hurts anything nearby and digs big craters. Use when close but not exact.' },
  { id: 'ap', name: 'Armor-Piercing', short: 'AP', category: 'Ammo', cost: 200, limit: 3, desc: 'Tiny blast, massive damage on a DIRECT hit. Rarely bounces off.' },
  { id: 'cluster', name: 'Cluster', short: 'CLUSTER', category: 'Ammo', cost: 350, limit: 3, desc: 'Splits into 5 bomblets at the top of its arc. Great vs shields.' },
  { id: 'earthmover', name: 'Earthmover', short: 'EARTH', category: 'Ammo', cost: 150, limit: 3, desc: 'Builds a mound of dirt where it lands: instant cover, or box an enemy in.' },
  { id: 'flak', name: 'Flak', short: 'FLAK', category: 'Ammo', cost: 120, limit: 3, desc: 'Anti-drone shell: destroys any loitering drone it passes near. Weak against tanks.' },
  { id: 'shieldLight', name: 'Light shield', short: 'LIGHT', category: 'Defense', cost: 150, limit: 3, desc: 'Force field that absorbs 25 damage.' },
  { id: 'shieldHeavy', name: 'Heavy shield', short: 'HEAVY', category: 'Defense', cost: 350, limit: 3, desc: 'Absorbs 60 damage. Weak to Cluster bomblets (+50%).' },
  { id: 'deflector', name: 'Deflector', short: 'DEFLECT', category: 'Defense', cost: 500, limit: 3, desc: '40% chance to bend incoming shells away. Absorbs 30 damage.' },
  { id: 'jammer', name: 'EW Jammer', short: 'JAMMER', category: 'Defense', cost: 250, limit: 1, desc: 'Switch on to scramble enemy drones within 350. While on, it gives away your position.' },
  { id: 'ciws', name: 'CIWS Turret', short: 'CIWS', category: 'Defense', cost: 400, limit: 1, desc: 'For this round: 35% chance to shoot down each enemy drone that comes within 200.' },
  { id: 'scan', name: 'Satellite Scan', short: 'SCAN', category: 'Recon', cost: 450, limit: 2, desc: 'Reveals every enemy on the whole map, this turn and your next. Free action.' },
  { id: 'drone', name: 'Recon Drone', short: 'RECON', category: 'Drones', cost: 150, limit: 3, desc: 'Fly it for 6 seconds. Reveals enemies near its path until your next turn. Free action.' },
  { id: 'droneStrike', name: 'Strike Drone', short: 'KAMIKAZE', category: 'Drones', cost: 300, limit: 3, desc: 'Steer it into a target: always hits the roof (45 dmg). Slow, so it can be jammed or shot down. Ends your turn.' },
  { id: 'droneBomber', name: 'Bomber Drone', short: 'BOMBER', category: 'Drones', cost: 400, limit: 3, desc: 'Fly over the enemy and tap DROP for up to 2 bombs. Ends your turn.' },
  { id: 'droneLoiter', name: 'Loitering Drone', short: 'LOITER', category: 'Drones', cost: 450, limit: 3, desc: 'Fly it to a spot and PARK it. For 3 turns it dives on the first enemy that drives near it. Ends your turn.' },
  { id: 'radar', name: 'Radar', short: 'RADAR', category: 'Recon', cost: 200, limit: 1, desc: 'For this round: a rough blip of where the enemy is, every turn.' },
  { id: 'airstrike', name: 'Air Strike', short: 'STRIKE', category: 'Support', cost: 900, limit: 1, desc: 'Mark a target; next turn a jet scatters 6 bombs on it. Not on your first turn.' },
  { id: 'rod', name: 'Rod from God', short: 'ROD', category: 'Support', cost: 1200, limit: 1, desc: 'Orbital tungsten rod: exact, devastating, tiny blast. Lands next turn. Not on your first turn.' },
  { id: 'parachute', name: 'Parachute', short: 'CHUTE', category: 'Support', cost: 75, limit: 2, desc: 'Saves you from one more fall this round (you always get one free).' },
  { id: 'fuel', name: 'Fuel Can', short: 'FUEL', category: 'Support', cost: 60, limit: 3, desc: '+50 fuel for one turn. Drive further to flank or escape.' },
];

export const SHOP_BY_ID = Object.fromEntries(SHOP.map((i) => [i.id, i])) as Record<ItemId, ShopItem>;
export const FUEL_CANISTER = 50;

export const ECONOMY = {
  start: 500,
  perTurn: 50,
  perDamage: 2,
  kill: 250,
  survive: 150,
};

export type Inventory = Record<ItemId, number>;

export function emptyInventory(): Inventory {
  const inv = {} as Inventory;
  for (const i of SHOP) inv[i.id] = 0;
  return inv;
}

// --- Recon -----------------------------------------------------------------------------------

export const DRONE_SPEED = 220; // units/s
export const DRONE_FRAMES = 360; // 6 s of battery
export const DRONE_RANGE = 1500; // max distance from the operator before signal loss
export const DRONE_REVEAL = 300; // reveal radius around the drone
export const DRONE_WIND = 1.2; // drift units/s per wind point
export const RADAR_RADIUS = 90; // blip radius
export const RADAR_JITTER = 60; // max offset of the blip centre from the truth

// --- Fire support ------------------------------------------------------------------------------

/** One Air Strike bomb. Six fall around the marked point at these fixed offsets. */
export const STRIKE_BOMB: Ammo = { id: 'he', name: 'Bomb', short: 'BOMB', kind: 'shell', damage: 28, penetration: 50, splash: 28, radius: 40, crater: 34 };
export const STRIKE_OFFSETS = [-84, -50, -17, 17, 50, 84];
/** Rod from God: exact, devastating, tiny blast, deep narrow crater. */
export const ROD: Ammo = { id: 'ap', name: 'Rod', short: 'ROD', kind: 'shell', damage: 120, penetration: 150, splash: 20, radius: 22, crater: 26 };
export const ROD_SHAFT = 80;
export const STRIKE_SHIELD_MULT = 2;

// --- Drone warfare ----------------------------------------------------------------------------

export type DroneKind = 'recon' | 'strike' | 'bomber' | 'loiter';

export interface DroneDef {
  kind: DroneKind;
  item: DroneItem;
  name: string;
  speed: number;
  frames: number;
  /** Control range from the operator before the signal is lost. */
  range: number;
  /** Ends your turn when used (attack drones); recon is a free action. */
  major: boolean;
}

export const DRONES: Record<DroneKind, DroneDef> = {
  recon: { kind: 'recon', item: 'drone', name: 'Recon Drone', speed: 220, frames: 360, range: 1500, major: false },
  strike: { kind: 'strike', item: 'droneStrike', name: 'Strike Drone', speed: 260, frames: 600, range: 2700, major: true },
  bomber: { kind: 'bomber', item: 'droneBomber', name: 'Bomber Drone', speed: 270, frames: 600, range: 2700, major: true },
  loiter: { kind: 'loiter', item: 'droneLoiter', name: 'Loitering Drone', speed: 260, frames: 540, range: 2400, major: true },
};
export const DRONE_KINDS: DroneKind[] = ['recon', 'strike', 'bomber', 'loiter'];
export const DRONE_BY_ITEM = Object.fromEntries(DRONE_KINDS.map((k) => [DRONES[k].item, k])) as Record<DroneItem, DroneKind>;

/** Strike-drone warhead: always a roof hit. */
export const DRONE_WARHEAD: Ammo = { id: 'ap', name: 'Warhead', short: 'WARHEAD', kind: 'shell', damage: 45, penetration: 70, splash: 20, radius: 30, crater: 26 };
export const DRONE_BOMB: Ammo = { id: 'he', name: 'Drone bomb', short: 'BOMB', kind: 'shell', damage: 30, penetration: 40, splash: 30, radius: 40, crater: 32 };
export const LOITER_WARHEAD: Ammo = { id: 'ap', name: 'Loiter warhead', short: 'LOITER', kind: 'shell', damage: 40, penetration: 70, splash: 20, radius: 30, crater: 26 };
export const BOMBER_BOMBS = 2;
export const LOITER_TRIGGER = 120;
export const LOITER_TURNS = 3;
export const LOITER_CAP = 2;
export const JAMMER_RADIUS = 350;
export const JAM_CRASH_CHANCE = 0.5;
export const CIWS_RADIUS = 200;
export const CIWS_CHANCE = 0.35;
export const FLAK_RADIUS = 90;

/** Shop price for a given tank class (Hornet pays less for drones). */
export function costFor(item: ItemId, cls: TankClassId): number {
  const base = SHOP_BY_ID[item].cost;
  return item in DRONE_BY_ITEM ? Math.round(base * TANK_CLASSES[cls].droneCostMult) : base;
}
