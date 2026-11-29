import Phaser from 'phaser';
import { BEDROCK, CELL, COLS, CONCRETE, DirtyRect, EMPTY, ROWS, Terrain, WORLD_H, WORLD_W } from '../sim';
import { THEMES, Theme } from './themes';

/** Draws the simulation's terrain mask into a canvas texture, redrawing only dirty rects. */
export class TerrainRenderer {
  readonly key = 'terrain';
  private tex: Phaser.Textures.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private scorch = new Uint8Array(COLS * ROWS);
  private th: Theme = THEMES.ridgeline;

  setTheme(th: Theme): void {
    this.th = th;
  }

  constructor(scene: Phaser.Scene) {
    if (scene.textures.exists(this.key)) scene.textures.remove(this.key);
    this.tex = scene.textures.createCanvas(this.key, WORLD_W, WORLD_H)!;
    this.ctx = this.tex.getContext();
    this.img = this.ctx.createImageData(WORLD_W, WORLD_H);
  }

  resetScorch(): void {
    this.scorch.fill(0);
  }

  /** Mark solid cells around an explosion as scorched (visual only). */
  addScorch(t: Terrain, x: number, y: number, r: number): void {
    const R = r + 7;
    const c0 = Math.max(0, Math.floor((x - R) / CELL));
    const c1 = Math.min(COLS, Math.ceil((x + R) / CELL));
    const r0 = Math.max(0, Math.floor((y - R) / CELL));
    const r1 = Math.min(ROWS, Math.ceil((y + R) / CELL));
    for (let rr = r0; rr < r1; rr++) {
      for (let c = c0; c < c1; c++) {
        const dx = (c + 0.5) * CELL - x;
        const dy = (rr + 0.5) * CELL - y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d <= R && t.cells[rr * COLS + c] !== EMPTY) {
          const v = Math.round(255 * (1 - (d - r) / 7));
          const i = rr * COLS + c;
          this.scorch[i] = Math.max(this.scorch[i], Math.max(60, Math.min(255, v)));
        }
      }
    }
  }

  drawAll(t: Terrain): void {
    this.drawRect(t, { c0: 0, r0: 0, c1: COLS, r1: ROWS });
  }

  drawRect(t: Terrain, rect: DirtyRect): void {
    const c0 = Math.max(0, rect.c0 - 6);
    const c1 = Math.min(COLS, rect.c1 + 6);
    const r0 = Math.max(0, rect.r0 - 6);
    const r1 = Math.min(ROWS, rect.r1 + 20);
    const cells = t.cells;
    const data = this.img.data;

    for (let c = c0; c < c1; c++) {
      for (let r = r0; r < r1; r++) {
        const v = cells[r * COLS + c];
        let R = 0;
        let G = 0;
        let B = 0;
        let A = 0;
        if (v !== EMPTY) {
          A = 255;
          // distance to open air directly above (handles overhangs and crater walls)
          let local = 0;
          while (local < 10 && r - local - 1 >= 0 && cells[(r - local - 1) * COLS + c] !== EMPTY) local++;
          const n = hash(c, r);
          const th = this.th;
          if (v === BEDROCK) {
            R = th.rock[0] + n * 14;
            G = th.rock[1] + n * 14;
            B = th.rock[2] + n * 14;
          } else if (v === CONCRETE) {
            // poured concrete with rebar-dark cracks
            const crack = (c * 13 + r * 7) % 23 === 0 || (r % 9 === 0 && c % 6 < 4);
            const k = crack ? 0.62 : 1;
            R = (th.concrete[0] + n * 10) * k;
            G = (th.concrete[1] + n * 10) * k;
            B = (th.concrete[2] + n * 10) * k;
          } else if (local < 2) {
            R = th.crust[0] + n * 16;
            G = th.crust[1] + n * 14;
            B = th.crust[2] + n * 8;
          } else if (local < 6) {
            R = th.topsoil[0] + n * 14;
            G = th.topsoil[1] + n * 12;
            B = th.topsoil[2] + n * 8;
          } else {
            // darken with absolute depth (smooth, no per-column streaks)
            const depth = Math.max(0, Math.min(1, (r * CELL - 520) / 640));
            R = th.deep[0] + (th.deepDark[0] - th.deep[0]) * depth + n * 14;
            G = th.deep[1] + (th.deepDark[1] - th.deep[1]) * depth + n * 12;
            B = th.deep[2] + (th.deepDark[2] - th.deep[2]) * depth + n * 8;
            // strata bands
            if ((r + ((c >> 5) & 3)) % 37 < 2) {
              R -= 10;
              G -= 9;
              B -= 6;
            }
          }
          const s = this.scorch[r * COLS + c];
          if (s) {
            const k = 1 - (s / 255) * 0.62;
            R *= k;
            G *= k;
            B *= k;
          }
        }
        // write 2x2 pixels
        for (let py = 0; py < CELL; py++) {
          let p = ((r * CELL + py) * WORLD_W + c * CELL) * 4;
          for (let px = 0; px < CELL; px++) {
            data[p] = R;
            data[p + 1] = G;
            data[p + 2] = B;
            data[p + 3] = A;
            p += 4;
          }
        }
      }
    }
    this.ctx.putImageData(this.img, 0, 0, c0 * CELL, r0 * CELL, (c1 - c0) * CELL, (r1 - r0) * CELL);
    this.tex.refresh();
  }
}

function hash(x: number, y: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
