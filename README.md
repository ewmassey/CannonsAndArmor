# CannonsAndArmor
Tactical Tank Battle Game: turn-based artillery that runs in the browser on iPhone, iPad, Android and laptops.

See the [Game Design Document](docs/GAME_DESIGN.md).

## Play
Once deployed: **https://ewmassey.github.io/CannonsAndArmor/**

On iPhone/iPad, tap **Share → Add to Home Screen** to play full-screen like an app.

**Current build:** you against an AI opponent (Recruit / Regular / Veteran), best of 3 rounds, with a shop between rounds. Online play against a friend comes last on the roadmap.
- **Drag** on the battlefield to aim: the drag direction sets the angle and its length sets the power.
- Use the **− / +** buttons to fine-tune angle and power.
- Hold **◀ ▶** to drive. Driving uses fuel, which refills every turn.
- Pick your ammo:
  - **STD** (Standard): unlimited and reliable.
  - **HE** (High-Explosive): a huge blast that hurts anything nearby and digs big craters. Use it when you're close but not exact.
  - **AP** (Armor-Piercing): a tiny blast but massive damage on a direct hit, best against the heavily armored Bulwark.
- **Shop** before each round with credits from turns, hits and kills: special ammo, force fields, parachutes, fuel.
- **Armor:** fronts are thick. Hit the **rear** or drop onto the **roof**. Shallow hits on thick armor can **ricochet**. The label over the enemy shows which side faces you.
- Raise a bought **shield** with the SHIELD button (Q).
- **Fog of war:** enemies outside your sight ring are hidden. You'll see where you **last saw** them. Firing gives your position away until the enemy's next turn.
- **Recon:** a **Satellite Scan** (F) shows the whole map, a **Recon Drone** (G) lets you steer a camera for 6 s, and **Radar** shows a rough blip every turn.
- **Drones** (DRONES button): Recon (free), **Kamikaze** strike drone (steer it into the enemy's roof), **Bomber** (tap DROP over the enemy), **Loiter** (fly to a spot and PARK; it ambushes enemies that drive near). Attack drones end your turn.
- **Counter-drone:** an **EW Jammer** scrambles enemy drones near you (but gives away your position while on), a **CIWS** turret can shoot them down, and **Flak** shells destroy parked loitering drones.
- **Fire support:** an **Air Strike** (6 bombs) or **Rod from God** (one exact, devastating hit). Mark the target on the map; it lands at the start of your next turn (not on your first turn). The enemy sees the marker too.
- Tap the screen during an animation to speed it up.
- **Modes:** 1v1, free-for-all with 3 or 4 tanks, or 2v2 with an AI ally (MODE on the menu).
- **Maps:** Ridgeline, Dust Basin, Frozen Pass and Outskirts (or Random). Win matches to unlock **camos**. **Settings** has Large Text and Reduce Screen Shake.
- Watch the **wind**. Ground with nothing under it collapses. If you fall, your **parachute** saves you once per round.
- A faint dotted line shows each tank's last shot, to help you adjust.
- **Keyboard:** ←/→ drive · ↑/↓ angle · W/S power · 1–5 ammo · Q shield · E fuel · F scan · G recon drone · H strike drone · J jammer · B drop bomb · Space fire · +/− zoom · C recenter · Esc pause.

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
