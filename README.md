# Crimson Hearth — Studio Edition

*A pure-code 2.5D isometric gothic tower defense game.* You command a vampire faction defending a cozy, lantern-lit village gate against ten waves of encroaching human hunters pouring out of an escalating warcamp — culminating in the Grand Inquisitor's crusade.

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

`.gitignore` excludes `node_modules/` and `dist/`, so the repo stays small.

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
| **`1` / `2` / `3` / `4`** | Arm **Blood Mist** / **Crimson Swoop** / **Blood Nova**, or cast **Blood Moon** instantly |
| **`M`** | Mute / unmute procedural audio |

Hover the **warcamp** or the **Start Wave** panel between waves to preview the upcoming roster. Hover any tower in the build ring to preview its range ring and a full stat sheet.

## The Codex Sanguinis (Metaprogression)

Every run — victory **or** defeat — earns **Essence** based on waves cleared, kills, elites, bosses, gate integrity and the chosen difficulty. Spend Essence between maps in the **Codex Sanguinis**, a permanent 3-branch, 18-node (45-rank) skill tree:

- **Warlord** — tower damage, attack speed, range, critical strikes, armor pierce, upgrade discounts.
- **Sanguine** — starting Blood, kill Blood, civic building discounts & income, build discounts, extra sell refund.
- **Covenant** — maximum Gate HP, Gate repair per wave, spell cooldown reduction, spell power, Blood Moon duration, execute threshold, Essence gain.

Skills apply to every future run on every map. Progress, Essence, skill ranks, records and settings persist in `localStorage` (`crimson-hearth-profile-v2`).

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
| **Bone Ballista** (100) | Ultra-long-range sniper (armor-piercing) | **Harpoon Ballista** — pierces 3, roots 1.4s and drags foes 0.9u back down the road | **Repeater Ballista** — 4-bolt burst with crits, +20% vs armored |
| **Bloodflame Furnace** (70) | Short-range cone incinerator | **Infernal Furnace** — melts 6 armor & heavy burn | **Gloom Censer** — choking ash slows and burns |

Each tower shows a live dossier: DPS / ramp / chains / pierce, next-level deltas with percentages, branch cards, status chips (Disabled, Holy Aura slow, Beacon boost, beam ramp meter), kills and sell value.

### Cozy Village Civic Buildings (3 fixed plots, Lv.1 → Lv.2)

- **Blood Winery** (80 / 120): +25 / +55 Blood per wave; +10% / +20% Blood from all kills.
- **Gloom-Lantern Apothecary** (70 / 105): +15 / +35 Blood per wave; repairs +2 / +4 Gate HP after each wave.
- **Village Belfry** (75 / 110): +15 / +35 Blood per wave; −15% / −25% active spell cooldowns.

### Active Vampire Spells (zero Blood cost, independent cooldowns)

- **Blood Mist** `[1]` — 20s cooldown, 3.2u radius for 5s. Slows humans 50% and silences **all** enemy auras, wards, healing, smites and disabling bolts.
- **Crimson Swoop** `[2]` — 35s cooldown, 5.0u × 2.6u crescent. 85 armor-piercing damage; executes enemies left below 15% max HP for +5 bonus Blood each.
- **Blood Nova** `[3]` — 45s cooldown, 3.6u radius. 140 armor-piercing damage, stuns non-boss enemies for 1.2s and ignites them for 10 dmg/s over 3s.
- **Blood Moon** `[4]` — 60s cooldown, global for 8s. All towers gain +40% attack speed, humans are slowed 20%, and every kill grants +25% Blood. Casts instantly.

### Humans (10 enemy types + Veteran / Elite champions)

| Enemy | Role | Notes |
| :--- | :--- | :--- |
| **Peasant Militia** | Baseline swarm | Cheap, numerous, hopeful. |
| **Torchbearer** | Fast sprinter | Race down un-slowed corners; rewards slows & splash. |
| **Silver-Clad Knight** | Heavy armor | Flat armor 10; DoTs and armor-piercing attacks carve through. |
| **Witch Hunter** | Aura disruptor | Holy Aura slows nearby towers 35% and heals humans 8 HP/s. Silenced by Blood Mist; blocked by Coven Beacon. |
| **Hunter Crossbowman** | Tower saboteur | Periodically fires a heavy bolt that disables the nearest tower for 1.8s. |
| **Flagellant Zealot** | Death-burst support | Fast; on death heals nearby humans 8% max HP and hastens them +30% for 2s. |
| **War Chaplain** | Ward aura | Grants humans within 3.6u +6 armor and 50% slow resistance. Silenced by Blood Mist. |
| **Templar Paladin** | Shielded elite | 14 armor; a holy shield absorbs 35% of his HP and recharges after 5s without damage. |
| **Siege Battering Ram** | Armored juggernaut | 16 armor, root/stun/pull immune, 10 gate damage, 70 Blood. |
| **Grand Inquisitor** | Boss · wave 10 | 45% tower slow aura, 14 HP/s heal aura, smites a tower offline for 2.4s every 6.5s. Blood Mist silences everything he does. |

