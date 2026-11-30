import Phaser from 'phaser';
import type { MapId } from '../sim';
import { PAL } from './style';
import { THEMES } from './themes';

// Procedural placeholder art (GDD §7a: weathered, muted, readable silhouettes). No external assets.

type G = Phaser.GameObjects.Graphics;

function hullBulwark(g: G, team: number): void {
  // tracks
  g.fillStyle(PAL.track, 1).fillRoundedRect(2, 12, 44, 8, 4);
  g.fillStyle(PAL.wheel, 1);
  for (let i = 0; i < 6; i++) g.fillCircle(7 + i * 7, 16, 2.6);
  g.fillStyle(0x1a1b1a, 1);
  for (let i = 0; i < 6; i++) g.fillCircle(7 + i * 7, 16, 1);
  // hull
  const body = [
    { x: 0, y: 12 }, { x: 4, y: 5 }, { x: 39, y: 5 }, { x: 47, y: 9 }, { x: 46, y: 12 },
  ];
  g.fillStyle(PAL.olive, 1).fillPoints(body, true);
  g.fillStyle(PAL.oliveLight, 1).fillRect(5, 5, 33, 2);
  g.fillStyle(PAL.oliveDark, 1).fillRect(2, 10, 43, 3);
  // stowage / grime
  g.fillStyle(PAL.oliveDark, 0.8).fillRect(8, 7, 6, 2).fillRect(30, 7, 5, 2);
  // team accent
  g.lineStyle(1.5, PAL.team[team], 0.95).strokePoints(body, true);
  g.fillStyle(PAL.team[team], 1).fillTriangle(18, 7, 22, 9, 18, 11);
}

function hullJackal(g: G, team: number): void {
  g.fillStyle(PAL.track, 1).fillRoundedRect(3, 11, 38, 7, 3.5);
  g.fillStyle(PAL.wheel, 1);
  for (let i = 0; i < 5; i++) g.fillCircle(8 + i * 7, 14.5, 2.4);
  g.fillStyle(0x1a1b1a, 1);
  for (let i = 0; i < 5; i++) g.fillCircle(8 + i * 7, 14.5, 0.9);
  const body = [
    { x: 1, y: 11 }, { x: 6, y: 5 }, { x: 29, y: 4 }, { x: 43, y: 8 }, { x: 42, y: 11 },
  ];
  g.fillStyle(PAL.sand, 1).fillPoints(body, true);
  g.fillStyle(PAL.sandLight, 1).fillRect(7, 5, 21, 1.5);
  g.fillStyle(PAL.sandDark, 1).fillRect(3, 9.5, 38, 2);
  g.lineStyle(1.5, PAL.team[team], 0.95).strokePoints(body, true);
  g.fillStyle(PAL.team[team], 1).fillTriangle(15, 6.5, 19, 8.5, 15, 10.5);
}

function hullLongbow(g: G, team: number): void {
  g.fillStyle(PAL.track, 1).fillRoundedRect(2, 12, 44, 8, 4);
  g.fillStyle(PAL.wheel, 1);
  for (let i = 0; i < 6; i++) g.fillCircle(7 + i * 7, 16, 2.6);
  const body = [{ x: 1, y: 12 }, { x: 3, y: 4 }, { x: 44, y: 4 }, { x: 47, y: 8 }, { x: 46, y: 12 }];
  g.fillStyle(0x6b6a48, 1).fillPoints(body, true);
  g.fillStyle(0x83825a, 1).fillRect(4, 4, 39, 2);
  g.fillStyle(0x4b4a30, 1).fillRect(2, 10, 43, 3);
  g.fillStyle(0x4b4a30, 0.9).fillRect(6, 7, 3, 3).fillRect(11, 7, 3, 3).fillRect(16, 7, 3, 3); // ammo racks
  g.lineStyle(1.5, PAL.team[team], 0.95).strokePoints(body, true);
  g.fillStyle(PAL.team[team], 1).fillTriangle(30, 6, 34, 8, 30, 10);
}

function hullHornet(g: G, team: number): void {
  g.fillStyle(PAL.track, 1).fillRoundedRect(3, 11, 38, 7, 3.5);
  g.fillStyle(PAL.wheel, 1);
  for (let i = 0; i < 5; i++) g.fillCircle(8 + i * 7, 14.5, 2.4);
  const body = [{ x: 1, y: 11 }, { x: 4, y: 6 }, { x: 36, y: 6 }, { x: 43, y: 9 }, { x: 42, y: 11 }];
  g.fillStyle(0x56605a, 1).fillPoints(body, true);
  g.fillStyle(0x6c7871, 1).fillRect(5, 6, 30, 1.5);
  // drone rack (art only until drones arrive)
  g.fillStyle(0x3a413c, 1).fillRect(5, 2, 12, 4);
  g.fillStyle(0x8a948d, 1).fillRect(6, 3, 4, 1.5).fillRect(11, 3, 4, 1.5);
  g.lineStyle(1.5, PAL.team[team], 0.95).strokePoints(body, true);
  g.fillStyle(PAL.team[team], 1).fillTriangle(24, 7, 28, 9, 24, 11);
}

