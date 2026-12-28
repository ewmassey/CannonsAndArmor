# CannonsAndArmor — Game Design Document

> Status: **Draft v0.2**. All numbers are starting points for playtesting, not final balance.
> Key decisions are recorded in [Decisions](#14-decisions).

## Contents
1. [Pitch & Pillars](#1-pitch--pillars)
2. [Core Loop & Turn Structure](#2-core-loop--turn-structure)
3. [Signature Mechanic: Armor Facing & Impact Angle](#3-signature-mechanic-armor-facing--impact-angle)
4. [Tanks](#4-tanks)
5. [Weapons & Ammo](#5-weapons--ammo)
   - [5a. Economy](#5a-economy-credits)
   - [5b. Defensive Gear](#5b-defensive-gear)
   - [5c. Recon & Fog of War](#5c-recon--fog-of-war)
   - [5d. Drone Warfare](#5d-drone-warfare)
   - [5e. Air Strikes](#5e-air-strikes)
6. [Terrain & Physics](#6-terrain--physics)
7. [Maps & Modes](#7-maps--modes)
   - [7a. Art & Audio Direction](#7a-art--audio-direction)
8. [Controls & UX](#8-controls--ux)
9. [AI Opponent](#9-ai-opponent)
10. [Progression & Monetization](#10-progression--monetization)
11. [Multiplayer](#11-multiplayer)
12. [Tech Direction](#12-tech-direction)
13. [MVP Scope & Milestones](#13-mvp-scope--milestones)
14. [Decisions](#14-decisions)

---

## 1. Pitch & Pillars

**Pitch.** CannonsAndArmor is a turn-based, side-view artillery game set on a grounded, **near-future** battlefield
(about 10–20 years from now, where shield emitters and drone warfare are standard kit).
Players command tanks across destructible terrain. They read the wind, set angle and power, and land shells
where the armor is thinnest. The battlefield is hidden by fog of war, so you have to *find* the enemy before
you can hit them. You do that with recon drones, satellite scans and muzzle flashes. On top of that sit drone
warfare, force fields and very expensive air strikes. The game plays in a browser on iPhone, iPad, Android
and laptops, and you join a friend's match by opening a link.

**Pillars**

| Pillar | What it means in practice |
|---|---|
| **Readable skill shots** | Angle, power and wind are always visible. A miss teaches you something, and nothing about a shot is random. |
| **Armor matters** | *Where* and *how steeply* a shell hits changes the damage. Hitting the rear or coming down on the roof beats hitting the front. |
| **Information is a weapon** | Fog of war makes scouting, hiding and counter-battery fire real decisions. |
| **Short, touch-friendly turns** | Every control works with one thumb. A turn takes under 45 s and a match lasts 5–15 minutes. |

---

## 2. Core Loop & Turn Structure

```
Match → Rounds (1–3) → Turns (rotating per player)
  Turn:  MOVE  →  MINOR ACTION  →  MAJOR ACTION  →  RESOLVE  →  next player
  Between rounds: SHOP
```

Each turn has three phases. They are listed below in the order you usually take them, but you can do them in any order and skip any of them.

| Phase | Limit | Examples |
|---|---|---|
| **Move** | Limited by fuel (§5b) | Drive left/right, climb slopes |
| **Minor action** | 1 per turn | Deploy a force field, toggle the EW jammer, mark a spotter point, switch ammo |
| **Major action** | 1 per turn, and it **ends the turn** | Fire a shell, launch a drone, run a satellite scan, designate an air strike, field resupply |

- **Turn timer:** 45 s in live play (setting: 30/45/60/off) and 24 h in async online play. When the timer runs out, the turn ends with no shot.
- **Turn order:** starts random, then goes round-robin. In team modes it alternates teams (A1, B1, A2, B2…).
- **Resolve:** shells fly, terrain deforms, tanks fall (parachutes may open), drones act and damage is applied.
  After that the wind changes and the next player's turn starts.
- **Round end:** a round ends when one tank or team is left. A match is won by taking the most rounds
  (default: best of 3).

---

## 3. Signature Mechanic: Armor Facing & Impact Angle

Every tank has a **facing** (left or right), which is the direction it last drove or aimed. Its hull has four armor
faces:

```
            TOP
        ___________
 REAR  |  [=====]==   FRONT  →  (facing)
       |___________|
          tracks
```

**Each shell has:** Damage `D`, Penetration `P` and a blast radius `R`.

**What happens on a direct hit**

1. Work out which **face** was hit from the impact point on the hull's collision shape.
2. Work out the **impact angle θ**: the angle between the shell's path and the armor surface (90° means it hits straight on).
3. **Effective armor**: `A_eff = A_face / max(sin θ, 0.25)`. A shallow angle makes the armor count for more.
4. Check for a **ricochet**: if `θ < 20°` and `P < A_eff`, the shell glances off. It keeps going with 50% of its
   speed, deals **no damage** and can then hit something else, sometimes with funny results.
5. Otherwise **damage** = `D × clamp(P / A_eff, 0.25, 1.5)`.
   - Hitting a weak face with a high-penetration round does up to 1.5× damage.
   - Hitting thick armor deals at least 25%, so no hit is ever completely wasted.

**Splash damage** (a near miss within `R`): `D_splash × (1 − dist/R)`, which ignores facing. That makes
high-explosive rounds the forgiving choice and armor-piercing rounds the precise one.

**Why it matters for play**
- Howitzers and high arcs are good at hitting the **top** armor, which is thin on every tank.
- Moving around a flank to hit the **rear** pays off. The fuel limit makes that a real choice.
- You turn your **front** toward the threat you expect. Turning around costs a little fuel.
- A HUD tooltip after each hit shows *"REAR HIT ×1.4"* or *"RICOCHET"*, so players learn how it works.

---

## 4. Tanks

There are four original archetypes, and all of them use the same body of rules. Armor values are written as
**Front / Side / Rear / Top**.

| Class | Role | HP | Armor F/S/R/T | Fuel / turn | Elevation | Max power | Sight | Special |
|---|---|---|---|---|---|---|---|---|
| **Bulwark** (Heavy) | Frontline brawler | 120 | 60 / 40 / 25 / 20 | 40 | 0°–70° | 100 | 400 | Heavy force fields cost −25% |
| **Jackal** (Scout) | Fast flanker and spotter | 70 | 30 / 20 / 15 / 10 | 120 | 0°–80° | 95 | 650 | Sees further, and drives on slopes for half the fuel |
| **Longbow** (Howitzer) | Indirect fire | 85 | 35 / 25 / 20 / 15 | 50 | 20°–88° | 125 | 400 | +20% damage on top-armor hits. It cannot fire below 20° |
| **Hornet** (Drone Operator / EW) | Drones and electronic warfare | 80 | 30 / 25 / 20 / 15 | 80 | 0°–75° | 90 | 450 | Drones cost −30% and fly +50% further. Has a built-in short-range jammer. Main gun −25% damage |

- Sight and distances are in world units, where 1 unit = 1 pixel at 1× zoom. Maps are 3000–5000 units wide.
- Every tank starts a round with **one free parachute** and **zero shields**.
- A destroyed tank becomes a **smoking wreck** that stays on the map as cover, with half the hit box.

---

## 5. Weapons & Ammo

Every tank has unlimited **Standard** shells. Everything else is bought (see §5a).

| Ammo | Cost | D | P | R | Notes |
|---|---|---|---|---|---|
| **Standard 105** | Free | 30 | 40 | 30 | Reliable default with a small crater |
| **High-Explosive (HE)** | 150 | 40 (splash) | 15 | 65 | Big crater and good splash. Bad against front armor on a direct hit |
| **Armor-Piercing (AP)** | 200 | 55 | 90 | 10 | Tiny crater. Only ricochets below 12° |
| **Cluster** | 350 | 5 × 15 | 20 | 25 each | Splits into 5 bomblets at the top of its arc. Good for area denial and against shields |
| **Smoke** | 100 | — | — | 120 cloud | Blocks vision (§5c) for 3 turns and drifts with the wind |
| **Earthmover** | 150 | — | — | 60 | **Adds** a mound of dirt. Use it to build cover or bury an enemy's barrel |
| **Airburst / Flak** | 120 | 10 | 10 | 80 | Bursts near drones (proximity fuse) and destroys any drone in range. Weak against tanks |
| **Spotter Flare** | 80 | — | — | 200 light | Lights the area where it lands for 2 turns. Cheaper but smaller than a scan |

- **Carry limit:** 3 of each bought item type, so nobody can stack a "nuke".
- **Ammo selector:** horizontal chips above the fire button, each showing how many are left.

### 5a. Economy (Credits)

| Source | Credits |
|---|---|
| Starting credits per match | 500 |
| Income per turn | +50 |
| Damage dealt | +2 per HP |
| Kill | +250 |
| Surviving the round | +150 |
| Shield HP absorbed for a teammate (later) | +1 per HP |

- **Shop:** a full shop between rounds that doesn't use any time.
- **No mid-round buying** (decision 14): shop between rounds only.
- Credits carry over between rounds within a match and reset when the match ends.

### 5b. Defensive Gear

**Force fields** absorb damage before the armor does. One field can be up at a time, and a new one replaces the old.
Deploying one is a *minor action*.

| Field | Cost | Shield HP | Behavior |
|---|---|---|---|
| **Light** | 150 | 25 | Absorbs damage, then breaks |
| **Heavy** | 350 | 60 | Absorbs damage. Takes 50% extra from Cluster |
| **Deflector** | 500 | 30 | 40% chance to **bend** an incoming shell off course (rotated ±25°) instead of absorbing it. Has no effect on drones |

- **Visuals:** a translucent hex-pattern bubble. Hits make it ripple, and it flickers and changes color as its HP
  drops. It breaks apart with a glass-and-static effect.
- Air strikes deal **2× damage** to fields.

**Parachutes**
- One free parachute per round. Extras cost **75**, up to 2.
- It **opens automatically** when a tank falls more than 40 units. The player can switch auto-deploy off to save it.
- Under canopy the tank falls slowly and **drifts with the wind**, so it may land somewhere better or worse.
  There is an animated canopy, swaying lines and a puff of dust on landing.
- Without a parachute: **2 HP per 10 units** fallen beyond 40, with no cap.

**Fuel**
- Each tank gets its class's fuel at the start of every turn. Fuel does not carry over between turns.
- Flat ground costs 1 fuel per unit. Uphill costs up to 3× depending on the slope, and downhill 0.5×.
  Turning around costs 5.
- A **Fuel Canister** costs 60 and adds +50 fuel for one turn. It counts as a minor action.

### 5c. Recon & Fog of War

**Visibility rule**
- Each tank reveals the area within its **sight radius**. A team sees whatever any of its tanks, drones, flares or scans can see.
- The terrain is always visible, because players need it to aim. **Enemy tanks, drones and wrecks** are hidden outside your vision.
- When an enemy leaves your vision it leaves a **last-seen ghost marker** that fades over 2 turns.
- **Muzzle flash:** firing a shell shows the shooter to *everyone* for the rest of that turn and the next one.
  That makes counter-battery fire possible: shoot, then move.
- **Incoming fire:** you see a hidden enemy's shell once it enters your vision. A **sound bearing**
  arrow at the edge of the screen shows roughly which direction it came from.

**Recon tools**

| Tool | Cost | Action | Effect | Counters |
|---|---|---|---|---|
| **Recon Drone** | 150 | Major | You steer it for 6 s and it reveals a 300-unit radius along its path for 2 turns | Flak, EW jammer, smoke |
| **Satellite Scan** | 600 | Major | Reveals a vertical strip 1200 units wide for 1 turn. Cooldown of 3 turns | Smoke (it can't see through) |
| **Spotter Flare** | 80 | Major (it's a shell) | Lights 200 units around where it lands for 2 turns | — |
| **Smoke** | 100 | Major (it's a shell) | Vision-blocking cloud for 3 turns that drifts with the wind | Wind |

**Satellite scan visuals:** the screen tints to a monochrome satellite view. A green scan line sweeps down
the strip, and enemies inside it get a box drawn around them with a short "CONTACT" callout.

### 5d. Drone Warfare

Drones are a whole **weapon family** alongside shells. They give you a different kind of skill: steering in real time
instead of picking a ballistic solution.

**Shared rules**
- Launching a drone is your **major action**. You get **up to 8 s of live control** by dragging your thumb,
  and the drone climbs and dives to follow it.
- Each drone has a **control range** from its operator tank. If it leaves that range, the signal is lost and it drifts and crashes.
- Wind pushes drones, and light drones more than heavy ones.
- **Cap:** 2 drones in the air per player at once (persistent drones count toward it).
- While you control a drone the screen shows the **drone feed overlay**: grainy monochrome thermal video,
  a reticle, a battery bar, a signal bar, and a timestamp/coordinate HUD.

| Drone | Cost | Range | Lasts | Effect |
|---|---|---|---|---|
| **Recon** | 150 | 1500 | 6 s flight, reveals for 2 turns | Reveals the area along its path (§5c) |
| **Strike (one-way)** | 300 | 1800 | One flight | You steer it into a target: D 45, P 70, and it **always counts as a top hit**. It ignores wind for aiming but is slow (easy to shoot down) |
| **Bomber** | 400 | 1400 | Stays for 2 turns | Tap to drop one bomb (D 35, R 40) per turn. Hovers in place between turns, where it can be targeted |
| **Loitering** | 450 | 1200 | Waits for 3 turns | Choose a zone 250 units wide. It automatically strikes the **first enemy that moves inside it** (D 40, top hit). It is shown to enemies as a faint "?" if they have vision of it |

**Counter-drone**

| Counter | Cost | Type | Effect |
|---|---|---|---|
| **EW Jammer** | 250 | Equipment, switched on or off as a minor action | Any enemy drone that enters a 350-unit radius loses control and drifts with the wind. Strike drones have a 50% chance to crash before reaching you. **The jammer also shows your position** (a pulsing ring) while it's on |
| **Airburst / Flak shell** | 120 | Ammo | Proximity-fused shell that destroys drones within 80 units |
| **CIWS turret upgrade** | 400 | Permanent for the round | Each enemy drone that comes within 200 units has a 35% chance to be shot down, rolled with the match seed |
| **Smoke** | 100 | Ammo | Blinds drone feeds inside the cloud, so they can't reveal anything |

Hornet tanks get their discounts (§4) and a built-in 200-unit jammer that is always on.

### 5e. Air Strikes

Air strikes are the most expensive and most spectacular thing in the game.

- **Cost:** 1500 credits, and **once per player per round**.
- **How it works**
  1. *Designate* (major action): tap a point within your vision (or a ghost marker) and swipe to choose
     which way the jet flies.
  2. A **red laser marker and strike zone** appear, and **every player can see them**. Enemies get one turn to
     move out, raise a shield or dig in with an Earthmover.
  3. At the **start of your next turn** the strike arrives, before you act.
- **Effect:** 6 bombs along a 700-unit strip in the chosen direction. Each bomb does D 35 and R 55,
  counts as a top hit, and does 2× damage to force fields.
- **Animation beats** (about 4 s, skippable after the first time you see it):
  1. A radio callout: *"Strike inbound, ten seconds."* An air-raid siren starts.
  2. The jet's **shadow** sweeps across the ground, and then the jet flies in low from the map edge with an engine roar
     and a Doppler pass.
  3. The bombs fall in sequence, with a short whistle as each one drops.
  4. Explosions roll along the strip with camera shake, a slow push-in and a debris shower.
  5. The dust settles and a damage summary card appears.
- **Counters:** move away, use a heavy force field, or bury yourself. A jammer has no effect on aircraft.

---

## 6. Terrain & Physics

- **Terrain:** a destructible 2D bitmap mask on a coarse collision grid (2×2 px cells for speed).
  Craters cut circles out of it and Earthmover adds circles. Each map has a few **bedrock** areas that can't be destroyed.
- **Ballistics:** a fixed 60 Hz simulation. `v += (gravity + wind) · dt`. The wind is a horizontal force.
  There is no air drag at first; add it later if long shots feel wrong.
- **Wind:** an integer from −10 to +10. At the start of each turn it changes by a random −3 to +3, using the match seed.
  It is shown as an arrow and a number at the top of the HUD, and as flags or smoke in the background.
  It also moves smoke, parachutes and light drones.
- **Tanks on terrain:** each tank rests on its two lowest track contact points. When the ground under it is removed, it
  tilts or slides. If both contact points are in the air, it falls.
- **Slopes:** a tank can't climb a slope steeper than 50°.
- **Edges and water:** some maps have a water edge or a bottomless gorge. Falling in destroys the tank.

---

## 7. Maps & Modes

**Launch map themes (original):**

| Map | Theme | Feature |
|---|---|---|
| **Ridgeline** | Temperate hills, pine and fog | Rolling hills, good for learning |
| **Dust Basin** | Desert with a dry riverbed | A deep central valley that makes long arcing duels |
| **Frozen Pass** | Snowy mountain pass | Strong wind and bedrock spires |
| **Outskirts** | Ruined town edge | Concrete rubble (bedrock) and buildings that can be destroyed for cover |

**Sizes:** Small (3000 units, 2 players), Medium (4000, 2–3 players), Large (5000, 4 players).

**Modes**

| Mode | When | Notes |
|---|---|---|
| **Skirmish vs AI** | M1.1 | 1v1 (done), up to 1v3 later |
| ~~Pass & Play~~ | dropped | Replaced by vs-AI after playtesting: no handing the phone back and forth |
| **Online, Live** | M4 | Invite link, everyone online at once with turn timers |
| **Online, Async** | M4.5 | Play your turn whenever you like, within 24 h |

Formats: **1v1 first.** Free-for-all for up to 4 and 2v2 come in M5.
Fog of war is **on in every mode**.

### 7a. Art & Audio Direction

**Grounded military, not cartoony.**

- **Near-future touch:** hardware looks believable but a step ahead: angular composite armor, sensor masts,
  shield emitter pods, slim drone racks. Avoid sci-fi chrome and glowing everything.
- **Palette:** muted and realistic: olive drab, tan, gunmetal, desert sand, snow camo, overcast skies.
  Each map is tied to a time of day: dawn, midday or dusk.
- **Rendering:** side-view 2D with 3–4 parallax layers (ridgelines, haze, burned-out structures, power lines).
- **Tanks:** weathered sprites with readable silhouettes. The turret and barrel are separate sprites,
  the tracks animate, and exhaust smoke rises when the tank moves.
- **Team identification:** subtle unit markings plus a **colorblind-safe outline accent** for each team
  (for example a blue and orange pair), not brightly painted tanks.
- **Effects:** dust plumes, smoke trails, muzzle blast, debris chunks, craters with scorch marks and
  heat haze. Impact flashes must stay readable on a phone screen.
- **No gore:** no visible crews. Destroyed tanks are smoking, burning wrecks.
- **UI:** a military HUD style: stencil headings, monospace numbers, a tactical grid on the minimap,
  and turn callouts styled as radio messages ("BRAVO — YOUR SHOT"). The drone feed and satellite scan use
  the same visual style.
- **Audio:** heavy cannon reports with distant echoes, a low artillery rumble, radio chatter
  ("Shot out." / "Splash." / "Target destroyed."), drone rotor whine, jet flyovers, and a quiet ambient wind track.
- **Production:** original art and audio only. The prototype may use **CC0 or properly licensed placeholder** assets
  (for example Kenney or OpenGameArt CC0 packs), with every source listed in `ASSETS.md`.

---

## 8. Controls & UX

**Touch (primary)**
- **Aim:** drag from anywhere on the aim pad (the lower half of the screen). The drag direction sets the
  **angle** and its length sets the **power**. The tank doesn't need to be under your finger.
- **Fine tune:** ±1° and ±1 power nudge buttons, plus numeric readouts, e.g. `ANG 47°  PWR 72`.
- **Trajectory preview:** shows only the **first ~15% of the arc** from the barrel, so skill still matters.
  An option shows the full arc in practice mode.
- **Move:** hold the ◀ ▶ buttons, with a fuel gauge next to them.
- **Camera:** pinch to zoom, two-finger pan, and double-tap to jump back to your tank. While a shell is in the air the camera follows it.
- **Fire:** a big button bottom-right in landscape and bottom-center in portrait.
- **Action bar:** chips for ammo and items. Long-press a chip for its details.

**Laptop / desktop:** ←/→ to move, ↑/↓ for angle, W/S or the mouse wheel for power, Space to fire,
number keys for ammo, and mouse drag to aim.

**Layouts**
- **iPhone landscape (preferred):** the HUD is split, with movement on the left and aim/fire on the right, and wind and the turn timer at the top center.
- **iPhone portrait:** supported, with the controls stacked at the bottom.
- **iPad:** landscape with a larger minimap, and the shop opens as a side panel.

**Accessibility:** colorblind-safe team accents and patterns, haptics for firing, hits and
your turn starting (where supported), scalable HUD text, an option to reduce camera shake, and subtitles for radio callouts.

---

## 9. AI Opponent

- The AI uses the **same deterministic simulation** to search over angle and power (a coarse grid search, then refining
  the best result) for the shot that does the most expected damage. It takes armor facing into account.
- **Difficulty** comes from deliberate error and how it thinks, not from cheating:

| Level | Aim error | Behavior |
|---|---|---|
| Recruit | ±8° / ±12 power | Fires Standard shells only and rarely moves |
| Regular | ±4° / ±6 power | Buys HE and AP, flanks sometimes, uses shields |
| Veteran | ±1.5° / ±2 power | Goes for the rear and top, uses drones and smoke, saves up for air strikes |

- **Fog of war:** the AI follows the same visibility rules. It only targets enemies it can see or has ghost markers for,
  and it scouts when it has none.
- **Shopping:** a simple weighted priority list for each difficulty and class.

---

## 10. Progression & Monetization

Light, and **never pay-to-win**.
- **Unlocks:** camo patterns, decals, barrel tips, wreck smoke colors and radio callsigns, earned through play.
- **Tanks:** all four classes can be played from the start. Variants (cosmetic, or a sidegrade later) unlock with XP.
- **Monetization:** **none.** The game is free, with no ads, no purchases and no accounts beyond what online rooms need.

---

## 11. Multiplayer

**Cross-platform from day one.** iPhone, iPad, Android and laptops all run the same web build.

**Flow:** Create match → choose settings (map, mode, timer, fog) → **share the invite link**
(`https://<host>/play?room=K7Q2X`) → the friend opens it in any browser → lobby (pick a class and see who's
ready) → match.

- **Live play:** turn timers, everyone sees each shot replayed as it happens, and a player who disconnects has 60 s
  to come back before their turns are skipped.
- **Async play:** each player has 24 h for a turn. Players are told it's their turn by **web push** where it's
  supported (iOS needs the PWA added to the home screen), or by a "your turn" link they can share themselves.
- **Authority and replay:** a turn is sent as a list of **inputs** (move distance, ammo, angle, power, drone control
  path). Every client runs the inputs through the same deterministic simulation to get the same result. The server
  stores the input log, can run it again to check it, and keeps the official match state.
- **Fog of war and cheating:** in friendly matches the client simply doesn't draw what you can't see. If cheating
  becomes a problem later, the server simulates and sends each player only what that player can see.
- **Replays:** with deterministic inputs a match replay is almost free. "Watch the last turn" and
  "share kill cam" come with it.

---

## 12. Tech Direction

**Recommendation: a web game, TypeScript + Phaser 3, shipped as an installable PWA.**

The game has to run on iPhone and iPad *and* let friends on Android or laptops join from a link. A browser
game is the only option that covers all of those with one codebase and no app store.

| Concern | Choice |
|---|---|
| Language / build | TypeScript, Vite |
| Rendering / effects | Phaser 3 (WebGL with a Canvas fallback), using its particles, tweens and camera shake/zoom/follow |
| Simulation | A separate engine-free `sim/` module (no Phaser) with a fixed 60 Hz step and a seeded RNG |
| Determinism | Avoid `Math.sin`/`cos` and other transcendental functions inside the sim. Use a lookup table or fixed-point math, so every browser engine gets bit-identical results |
| Hosting | Static hosting: GitHub Pages, Netlify or Cloudflare Pages |
| Installable | PWA manifest and service worker. "Add to Home Screen" on iOS gives full screen with no browser bar |
| Multiplayer (M4) | Invite-link rooms. A small backend stores the input log and pushes turns. Options: **Cloudflare Workers + Durable Objects** (preferred: cheap, and a room maps cleanly to one object), Supabase Realtime or Firebase |
| Testing | Unit tests for `sim/` (shot outcomes, armor math, determinism snapshot tests), and Playwright smoke tests of the web build |
| App stores (optional, M5) | Wrap the same build with Capacitor for iOS and Android stores |

**Proposed repo layout**
```
/src
  /sim        # pure deterministic game rules (physics, damage, fog, economy)
  /game       # Phaser scenes, rendering, input, UI
  /net        # (M4) room client
/server       # (M4) room backend
/public       # assets, manifest
/docs         # this document
```

**Alternatives considered**
- *Godot (web export):* a capable engine, but its web builds are heavier and less reliable in mobile Safari.
- *Native Swift/SpriteKit:* the best iPhone feel, but **it leaves out Android and laptops** and needs a Mac to build.
- *Unity WebGL:* large downloads and weak mobile-browser support.

---

## 13. MVP Scope & Milestones

| Milestone | Scope | You can… |
|---|---|---|
| **M1: Playable core** | 1 map (Ridgeline), 2 tanks (Bulwark, Jackal), Standard/HE/AP, wind, destructible terrain, fuel movement, parachutes, fall damage, pass-and-play 1v1, deployed to a public link | Play a full match against a friend on one phone |
| **M2: Depth** ✅ | Credits and shop between rounds, force fields (light/heavy/deflector), armor facing and ricochets, Cluster and Earthmover, all 4 classes (Hornet has a placeholder **sensor suite** perk until drones arrive), AI opponent with 3 levels that shops and raises shields | Out-think the AI: flank for rear hits, lob onto roofs, outspend it |
| **M3: Fog & fire support** ✅ | Fog of war, last-seen ghosts, muzzle-flash reveal, satellite scan, recon drone (thermal camera view), radar, Air Strike and Rod from God with full animations; AI plays by the same fog rules | Hunt hidden enemies and call in a jet or an orbital rod |
| **M3.5: Drone warfare** ✅ | Strike, Bomber and Loitering drones flown through the thermal feed, EW jammer, CIWS, Flak, Hornet drone perks; AI flies and counters drones | Fight a drone-versus-counter-drone duel |
| **M4: Polish & content** ✅ | 3 new maps with their own look and weather, kill cam, career stats, camo unlocks, settings (large text, reduce shake) | Pick a battlefield, earn camos |
| **M5: Online (last)** | Invite-link rooms, live then async 1v1, reconnecting, server-checked replays; optional app-store builds | Send a link to a friend on Android and play |
---

## 14. Decisions

All the open questions from v0.1 have been answered (2026-11-29):

| # | Topic | Decision |
|---|---|---|
| 1 | Match length | **Best of 3 rounds.** Credits carry over between rounds |
| 2 | Field resupply | ~~Ends your turn~~, superseded by decision 14 (shop between rounds only) |
| 3 | Fog of war | **On everywhere** by default. It is a core mechanic |
| 4 | Team sizes | **1v1 first.** 2v2 and free-for-all come in M5 |
| 5 | Online play | **Both. Live first** (M4), then async (M4.5) |
| 6 | Air strike | **Once per round**, 1500 credits |
| 7 | Drone control | **Live steering**, 8 s, through the thermal drone feed |
| 8 | Prototype art | **CC0 placeholders**, with sources listed in `ASSETS.md` |
| 9 | Setting | **Near-future.** Grounded military, a step beyond today, which explains force fields and drone swarms |
| 10 | Monetization | **Free, no money.** A game for you and your friends |
| 11 | Local play | **No pass-and-play.** Play against the AI (added after M1 playtest), or online with a friend on their own device (M4) |
| 12 | Terrain | Ground with nothing under it **collapses**, and steep walls slump (added after M1 playtest) |
| 13 | Roadmap | **Multiplayer last**, after all single-player content |
| 14 | Shop | **Between rounds only** (no mid-round field resupply) |
| 15 | Armor UI | Hit callouts ("ROOF HIT ×1.4", "RICOCHET") plus an aim hint showing which face points at you |
| 16 | Fog of war | Hidden enemies show a fading **LAST SEEN** ghost; firing reveals you through the enemy's next turn |
| 17 | Recon | **Satellite Scan** (₵450, whole map, this turn + next), **Recon Drone** (₵150, steer 6 s, reveals 300u around its path), **Radar** (₵200, a rough blip every turn for one round). Scan and drone are free actions. Smoke and flares dropped for now |
| 18 | Air Strike | **₵900**, once per round; precise but scattered: 6 bombs within ~±90u of the mark |
| 19 | Rod from God | New. **₵1200**, once per round; exact, 120 damage, tiny splash, deep narrow crater |
| 20 | Fire-support timing | Not on your first turn of a round; you mark a target on the map and it lands at the start of your next turn; everyone sees the marker |
| 21 | Drone warfare | **Strike drone** (₵300, kamikaze, always a roof hit, 45 dmg), **Bomber drone** (₵400, up to 2 bombs per flight; the multi-turn hover from §5d was simplified to one flight), **Loitering drone** (₵450, park it; dives on the first enemy that drives within 120 for 3 turns; max 2). Attack drones end your turn and can cross the whole map; recon drones stay a free action |
| 22 | Counter-drone | **EW Jammer** (₵250 equipment, toggle; 350u bubble scrambles drones, strike drones may crash; reveals you while on), **CIWS** (₵400, one round, 35% shoot-down per drone), **Flak** shell (₵120, kills loitering drones it passes) |
| 23 | Hornet | Real perks: drones −30% price, +50% drone range, built-in 200u jammer, gun −25% |
| 24 | Maps | **Ridgeline**, **Dust Basin** (deep central valley, calm), **Frozen Pass** (high peaks, rock spires, strong wind, snowfall), **Outskirts** (concrete rubble cover, ruined skyline, ash). Pick one or Random each round |
| 25 | Polish | **Kill cam** slow-motion replay of each round's winning shot; **career stats**; **camo** unlocks by wins (Desert 1, Winter 2, Urban Grey 4, Rust 6, Night Ops 10); **Settings**: sound, **Large Text**, Reduce Screen Shake, fullscreen |
| 26 | 2v2 / FFA | **Up to 4 tanks**: 1v1, free-for-all with 3 or 4 tanks, and 2v2 (you + an AI ally). Teammates share vision; no credits for hitting teammates; AI turns play faster in 3-4 tank games. Map widened to 3600u (still under phones' 4096px texture limit). Up to 10 tanks deferred (needs tiled terrain drawing, a minimap and a pacing solution) |
| 27 | Orientation | **Always landscape** on phones and tablets. Held upright, the game draws itself turned 90° (iPhones can't lock a web page's orientation), so it also works with rotation lock on |

New open questions get added here as they come up during prototyping.
