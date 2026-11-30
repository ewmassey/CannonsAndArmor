import {
  BOMBER_BOMBS,
  CIWS_CHANCE,
  CIWS_RADIUS,
  DRONES,
  DRONE_REVEAL,
  DRONE_WIND,
  DT,
  DroneKind,
  JAMMER_RADIUS,
  JAM_CRASH_CHANCE,
  RADAR_JITTER,
  RADAR_RADIUS,
  TANK_CLASSES,
  WORLD_H,
  WORLD_W,
} from './config';
import { Rng } from './rng';
import type { MatchState } from './match';
import { Tank, hitbox, pivot } from './tank';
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

const sameTeam = (s: MatchState, a: number, b: number) => a === b || s.teams[a] === s.teams[b];

/** Can `observer` (a player index) see `tank` right now? Teammates share vision. */
export function isVisible(s: MatchState, observer: number, tank: Tank): boolean {
  if (sameTeam(s, observer, tank.id) || !tank.alive) return true;
  for (const mate of s.tanks) {
    if (!mate.alive || !sameTeam(s, observer, mate.id)) continue;
    const sight = TANK_CLASSES[mate.cls].sight;
    const dx = tank.x - mate.x;
    const dy = tank.y - mate.y;
    if (dx * dx + dy * dy <= sight * sight) return true;
  }
  return s.turnNumber <= s.intel[observer][tank.id].revealedUntil;
}

/** Reveal `enemy` to `observer` and the observer's teammates until `until`. */
export function reveal(s: MatchState, observer: number, enemy: number, until: number): void {
  for (let o = 0; o < s.intel.length; o++) {
    if (!sameTeam(s, o, observer)) continue;
    const i = s.intel[o][enemy];
    i.revealedUntil = Math.max(i.revealedUntil, until);
  }
}

/** Record where every currently-visible enemy is. Call after anything that moves tanks or reveals. */
export function updateSightings(s: MatchState): void {
  for (let o = 0; o < s.tanks.length; o++) {
    for (const t of s.tanks) {
      if (sameTeam(s, o, t.id) || !t.alive) continue;
      if (isVisible(s, o, t)) s.intel[o][t.id].lastSeen = { x: t.x, y: t.y, turn: s.turnNumber };
    }
  }
}

/** Refresh the radar blips for `player` (if their tank has radar). Uses the match RNG. */
export function radarSweep(s: MatchState, player: number): void {
  const me = s.tanks[player];
  if (!me.radar || !me.alive) return;
  for (const t of s.tanks) {
    if (sameTeam(s, player, t.id) || !t.alive) continue;
    s.intel[player][t.id].radar = {
      x: t.x + s.rng.range(-RADAR_JITTER, RADAR_JITTER),
      y: t.y + s.rng.range(-RADAR_JITTER / 2, RADAR_JITTER / 2),
      r: RADAR_RADIUS,
      turn: s.turnNumber,
    };
  }
}

// --- Drones ---------------------------------------------------------------------------------

export interface DroneState {
  kind: DroneKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  frame: number;
  ended: null | 'crash' | 'signal' | 'battery' | 'return' | 'hit' | 'shot' | 'jammed' | 'parked';
  revealed: number[];
  path: number[];
  /** Strike drone: where it struck. */
  impact: { x: number; y: number; tankId: number | null } | null;
  /** Bomber: bombs released (position + velocity at release). */
  bombs: { x: number; y: number; vx: number; vy: number; frame: number }[];
  /** Enemy tanks whose jammer/CIWS has already had its chance at this drone. */
  checked: number[];
  jammed: boolean;
}

export function startDrone(operator: Tank, kind: DroneKind = 'recon'): DroneState {
  const p = pivot(operator);
  return {
    kind,
    x: p.x,
    y: p.y - 24,
    vx: 0,
    vy: 0,
    frame: 0,
    ended: null,
    revealed: [],
    path: [p.x, p.y - 24],
    impact: null,
    bombs: [],
    checked: [],
    jammed: false,
  };
}

/** Jammer radius of a tank (switched-on EW jammer or Hornet's built-in one). */
export function jammerRadius(t: Tank): number {
  return Math.max(t.jammerOn ? JAMMER_RADIUS : 0, TANK_CLASSES[t.cls].jammer);
}

/**
 * Advance a drone one frame. `ix, iy` steer (-10..10 each); `drop` releases a bomb (bomber).
 * Shared by the live preview on the player's screen and the authoritative re-simulation. Chance
 * rolls (jammer, CIWS) use `rng`: the live preview passes a copy of the match RNG so both agree.
 */