function turretLongbow(g: G): void {
  const pts = [{ x: 1, y: 11 }, { x: 2, y: 2 }, { x: 18, y: 1 }, { x: 23, y: 6 }, { x: 23, y: 11 }];
  g.fillStyle(0x83825a, 1).fillPoints(pts, true);
  g.fillStyle(0x4b4a30, 1).fillRect(2, 9, 21, 2);
}

function turretHornet(g: G): void {
  const pts = [{ x: 1, y: 8 }, { x: 3, y: 3 }, { x: 12, y: 2 }, { x: 16, y: 5 }, { x: 16, y: 8 }];
  g.fillStyle(0x6c7871, 1).fillPoints(pts, true);
  // sensor mast
  g.fillStyle(0x2c312e, 1).fillRect(4, 0, 1.5, 3);
  g.fillStyle(0xc9d3a0, 1).fillCircle(4.7, 0.8, 1);
}

function turretBulwark(g: G): void {
  const pts = [{ x: 1, y: 10 }, { x: 3, y: 2 }, { x: 15, y: 1 }, { x: 21, y: 5 }, { x: 21, y: 10 }];
  g.fillStyle(PAL.oliveLight, 1).fillPoints(pts, true);
  g.fillStyle(PAL.oliveDark, 1).fillRect(2, 8, 19, 2);
  g.fillStyle(0x2a2e22, 1).fillRect(7, 0, 3, 2); // hatch / sensor mast
}

function turretJackal(g: G): void {
  const pts = [{ x: 1, y: 8 }, { x: 3, y: 2 }, { x: 12, y: 1 }, { x: 17, y: 4 }, { x: 17, y: 8 }];
  g.fillStyle(PAL.sandLight, 1).fillPoints(pts, true);
  g.fillStyle(PAL.sandDark, 1).fillRect(2, 6.5, 15, 1.5);
  g.fillStyle(0x3b3626, 1).fillRect(5, 0, 2, 2);
}

function canvasTexture(scene: Phaser.Scene, key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const tex = scene.textures.createCanvas(key, w, h)!;
  draw(tex.getContext());
  tex.refresh();
}

/** Seeded 1-D value noise for background silhouettes. */
function ridge(seed: number, n: number, spacing: number, amp: number): (x: number) => number {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  const knots = Array.from({ length: Math.ceil(n / spacing) + 2 }, rnd);
  return (x: number) => {
    const f = x / spacing;
    const i = Math.floor(f);
    const t = f - i;
    const k = t * t * (3 - 2 * t);
    return (knots[i] * (1 - k) + knots[i + 1] * k) * amp;
  };
}

