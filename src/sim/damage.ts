import { Ammo, SHIELDS, TANK_CLASSES, TANK_W, TankClassId } from './config';
import { Tank, applyDamage, hitbox } from './tank';

export type ArmorFace = 'front' | 'side' | 'rear' | 'top';
const FACE_INDEX: Record<ArmorFace, number> = { front: 0, side: 1, rear: 2, top: 3 };

/** Shallower than ~20° (sin < 0.342) can glance off. */
export const RICOCHET_SIN = 0.342;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Which armor face a shell struck, and how squarely (sin of the angle between the shell's path and
 * the armor surface; 1 = dead-on). Uses only arithmetic + sqrt so it is deterministic everywhere.
 */
export function hitGeometry(tank: Tank, x: number, y: number, vx: number, vy: number): { face: ArmorFace; sin: number } {
  const speed = Math.sqrt(vx * vx + vy * vy) || 1;
  const b = hitbox(tank);
  const h = b.y1 - b.y0;
  if (vy > 0 && Math.abs(vy) >= Math.abs(vx) && y < b.y0 + h * 0.45) {
    return { face: 'top', sin: Math.abs(vy) / speed };
  }
  const rel = ((x - tank.x) * tank.facing) / (TANK_W / 2); // -1 rear .. +1 front
  const face: ArmorFace = rel > 0.3 ? 'front' : rel < -0.3 ? 'rear' : 'side';
  return { face, sin: Math.abs(vx) / speed };
}

export interface DirectHit {
  face: ArmorFace;
  ricochet: boolean;
  /** Damage multiplier from armor vs penetration (before class modifiers). */
  mult: number;
  damage: number;
}

/** Direct-hit damage with armor facing and ricochets (GDD §3). */
export function directHit(ammo: Ammo, target: TankClassId, face: ArmorFace, sin: number, shooter: TankClassId): DirectHit {
  const armor = TANK_CLASSES[target].armor[FACE_INDEX[face]];
  const eff = armor / Math.max(sin, 0.25);
  if (sin < (ammo.ricochetSin ?? RICOCHET_SIN) && ammo.penetration < eff) return { face, ricochet: true, mult: 0, damage: 0 };
  const mult = clamp(ammo.penetration / eff, 0.25, 1.5);
  const sc = TANK_CLASSES[shooter];
  let dmg = ammo.damage * mult * sc.gunMult;
  if (face === 'top') dmg *= sc.topBonus;
  return { face, ricochet: false, mult, damage: Math.round(dmg) };
}

/** Distance from a point to the tank's hitbox (0 if inside). */
export function distToTank(tank: Tank, x: number, y: number): number {
  const b = hitbox(tank);
  const dx = Math.max(b.x0 - x, 0, x - b.x1);
  const dy = Math.max(b.y0 - y, 0, y - b.y1);
  return Math.sqrt(dx * dx + dy * dy);
}

export function splashDamage(ammo: Ammo, dist: number, shooter?: TankClassId): number {
  if (dist >= ammo.radius) return 0;
  const g = shooter ? TANK_CLASSES[shooter].gunMult : 1;
  return Math.round(ammo.splash * (1 - dist / ammo.radius) * g);
}

export interface HitResult {
  absorbed: number;
  hpDamage: number;
  shieldBroke: boolean;
}

/** Apply damage through the tank's force field first, then its HP. */
export function hitTank(tank: Tank, amount: number, fromCluster = false, shieldMult = 1): HitResult {
  let absorbed = 0;
  let shieldBroke = false;
  let rest = amount;
  if (tank.shield && rest > 0) {
    const mult = (fromCluster ? SHIELDS[tank.shield.kind].clusterMult : 1) * shieldMult;
    const want = rest * mult;
    const take = Math.min(tank.shield.hp, want);
    tank.shield.hp -= take;
    absorbed = Math.round(take / mult);
    rest = Math.max(0, rest - take / mult);
    if (tank.shield.hp <= 0.001) {
      tank.shield = null;
      shieldBroke = true;
    }
  }
  const hpDamage = Math.round(rest);
  if (hpDamage > 0) applyDamage(tank, hpDamage);
  return { absorbed, hpDamage, shieldBroke };
}
