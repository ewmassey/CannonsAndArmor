import type { MatchState } from './match';

/** FNV-1a over the bytes of the full simulation state. Equal hashes => identical states. */
export function hashState(s: MatchState): string {
  let h = 0x811c9dc5;
  const bytes = (b: Uint8Array) => {
    for (let i = 0; i < b.length; i++) {
      h ^= b[i];
      h = Math.imul(h, 0x01000193);
    }
  };
  const nums: number[] = [s.rng.state, s.round, s.turn, s.turnNumber, s.firstPlayer, s.wind, ...s.scores, s.phase.length, s.map.length, ...s.teams, ...s.spawnXs];
  for (const p of s.players) {
    nums.push(p.credits, p.ready ? 1 : 0);
    for (const k of Object.keys(p.inventory).sort()) nums.push(p.inventory[k as keyof typeof p.inventory]);
  }
  for (const row of s.intel) {
    for (const i of row) {
      nums.push(i.revealedUntil, i.lastSeen?.x ?? -1, i.lastSeen?.y ?? -1, i.lastSeen?.turn ?? -1, i.radar?.x ?? -1, i.radar?.y ?? -1);
    }
  }
  for (const p of s.pending) nums.push(p.player, p.kind.length, p.x);
  for (const l of s.loiterers) nums.push(l.id, l.owner, l.x, l.y, l.turnsLeft);
  nums.push(s.nextDroneId);
  for (const t of s.tanks) {
    nums.push(t.id, t.x, t.y, t.hp, t.alive ? 1 : 0, t.facing, t.fuel, t.parachutes, t.angle, t.power, t.walkIn, t.walkInX, t.walkInSelfX, t.chuteExtra);
    nums.push(t.shield ? t.shield.hp : -1, t.shield ? t.shield.kind.length : 0, t.usedShieldThisTurn ? 1 : 0, t.usedFuelThisTurn ? 1 : 0, t.radar ? 1 : 0, t.turnsThisRound, t.usedScanThisTurn ? 1 : 0, t.usedDroneThisTurn ? 1 : 0, t.jammerOn ? 1 : 0, t.ciws ? 1 : 0);
    for (const k of Object.keys(t.items).sort()) nums.push(t.items[k as keyof typeof t.items]);
    for (const k of Object.keys(t.ammo).sort()) nums.push(Number.isFinite(t.ammo[k as keyof typeof t.ammo]) ? t.ammo[k as keyof typeof t.ammo] : -1);
  }
  bytes(new Uint8Array(new Float64Array(nums).buffer));
  bytes(s.terrain.cells);
  return (h >>> 0).toString(16).padStart(8, '0');
}
