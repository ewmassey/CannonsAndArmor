// Visual constants: grounded, muted military palette (GDD §7a).

export const PAL = {
  bg: 0x161a14,
  skyTop: '#59656d',
  skyMid: '#8e938a',
  skyBottom: '#c4bda4',
  ridgeFar: '#8f928a',
  ridgeMid: '#787e70',
  ridgeNear: '#62695a',
  olive: 0x5b6340,
  oliveLight: 0x737c52,
  oliveDark: 0x3c422a,
  sand: 0x8c7f59,
  sandLight: 0xa59670,
  sandDark: 0x655a3c,
  gunmetal: 0x3a3e41,
  track: 0x232523,
  wheel: 0x55595a,
  shell: 0xe3dcbc,
  /** Tank accent colours: blue, orange, cyan, red, yellow, magenta (colour-blind-friendly pairs). */
  team: [0x58a6ff, 0xff9f43, 0x5ee0e6, 0xff5f56, 0xf2d14b, 0xe07be0] as const,
  teamCss: ['#58a6ff', '#ff9f43', '#5ee0e6', '#ff5f56', '#f2d14b', '#e07be0'] as const,
  hudPanel: 0x151913,
  hudPanelAlpha: 0.78,
  hudLine: 0x8a9a6a,
  hudText: '#dfe2cc',
  hudDim: '#8f967c',
  amber: '#e8b04a',
  amberHex: 0xe8b04a,
  danger: 0xc8553d,
  hpGood: 0x9bbf5a,
};

export const TEAM_NAMES = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA'] as const;

export const FONT_HEAD = 'Impact, "Haettenschweiler", "Arial Narrow Bold", "Arial Black", sans-serif';
export const FONT_MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

/** Device pixel ratio used for rendering (capped for performance). */
export const DPR = Math.min(window.devicePixelRatio || 1, 2);

/** CSS-pixel safe-area insets (iPhone notch / home bar), read from a CSS env() probe element. */
export function safeInsets(): { top: number; right: number; bottom: number; left: number } {
  const el = document.getElementById('safe');
  if (!el) return { top: 0, right: 0, bottom: 0, left: 0 };
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, right: window.innerWidth - r.right, bottom: window.innerHeight - r.bottom };
}

export function loadPref(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(`cna:${key}`);
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}

export function savePref(key: string, value: boolean): void {
  try {
    localStorage.setItem(`cna:${key}`, value ? '1' : '0');
  } catch {
    /* storage unavailable: preference just isn't remembered */
  }
}