**Champions:** any enemy (except bosses) can spawn as a **Veteran** (later waves, gold trim: +35% HP, +1 armor, +15% Blood, larger) or an **Elite** (difficulty-driven, violet trim: +80% HP, +3 armor, +8% speed, +30% Blood, larger). Elites award bonus Essence.

### The Escalating Warcamp

A scouting tent camp (waves 1–3) raises into a timber **Siege Outpost** (waves 4–7) and finally a spiked **Crusade Fortress** with war pavilion and holy braziers (waves 8–10). Between waves, representative formations of the upcoming wave physically stage outside the camp gate.

## The Five Maps

1. **Lantern Hollow** *(Introductory, ×1.0, forest · fireflies)* — enlarged sweeping S-curve through a moonlit clearing; 15 tower plots, 3 civic plots, 7 cottages, 111 props.
2. **The Sunken Bridge** *(Tactical, ×1.08, ravine · mist)* — two parallel ridge roads split every wave, separated by a glowing abyssal ravine, merging across the old stone bridge; 16 plots.
3. **Moonlit Crossroads** *(Expert, ×1.15, crossroads · leaves)* — the west highway carries the heavy host while Torchbearers, Zealots, Militia and Crossbowmen sprint the short rocky flank around the ruined shrine; 18 plots.
4. **Emberfall Quarry** *(Advanced, ×1.22, quarry · embers)* — **new.** Upper quarry road and lower cutting wind around a molten ember fissure and lava pool crossed by stone bridges; 18 plots. *Unlocks after conquering any earlier battlefield.*
5. **The Drowned Abbey** *(Nightmare, ×1.32, abbey · mist)* — **new.** Three lanes (Nave, Cloister, Crypt) converge across a teal moat and canals; 19 plots, 145 props. *Unlocks after conquering Emberfall Quarry.*

Records are tracked per map: cleared badges, difficulties cleared, best wave, best gate, best Essence and fastest victory time.

## Visual & Audio Pipeline

- **Models & animation:** 10 enemy figurines (including the wheeled Siege Ram and the towering Grand Inquisitor), 7 tower families × 4 tiers = 28 tower models, 5 village gate damage states, 3 civic buildings × 2 levels + foundations, 3 warcamp tiers, 5 cottage variants (including a chapel and a working windmill) and 32 prop kinds (well, cart, stall, fountain, statue, arch, shrine, crystal, boat, coffin, bones, banners…). Everything animates: walk cycles, swinging censers, spinning wheels, aiming ballista heads, rotating lenses, pumping bellows, windmill sails and chapel bells.
- **Maps:** theme-aware terrain, multi-ravine abyssal chasms with custom glow, multi-bridge decks, glowing ember seams, abbey courtyard inlays, weather particles (fireflies, embers, leaves, mist, snow, ash) and 110–145 props per map.
- **VFX:** 3-band cel shading, Sobel ink outlines, HDR bloom; pooled particle system (900 particles), scrolling plasma beam strands (single, wide Eclipse line, triple Prism), jagged chain-lightning ribbons, flame cones, nova shockwaves, Blood Moon eclipse vignette, paladin shield bubbles, harpoon/tracer projectiles, typed death bursts, crit popups and floating Blood/EXECUTE text.
- **Audio:** fully procedural Web Audio synth behind a compressor + generated convolution reverb. Adaptive D-minor battle score in nine layers (drone, ostinato, bells, pads, drums, war toms, brass stabs, boss ostinato) driven by wave intensity, warcamp stage and boss presence; title, victory and defeat themes; five ambience beds (forest, ravine, crossroads, quarry, abbey); a dedicated sound for every tower, spell, enemy and UI action.

## Debug & Developer Tools

- **`?editor=1`** — opens the floating **Map Coordinate Editor** after a map is loaded: *Add Path Waypoint*, *Place Tower Plot*, *Place Prop*, live world coordinates, **Copy Map JSON**.
- **`window.__crimson`** — QA bridge exposing `state`, `world`, `profile`, `startMap`, `advance(seconds)`, `build/upgrade/specialize`, `openRadialAtPlot`, `openTowerRadial`, `openVillageRadial`, `buySkill`, `grantEssence`, `setDifficulty`, etc.
- In-game **Settings** tab: SFX & music volume, screen shake, damage numbers, range preview, reset profile (two-step confirm).

