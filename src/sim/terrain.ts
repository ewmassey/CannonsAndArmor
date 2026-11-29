import { CELL, WORLD_H, WORLD_W } from './config';
import { Rng } from './rng';

export const EMPTY = 0;
export const DIRT = 1;
export const BEDROCK = 2;

export const COLS = WORLD_W / CELL;
export const ROWS = WORLD_H / CELL;
const BEDROCK_DEPTH = 40; // world units of indestructible floor

export interface DirtyRect {
  /** Cell coordinates, inclusive min / exclusive max. */
  c0: number;
  r0: number;
  c1: number;
  r1: number;
}

export interface Terrain {
  cells: Uint8Array; // row-major, ROWS x COLS
}

export function createEmptyTerrain(): Terrain {
  return { cells: new Uint8Array(COLS * ROWS) };
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/** 1-D value noise: random heights at fixed spacing, smoothstep-interpolated. No trig. */
function valueNoise(rng: Rng, length: number, spacing: number, amp: number): number[] {
  const n = Math.ceil(length / spacing) + 2;
  const knots: number[] = [];
  for (let i = 0; i < n; i++) knots.push(rng.range(-amp, amp));
  const out: number[] = new Array(length);
  for (let x = 0; x < length; x++) {
    const f = x / spacing;
    const i = Math.floor(f);
    const t = smoothstep(f - i);
    out[x] = knots[i] * (1 - t) + knots[i + 1] * t;
  }
  return out;
}

/**
 * Generate a "Ridgeline" heightmap in world units (y of the surface for each column).
 * `spawnXs` get a flattened pad so tanks start on level ground.
 */
export function generateHeights(rng: Rng, spawnXs: number[]): number[] {
  const base = WORLD_H * 0.58;
  const a = valueNoise(rng, COLS, 90, 170); // broad hills (spacing in cells)
  const b = valueNoise(rng, COLS, 22, 35); // ridges
  const c = valueNoise(rng, COLS, 6, 5); // grit
  const heights: number[] = new Array(COLS);
  for (let i = 0; i < COLS; i++) {
    let h = base + a[i] + b[i] + c[i];
    h = Math.max(WORLD_H * 0.25, Math.min(WORLD_H - BEDROCK_DEPTH - 60, h));
    heights[i] = h;
  }
  // Flatten spawn pads, blending into the surroundings.
  for (const sx of spawnXs) {
    const ci = Math.round(sx / CELL);
    const padHalf = 24; // cells
    const blend = 30;
    const target = heights[Math.max(0, Math.min(COLS - 1, ci))];
    for (let d = -padHalf - blend; d <= padHalf + blend; d++) {
      const i = ci + d;
      if (i < 0 || i >= COLS) continue;
      const ad = Math.abs(d);
      const w = ad <= padHalf ? 1 : 1 - smoothstep((ad - padHalf) / blend);
      heights[i] = heights[i] * (1 - w) + target * w;
    }
  }
  return heights;
}

export function fillTerrain(t: Terrain, heights: number[]): void {
  const bedRow = Math.floor((WORLD_H - BEDROCK_DEPTH) / CELL);
  t.cells.fill(EMPTY);
  for (let c = 0; c < COLS; c++) {
    const top = Math.floor(heights[c] / CELL);
    for (let r = Math.max(0, top); r < ROWS; r++) {
      t.cells[r * COLS + c] = r >= bedRow ? BEDROCK : DIRT;
    }
  }
}

export function cellAt(t: Terrain, c: number, r: number): number {
  if (c < 0 || c >= COLS || r < 0) return EMPTY;
  if (r >= ROWS) return BEDROCK;
  return t.cells[r * COLS + c];
}

/** Is the world point solid? Outside left/right/top is empty; below the world is solid. */
export function isSolid(t: Terrain, x: number, y: number): boolean {
  return cellAt(t, Math.floor(x / CELL), Math.floor(y / CELL)) !== EMPTY;
}

/** First solid y at or below `fromY` in column x (world units). Returns WORLD_H if none. */
export function groundBelow(t: Terrain, x: number, fromY: number): number {
  const c = Math.floor(x / CELL);
  if (c < 0 || c >= COLS) return WORLD_H;
  for (let r = Math.max(0, Math.floor(fromY / CELL)); r < ROWS; r++) {
    if (t.cells[r * COLS + c] !== EMPTY) return r * CELL;
  }
  return WORLD_H;
}

/** Topmost solid y in column x. */
export function surfaceY(t: Terrain, x: number): number {
  return groundBelow(t, x, 0);
}

/** Remove dirt within a circle. Bedrock survives. Returns the affected cell rect. */
export function carveCircle(t: Terrain, cx: number, cy: number, radius: number): DirtyRect {
  const c0 = Math.max(0, Math.floor((cx - radius) / CELL));
  const c1 = Math.min(COLS, Math.ceil((cx + radius) / CELL) + 1);
  const r0 = Math.max(0, Math.floor((cy - radius) / CELL));
  const r1 = Math.min(ROWS, Math.ceil((cy + radius) / CELL) + 1);
  const r2 = radius * radius;
  for (let r = r0; r < r1; r++) {
    const wy = (r + 0.5) * CELL - cy;
    for (let c = c0; c < c1; c++) {
      const wx = (c + 0.5) * CELL - cx;
      if (wx * wx + wy * wy <= r2) {
        const i = r * COLS + c;
        if (t.cells[i] === DIRT) t.cells[i] = EMPTY;
      }
    }
  }
  return { c0, r0, c1, r1 };
}
