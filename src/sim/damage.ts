import { Ammo, TANK_CLASSES, TankClassId } from './config';
import { Tank, hitbox } from './tank';

export type ArmorFace = 'front' | 'side' | 'rear' | 'top';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Direct-hit damage. M1 uses the average of the four armor faces; `face` and `impactAngleDeg`
 * are accepted so M2 can switch on full armor facing and ricochets (GDD §3) without API changes.
 */
export function directDamage(ammo: Ammo, cls: TankClassId, _face?: ArmorFace, _impactAngleDeg?: number): number {
  const a = TANK_CLASSES[cls].armor;
  const avg = (a[0] + a[1] + a[2] + a[3]) / 4;
  return Math.round(ammo.damage * clamp(ammo.penetration / avg, 0.25, 1.5));
}

/** Distance from a point to the tank's hitbox (0 if inside). */
export function distToTank(tank: Tank, x: number, y: number): number {
  const b = hitbox(tank);
  const dx = Math.max(b.x0 - x, 0, x - b.x1);
  const dy = Math.max(b.y0 - y, 0, y - b.y1);
  return Math.sqrt(dx * dx + dy * dy);
}

export function splashDamage(ammo: Ammo, dist: number): number {
  if (dist >= ammo.radius) return 0;
  return Math.round(ammo.splash * (1 - dist / ammo.radius));
}
