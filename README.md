# Crimson Hearth — Studio Edition

*A pure-code 2.5D isometric gothic tower defense game.* You command a vampire faction sworn to protect a cozy, lantern-lit, **wall-ringed** village against a 20-wave crusade of encroaching human hunters pouring out of an escalating warcamp — from Peasant Militia to the Grand Inquisitor and, at the end of all things, the **Dawnbringer Seraph**.

Everything you see and hear is generated in code: procedural Three.js geometry, custom GLSL cel / ink-outline / VFX shaders, an HDR bloom composite, inline SVG icons, DOM/CSS HUD, and a full procedural Web Audio synthesizer with adaptive music and ambience. **No external art, model, texture, font, or audio files.**

## Play

Double-click **`Play.bat`** in this folder. It installs dependencies on first run, starts the local Vite server, and opens the game in your default browser.

> Requires Node.js 18+ (with npm). To stop the game server, close the terminal window that `Play.bat` opened.

Manual commands:

```bash
npm install
npm run dev      # http://127.0.0.1:5173
npm run build    # type-check + production bundle in dist/
npm run preview  # serve the production build
```

## Deploying as a Static Site (Render, Netlify, GitHub Pages, Cloudflare Pages…)

The production build is a fully static bundle in `dist/` with **relative asset paths** (`base: './'`), no server code, no environment variables, no external requests and no SPA routing requirements. Any static host works.

**Render — one-click Blueprint:** push this folder to a Git repo and in Render choose **New → Blueprint**; `render.yaml` in the repo root provisions everything:

| Setting | Value |
| :--- | :--- |
| Service type | **Static Site** (`runtime: static`) |
| Build Command | `npm install --include=dev && npm run build` |
| Publish Directory | `dist` |
| Node version | 22 (via `NODE_VERSION`; any Node ≥ 18 works) |