export function droneStep(s: MatchState, operator: Tank, d: DroneState, ix: number, iy: number, rng: Rng, drop = false): void {
  if (d.ended) return;
  const def = DRONES[d.kind];
  let cx = Math.max(-10, Math.min(10, Math.round(ix)));
  let cy = Math.max(-10, Math.min(10, Math.round(iy)));

  // Enemy counter-drone systems get one chance each as the drone enters their bubble.
  d.jammed = false;
  for (const t of s.tanks) {
    if (sameTeam(s, t.id, operator.id) || !t.alive) continue;
    const dx = d.x - t.x;
    const dy = d.y - (t.y - 12);
    const dist2 = dx * dx + dy * dy;
    const jr = jammerRadius(t);
    if (jr > 0 && dist2 <= jr * jr) {
      d.jammed = true;
      if (!d.checked.includes(t.id * 2) && d.kind === 'strike') {
        d.checked.push(t.id * 2);
        if (rng.next() < JAM_CRASH_CHANCE) d.ended = 'jammed';
      }
    }
    if (t.ciws && dist2 <= CIWS_RADIUS * CIWS_RADIUS && !d.checked.includes(t.id * 2 + 1)) {
      d.checked.push(t.id * 2 + 1);
      if (rng.next() < CIWS_CHANCE) d.ended = 'shot';
    }
  }
  if (d.ended) {
    d.path.push(d.x, d.y);
    return;
  }
  if (d.jammed) {
    // lost control: drifts down with the wind
    cx = 0;
    cy = 3;
  }

  d.vx = (cx / 10) * def.speed + s.wind * DRONE_WIND;
  d.vy = (cy / 10) * def.speed;
  d.x += d.vx * DT;
  d.y += d.vy * DT;
  d.frame += 1;
  d.path.push(d.x, d.y);

  if (drop && d.kind === 'bomber' && d.bombs.length < BOMBER_BOMBS) {
    d.bombs.push({ x: d.x, y: d.y + 6, vx: d.vx, vy: Math.max(0, d.vy), frame: d.frame });
  }
  for (const t of s.tanks) {
    if (sameTeam(s, t.id, operator.id) || !t.alive || d.revealed.includes(t.id)) continue;
    const dx = t.x - d.x;
    const dy = t.y - 10 - d.y;
    if (dx * dx + dy * dy <= DRONE_REVEAL * DRONE_REVEAL) d.revealed.push(t.id);
  }
  // Strike drones explode on contact with an enemy tank or the ground.
  if (d.kind === 'strike') {
    for (const t of s.tanks) {
      if (sameTeam(s, t.id, operator.id) || !t.alive) continue;
      const b = hitbox(t);
      if (d.x >= b.x0 - 4 && d.x <= b.x1 + 4 && d.y >= b.y0 - 6 && d.y <= b.y1) {
        d.ended = 'hit';
        d.impact = { x: d.x, y: d.y, tankId: t.id };
        return;
      }
    }
  }
  const ox = d.x - operator.x;
  const oy = d.y - operator.y;
  const range = def.range * TANK_CLASSES[operator.cls].droneRangeMult;
  if (d.x < 0 || d.x > WORLD_W || d.y > WORLD_H || (d.y >= 0 && isSolid(s.terrain, d.x, d.y))) {
    if (d.kind === 'strike') {
      d.ended = 'hit';
      d.impact = { x: d.x, y: d.y, tankId: null };
    } else d.ended = 'crash';
  } else if (ox * ox + oy * oy > range * range) d.ended = 'signal';
  else if (d.frame >= def.frames) d.ended = 'battery';
}

/** Fly a whole recorded flight (flat [ix0, iy0, ...]; `drops` = frames where a bomb is released). */
export function flyDrone(s: MatchState, operator: Tank, inputs: number[], kind: DroneKind = 'recon', drops: number[] = [], rng: Rng = s.rng): DroneState {
  const d = startDrone(operator, kind);
  const n = Math.min(DRONES[kind].frames, Math.floor(inputs.length / 2));
  for (let f = 0; f < n && !d.ended; f++) droneStep(s, operator, d, inputs[f * 2], inputs[f * 2 + 1], rng, drops.includes(f));
  if (!d.ended) d.ended = n >= DRONES[kind].frames ? 'battery' : kind === 'loiter' ? 'parked' : 'return';
  return d;
}

/** Is a world point within `observer`'s own sight (for drawing enemy drones)? */
export function inSight(s: MatchState, observer: number, x: number, y: number): boolean {
  const me = s.tanks[observer];
  if (!me || !me.alive) return false;
  const r = TANK_CLASSES[me.cls].sight;
  const dx = x - me.x;
  const dy = y - me.y;
  return dx * dx + dy * dy <= r * r;
}