### Automated Checks

```bash
npm run qa              # 260 mechanical assertions (towers, enemies, spells, difficulty, meta, economy)
npm run maps:validate   # layout clearance / bounds / clutter validation for all 5 maps
npm run playtest        # headless AI playthrough of all 10 waves on all 5 maps (Story, Normal, full-Codex Veteran & Nightmare)
npm run typecheck
npm run build
```

## Architecture Overview

```text
index.html · Play.bat · vite.config.ts
docs/UPGRADE_BRIEF.md      Shared contract used to build the Studio Edition
src/
  main.ts                  Bootstrap, RAF + fixed 1/60 loop, input, event routing, audio/VFX hooks, lifecycle
  types.ts                 Shared domain types (7 towers, 10 enemies, 4 spells, 5 maps, difficulty, meta)
  data/
    palette.ts             Hades-inspired palette + HDR emissive multipliers
    balance.ts             Towers, branches, enemies, variants, civic buildings, spells, 10-wave curve
    difficulty.ts          Presets, slider bounds, clamping, reward multiplier formula
    meta.ts                Codex Sanguinis: 18 skill nodes, aggregation, Essence formula
    maps.ts                5 declarative MapDesigns compiled from screen-aligned (h, v) ground space
  meta/profile.ts          Persistent profile: Essence, skills, records, settings, map unlocks, run recording
  sim/                     Pure deterministic simulation (no Three.js / DOM)
    gameState.ts           Match state, economy, discounts, build/upgrade/specialize/sell, fixed stepSim
    combat.ts              Targeting, damage/armor/shield math, all 7 tower families, auras, DoTs, variants
    spells.ts              Cooldown tracking & the 4 active spells (with Codex spell scaling)
    spellScaling.ts        Spell power scaling helpers
    waveManager.ts         Spawn queue, density scaling, champion rolls, early bonuses, staging, payouts
    pathing.ts             Catmull-Rom lanes sampled into arc-length tables
  render/
    engine.ts              WebGL2 renderer, ortho camera, HDR EffectComposer, throttled shadows, lights
    cameraController.ts    Pan, smooth zoom, bounds clamp, recenter, damped shake
    shaders/
      celMaterial.ts       3-band toon + procedural stone/wood + Fresnel rim + HDR hit flash
      inkOutlinePass.ts    Depth + view-normal Sobel ink outline pass
      vfxShaders.ts        Beams, lightning, flame cones, shields, nova rings, moon sigil, weather, mist, aura…
    meshFactory.ts         Per-world MeshKit + builders for every figurine, tower, building, camp & prop
    mapRenderer.ts         Theme-aware terrain, ravines, bridges, roads, props, gate, warcamp, emitters
    vfxManager.ts          Pooled particles, beams, lightning, projectiles, zones, weather, popups, Blood Moon
    sceneSync.ts           WorldView: syncs sim state → transforms, animations, beams, staging, showcase
  audio/sfx.ts             Procedural Web Audio: reverb bus, SFX library, adaptive music, 5 ambience beds
  ui/
    styles.css             Gothic obsidian / gold / crimson UI
    icons.ts               69 inline SVG icons
    hud.ts                 Top bar, boss bar, Blood Moon chip, 4 spell medallions, toasts, wave roster
    radialMenu.ts          3D-projected build ring (7 sigils), tower dossier / branches, village cards
    overlays.ts            Title shell: difficulty & custom sliders, 5-map select, settings, end summary
    skillTree.ts           Codex Sanguinis skill tree view
    mapEditor.ts           ?editor=1 coordinate helper + JSON export
tools/                     QA, layout validator and headless playtest scripts (tsx)
```

### Engineering Notes

- **Fixed timestep:** `FIXED_DT = 1/60`; incoming frame `dt` is clamped to `0.1s`; speeds `0` (pause), `1×`, `2×`; camera and UI stay responsive while paused.
- **Pure-code asset pipeline:** zero external fonts, images, models or audio. Icons are inline SVG, audio is synthesized, every object is built from Three.js primitives.
- **Lifecycle hygiene:** each `WorldView` owns a `MeshKit` that caches and disposes all geometries/materials, plus its VFX pools, lights and DOM nodes. GPU memory stays flat across repeated map switches (verified across title ↔ all 5 maps).
- **Performance:** shadows refresh on a throttled cadence, VFX use fixed pools with zero per-frame allocations, and the particle budget is capped so late-game waves stay smooth.
- **Camera & framing:** all maps are authored in screen-aligned `(h, v)` ground space and rendered as a horizontal isometric tabletop from a 45° / −38° orthographic camera.
