import {
  BARREL_LEN,
  DEFLECT_DEG,
  DT,
  FPS,
  GRAVITY,
  MAX_FLIGHT_S,
  POWER_TO_SPEED,
  SHIELDS,
  SHIELD_RADIUS,
  SUBSTEPS,
  WIND_ACCEL,
  WORLD_H,
  WORLD_W,
} from './config';
import { Rng } from './rng';
import { Terrain, isSolid } from './terrain';
import { Tank, hitbox, pivot } from './tank';
import { cosDeg, sinDeg } from './trig';

export interface Impact {
  x: number;
  y: number;
  tankId: number | null;
  /** Velocity at impact. */
  vx: number;
  vy: number;
}

export interface ShellState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface FlightResult {
  /** Flattened [x0, y0, x1, y1, ...] positions, one per frame (60 Hz). */
  path: number[];
  /** Impact point, or null if the shell left the map (or stopped at the apex). */
  impact: Impact | null;
  /** Set when `stopAtApex` and the shell started falling. */
  apex: ShellState | null;
  /** Deflector shields that bent the shell: path frame index + where. */
  deflections: { frame: number; x: number; y: number; tankId: number }[];
}

export interface FlightOptions {
  /** Ignore collisions with this tank for the first `ignoreFrames` frames (leaving a barrel / ricochet). */
  ignoreTankId?: number;
  ignoreFrames?: number;
  collide?: boolean;
  maxFrames?: number;
  stopAtApex?: boolean;
  /** RNG for deflector shields. Without it, shields never deflect (AI planning / previews). */
  rng?: Rng;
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

/** Integrate a shell from an arbitrary state. */
export function flyShell(terrain: Terrain, tanks: Tank[], start: ShellState, wind: number, opts: FlightOptions = {}): FlightResult {
  const collide = opts.collide ?? true;
  const maxFrames = opts.maxFrames ?? MAX_FLIGHT_S * FPS;
  const ignoreFrames = opts.ignoreFrames ?? 0;
  let { x, y, vx, vy } = start;
  const ax = wind * WIND_ACCEL;
  const h = DT / SUBSTEPS;
  const path: number[] = [x, y];
  const boxes = tanks.map((t) => (t.alive ? hitbox(t) : null));
  const deflections: FlightResult['deflections'] = [];
  const deflectedBy = new Set<number>();
  const cos = cosDeg(DEFLECT_DEG);
  const sin = sinDeg(DEFLECT_DEG);

  for (let f = 1; f <= maxFrames; f++) {
    for (let s = 0; s < SUBSTEPS; s++) {
      const vyBefore = vy;
      vx += ax * h;
      vy += GRAVITY * h;
      x += vx * h;
      y += vy * h;
      if (opts.stopAtApex && vyBefore < 0 && vy >= 0) {
        path.push(x, y);
        return { path, impact: null, apex: { x, y, vx, vy }, deflections };
      }
      if (!collide) continue;
      if (x < -50 || x > WORLD_W + 50 || y > WORLD_H) {
        path.push(x, y);
        return { path, impact: null, apex: null, deflections };
      }
      for (let i = 0; i < tanks.length; i++) {
        const t = tanks[i];
        const b = boxes[i];
        if (!b) continue;
        if (t.id === opts.ignoreTankId && f < ignoreFrames) continue;
        // Deflector field: may bend the shell once as it enters the bubble.
        if (opts.rng && t.shield && SHIELDS[t.shield.kind].deflectChance > 0 && !deflectedBy.has(t.id)) {
          const dx = x - t.x;
          const dy = y - (t.y - 12);
          if (dx * dx + dy * dy < SHIELD_RADIUS * SHIELD_RADIUS) {
            deflectedBy.add(t.id);
            if (opts.rng.next() < SHIELDS[t.shield.kind].deflectChance) {
              const sign = opts.rng.next() < 0.5 ? 1 : -1;
              const nvx = vx * cos - vy * sin * sign;
              const nvy = vx * sin * sign + vy * cos;
              vx = nvx;
              vy = nvy;
              deflections.push({ frame: path.length / 2, x, y, tankId: t.id });
              continue;
            }
          }
        }
        if (inBox(b, x, y)) {
          path.push(x, y);
          return { path, impact: { x, y, tankId: t.id, vx, vy }, apex: null, deflections };
        }
      }
      if (y >= 0 && isSolid(terrain, x, y)) {
        path.push(x, y);
        return { path, impact: { x, y, tankId: null, vx, vy }, apex: null, deflections };
      }
    }
    path.push(x, y);
  }
  return { path, impact: null, apex: null, deflections };
}

/** Fire from a tank's barrel. With `collide = false` (aim preview) it stops after `maxFrames`. */
export function simulateShot(
  terrain: Terrain,
  tanks: Tank[],
  shooter: Tank,
  angle: number,
  power: number,
  wind: number,
  collide = true,
  maxFrames = MAX_FLIGHT_S * FPS,
  opts: Omit<FlightOptions, 'collide' | 'maxFrames' | 'ignoreTankId' | 'ignoreFrames'> = {},
): FlightResult {
  const m = muzzle(shooter, angle);
  const speed = power * POWER_TO_SPEED;
  return flyShell(terrain, tanks, { x: m.x, y: m.y, vx: m.dx * speed, vy: m.dy * speed }, wind, {
    ...opts,
    collide,
    maxFrames,
    ignoreTankId: shooter.id,
    ignoreFrames: 8,
  });
}
