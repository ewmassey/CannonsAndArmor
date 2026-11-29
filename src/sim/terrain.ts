import { CELL, WORLD_H, WORLD_W } from './config';
import { Rng } from './rng';

export const EMPTY = 0;
export const DIRT = 1;
export const BEDROCK = 2;
/** Indestructible ruins (Outskirts map): concrete rubble that blocks shells and tanks. */
export const CONCRETE = 3;

export type MapId = 'ridgeline' | 'dust' | 'frozen' | 'outskirts';

export interface MapDef {
  id: MapId;
  name: string;
  blurb: string;
  base: number; // surface height as a fraction of the world
  hillAmp: number;
  ridgeAmp: number;
  /** Depth of a wide central valley (Dust Basin). */
  valley: number;
  windStart: number; // max |wind| at round start
  windStep: number; // max change per turn
}

export const MAPS: Record<MapId, MapDef> = {
  ridgeline: { id: 'ridgeline', name: 'Ridgeline', blurb: 'Rolling temperate hills.', base: 0.58, hillAmp: 170, ridgeAmp: 35, valley: 0, windStart: 5, windStep: 3 },
  dust: { id: 'dust', name: 'Dust Basin', blurb: 'Desert with a deep central valley. Calm air.', base: 0.5, hillAmp: 110, ridgeAmp: 18, valley: 260, windStart: 3, windStep: 2 },
  frozen: { id: 'frozen', name: 'Frozen Pass', blurb: 'Snowy peaks, rock spires, strong wind.', base: 0.6, hillAmp: 210, ridgeAmp: 45, valley: 0, windStart: 8, windStep: 4 },
  outskirts: { id: 'outskirts', name: 'Outskirts', blurb: 'Ruined town edge. Concrete rubble for cover.', base: 0.62, hillAmp: 90, ridgeAmp: 20, valley: 0, windStart: 5, windStep: 3 },
};
export const MAP_ORDER: MapId[] = ['ridgeline', 'dust', 'frozen', 'outskirts'];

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
export function generateHeights(rng: Rng, spawnXs: number[], map: MapId = 'ridgeline'): number[] {
  const m = MAPS[map];
  const base = WORLD_H * m.base;
  const a = valueNoise(rng, COLS, 90, m.hillAmp); // broad hills (spacing in cells)
  const b = valueNoise(rng, COLS, 22, m.ridgeAmp); // ridges
  const c = valueNoise(rng, COLS, 6, 5); // grit
  const heights: number[] = new Array(COLS);
  for (let i = 0; i < COLS; i++) {
    let h = base + a[i] + b[i] + c[i];
    if (m.valley > 0) {
      // a wide bowl in the middle third of the map
      const d = Math.abs(i - COLS / 2) / (COLS * 0.3);
      if (d < 1) h += m.valley * (1 - smoothstep(d));
    }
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
  // Cap slopes so hills stay drivable (~56°): limit how fast the surface may rise per column,
  // sweeping both ways. This only trims peaks; it never raises the ground.
  const maxStep = CELL * 1.5;
  for (let i = 1; i < COLS; i++) heights[i] = Math.max(heights[i], heights[i - 1] - maxStep);
  for (let i = COLS - 2; i >= 0; i--) heights[i] = Math.max(heights[i], heights[i + 1] - maxStep);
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

/** Max height difference (in cells) between neighbouring columns before loose dirt slumps. */
const REPOSE_CELLS = 2;

function columnTop(t: Terrain, c: number): number {
  let r = 0;
  while (r < ROWS && t.cells[r * COLS + c] === EMPTY) r++;
  return r;
}

/**
 * Unsupported ground falls: in columns c0..c1, dirt drops onto whatever is below it (caves and
 * overhangs collapse), then steep walls slump to a drivable angle. Deterministic.
 * Returns the affected rect, or null if nothing moved.
 */
export function collapseTerrain(t: Terrain, c0: number, c1: number): DirtyRect | null {
  const cells = t.cells;
  let minRow = ROWS;
  let maxRow = -1;
  let minC = COLS;
  let maxC = -1;
  const touch = (c: number, r: number) => {
    if (r < minRow) minRow = r;
    if (r > maxRow) maxRow = r;
    if (c < minC) minC = c;
    if (c > maxC) maxC = c;
  };

  // 1) Gravity per column.
  const a = Math.max(0, c0);
  const b = Math.min(COLS, c1);
  for (let c = a; c < b; c++) {
    let w = ROWS - 1; // next free slot from the bottom
    for (let r = ROWS - 1; r >= 0; r--) {
      const i = r * COLS + c;
      const v = cells[i];
      if (v === BEDROCK || v === CONCRETE) {
        w = r - 1;
      } else if (v === DIRT) {
        if (w !== r) {
          cells[w * COLS + c] = DIRT;
          cells[i] = EMPTY;
          touch(c, r);
          touch(c, w);
        }
        w--;
      }
    }
  }

  // 2) Slump steep walls (angle of repose), spreading a little beyond the crater.
  const sa = Math.max(1, a - 24);
  const sb = Math.min(COLS - 1, b + 24);
  const top = new Int32Array(COLS);
  for (let c = sa - 1; c <= sb; c++) top[c] = columnTop(t, c);
  for (let iter = 0; iter < 4000; iter++) {
    let moved = false;
    for (let c = sa; c < sb; c++) {
      // left higher than right?
      for (const [hi, lo] of [
        [c, c + 1],
        [c + 1, c],
      ]) {
        if (top[lo] - top[hi] > REPOSE_CELLS && top[hi] < ROWS && cells[top[hi] * COLS + hi] === DIRT) {
          cells[top[hi] * COLS + hi] = EMPTY;
          touch(hi, top[hi]);
          top[hi] += 1;
          top[lo] -= 1;
          cells[top[lo] * COLS + lo] = DIRT;
          touch(lo, top[lo]);
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  if (maxRow < 0) return null;
  return { c0: minC, r0: minRow, c1: maxC + 1, r1: maxRow + 1 };
}

/** Add a mound of dirt (Earthmover). Cells inside `keepClear` boxes stay empty. */
export function addDirtCircle(
  t: Terrain,
  cx: number,
  cy: number,
  radius: number,
  keepClear: { x0: number; y0: number; x1: number; y1: number }[],
): DirtyRect {
  const c0 = Math.max(0, Math.floor((cx - radius) / CELL));
  const c1 = Math.min(COLS, Math.ceil((cx + radius) / CELL) + 1);
  const r0 = Math.max(0, Math.floor((cy - radius) / CELL));
  const r1 = Math.min(ROWS, Math.ceil((cy + radius) / CELL) + 1);
  const r2 = radius * radius;
  for (let r = r0; r < r1; r++) {
    const wy = (r + 0.5) * CELL;
    for (let c = c0; c < c1; c++) {
      const wx = (c + 0.5) * CELL;
      const dx = wx - cx;
      const dy = wy - cy;
      if (dx * dx + dy * dy > r2) continue;
      if (keepClear.some((b) => wx >= b.x0 - 2 && wx <= b.x1 + 2 && wy >= b.y0 - 4 && wy <= b.y1)) continue;
      const i = r * COLS + c;
      if (t.cells[i] === EMPTY) t.cells[i] = DIRT;
    }
  }
  return { c0, r0, c1, r1 };
}

/**
 * Map features placed after the ground is filled: Frozen Pass gets bedrock spires, Outskirts gets
 * concrete rubble. Kept clear of the spawn pads.
 */
export function addMapFeatures(t: Terrain, rng: Rng, map: MapId, spawnXs: number[]): void {
  const clear = (x: number, half: number) => spawnXs.every((sx) => Math.abs(sx - x) > half + 140);
  const place = (count: number, minW: number, maxW: number, fn: (x: number, w: number) => void) => {
    for (let k = 0, tries = 0; k < count && tries < 60; tries++) {
      const w = rng.range(minW, maxW);
      const x = rng.range(250, WORLD_W - 250);
      if (!clear(x, w / 2)) continue;
      fn(x, w);
      k++;
    }
  };
  if (map === 'frozen') {
    place(3, 18, 26, (x, w) => {
      const top = surfaceY(t, x) - rng.range(60, 110);
      const c0 = Math.floor((x - w / 2) / CELL);
      const c1 = Math.ceil((x + w / 2) / CELL);
      for (let c = c0; c < c1; c++) {
        // taper toward the tip
        const edge = Math.min(c - c0, c1 - 1 - c) / Math.max(1, (c1 - c0) / 2);
        const colTop = Math.floor((top + (1 - edge) * 40) / CELL);
        const ground = Math.floor(surfaceY(t, (c + 0.5) * CELL) / CELL) + 20;
        for (let r = Math.max(0, colTop); r < Math.min(ROWS, ground); r++) t.cells[r * COLS + c] = BEDROCK;
      }
    });
  } else if (map === 'outskirts') {
    place(6, 50, 110, (x, w) => {
      const h = rng.range(30, 70);
      const ground = surfaceY(t, x);
      const c0 = Math.floor((x - w / 2) / CELL);
      const c1 = Math.ceil((x + w / 2) / CELL);
      const r0 = Math.floor((ground - h) / CELL);
      const r1 = Math.floor((ground + 16) / CELL);
      for (let c = Math.max(0, c0); c < Math.min(COLS, c1); c++) {
        // broken top edge so it reads as rubble
        const jag = (c * 7919) % 5;
        for (let r = Math.max(0, r0 + jag); r < Math.min(ROWS, r1); r++) {
          if (t.cells[r * COLS + c] !== BEDROCK) t.cells[r * COLS + c] = CONCRETE;
        }
      }
    });
  }
}