export function makeTextures(scene: Phaser.Scene): void {
  const g = scene.make.graphics({}, false);
  const gen = (key: string, w: number, h: number, draw: () => void) => {
    g.clear();
    draw();
    g.generateTexture(key, w, h);
  };

  for (const team of [0, 1, 2, 3, 4, 5]) {
    gen(`hull_bulwark_${team}`, 48, 20, () => hullBulwark(g, team));
    gen(`hull_jackal_${team}`, 44, 18, () => hullJackal(g, team));
    gen(`hull_longbow_${team}`, 48, 20, () => hullLongbow(g, team));
    gen(`hull_hornet_${team}`, 44, 18, () => hullHornet(g, team));
  }
  gen('turret_bulwark', 22, 11, () => turretBulwark(g));
  gen('turret_jackal', 18, 9, () => turretJackal(g));
  gen('turret_longbow', 24, 12, () => turretLongbow(g));
  gen('turret_hornet', 17, 9, () => turretHornet(g));
  gen('barrel_long', 38, 5, () => {
    g.fillStyle(PAL.gunmetal, 1).fillRect(0, 1, 34, 3);
    g.fillStyle(0x2a2d2f, 1).fillRect(31, 0, 7, 5);
    g.fillStyle(0x2a2d2f, 1).fillRect(10, 0.5, 4, 4);
  });
  // force-field bubble: soft rim + hex lattice
  gen('bubble', 96, 96, () => {
    for (let r = 46; r > 30; r -= 4) g.fillStyle(0xffffff, 0.035).fillCircle(48, 48, r);
    g.lineStyle(2, 0xffffff, 0.75).strokeCircle(48, 48, 46);
    g.lineStyle(1, 0xffffff, 0.22);
    for (let y = 8; y < 92; y += 10) {
      for (let x = 8 + ((y / 10) % 2) * 6; x < 92; x += 12) {
        const dx = x - 48;
        const dy = y - 48;
        if (dx * dx + dy * dy > 40 * 40) continue;
        const pts = [];
        for (let k = 0; k < 6; k++) pts.push({ x: x + 4 * Math.cos((k * Math.PI) / 3), y: y + 4 * Math.sin((k * Math.PI) / 3) });
        g.strokePoints(pts, true);
      }
    }
  });
  gen('barrel', 27, 4, () => {
    g.fillStyle(PAL.gunmetal, 1).fillRect(0, 1, 24, 2);
    g.fillStyle(0x2a2d2f, 1).fillRect(22, 0, 5, 4);
  });
  gen('shell', 14, 7, () => {
    g.fillStyle(0x15130e, 1).fillEllipse(7, 3.5, 14, 7);
    g.fillStyle(0xfff3c8, 1).fillEllipse(7.5, 3.5, 11, 4.5);
    g.fillStyle(0xffffff, 1).fillEllipse(9, 3, 4, 2);
  });
  gen('dot', 8, 8, () => {
    g.fillStyle(0xffffff, 1).fillCircle(4, 4, 4);
  });
  gen('spark', 4, 4, () => {
    g.fillStyle(0xffffff, 1).fillRect(0, 0, 4, 4);
  });
  gen('smoke', 32, 32, () => {
    for (let r = 16; r > 0; r -= 2) g.fillStyle(0xffffff, 0.08).fillCircle(16, 16, r);
  });
  gen('flash', 64, 64, () => {
    for (let r = 32; r > 0; r -= 3) g.fillStyle(0xffffff, 0.1).fillCircle(32, 32, r);
  });
  gen('chute', 60, 44, () => {
    g.lineStyle(1, 0x1f211d, 0.9);
    g.lineBetween(4, 20, 30, 44).lineBetween(56, 20, 30, 44).lineBetween(18, 18, 30, 44).lineBetween(42, 18, 30, 44);
    g.fillStyle(0x9c9a78, 1).slice(30, 22, 27, Math.PI, 0, false).fillPath();
    g.fillStyle(0x7d7b5e, 1).fillRect(3, 19, 54, 3);
    g.lineStyle(1, 0x6b694f, 1);
    for (const x of [16, 30, 44]) g.lineBetween(x, 3, x, 21);
  });
  // Fire support & recon art
  gen('jet', 120, 34, () => {
    const body = [
      { x: 2, y: 18 }, { x: 22, y: 14 }, { x: 70, y: 13 }, { x: 104, y: 15 }, { x: 118, y: 18 },
      { x: 104, y: 21 }, { x: 70, y: 23 }, { x: 22, y: 22 },
    ];
    g.fillStyle(0x4a5056, 1).fillPoints(body, true);
    g.fillStyle(0x3a3f44, 1).fillTriangle(48, 18, 82, 18, 40, 33); // wing
    g.fillStyle(0x3a3f44, 1).fillTriangle(10, 16, 24, 16, 6, 2); // tail fin
    g.fillStyle(0x8fb6c9, 0.9).fillEllipse(96, 15, 14, 5); // canopy
    g.fillStyle(0xffb347, 0.9).fillTriangle(2, 15, 2, 21, -8, 18);
  });
  gen('bomb', 14, 6, () => {
    g.fillStyle(0x2d3134, 1).fillEllipse(6, 3, 12, 6);
    g.fillStyle(0x1d2022, 1).fillTriangle(11, 3, 14, 0, 14, 6);
  });
  gen('drone', 30, 12, () => {
    g.fillStyle(0x2e3430, 1).fillRoundedRect(8, 4, 14, 6, 2);
    g.lineStyle(2, 0x2e3430, 1).lineBetween(2, 4, 28, 4);
    g.fillStyle(0x9aa59e, 0.8).fillEllipse(3, 3, 8, 2).fillEllipse(27, 3, 8, 2);
    g.fillStyle(0xd94b3d, 1).fillCircle(15, 10, 1.5);
  });
  gen('droneStrike', 30, 12, () => {
    // slim one-way attack drone with a red warhead
    g.fillStyle(0x3a3f3b, 1).fillTriangle(2, 6, 22, 2, 22, 10);
    g.fillStyle(0xc8553d, 1).fillTriangle(22, 3, 29, 6, 22, 9);
    g.fillStyle(0x2a2e2b, 1).fillRect(6, 1, 2, 10);
  });
  gen('droneBomber', 36, 16, () => {
    g.fillStyle(0x2e3430, 1).fillRoundedRect(9, 4, 18, 7, 2);
    g.lineStyle(2, 0x2e3430, 1).lineBetween(2, 4, 34, 4);
    g.fillStyle(0x9aa59e, 0.8).fillEllipse(3, 3, 9, 2).fillEllipse(33, 3, 9, 2);
    g.fillStyle(0x1d2022, 1).fillEllipse(18, 13, 8, 5); // slung bomb
  });
  gen('droneLoiter', 34, 12, () => {
    g.fillStyle(0x6b6448, 1).fillRect(4, 5, 26, 3); // wing
    g.fillStyle(0x4b4a30, 1).fillEllipse(17, 7, 14, 6);
    g.fillStyle(0xc8553d, 1).fillCircle(24, 7, 1.6);
    g.fillStyle(0x2a2e2b, 1).fillRect(5, 3, 2, 6);
  });
  gen('rod', 6, 64, () => {
    for (let i = 0; i < 64; i += 2) g.fillStyle(0xffffff, (i / 64) * 0.9).fillRect(1, i, 4, 2);
    g.fillStyle(0xe8f4ff, 1).fillRect(0, 56, 6, 8);
  });
  g.destroy();

  makeRidges(scene, 'ridgeline');
}

