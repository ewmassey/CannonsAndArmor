import type { MapId } from '../sim';

type RGB = [number, number, number];

/** Look of each battlefield: sky, background ridges, ground colours and weather. */
export interface Theme {
  sky: [string, string, string];
  ridges: [string, string, string]; // far, mid, near
  haze: string;
  crust: RGB; // surface layer (grass / sand / snow / rubble dust)
  topsoil: RGB;
  deep: RGB; // just below the surface
  deepDark: RGB; // deep down
  rock: RGB; // bedrock / spires
  concrete: RGB;
  weather: 'none' | 'snow' | 'dust' | 'ash';
  /** Structures on the mid ridge: poles, ruins. */
  props: 'poles' | 'ruins' | 'none';
}

export const THEMES: Record<MapId, Theme> = {
  ridgeline: {
    sky: ['#59656d', '#8e938a', '#c4bda4'],
    ridges: ['#8f928a', '#787e70', '#62695a'],
    haze: 'rgba(196,189,164,0.35)',
    crust: [78, 84, 46],
    topsoil: [104, 88, 60],
    deep: [112, 92, 64],
    deepDark: [68, 58, 40],
    rock: [56, 58, 62],
    concrete: [120, 120, 116],
    weather: 'none',
    props: 'poles',
  },
  dust: {
    sky: ['#7a6a55', '#c4a77d', '#e8cfa0'],
    ridges: ['#c9ad84', '#b49572', '#9a7b5a'],
    haze: 'rgba(232,207,160,0.4)',
    crust: [196, 160, 110],
    topsoil: [182, 144, 96],
    deep: [168, 128, 84],
    deepDark: [120, 88, 58],
    rock: [104, 86, 70],
    concrete: [150, 140, 126],
    weather: 'dust',
    props: 'none',
  },
  frozen: {
    sky: ['#4d5a68', '#8f9cab', '#d3dae2'],
    ridges: ['#b9c4cf', '#9aa7b5', '#7d8a98'],
    haze: 'rgba(220,228,236,0.45)',
    crust: [232, 238, 244],
    topsoil: [200, 208, 216],
    deep: [118, 120, 124],
    deepDark: [70, 72, 78],
    rock: [78, 82, 90],
    concrete: [140, 144, 150],
    weather: 'snow',
    props: 'none',
  },
  outskirts: {
    sky: ['#4f4c4a', '#86807a', '#b8ada0'],
    ridges: ['#8a847c', '#6f6a63', '#57534d'],
    haze: 'rgba(184,173,160,0.35)',
    crust: [92, 88, 76],
    topsoil: [104, 92, 76],
    deep: [102, 88, 70],
    deepDark: [62, 54, 44],
    rock: [56, 58, 62],
    concrete: [138, 136, 130],
    weather: 'ash',
    props: 'ruins',
  },
};

/** Paint this map's sky behind the (transparent) game canvas. */
export function applySky(t: Theme): void {
  document.body.style.background = t.sky[0];
  const el = document.getElementById('game');
  if (el) el.style.background = `linear-gradient(180deg, ${t.sky[0]} 0%, ${t.sky[1]} 55%, ${t.sky[2]} 100%)`;
}
