import { BARREL_LEN, DT, FPS, GRAVITY, MAX_FLIGHT_S, POWER_TO_SPEED, SUBSTEPS, WIND_ACCEL, WORLD_H, WORLD_W } from './config';
import { Terrain, isSolid } from './terrain';
import { Tank, hitbox, pivot } from './tank';
import { cosDeg, sinDeg } from './trig';

export interface ShotResult {
  /** Flattened [x0, y0, x1, y1, ...] positions, one per frame (60 Hz). */
  path: number[];
  /** Impact point, or null if the shell left the map. */
  impact: { x: number; y: number; tankId: number | null } | null;
}

/** Barrel tip position and unit direction for an aim angle. */
export function muzzle(tank: Tank, angle: number): { x: number; y: number; dx: number; dy: number } {
  const p = pivot(tank);
  const c = cosDeg(angle);
  const s = sinDeg(angle);
  return { x: p.x + c * BARREL_LEN, y: p.y - s * BARREL_LEN, dx: c, dy: -s };
}

function inBox(b: { x0: number; y0: number; x1: number; y1: number }, x: number, y: number): boolean {
  return x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
}

/**
 * Integrate a shell's flight. With `collide = false` (aim preview) it ignores terrain and tanks
 * and stops after `maxFrames`.
 */
export function simulateShot(
  terrain: Terrain,
  tanks: Tank[],
  shooter: Tank,
  angle: number,
  power: number,
  wind: number,
  collide = true,
  maxFrames = MAX_FLIGHT_S * FPS,
): ShotResult {
  const m = muzzle(shooter, angle);
  const speed = power * POWER_TO_SPEED;
  let x = m.x;
  let y = m.y;
  let vx = m.dx * speed;
  let vy = m.dy * speed;
  const ax = wind * WIND_ACCEL;
  const h = DT / SUBSTEPS;
  const path: number[] = [x, y];
  const boxes = tanks.map((t) => (t.alive ? hitbox(t) : null));

  for (let f = 1; f <= maxFrames; f++) {
    for (let s = 0; s < SUBSTEPS; s++) {
      vx += ax * h;
      vy += GRAVITY * h;
      x += vx * h;
      y += vy * h;
      if (!collide) continue;
      if (x < -50 || x > WORLD_W + 50 || y > WORLD_H) {
        path.push(x, y);
        return { path, impact: null };
      }
      for (let i = 0; i < tanks.length; i++) {
        const b = boxes[i];
        if (!b) continue;
        if (tanks[i] === shooter && f < 8) continue; // don't hit yourself leaving the barrel
        if (inBox(b, x, y)) {
          path.push(x, y);
          return { path, impact: { x, y, tankId: tanks[i].id } };
        }
      }
      if (y >= 0 && isSolid(terrain, x, y)) {
        path.push(x, y);
        return { path, impact: { x, y, tankId: null } };
      }
    }
    path.push(x, y);
  }
  return { path, impact: null };
}
