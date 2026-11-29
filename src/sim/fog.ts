import { DRONE_FRAMES, DRONE_RANGE, DRONE_REVEAL, DRONE_SPEED, DRONE_WIND, DT, RADAR_JITTER, RADAR_RADIUS, TANK_CLASSES, WORLD_H, WORLD_W } from './config';
import type { MatchState } from './match';
import { Tank, pivot } from './tank';
import { isSolid } from './terrain';

/** What one player knows about one enemy tank. */
export interface Intel {
  /** The enemy is visible while `turnNumber <= revealedUntil` (scan, drone, muzzle flash). */
  revealedUntil: number;
  lastSeen: { x: number; y: number; turn: number } | null;
  radar: { x: number; y: number; r: number; turn: number } | null;
}

export function newIntel(): Intel {
  return { revealedUntil: -1, lastSeen: null, radar: null };
}

/** Can `observer` (a player index) see `tank` right now? */
export function isVisible(s: MatchState, observer: number, tank: Tank): boolean {
  if (tank.id === observer || !tank.alive) return true;
  const me = s.tanks[observer];
  if (me && me.alive) {
    const sight = TANK_CLASSES[me.cls].sight;
    const dx = tank.x - me.x;
    const dy = tank.y - me.y;
    if (dx * dx + dy * dy <= sight * sight) return true;
  }
  return s.turnNumber <= s.intel[observer][tank.id].revealedUntil;
}

export function reveal(s: MatchState, observer: number, enemy: number, until: number): void {
  const i = s.intel[observer][enemy];
  i.revealedUntil = Math.max(i.revealedUntil, until);
}

/** Record where every currently-visible enemy is. Call after anything that moves tanks or reveals. */
export function updateSightings(s: MatchState): void {
  for (let o = 0; o < s.tanks.length; o++) {
    for (const t of s.tanks) {
      if (t.id === o || !t.alive) continue;
      if (isVisible(s, o, t)) s.intel[o][t.id].lastSeen = { x: t.x, y: t.y, turn: s.turnNumber };
    }
  }
}

/** Refresh the radar blips for `player` (if their tank has radar). Uses the match RNG. */
export function radarSweep(s: MatchState, player: number): void {
  const me = s.tanks[player];
  if (!me.radar || !me.alive) return;
  for (const t of s.tanks) {
    if (t.id === player || !t.alive) continue;
    s.intel[player][t.id].radar = {
      x: t.x + s.rng.range(-RADAR_JITTER, RADAR_JITTER),
      y: t.y + s.rng.range(-RADAR_JITTER / 2, RADAR_JITTER / 2),
      r: RADAR_RADIUS,
      turn: s.turnNumber,
    };
  }
}

// --- Recon drone ---------------------------------------------------------------------------

export interface DroneState {
  x: number;
  y: number;
  frame: number;
  ended: null | 'crash' | 'signal' | 'battery' | 'return';
  revealed: number[];
  path: number[];
}

export function startDrone(operator: Tank): DroneState {
  const p = pivot(operator);
  return { x: p.x, y: p.y - 24, frame: 0, ended: null, revealed: [], path: [p.x, p.y - 24] };
}

/**
 * Advance the drone one frame with a steering input (ix, iy each -10..10). Shared by the live
 * preview on the player's screen and the authoritative re-simulation, so both match exactly.
 */
export function droneStep(s: MatchState, operator: Tank, d: DroneState, ix: number, iy: number): void {
  if (d.ended) return;
  const cx = Math.max(-10, Math.min(10, Math.round(ix)));
  const cy = Math.max(-10, Math.min(10, Math.round(iy)));
  d.x += ((cx / 10) * DRONE_SPEED + s.wind * DRONE_WIND) * DT;
  d.y += (cy / 10) * DRONE_SPEED * DT;
  d.frame += 1;
  d.path.push(d.x, d.y);
  for (const t of s.tanks) {
    if (t.id === operator.id || !t.alive || d.revealed.includes(t.id)) continue;
    const dx = t.x - d.x;
    const dy = t.y - 10 - d.y;
    if (dx * dx + dy * dy <= DRONE_REVEAL * DRONE_REVEAL) d.revealed.push(t.id);
  }
  const ox = d.x - operator.x;
  const oy = d.y - operator.y;
  if (d.x < 0 || d.x > WORLD_W || d.y > WORLD_H || (d.y >= 0 && isSolid(s.terrain, d.x, d.y))) d.ended = 'crash';
  else if (ox * ox + oy * oy > DRONE_RANGE * DRONE_RANGE) d.ended = 'signal';
  else if (d.frame >= DRONE_FRAMES) d.ended = 'battery';
}

/** Fly a whole recorded flight (flat [ix0, iy0, ix1, iy1, ...]). */
export function flyDrone(s: MatchState, operator: Tank, inputs: number[]): DroneState {
  const d = startDrone(operator);
  const n = Math.min(DRONE_FRAMES, Math.floor(inputs.length / 2));
  for (let f = 0; f < n && !d.ended; f++) droneStep(s, operator, d, inputs[f * 2], inputs[f * 2 + 1]);
  if (!d.ended) d.ended = n >= DRONE_FRAMES ? 'battery' : 'return';
  return d;
}
