# CannonsAndArmor
Tactical Tank Battle Game: turn-based artillery that runs in the browser on iPhone, iPad, Android and laptops.

See the [Game Design Document](docs/GAME_DESIGN.md).

## Play
Once deployed: **https://ewmassey.github.io/CannonsAndArmor/**

On iPhone/iPad, tap **Share → Add to Home Screen** to play full-screen like an app.

**M1 prototype:** 1v1 pass-and-play on one device, best of 3 rounds.
- **Drag** on the battlefield to aim: the drag direction sets the angle and its length sets the power.
- Use the **− / +** buttons to fine-tune angle and power.
- Hold **◀ ▶** to drive. Driving uses fuel, which refills every turn.
- Pick your ammo: **STD** (unlimited), **HE** (big blast) or **AP** (pierces armor).
- Watch the **wind**. If the ground under you is blown away, your **parachute** saves you once per round.
- **Keyboard:** ←/→ drive · ↑/↓ angle · W/S power · 1–3 ammo · Space fire · +/− zoom · C recenter · Esc pause.

## Develop
```bash
npm install
npm run dev      # http://localhost:5173/CannonsAndArmor/ (also on your LAN, so you can open it on your phone)
npm test         # simulation unit tests (Vitest)
npm run build    # type-check + production build into dist/
npm run smoke    # headless-browser smoke test against the build (needs Playwright + Chromium)
```

### Layout
- `src/sim/`: pure, deterministic game rules (no Phaser). A match is a seed plus a list of commands,
  which is what online multiplayer will send later.
- `src/game/`: Phaser scenes, rendering, input, HUD and sound. It only reads the sim and plays back its events.
- `tests/sim/`: unit tests for physics, movement, damage, match flow and replay determinism.
- `tests/e2e/smoke.mjs`: Playwright smoke test (phone and laptop viewports).

## Deploying
`.github/workflows/deploy.yml` builds, tests and publishes to GitHub Pages on every push to `main`.
One-time setup: **Settings → Pages → Source: GitHub Actions**.
