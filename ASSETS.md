# Asset sources

All art and audio in the M1 prototype is **original and generated in code**. There are no third-party files.

| Asset | Source |
|---|---|
| Tanks, turrets, barrels, shells, parachute, particles | Drawn procedurally with Phaser Graphics (`src/game/textures.ts`) |
| Terrain, ridgelines, sky | Procedural (`src/game/terrainRenderer.ts`, `src/game/textures.ts`, CSS gradient in `index.html`) |
| Sound effects | Synthesized at runtime with Web Audio (`src/game/sfx.ts`) |
| App icons | Rendered by `scripts/make-icons.mjs` |

When CC0 or licensed placeholder packs are added, list each one here with its source URL and license.