/**
 * (Re)draw the three parallax ridge layers for a battlefield into the shared texture keys
 * ridgeFar / ridgeMid / ridgeNear. Only one set exists at a time to save memory on phones.
 */
export function makeRidges(scene: Phaser.Scene, map: MapId): void {
  const th = THEMES[map];
  const layers: [string, string, number, number, number, number][] = [
    ['ridgeFar', th.ridges[0], 11, 140, 70, 120],
    ['ridgeMid', th.ridges[1], 23, 90, 55, 190],
    ['ridgeNear', th.ridges[2], 37, 60, 45, 250],
  ];
  const seedOff = MAP_SEED[map];
  for (const [key, color, seed0, spacing, amp0, base] of layers) {
    const seed = seed0 + seedOff;
    const amp = map === 'frozen' ? amp0 * 1.8 : map === 'dust' ? amp0 * 0.6 : amp0;
    canvasTexture(scene, key, 2000, 400, (c) => {
      const f1 = ridge(seed, 2000, spacing, amp);
      const f2 = ridge(seed * 7, 2000, spacing / 5, amp / 5);
      const yAt = (x: number) => 400 - base - f1(x) - f2(x);
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, 400);
      for (let x = 0; x <= 2000; x += 4) c.lineTo(x, yAt(x));
      c.lineTo(2000, 400);
      c.closePath();
      c.fill();
      if (map === 'frozen' && key !== 'ridgeNear') {
        // snowcaps on the peaks
        c.strokeStyle = 'rgba(245,248,252,0.75)';
        c.lineWidth = 5;
        c.beginPath();
        for (let x = 0; x <= 2000; x += 4) {
          const y = yAt(x);
          if (y < 400 - base - amp * 0.4) c.lineTo(x, y + 2);
          else c.moveTo(x, y + 2);
        }
        c.stroke();
      }
      if (key === 'ridgeMid' && th.props === 'poles') {
        // utility poles and a ruined structure for a lived-in battlefield
        c.strokeStyle = color;
        c.lineWidth = 2;
        for (let x = 120; x < 2000; x += 260) {
          const y = yAt(x);
          c.beginPath();
          c.moveTo(x, y + 4);
          c.lineTo(x, y - 34);
          c.moveTo(x - 7, y - 30);
          c.lineTo(x + 7, y - 30);
          c.stroke();
        }
        const bx = 900;
        const by = yAt(bx);
        c.fillRect(bx, by - 26, 34, 30);
        c.clearRect(bx + 8, by - 20, 6, 8);
        c.clearRect(bx + 20, by - 20, 6, 8);
        c.fillRect(bx + 26, by - 34, 8, 10);
      }
      if (th.props === 'ruins' && key !== 'ridgeFar') {
        // broken buildings along the skyline
        c.fillStyle = color;
        for (let bx = 60 + (seed % 50); bx < 1960; bx += 140 + ((bx * 31) % 90)) {
          const by = yAt(bx + 20);
          const w = 30 + ((bx * 17) % 40);
          const h = 30 + ((bx * 13) % 50);
          c.fillRect(bx, by - h, w, h + 6);
          // jagged broken roofline
          c.clearRect(bx + w * 0.55, by - h - 1, w * 0.45, 8 + ((bx * 7) % 14));
          for (let wy = by - h + 8; wy < by - 6; wy += 12) {
            for (let wx = bx + 5; wx < bx + w - 8; wx += 10) c.clearRect(wx, wy, 4, 5);
          }
        }
      }
      // haze toward the base
      const gr = c.createLinearGradient(0, 160, 0, 400);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(1, th.haze);
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = gr;
      c.fillRect(0, 0, 2000, 400);
      c.globalCompositeOperation = 'source-over';
    });
  }
}

const MAP_SEED: Record<MapId, number> = { ridgeline: 0, dust: 101, frozen: 202, outskirts: 303 };