**Render — manual Static Site:** New → Static Site → connect the repo, then enter Build Command `npm install --include=dev && npm run build` and Publish Directory `dist`. Leave the start command empty (static sites don't use one). `--include=dev` guarantees Vite and TypeScript (devDependencies) are installed even if `NODE_ENV=production` is set.

**Want to publish without a build step?** Remove `dist/` from `.gitignore`, commit the already-built `dist/` folder, and set the Build Command to empty (or `echo skip`) with Publish Directory `dist`.

`.gitignore` excludes `node_modules/` and `dist/`, so the repo stays small. Player progress (Essence, Codex, spell unlocks, loadout, records, settings) is stored in each visitor's browser `localStorage`.

## Controls

| Input | Action |
| :--- | :--- |
| **Left click** | Select a tower plot / built tower / village civic plot, or cast an armed spell |
| **Right click / Esc** | Cancel spell targeting, close the radial menu |
| **W A S D / Arrow keys** | Pan the camera |
| **Right- or middle-mouse drag** | Drag the terrain 1:1 |
| **Mouse wheel** | Smooth zoom (frustum height 11–62 world units) |
| **`R`** | Recenter camera on the map's home framing |
| **`Space`** | Pause / resume |
| **`F`** | Toggle 1× / 2× simulation speed |
| **`N`** | Start the staged wave early (bonus Blood) |
| **`1` `2` `3` `4`** | Trigger the spell in **Slot 1–4** of your current 4-slot loadout (swap slots freely in the Codex Grimoire; global spells like Blood Moon / Sanguine Pact / Umbral Veil cast instantly) |
| **`M`** | Mute / unmute procedural audio |

Hover the **warcamp** or the **Start Wave** panel between waves to preview the upcoming roster and boss callouts. Hover any tower in the build ring to preview its range ring and a full stat sheet.

## The Codex Sanguinis (Metaprogression)

Every run — victory **or** defeat — earns **Essence** based on waves cleared, kills, elites, bosses, gate integrity and the chosen difficulty. Spend Essence between maps in the **Codex Sanguinis**:

### Skill tree — 3 branches, 18 nodes (45 ranks)

- **Warlord** — tower damage, attack speed, range, critical strikes, armor pierce, upgrade discounts.
- **Sanguine** — starting Blood, kill Blood, civic building discounts & income, build discounts, extra sell refund.
- **Covenant** — maximum Gate HP, Gate repair per wave, spell cooldown reduction, spell power, Blood Moon duration, execute threshold, Essence gain.

### Forbidden Grimoire — unlockable spells & 4-slot loadout

Four forbidden spells can be unlocked permanently for a very steep Essence price, then **swapped into any of your 4 spell slots** (the loadout always stays at 4 slots; replacing a spell leaves it unlocked in your Grimoire for later):

| Spell | Unlock cost | Effect |
| :--- | :---: | :--- |
| **Carrion Flock** | 450 Essence | Swirling 3.2u bat swarm for 4.5s: slows 25%, **silences** every aura/ward/rally/smite/summon/crossbow bolt inside, and shreds for 16 dmg/s ignoring armor. CD 28s |
| **Crimson Meteor** | 600 Essence | 3.2u comet impact: 260 armor-piercing damage, 1.0s stun (non-boss) and a 14 dmg/s ignite for 3s. CD 42s |
| **Sanguine Pact** | 500 Essence | Instant dark bargain: gain 110 Blood + 6 per wave already cleared. CD 85s |
| **Umbral Veil** | 650 Essence | 8s global night shroud: all towers gain +30% range and +20% crit chance and become immune to Holy Aura slows and tower-disabling bolts/smites. CD 55s |

The 4 starter spells — **Blood Mist**, **Crimson Swoop**, **Blood Nova**, **Blood Moon** — are always owned. In the Codex you can equip any unlocked spell into Slot 1–4, swap two slotted spells, or select a spell and then click a slot card. The in-game spell bar always shows your 4 slots in order.
Skills, spell unlocks, loadout, records, difficulty and settings persist in `localStorage` (`crimson-hearth-profile-v2`).

## Difficulty

Four hand-tuned presets plus **Custom Night** with nine live sliders:

| Preset | HP | Speed | Horde | Armor | Elites | Start Blood | Gate | Blood | Prep | Essence |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Story** | ×0.75 | ×0.92 | ×0.85 | −1 | 0% | ×1.35 | ×1.25 | ×1.15 | 18s | ×0.60 |
| **Nightfall** (Normal) | ×1.00 | ×1.00 | ×1.00 | ±0 | 3% | ×1.00 | ×1.00 | ×1.00 | 15s | ×1.00 |
| **Veteran** | ×1.30 | ×1.06 | ×1.15 | +1 | 12% | ×0.95 | ×0.90 | ×0.95 | 12s | ×1.60 |
| **Nightmare** | ×1.70 | ×1.12 | ×1.32 | +3 | 25% | ×0.90 | ×0.80 | ×0.90 | 10s | ×2.40 |
| **Custom Night** | sliders | sliders | sliders | sliders | sliders | sliders | sliders | sliders | sliders | computed live |

Custom sliders: Enemy Vitality, March Speed, Horde Density, Bonus Silver Armor, Elite Champion Chance, Starting Blood, Gate Fortitude, Blood Harvest, Preparation Time. The Essence reward multiplier updates live as you tune them.

## How to Play

- **Blood** is your currency. Build on the octagonal plots, upgrade towers, or invest in the three civic plots behind the village gate.
- **Gate HP** (20 by default, modified by difficulty & Codex): every leaked human deals gate damage. Lose it all and the village falls.
- **Early start bonus:** Wave 1 waits for you. After each cleared wave a prep countdown runs; click **Start Wave** (or press `N`) early for up to +10 bonus Blood (+15 on Wave 1).
- **Targeting priorities** per tower: `First` / `Strongest` / `Weakest` / `Disruptor` (prioritizes aura-bearers, then furthest along the road).

### Towers (7 families × Lv.1 → Lv.2 → Branch 3A / 3B)

| Tower | Role | Lv.3 Branch A | Lv.3 Branch B |
| :--- | :--- | :--- | :--- |
| **Sanguine Spire** (60) | Single-target blood bolts | **Crimson Impale** — armor-piercing ruby lance, +25% vs armored & aura-bearers | **Bat Roost** — 3 homing bats per volley + Bleed |
| **Blood Boil Cauldron** (75) | Lobbed splash | **Boiling Miasma** — leaves an armor-ignoring 22 dmg/s pool for 4s | **Clotting Tar** — 45% slow for 3s + 0.45s centre snare |
| **Mesmerizing Obelisk** (65) | Support aura | **Blood Tithe Monolith** — +30% damage amp, +40% kill Blood in aura | **Coven Beacon** — +25% ally attack speed, immunity to Holy Aura slows & tower-disabling bolts |
| **Crimson Ray** (85) | Continuous ramping laser beam | **Eclipse Ray** — wide armor-piercing line beam that pierces everything, melts armor & ignites | **Prism of Ruin** — 3 simultaneous beams with critical strikes |
| **Stormfang Coil** (95) | Chain lightning | **Tempest Coil** — 5 extra jumps with stun chance | **Gore Arc** — critical-hit arcs that cause Bleed |
| **Bone Ballista** (100) | Ultra-long-range sniper (armor-piercing); its turret tracks and snaps toward targets | **Harpoon Ballista** — pierces 3, roots 1.4s and drags foes 0.9u back down the road | **Repeater Ballista** — 4-bolt burst with crits, +20% vs armored |
| **Bloodflame Furnace** (70) | Short-range cone incinerator | **Infernal Furnace** — melts 6 armor & heavy burn | **Gloom Censer** — choking ash slows and burns |

Each tower shows a live dossier: DPS / ramp / chains / pierce, next-level deltas with percentages, branch cards, status chips (Disabled, Holy Aura slow, Beacon boost, beam ramp meter), kills and sell value. The Crimson Ray's beams are drawn as arcane ribbons of runes, shimmer and drifting motes rather than blinding white lances.

### Cozy Village Civic Buildings (3 fixed plots, Lv.1 → Lv.2)

- **Blood Winery** (80 / 120): +25 / +55 Blood per wave; +10% / +20% Blood from all kills.
- **Gloom-Lantern Apothecary** (70 / 105): +15 / +35 Blood per wave; repairs +2 / +4 Gate HP after each wave.
- **Village Belfry** (75 / 110): +15 / +35 Blood per wave; −15% / −25% active spell cooldowns.

### Active Vampire Spells (zero Blood cost, independent cooldowns, 4 slots)

**Starter spells**
- **Blood Mist** `[1]` — 20s cooldown, 3.2u radius for 5s. Slows humans 50% and silences **all** enemy auras, wards, rallies, healing, smites, summons and disabling bolts.
- **Crimson Swoop** `[2]` — 35s cooldown, 5.0u × 2.6u crescent. 85 armor-piercing damage; executes enemies left below 15% max HP for +5 bonus Blood each.
- **Blood Nova** `[3]` — 45s cooldown, 3.6u radius. 140 armor-piercing damage, stuns non-boss enemies for 1.2s and ignites them for 10 dmg/s over 3s.
- **Blood Moon** `[4]` — 60s cooldown, global for 8s. All towers gain +40% attack speed, humans are slowed 20%, and every kill grants +25% Blood. Casts instantly.

**Forbidden spells (unlock in the Codex Grimoire)** — *Carrion Flock*, *Crimson Meteor*, *Sanguine Pact*, *Umbral Veil* (see table above). Any 4 unlocked spells can be equipped in the 4 slots.

### Humans (12 enemy types + Veteran / Elite champions)

| Enemy | Role | Notes |
| :--- | :--- | :--- |
| **Peasant Militia** | Baseline swarm | Cheap, numerous, hopeful. |
| **Torchbearer** | Fast sprinter | Race down un-slowed corners; rewards slows & splash. |
| **Silver-Clad Knight** | Heavy armor | Flat armor 10; DoTs and armor-piercing attacks carve through. |
| **Witch Hunter** | Aura disruptor | Holy Aura slows nearby towers 35% and heals humans 8 HP/s. Silenced by Blood Mist/Flock; blocked by Coven Beacon & Veil. |
| **Hunter Crossbowman** | Tower saboteur | Periodically fires a heavy bolt that disables the nearest tower for 1.8s. |
| **Flagellant Zealot** | Death-burst support | Fast; on death heals nearby humans 8% max HP (bosses capped at 1%) and hastens them +30% for 2s. |
| **War Chaplain** | Ward aura | Grants humans within 3.6u +6 armor and 50% slow resistance. Silenced by Blood Mist/Flock. |
| **Templar Paladin** | Shielded elite | 14 armor; a holy shield absorbs 35% of his HP and recharges after 5s without damage. |
| **Siege Battering Ram** | Armored juggernaut | 16 armor, root/stun/pull immune, 10 gate damage, 70 Blood. |
| **Crusader Marshal** | **MINIBOSS · Wave 5** | Gold-plated champion with a warhammer and banner. Every 6.5s sounds a **Rally** (3.6u): heals humans 4% max HP (bosses capped at 1%) and hastens them +25% for 2.5s. Silenced by Blood Mist/Flock. |
| **Grand Inquisitor** | **BOSS · Waves 10 & 15** | 1,800 base HP. 45% tower slow aura, 14 HP/s heal aura, smites a tower offline for 2.4s every 6.5s. Wave 15 sends **two**. |
| **Dawnbringer Seraph** | **APOCALYPTIC BOSS · Wave 20** | 3,880 base HP + 18% regenerating shield, towering winged seraph with a blazing halo. 7u aura slows towers 50% (hastened to 60% when enraged) and heals 18 HP/s; smites **two** towers every 5.5s; summons two Zealots every 10s (max 12). At 50% HP it ignites into **DAYBREAK**: +30% speed, stronger aura, faster smites & summons. Wave 20 fields it **alongside two Grand Inquisitors**. Blood Mist/Flock silences everything it does. |

**Champions:** any enemy (except bosses/minibosses) can spawn as a **Veteran** (later waves, gold trim: +35% HP, +1 armor, +15% Blood, larger) or an **Elite** (difficulty-driven, violet trim: +80% HP, +3 armor, +8% speed, +30% Blood, larger). Elites award bonus Essence.

### The 20-Wave Campaign — each map plays its own length

A single escalating 20-wave table; each battlefield ends at its own final wave:

| Map | Waves | Boss waves |
| :--- | :---: | :--- |
| Lantern Hollow | **10** | Wave 5: Crusader Marshal · Wave 10: Grand Inquisitor |
| The Sunken Bridge | **12** | Wave 5: Crusader Marshal · Wave 10: Grand Inquisitor (finale wave 12) |
| Moonlit Crossroads | **15** | Wave 5: Crusader Marshal · Wave 10: Grand Inquisitor · Wave 15: **two Grand Inquisitors** (finale) |
| Emberfall Quarry | **18** | Wave 5: Crusader Marshal · Wave 10: Grand Inquisitor · Wave 15: two Grand Inquisitors (finale wave 18) |
| The Drowned Abbey | **20** | Wave 5: Crusader Marshal · Wave 10: Grand Inquisitor · Wave 15: two Grand Inquisitors · **Wave 20 (finale): Dawnbringer Seraph + two Grand Inquisitors** |

Waves 11–19 escalate with combined-arms crusades — paladin walls, triple Siege Rams, chaplain choirs, veteran champions (Wave 19) — before Daybreak. The warcamp visibly rises from a scouting tent camp (waves 1–3) to a timber **Siege Outpost** (4–7) and a spiked **Crusade Fortress** (8+), and stages representative formations of the next wave outside its gate between waves.

## The Five Maps

Every village is now a **walled fortress connected to the village gate**: crenellated stone ramparts with arrow slits, buttresses, banners, braziers and corner towers wrap each village (with a low camera-friendly parapet on the near side and a paved courtyard inside). HUD boss cards stack multiple boss bars and show shield segments, "MINIBOSS" tags and the fiery DAYBREAK enrage state.

1. **Lantern Hollow** *(Introductory, ×1.0, forest · fireflies)* — enlarged sweeping S-curve through a moonlit clearing; 15 tower plots, 3 civic plots, 7 cottages, 111 props, **10 waves**.
2. **The Sunken Bridge** *(Tactical, ×1.08, ravine · mist)* — two parallel ridge roads split every wave, separated by a glowing abyssal ravine, merging across the old stone bridge; 16 plots, **12 waves**.
3. **Moonlit Crossroads** *(Expert, ×1.15, crossroads · leaves)* — the west highway carries the heavy host while Torchbearers, Zealots, Militia and Crossbowmen sprint the short rocky flank around the ruined shrine; 18 plots, **15 waves**.
4. **Emberfall Quarry** *(Advanced, ×1.22, quarry · embers)* — upper quarry road and lower cutting wind around a molten ember fissure and lava pool crossed by stone bridges; 18 plots, **18 waves**. *Unlocks after conquering any earlier battlefield.*
5. **The Drowned Abbey** *(Nightmare, ×1.32, abbey · mist)* — three lanes (Nave, Cloister, Crypt) converge across a teal moat and canals; 19 plots, 145 props, **20 waves** ending in Daybreak. *Unlocks after conquering Emberfall Quarry.*

Records are tracked per map: cleared badges, difficulties cleared, best wave, best gate, best Essence and fastest victory time.

## Visual & Audio Pipeline

- **Models & animation:** 12 enemy figurines — including the gold-plated Crusader Marshal, the wheeled Siege Ram, the Grand Inquisitor and the colossal winged **Dawnbringer Seraph** (layered feather-blade wings, rotating sun-ray halo, blazing greatsword, radiant shield bubble and warm gold aura) — plus 7 tower families × 4 tiers = 28 tower models (with ballista turrets that track targets and recoil along their aim), 5 village gate damage states, 3 civic buildings × 2 levels + foundations, 3 warcamp tiers, 5 cottage variants (chapel, working windmill) and 32 prop kinds.
- **Maps:** theme-aware terrain, multi-ravine abyssal chasms with custom glow, multi-bridge decks, glowing ember seams, abbey courtyard inlays, walled village fortifications on all 5 maps, weather particles (fireflies, embers, leaves, mist, snow, ash) and 110–145 props per map.
- **VFX:** 3-band cel shading, Sobel ink outlines, HDR bloom; pooled particle systems; **arcane beam magic** (rune-scrolling tubes, translucent Eclipse veil ribbon, triple-hue Prism strands, emitter magic-circle sigils, drifting motes — bright but never blinding); jagged chain-lightning ribbons; flame cones; nova & meteor shockwaves; Carrion Flock bat vortex; Sanguine Pact blood-mote swirl; indigo Umbral Veil + crimson Blood Moon overlays; paladin/seraph shield bubbles; Seraph pillar-nova enrage & summon effects; typed death bursts and floating Blood/EXECUTE text.
- **Audio:** fully procedural Web Audio synth behind a compressor + generated convolution reverb. Adaptive ten-layer D-minor battle score driven by wave intensity, warcamp stage, boss presence and an extra apocalyptic Seraph layer (choir cluster, double-time brass ostinato, heavier war drums); title, victory and defeat themes; five ambience beds; and a dedicated sound for every tower, spell, enemy and UI action — including wings, comet, pact gong, veil shimmer, miniboss fanfare, Daybreak choir-shriek and summon bell.

## Debug & Developer Tools

- **`?editor=1`** — opens the floating **Map Coordinate Editor** after a map is loaded: *Add Path Waypoint*, *Place Tower Plot*, *Place Prop*, live world coordinates, **Copy Map JSON**.
- **`window.__crimson`** — QA bridge exposing `state`, `world`, `profile`, `startMap`, `advance(seconds)`, `build/upgrade/specialize`, `openRadialAtPlot`, `openTowerRadial`, `openVillageRadial`, `buySkill`, `grantEssence`, `unlockSpell`, `setSpellSlot`, `setDifficulty`, etc.
- In-game **Settings** tab: SFX & music volume, screen shake, damage numbers, range preview, reset profile (two-step confirm).

### Automated Checks

```bash
npm run qa              # 356 mechanical assertions (towers, enemies, bosses, spells, loadout, difficulty, meta, economy)
npm run maps:validate   # layout clearance / bounds / clutter validation for all 5 maps
npm run playtest        # headless AI clears all 5 maps (10/12/15/18/20 waves) on Story, Normal, full-Codex Veteran & Nightmare
npm run typecheck
npm run build
```

## Architecture Overview

```text
index.html · Play.bat · vite.config.ts · render.yaml · .gitignore
docs/UPGRADE_BRIEF.md, docs/UPGRADE_BRIEF_V2.md   Build contracts for the Studio Edition passes
src/
  main.ts                  Bootstrap, RAF + fixed 1/60 loop, input, event routing, audio/VFX hooks, lifecycle
  types.ts                 Shared domain types (7 towers, 12 enemies, 8 spells, 5 maps, difficulty, meta)
  data/
    palette.ts             Hades-inspired palette + HDR emissive multipliers
    balance.ts             Towers, branches, enemies (incl. bosses), spells, 20-wave table, per-map wave counts
    difficulty.ts          Presets, slider bounds, clamping, reward multiplier formula
    meta.ts                Codex skills (18 nodes), Forbidden Grimoire unlock costs, Essence formula
    maps.ts                5 declarative MapDesigns compiled from screen-aligned (h, v) ground space
  meta/profile.ts          Persistent profile: Essence, skills, spell unlocks, 4-slot loadout, records, settings
  sim/                     Pure deterministic simulation (no Three.js / DOM)
    gameState.ts           Match state, economy, discounts, loadout, build/upgrade/specialize/sell, stepSim
    enemySpawn.ts          Enemy construction, variants, boss/miniboss spawn events, spawnEnemyAt
    combat.ts              Targeting, damage/armor/shield math, all towers, auras, DoTs, rally, smite, summons, enrage, veil/flock
    spells.ts              8 active spells + cooldown handling; spellScaling.ts potency formulas
    waveManager.ts         Spawn queue, density scaling, champion rolls, early bonuses, staging, payouts, per-map limits
    pathing.ts             Catmull-Rom lanes sampled into arc-length tables
  render/
    engine.ts              WebGL2 renderer, ortho camera, HDR EffectComposer, throttled shadows, lights
    cameraController.ts    Pan, smooth zoom, bounds clamp, recenter, damped shake
    shaders/               celMaterial, inkOutlinePass, vfxShaders (arcane beams, veils, lightning, flock vortex, sigils…)
    meshFactory.ts         Per-world MeshKit + builders for every figurine, tower, boss, building, camp & prop
    mapRenderer.ts         Theme terrain, ravines, bridges, roads, props, walled village fortifications, gate, warcamp
    vfxManager.ts          Pooled beams/veils/sigils, particles, bats, projectiles, zones, weather, popups, overlays
    sceneSync.ts           WorldView: syncs sim state → transforms, animations, beams, shields, staging, showcase
  audio/sfx.ts             Procedural Web Audio: reverb bus, SFX library, adaptive music (10 layers), 5 ambience beds
  ui/
    styles.css             Gothic obsidian / gold / crimson UI
    icons.ts               77 inline SVG icons
    hud.ts                 Top bar, stacked boss/miniboss bars, buff chips, dynamic 4-slot spell bar, toasts, wave roster
    radialMenu.ts          3D-projected build ring (7 sigils), tower dossier / branches, village cards
    overlays.ts            Title shell: difficulty & custom sliders, 5-map select, settings, end summary
    skillTree.ts           Codex Sanguinis skill tree + Forbidden Grimoire (unlock & slot swap)
    mapEditor.ts           ?editor=1 coordinate helper + JSON export
tools/                     QA, layout validator and headless playtest scripts (tsx)
```

### Engineering Notes

- **Fixed timestep:** `FIXED_DT = 1/60`; incoming frame `dt` is clamped to `0.1s`; speeds `0` (pause), `1×`, `2×`; camera and UI stay responsive while paused.
- **Pure-code asset pipeline:** zero external fonts, images, models or audio. Icons are inline SVG, audio is synthesized, every object is built from Three.js primitives.
- **Lifecycle hygiene:** each `WorldView` owns a `MeshKit` that caches and disposes all geometries/materials, plus its VFX pools, lights and DOM nodes. GPU memory stays flat across repeated map switches.
- **Performance:** shadows refresh on a throttled cadence, VFX use fixed pools with zero per-frame allocations, and the particle budget is capped so late-game waves stay smooth.
- **Camera & framing:** all maps are authored in screen-aligned `(h, v)` ground space and rendered as a horizontal isometric tabletop from a 45° / −38° orthographic camera.
