// Local player profile: career stats, camo unlocks and settings. Stored in this browser only.

export interface Stats {
  matches: number;
  wins: number;
  losses: number;
  roundsWon: number;
  kills: number;
}

export interface Camo {
  id: string;
  name: string;
  /** Multiplied over the hull and turret sprites. */
  tint: number;
  /** Match wins needed to unlock. */
  unlock: number;
}

export const CAMOS: Camo[] = [
  { id: 'olive', name: 'Factory', tint: 0xffffff, unlock: 0 },
  { id: 'desert', name: 'Desert', tint: 0xf0d9a6, unlock: 1 },
  { id: 'winter', name: 'Winter', tint: 0xe4ebf2, unlock: 2 },
  { id: 'urban', name: 'Urban Grey', tint: 0xb3b7bc, unlock: 4 },
  { id: 'rust', name: 'Rust', tint: 0xd99a78, unlock: 6 },
  { id: 'night', name: 'Night Ops', tint: 0x7a8496, unlock: 10 },
];

const KEY = 'cna:profile';

interface Profile {
  stats: Stats;
  camo: string;
  bigText: boolean;
  reduceShake: boolean;
}

const fresh = (): Profile => ({
  stats: { matches: 0, wins: 0, losses: 0, roundsWon: 0, kills: 0 },
  camo: 'olive',
  bigText: false,
  reduceShake: false,
});

let cache: Profile | null = null;

export function profile(): Profile {
  if (cache) return cache;
  cache = fresh();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Profile>;
      cache = { ...cache, ...p, stats: { ...cache.stats, ...(p.stats ?? {}) } };
    }
  } catch {
    /* storage unavailable or corrupt: play with defaults */
  }
  return cache;
}

export function saveProfile(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(profile()));
  } catch {
    /* not remembered, but the game keeps working */
  }
}

export function camoById(id: string): Camo {
  return CAMOS.find((c) => c.id === id) ?? CAMOS[0];
}

export function unlockedCamos(): Camo[] {
  return CAMOS.filter((c) => profile().stats.wins >= c.unlock);
}

/** UI scale multiplier for the Large Text setting. */
export function textScale(): number {
  return profile().bigText ? 1.22 : 1;
}

/** Record a finished match; returns any camos it unlocked. */
export function recordMatch(won: boolean, roundsWon: number, kills: number): Camo[] {
  const st = profile().stats;
  const before = unlockedCamos().length;
  st.matches += 1;
  if (won) st.wins += 1;
  else st.losses += 1;
  st.roundsWon += roundsWon;
  st.kills += kills;
  saveProfile();
  return unlockedCamos().slice(before);
}
