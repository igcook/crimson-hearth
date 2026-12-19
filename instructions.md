# Project Specification: *Crimson Hearth* (Pure-Code 2.5D Isometric Tower Defense)

> **Purpose of this document:** Complete architectural, visual, mechanical, and milestone execution specification for an autonomous coding agent. Follow the milestones in strict order. Do not skip Milestone 1 (Look-Dev Sandbox) — proving the visual aesthetic early is mandatory.

---

## 1. High-Level Concept & Design Pillars

* **Premise:** A gothic role-reversal tower defense game. You command a **vampire faction** defending the gate of a **cozy, lantern-lit village** against waves of encroaching **human hunters**.
* **No Portals — Giant Escalating Warcamps:** Enemies do not spawn from floating portals. They march out of a massive, physically grounded **human warcamp** on the map edge that visibly upgrades from a scouting tent camp into a spiked crusade fortress across 10 waves. Between waves, upcoming enemy units physically muster outside the camp gate to telegraph the next threat.
* **Art Direction (*Hades*-Inspired Pure Code):** Achieve the unmistakable contrast and punch of *Hades* with **zero external art, 3D model, texture, or audio files**. Use **"Gothic Stylized Figurines"** — sharp, chunky low-poly silhouettes assembled from Three.js primitives, rendered through a stepped 3-band cel-shader, full-screen black comic ink outlines, crushed near-black shadows, muted cool-slate ground planes, and overdriven HDR emissive VFX.
* **Core Gameplay Loop:**
  * **3 Vampire Towers**, each upgrading `Lv. 1 -> Lv. 2 -> Branch 3A or 3B` (6 endgame specializations).
  * **4 Anti-Vampire Human Enemies** with distinct tactical counterplay.
  * **Blood Economy + Cozy Village Civic Buildings:** Spend Blood on front-line towers or invest in 3 civic plots behind the village gate that generate compounding wave income *and* unique utility perks.
  * **Active Cooldown Spells:** 2 zero-cost vampire spells on independent cooldowns aimed directly onto the battlefield.
  * **10 Waves across 3 Distinct Maps** with smooth pan & zoom orthographic camera controls.

---

## 2. Tech Stack & Strict Engineering Constraints

* **Runtime / Build:** TypeScript (`strict: true`), Three.js, Vite.
* **Renderer:** `THREE.WebGLRenderer` (WebGL2) + `EffectComposer` (`three/examples/jsm/postprocessing/...`) with custom GLSL shaders. *(Use WebGL2 + GLSL rather than WebGPU/TSL for universal browser stability and predictable custom post-processing.)*
* **UI Layer:** Pure HTML/CSS + inline SVG overlays controlled via modular TypeScript DOM modules (`src/ui/`). Do **not** add React, Tailwind, or heavy UI frameworks.
* **Audio:** 100% procedural Web Audio API synthesizer (`src/audio/sfx.ts`). Zero `.mp3`/`.wav` assets.
* **Zero External Assets Rule:** Do not fetch external textures, fonts, models, or audio from URLs. Everything must compile and run completely offline via `npm run dev` and `npm run build`.
* **Fixed-Timestep Simulation:**
  * Run game logic at a deterministic `FIXED_DT = 1 / 60` seconds with an accumulator (clamp incoming frame `dt` to `<= 0.1s` to prevent tab-switch spirals).
  * Support simulation speed multipliers: `0` (Paused), `1` (Normal), `2` (Fast-Forward). Camera pan/zoom and UI interactions must remain responsive while paused.
* **Clean Decoupling:** Keep core game rules, economy, wave state, and combat math cleanly separated from Three.js rendering and DOM HUD code so restarting a map or switching maps cleanly disposes all GPU geometries, materials, and event listeners with zero memory leaks.

---

## 3. Repository Structure

```text
crimson-hearth/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── instructions.md
└── src/
    ├── main.ts                     # Bootstrap, RAF loop, state transitions, ?editor=1 hook
    ├── types.ts                    # Shared domain types, enums, and state interfaces
    ├── data/
    │   ├── palette.ts              # Canonical Hades-inspired color & HDR energy constants
    │   ├── balance.ts              # Towers, branches, enemies, village buildings, spells, 10 waves
    │   └── maps.ts                 # 3 map definitions (paths, plots, village, warcamp, props)
    ├── sim/
    │   ├── gameState.ts            # Central mutable match state, Blood, Gate HP, Wave state
    │   ├── pathing.ts              # CatmullRomCurve3 sampling, arc-length movement, lane helpers
    │   ├── combat.ts               # Targeting rules, damage/armor calc, DoTs, slows, Witch Hunter aura
    │   ├── spells.ts               # Cooldown tracking, Blood Mist & Crimson Swoop execution
    │   └── waveManager.ts          # Pre-wave staging generation, wave spawning, warcamp stage progression
    ├── render/
    │   ├── engine.ts               # WebGLRenderer, EffectComposer, OrthographicCamera, resize
    │   ├── cameraController.ts     # Pan (WASD/Arrows/RMB/MMB), smooth zoom, bounds clamping, shake
    │   ├── shaders/
    │   │   ├── celMaterial.ts      # Stepped 3-band toon + world-space procedural stone/wood noise + hitFlash
    │   │   ├── inkOutlinePass.ts   # Full-screen depth + normal Sobel edge-detection ShaderPass
    │   │   └── vfxShaders.ts       # Crimson Swoop slash ribbon, Blood Mist fog, Holy Aura rune, Banner wind, Cauldron boil
    │   ├── meshFactory.ts          # Pure-code 3D primitive builders for all units, towers, village & warcamp stages
    │   ├── mapRenderer.ts          # Generates terrain slab, carved stone roads, bridges, props, fixed plot plinths
    │   ├── vfxManager.ts           # Pooled projectiles, slash ribbons, ground zones, particle bursts, floating damage/blood
    │   └── sceneSync.ts            # Syncs sim state -> Three.js transforms, procedural walk hops, recoil, staging units
    ├── audio/
    │   └── sfx.ts                  # Procedural Web Audio API sound effects + mute/volume controls
    └── ui/
        ├── styles.css              # Gothic obsidian/gold/crimson HUD styling
        ├── icons.ts                # Inline SVG string generators for towers, spells, stats, village buildings
        ├── hud.ts                  # Top bar (Blood, Gate HP, Wave, Speed/Pause), Spell bar, Start Wave CTA
        ├── radialMenu.ts           # 3D-projected radial build/upgrade/sell/targeting ring on tower & village plots
        ├── overlays.ts             # Title/Map Select screen, Victory/Defeat modal, tooltips, warcamp hover card
        └── mapEditor.ts            # Debug overlay activated via ?editor=1 to click-author and export map JSON
```

---

## 4. Visual Direction & Shader Specifications (*Hades* Pure-Code Pipeline)

### 4.1 Color Palette & Contrast Discipline (`src/data/palette.ts`)

*Hades* readability comes from keeping the **ground and architecture dark, cool, and desaturated** so **emissive combat VFX and cozy village light pop violently**.

| Category | Hex / Linear Value | Emissive Intensity | Usage |
| :--- | :--- | :--- | :--- |
| **Abyss Shadow / Void** | `#090910` | `0.0` | Background clear color, crushed shadow tint, ink outline color |
| **Dark Flagstone Ground** | `#232736` | `0.0` | Base terrain slab and stone surfaces |
| **Cobble Road** | `#323646` | `0.0` | Enemy marching paths (distinct value separation from ground) |
| **Obsidian Tower Stone** | `#1B1B26` | `0.0` | Vampire tower plinths and spires |
| **Cozy Village Warmth** | `#FFB347` / `#FF8C24` | `1.8 – 2.4` | Village lanterns, cottage windows, warm gate spill light |
| **Vampire Crimson (Primary)** | `#FF1E42` | `2.2 – 3.2` | Blood lances, crystals, Crimson Swoop, boiling miasma |
| **Clotting Violet (Branch 3B)** | `#A832FF` | `2.0` | Clotting Tar cauldron pools and snares |
| **Coven Gold (Support)** | `#FFD166` | `1.8` | Coven Beacon cleanse beam, HUD borders |
| **Torchbearer Flame** | `#FF6A00` | `2.8` | Torch tips, warcamp campfires, braziers |
| **Witch Hunter Holy Aura** | `#FFF0A8` | `2.0` | Rotating ground rune ring, censer glow |
| **Silver Knight Armor** | `#D6E2F0` | `0.2` | High-contrast pale metallic silhouette |
| **Hit Flash** | `#FFFFFF` | `3.5` | 80ms solid white flash on damaged enemies |

### 4.2 Orthographic Camera & Lighting Rig (`src/render/engine.ts`, `cameraController.ts`)

* **Camera:** `THREE.OrthographicCamera` positioned at a classic dimetric angle: yaw `45°` (`Math.PI / 4`), pitch `-35.264°` (true isometric) or `-38°` (slightly steeper for clearer TD lane readability).
* **Frustum & Zoom:** Base frustum height `28` world units; zoom clamps between `14` (close-up chaos) and `44` (full battlefield overview). Smooth exponential damping (`lerp` factor `1 - Math.exp(-10 * dt)`).
* **Pan Controls:**
  * `WASD` or Arrow Keys.
  * Right-mouse drag or Middle-mouse drag projected cleanly onto the `Y = 0` ground plane so dragging feels 1:1 with the terrain.
  * Clamp camera target `(x, z)` strictly within each map's playable bounding box.
  * `R` key smoothly recenters camera between warcamp and village gate.
* **Lighting:**
  * 1 crisp `DirectionalLight` (cool moonlit tint `#B8C8FF`, intensity `1.6`) casting sharp shadows (`2048x2048` shadow map, tight orthographic shadow frustum matching the map).
  * Subtle `HemisphereLight` (sky `#3B4466`, ground `#120E18`, intensity `0.55`).
  * Local `PointLight` pools (warm amber `#FF9E3D` at the village gate & upgraded cottages; fiery orange `#FF5511` at warcamp bonfires; optional pooled lights on Torchbearers, capped to avoid shader uniform overflow).

### 4.3 Post-Processing Pipeline (`EffectComposer`)

Render passes in exact order:
1. **`RenderPass`:** Main scene rendered to an HDR `HalfFloatType` render target.
2. **`InkOutlinePass` (Custom `ShaderPass`):**
   * Pre-render scene depth (`DepthTexture`) and view-space normals (`MeshNormalMaterial` override into a secondary `WebGLRenderTarget` each frame, excluding transparent VFX meshes).
   * Run a 3x3 Sobel or 4-tap Roberts Cross filter on both depth and normal buffers.
   * Where depth discontinuity `> depthThreshold` OR normal dot-product difference `> normalThreshold`, darken pixel toward `#08070D` (near-black ink).
   * Keep line thickness crisp (`1.0 – 1.5px`) so silhouettes and stone/roof facets pop cleanly at every zoom level.
3. **`UnrealBloomPass`:**
   * `threshold: 1.05` (CRITICAL: only HDR emissive materials > 1.05 bloom; regular shaded stone/armor stays crisp and razor-sharp).
   * `strength: 0.65`, `radius: 0.35`.
4. **`OutputPass`:** ACES Filmic tone mapping (`renderer.toneMapping = THREE.ACESFilmicToneMapping`, `exposure = 1.05`) + sRGB conversion.

### 4.4 Custom Shaders (`src/render/shaders/`)

1. **Stepped Cel + Procedural Surface Shader (`celMaterial.ts`):**
   * Custom `MeshStandardMaterial` extension via `onBeforeCompile` OR clean custom `ShaderMaterial` supporting directional shadow map reception.
   * Quantize `N dot L` into **3 crisp tonal bands**:
     * Lit band (`> 0.55`): `1.0`
     * Midtone band (`0.15 – 0.55`): `0.58`
     * Crushed Shadow band (`< 0.15`): `0.16` tinted slightly indigo/charcoal (`#10111C`) for authentic *Hades* shadow depth.
   * Add crisp **Fresnel rim lighting** (`pow(1.0 - max(dot(N, V), 0.0), 3.0)`) tinted per material (e.g., pale silver on Knights, subtle crimson on Vampire towers).
   * Optional **World-Space Procedural Pattern** flag:
     * `PATTERN_STONE`: 2D Voronoi/grid flagstone cracks in `worldPos.xz` to break up flat terrain and roads.
     * `PATTERN_WOOD`: Stretched value noise grain for warcamp palisades and village roofs.
   * Uniform `uHitFlash` (`0.0 -> 1.0`): overrides diffuse/emissive to pure white for 80ms when a unit takes damage.
2. **VFX Shaders (`vfxShaders.ts`):**
   * `crimsonSlash`: Curved arc ribbon mesh whose alpha dissolves along `uv.x` using noise + smoothstep sweep driven by `uProgress (0..1)`, bright white core fading to HDR crimson edge.
   * `groundMist`: Scrolling dual-octave simplex noise on a circular ground quad with soft radial edge falloff (`Blood Mist` and `Boiling Miasma`).
   * `holyAura`: Procedural polar-coordinate rotating geometric ring with 8 radial rune ticks projected flat at `y = 0.06` under every Witch Hunter.
   * `bannerWind`: Vertex shader applying sine-wave displacement along local X/Z weighted by `1.0 - uv.y` so warcamp and village flags flutter continuously.
   * `cauldronBoil`: Animated Voronoi bubbling surface for the Blood Boil Cauldron.

---

## 5. Pure-Code Procedural Geometry Blueprints (`src/render/meshFactory.ts`)

Reuse shared `BufferGeometry` and `Material` instances aggressively. Every figurine must sit cleanly on `y = 0` with a flat dark elliptical ground shadow disc (`y = 0.02`) underneath so units feel anchored to the stone road.

### 5.1 The 4 Human Enemies

| Enemy | Procedural Geometry Recipe | Procedural Animation |
| :--- | :--- | :--- |
| **Peasant Militia** | Tapered dark brown cloak cone (`CylinderGeometry` top `0.12`, bottom `0.34`, height `0.75`), skin/pale sphere head (`r=0.16`), angled wooden shaft + 3-prong pitchfork tine group held on right side. | Quick rhythmic hop (`y = abs(sin(t * 11)) * 0.12`) + slight side-to-side waddle roll (`sin(t * 11) * 0.14`). |
| **Torchbearer** | Forward-leaning (`+0.18 rad` pitch) slim rust-red coat cone, sphere head with scarf ring, outstretched right arm holding a wooden torch topped with a rotating emissive neon-orange octahedron flame (`emissiveIntensity: 2.8`). | Fast bouncy sprint (`t * 16`), continuous orange spark particles emitted from torch tip. |
| **Silver-Clad Knight** | Broad beveled box torso (`0.55 x 0.65 x 0.36`), pauldrons (2 half-spheres), crested cylinder helmet with dark visor slit, oversized hexagonal silver tower shield (`ExtrudeGeometry` or 6-sided cylinder slice) on left, broadsword on right. | Heavy slower stomp (`t * 7`) with tiny dust ring puff at footstep trough; strong silver Fresnel rim light. |
| **Witch Hunter** | Tall charcoal greatcoat cone (`height 1.05`), wide-brimmed dark conical hat (`CylinderGeometry` brim disc + sharp cone crown), hanging golden emissive censer (`OctahedronGeometry`) swinging from a short rod, plus flat rotating `holyAura` ground quad (`radius = auraRadius`). | Smooth eerie gliding stride (minimal vertical bob, gentle torso sway); swinging censer pendulum (`sin(t * 5)`). |

### 5.2 The 3 Vampire Towers (Lv. 1 -> Lv. 2 -> Branch 3A / 3B)

All towers sit on a shared octagonal obsidian base plinth (`radius 0.85`, height `0.25`) that slots cleanly into fixed build plots.

| Tower | Lv. 1 -> Lv. 2 Base Silhouette | Branch 3A Visual Upgrade | Branch 3B Visual Upgrade |
| :--- | :--- | :--- | :--- |
| **Sanguine Spire** | Fluted dark stone obelisk topped with a hovering, rotating HDR crimson crystal (`OctahedronGeometry`). Lv. 2 adds 2 floating outer ring shards and taller spire ribs. | **Crimson Impale:** Twin tall curved obsidian blades frame an elongated vertical ruby lance core; sharp recoil kickback on fire. | **Bat Roost:** Crown widens into a gothic belfry cage with 3–5 miniature procedural low-poly bats orbiting continuously around the spire top. |
| **Blood Boil Cauldron** | 3 angled black iron tripod legs suspending a wide hemispherical iron bowl filled with a glowing `cauldronBoil` liquid disc. Lv. 2 adds glowing crimson rune rivets around the rim. | **Boiling Miasma:** Liquid glows intense scarlet-orange; 3 brass chimney vents around the rim spout rising crimson mist particles. | **Clotting Tar:** Liquid turns thick glowing violet-black; jagged obsidian stalagmite spikes sprout around the tripod base. |
| **Mesmerizing Obelisk** | 3 stacked floating trapezoidal stone monolith blocks rotating in alternating directions above a rune-etched plinth. Lv. 2 adds glowing crimson veins between blocks. | **Blood Tithe Monolith:** 4 floating crimson chalices orbit the monolith; glowing blood-red tether pulses toward nearby dying enemies. | **Coven Beacon:** Top crowns with an ornate golden-crimson sun/eclipse ring projecting a vertical soft beam and pulsing protective gold aura rings across adjacent towers. |

### 5.3 Cozy Village Gate, Civic Buildings & Escalating Warcamp

* **Village Gate (Defendable Objective):**
  * Twin stout stone gatehouse towers framing a warm arched wooden double-door (`#5A3825`) reinforced with dark iron bands.
  * Two swinging warm-amber wrought-iron lanterns (`PointLight` + emissive amber glass cubes) casting cozy orange light onto the final stretch of road.
  * **Damage Visual Feedback:** At `< 60%` HP, gate cracks glow dimly and one lantern flickers; at `< 25%` HP, doors tilt inward slightly and sparks/wood splinters emit on impact.
* **Cozy Village Backdrop & 3 Civic Plots:**
  * Non-interactive decorative cottages behind the gate with steep pitched slate roofs (`Prism` / 4-sided cone), warm glowing amber window panes, stone chimneys emitting gentle white smoke puffs, and warm cobbled courtyard.
  * **3 Interactive Civic Plots** inside/alongside the village wall, starting as clear lantern-lit foundation pads that visibly construct and upgrade:
    1. **Blood Winery:** Barrel cellar + steep vine-draped roof + glowing ruby press vat (Lv. 2 adds wine tower & crimson banners).
    2. **Gloom-Lantern Apothecary:** Curved bay-window cottage + glowing warm-emerald/amber herb greenhouse & hanging lantern sign (Lv. 2 adds alchemical chimney & brighter lantern arch).
    3. **Village Belfry:** Tall gothic wooden-and-stone clock/bell tower with a visible swinging bronze bell (Lv. 2 adds pointed iron spire & glowing gold belfry windows).
* **3-Stage Escalating Human Warcamp:**
  * Built inside a dedicated camp compound at the start of the road(s) with three toggleable/additive architectural tiers triggered automatically by wave number:
    * **Stage 1 (Waves 1–3 — Scouting Camp):** 3–4 sharp canvas prism tents (`#C8BCA6` with dark ink seams), a central roaring campfire with log ring, scattered supply crates, and short angled wooden stakes.
    * **Stage 2 (Waves 4–7 — Siege Outpost):** Full timber log palisade wall with an open fortified gatehouse, 2 corner watchtowers, fluttering red-and-gold `bannerWind` flags, and smoking field forge.
    * **Stage 3 (Waves 8–10 — Crusade Fortress):** Tall spiked dark-iron barricade extensions, grand cathedral-peaked war pavilion with gold trim, glowing holy braziers flanking the gate, and parked wooden siege scaffolding.
  * **Diegetic Pre-Wave Staging Area:** Directly outside the warcamp gate (just ahead of `t = 0.0` on the road), spawn miniature idle formations of the exact enemy types scheduled for the *next* wave during the inter-wave build phase (capped at ~10–14 representative figurines arranged neatly in rows). When the player starts the wave, those staged formations march out or transition cleanly into the active wave spawns.

---

## 6. Complete Gameplay Mechanics & Balance Specification (`src/data/balance.ts`)

Implement all numbers in `src/data/balance.ts` using strict TypeScript interfaces so tuning requires editing only one file.

### 6.1 Core Rules & Economy

* **Starting Blood:** `160`
* **Gate Max HP:** `20`
* **Sell Refund:** `75%` of total Blood invested in that tower (rounded down).
* **Early Wave Start Bonus:** Players may click **Start Wave** immediately during the inter-wave countdown (or press `N`) to receive `+10` bonus Blood (scaled by remaining prep timer, or flat `+15` during inter-wave idle). On Wave 1, the game waits indefinitely until the player clicks **Start Wave** so they can inspect the map and place initial defenses without panic.
* **Tower Targeting Priority (Configurable per built tower via radial menu):**
  * `FIRST` (default — highest path progress `t`)
  * `STRONGEST` (highest current HP; breaks ties by highest `t`)
  * `WEAKEST` (lowest current HP)
  * `DISRUPTOR` (prioritizes Witch Hunters first, then `FIRST`)

### 6.2 Enemy Roster Stats

| ID | Name | Max HP | Move Speed (u/s) | Flat Armor | Gate Damage | Blood Reward | Special Behavior |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `militia` | Peasant Militia | `55` | `2.3` | `0` | `1` | `8` | Baseline swarm; spawns in tight clusters. |
| `torchbearer` | Torchbearer | `45` | `3.85` | `0` | `1` | `10` | Fast sprinter; bursts through un-slowed corners. |
| `knight` | Silver-Clad Knight | `240` | `1.55` | `10` | `3` | `24` | **Silver Armor:** Reduces every incoming non-armor-piercing hit by `10` (minimum `2` damage). |
| `witch_hunter` | Witch Hunter | `175` | `1.95` | `4` | `2` | `28` | **Holy/Garlic Aura (`r = 4.8u`):** Reduces attack speed of vampire towers inside radius by `35%` (unless protected by Coven Beacon) AND heals nearby humans for `8 HP/s`. **Silenced** while standing in `Blood Mist`. |

*Note on Armor Formula:*
`finalDamage = isArmorPiercing ? rawDamage : Math.max(2, rawDamage - enemy.armor)`
Damage-over-time (`Bleed`, `Boiling Miasma`) bypasses flat armor at `50%` effectiveness or ignores flat armor directly (recommended: **DoT ignores flat armor** so Boiling Miasma and Bat Roost Bleed feel rewarding against Knights).

### 6.3 Tower Roster Stats (`Lv. 1 -> Lv. 2 -> Branch 3A / 3B`)

#### 1. Sanguine Spire (`spire`) — Single-Target Ranged DPS
* **Lv. 1:** Cost `60` | Damage `22` | Fire Rate `1.1/s` | Range `5.8u` | Projectile speed `18u/s`
* **Lv. 2:** Upgrade Cost `55` | Damage `34` | Fire Rate `1.25/s` | Range `6.3u`
* **Branch 3A — Crimson Impale:** Upgrade Cost `110` | Damage `115` (**Armor-Piercing**) | Fire Rate `0.55/s` | Range `7.8u` | Deals `+25%` bonus damage to Witch Hunters and Silver Knights. High-velocity glowing crimson lance beam/bolt.
* **Branch 3B — Bat Roost:** Upgrade Cost `105` | Fires `3` homing bats per volley (`16` dmg each, splits to up to 3 distinct targets in range) | Fire Rate `1.35/s` | Range `6.2u` | Applies **Bleed** (`8 dmg/s` for `3s`, refreshes duration).

#### 2. Blood Boil Cauldron (`cauldron`) — Lobbed AoE Splash
* **Lv. 1:** Cost `75` | Damage `26` | Fire Rate `0.55/s` | Range `5.0u` | Splash Radius `1.8u` | Parabolic lob (`flightTime 0.55s`)
* **Lv. 2:** Upgrade Cost `65` | Damage `40` | Fire Rate `0.62/s` | Range `5.4u` | Splash Radius `2.1u`
* **Branch 3A — Boiling Miasma:** Upgrade Cost `115` | Impact Damage `45` | Fire Rate `0.58/s` | Range `5.6u` | Splash `2.2u` | Leaves a glowing **Miasma Pool** (`r = 2.2u`, lasts `4.0s`) dealing `22 dmg/s` (ignores armor) to all enemies inside.
* **Branch 3B — Clotting Tar:** Upgrade Cost `110` | Impact Damage `36` | Fire Rate `0.65/s` | Range `5.8u` | Splash `2.5u` | Applies **45% Slow for 3.0s** + **0.45s Snare (root)** on direct impact center (`r = 1.2u`).

#### 3. Mesmerizing Obelisk (`obelisk`) — Support / Aura / Economy
* **Lv. 1:** Cost `65` | Aura Radius `4.2u` | Passive pulse every `0.5s`: Curses all enemies in range to take **`+15%` amplified damage** and move **`15%` slower**.
* **Lv. 2:** Upgrade Cost `60` | Aura Radius `4.8u` | Damage amp **`+22%`**, Slow **`20%`**.
* **Branch 3A — Blood Tithe Monolith:** Upgrade Cost `105` | Aura Radius `5.4u` | Damage amp **`+30%`**, Slow **`20%`**, AND any cursed enemy killed within range drops **`+40%` bonus Blood** (visual red soul/blood orb flies to the Blood counter).
* **Branch 3B — Coven Beacon:** Upgrade Cost `105` | Aura Radius `5.6u` | Boosts attack speed of all friendly towers within radius by **`+25%`**, **completely immunizes** those towers against Witch Hunter Holy Aura slows, and retains the `20%` enemy slow.

### 6.4 Cozy Village Civic Buildings (3 Fixed Plots Behind Gate)

Each civic plot can construct one specific village building (one of each on every map), up to `Lv. 2`. Income pays out automatically when a wave completes.

| Building | Lv. 1 Cost | Lv. 1 Income / Wave | Lv. 1 Civic Perk | Lv. 2 Cost | Lv. 2 Income / Wave | Lv. 2 Civic Perk |
| :--- | :---: | :---: | :--- | :---: | :---: | :--- |
| **Blood Winery** | `80` | `+25 Blood` | `+10%` Blood from all kills | `120` | `+55 Blood` | `+20%` Blood from all kills |
| **Gloom-Lantern Apothecary** | `70` | `+15 Blood` | Repairs `+2 Gate HP` after each wave | `105` | `+35 Blood` | Repairs `+4 Gate HP` after each wave |
| **Village Belfry** | `75` | `+15 Blood` | `-15%` Active Spell Cooldowns | `110` | `+35 Blood` | `-25%` Active Spell Cooldowns |

### 6.5 Active Vampire Spells (Zero Blood Cost)

* **Spell 1 (`[1]`): Blood Mist**
  * Base Cooldown: `20s`
  * Radius: `3.2u`, Duration: `5.0s`
  * Effect: Drops a swirling crimson fog patch at target ground point. Slows all humans inside by **`50%`** (stacks multiplicatively with tower slows, capped at `75%` max total slow) and **silences Witch Hunter Holy Auras & healing** while inside.
* **Spell 2 (`[2]`): Crimson Swoop**
  * Base Cooldown: `35s`
  * Area: Sweeping arc (`length 5.0u`, `width 2.6u`) aligned automatically tangent to the nearest road segment at cursor (or along cursor angle).
  * Effect: Plays an explosive *Hades*-style glowing crimson crescent slash shader + micro camera shake. Deals **`85` armor-piercing damage** to all enemies hit, and **instantly executes** any enemy remaining below **`15%` Max HP** (spawning an extra crimson burst + `+5` bonus Blood per execution).

### 6.6 10-Wave Escalation Curve

Apply a gentle per-map HP scale multiplier (`Map 1: 1.0x`, `Map 2: 1.08x`, `Map 3: 1.15x`) while keeping the 10-wave dramatic arc identical and memorable:

| Wave | Warcamp Stage | Wave Composition (Groups & Spacing) | Tactical Lesson |
| :---: | :---: | :--- | :--- |
| **1** | Stage 1 (Tents) | `8x Militia` (spacing `1.1s`) | First tower placement & cozy village read. |
| **2** | Stage 1 (Tents) | `10x Militia` + `4x Torchbearer` | Introduces fast sprinters; rewards AoE/slows. |
| **3** | Stage 1 (Tents) | `8x Militia` + `8x Torchbearer` (tight bursts) | Tests early Village Winery greed vs. tower upgrades. |
| **4** | **Stage 2 (Palisade)** | `6x Militia` + `2x Silver Knight` + `4x Militia` | Introduces heavy armor; warcamp visibly fortifies! |
| **5** | Stage 2 (Palisade) | `10x Torchbearer` + `3x Silver Knight` | Split-speed pressure (fast front, armored rear). |
| **6** | Stage 2 (Palisade) | `8x Militia` + `2x Witch Hunter` + `2x Silver Knight` | Introduces Holy Aura tower-slow & healing; rewards `Blood Mist` or `Coven Beacon`. |
| **7** | Stage 2 (Palisade) | `14x Torchbearer` + `3x Witch Hunter` + `8x Militia` | High tempo wave punishing poor AoE coverage. |
| **8** | **Stage 3 (Fortress)** | `5x Silver Knight` + `3x Witch Hunter` + `10x Militia` | Warcamp hits Crusade Fortress stage; heavy armored push. |
| **9** | Stage 3 (Fortress) | `16x Torchbearer` + `6x Silver Knight` + `4x Witch Hunter` | Multi-threat stress test for Branch 3A/3B synergies. |
| **10** | Stage 3 (Fortress) | **Grand Crusade Climax:** `12x Militia` vanguard -> `8x Silver Knight` + `5x Witch Hunter` core -> `14x Torchbearer` final dash | Full synergy climax; tests spell timing and killboxes. |

---

## 7. The 3 Maps & Built-In Coordinate Editor (`src/data/maps.ts`, `src/ui/mapEditor.ts`)

Each map is a declarative `MapDefinition` object containing:
* `id`, `name`, `subtitle`, `difficultyScale`
* `bounds`: `{ minX, maxX, minZ, maxZ }` for terrain slab & camera clamping
* `warcampAnchor`: `{ x, z, rotationY }` + `stagingAnchor`
* `villageGateAnchor`: `{ x, z, rotationY }`
* `paths`: Array of named `LanePath` (`id`, `waypoints: [x, z][]`, `allowedEnemies?: EnemyType[]`)
* `towerPlots`: Array of `{ id, x, z }` (8 to 11 fixed octagonal plinths placed at tactical bends/chokes)
* `villagePlots`: Array of 3 `{ id, buildingType, x, z }` behind/beside the village gate
* `props`: Decorative rocks, dead trees, lantern posts, stone ruins, chasm/river water planes

### Map Blueprints

1. **Map 1 — Lantern Hollow (`lantern_hollow`)**
   * *Layout:* Classic sweeping S-curve from Warcamp (Northwest) to Cozy Village Gate (Southeast).
   * *Plots:* `9` tower plots framing two generous inner bends for overlapping Cauldron + Obelisk + Spire killboxes; `3` village plots tucked warmly behind the gatehouse.
   * *Vibe:* Moonlit forest clearing, mossy flagstones, warm amber village glow spilling into the lower-right corner.
2. **Map 2 — The Sunken Bridge (`sunken_bridge`)**
   * *Layout:* Two parallel approach paths exit a wide Warcamp (West), run across rocky embankments separated by a glowing abyssal ravine/river, and merge onto a central stone **Sunken Bridge** just before the Village Gate (East).
   * *Plots:* `10` tower plots — 3 on the north ridge, 3 on the south ridge, and 4 high-value plots flanking the bridge chokepoint.
   * *Tactical Twist:* Waves split enemies across both upper and lower roads before converging on the bridge.
3. **Map 3 — Moonlit Crossroads (`moonlit_crossroads`)**
   * *Layout:* Path exits the Warcamp (North) and forks at a ruined crossroads shrine:
     * **Main Road (West curve):** Longer, wider stone highway taken by `militia`, `knight`, and `witch_hunter`.
     * **Rocky Flank (East shortcut):** Shorter, narrower rocky trail taken specifically by **`torchbearer`** squads (plus a portion of late-wave Militia), rejoining right before the Village Gate (South).
   * *Plots:* `11` tower plots with key crossroads islands capable of covering both forks with long-range `Crimson Impale` or `Coven Beacon`.
   * *Tactical Twist:* Forces active pan & zoom awareness and sharp cooldown usage of `Blood Mist` / `Crimson Swoop` on the flank.

### Built-In `?editor=1` Map Coordinate Helper (`src/ui/mapEditor.ts`)

When the URL contains `?editor=1`, mount a lightweight floating dev panel allowing a human or agent to:
* Toggle click-mode between `Add Path Waypoint`, `Place Tower Plot`, and `Place Prop`.
* Display live world `(x, z)` coordinates under the cursor raycast.
* Click **"Copy Map JSON"** to export cleanly formatted coordinates directly to clipboard.

---

## 8. Intuitive Controls, HUD & UX Specification (`src/ui/`)

### 8.1 Controls & Hotkeys

* **Left Click:** Select tower plot / built tower / civic plot / cast active spell.
* **Right Click / `Esc`:** Cancel spell targeting, close radial menu.
* **Pan:** `WASD`, Arrow Keys, or Right-Click / Middle-Click drag.
* **Zoom:** Mouse wheel (centered smoothly).
* **Hotkeys:**
  * `1` / `2`: Arm `Blood Mist` / `Crimson Swoop` (cursor becomes glowing ground reticle showing exact radius/arc; left-click casts).
  * `Space`: Toggle Pause / Resume.
  * `F`: Toggle `1x` / `2x` speed.
  * `N`: Start staged wave early.
  * `R`: Recenter camera.
  * `M`: Mute / Unmute procedural audio.

### 8.2 Visual HUD Layout (*Hades* Gothic Framing)

* **Style:** Deep obsidian panels (`rgba(12, 11, 18, 0.9)`), razor-sharp `1px` antique gold (`#C9A24D`) or crimson borders, chamfered/beveled CSS `clip-path` corners, clean serif-inspired display headings (`Georgia, serif` fallback) paired with crisp tabular sans-serif numbers (`font-variant-numeric: tabular-nums`).
* **Top Bar (Compact & Uncluttered):**
  * Left: **Blood Counter** (glowing crimson drop SVG + animated pulse on gain), **Gate HP** (shield/gate SVG + red health bar).
  * Center: **Wave Indicator** (`Wave 4 / 10` + Warcamp Stage badge e.g. *Siege Outpost*) + prominent **Start Wave** button between waves (with upcoming enemy icon badges).
  * Right: **Pause**, **1x / 2x Speed**, **Audio Mute**, **Map Select / Restart**.
* **Bottom-Center Spell Bar:**
  * Two bold gothic diamond/octagon medallions for **Blood Mist `[1]`** and **Crimson Swoop `[2]`**, with radial/vertical cooldown sweep fill, countdown seconds, and glowing crimson border when ready.
* **Diegetic 3D-Projected Radial Menu (`src/ui/radialMenu.ts`):**
  * Clicking an empty **Tower Plot** projects its 3D world position to screen coordinates and pops open a clean radial ring of 3 tower icons with Blood costs (grayed out if unaffordable). Hovering a tower button previews its **3D translucent range ring** on the ground plane AND shows a crisp mini stat tooltip.
  * Clicking a **Built Tower** opens its radial menu: **Upgrade** (or **Branch 3A** + **Branch 3B** buttons at Lv. 2 with clear perk badges), **Targeting Mode Cycle** (`First` / `Strongest` / `Weakest` / `Disruptor`), and **Sell (`+X Blood`)**. Shows the tower's current 3D range ring immediately on selection.
  * Clicking a **Village Civic Plot** opens its clean build/upgrade card showing exact next-wave Blood income and civic perk.

---

## 9. Procedural Web Audio Specification (`src/audio/sfx.ts`)

Unlock `AudioContext` on first pointer/key interaction. Synthesize all sounds with short, crisp envelopes (never harsh or clipping; route through a master `DynamicsCompressorNode` + `GainNode` at `0.35` default volume):

* **`playBuild` / `playUpgrade`:** Low filtered triangle thud (`110Hz -> 55Hz`) + metallic chime harmonic (`520Hz` + `780Hz`) for upgrades.
* **`playSpireFire`:** Sharp crisp high-pass pitch-swept sawtooth zap (`900Hz -> 240Hz`, `90ms`).
* **`playImpaleFire`:** Deep resonant crimson rail-lance crack (`320Hz -> 60Hz` sub-drop + filtered white-noise burst, `180ms`).
* **`playCauldronSplash`:** Bandpass-filtered noise bubble/splat (`600Hz -> 180Hz`, `160ms`).
* **`playBloodMist`:** Soft low-pass dark wind hiss (`350Hz -> 120Hz`, `450ms`).
* **`playCrimsonSwoop`:** Aggressive rising-then-falling bandpass noise whoosh + sharp metallic slash transient (`260ms`).
* **`playWarcampHorn`:** Deep ominous brass war-horn chord (`82.4Hz` E2 + `123.5Hz` B2 sawtooth through low-pass filter `420Hz`, slow attack `200ms`, hold `600ms`, decay `500ms`) played when each wave begins (deeper octave layer added at Stage 2 & Stage 3).
* **`playGateHit`:** Heavy wooden battering thud (`95Hz -> 32Hz` sine + crunchy mid-noise burst).
* **`playBloodHarvest`:** Subtle glassy pluck (`660Hz -> 880Hz`, `60ms`, rate-limited to max 1 per 80ms so AoE kills don't spam).
* **`playVictory` / `playDefeat`:** Brief 3-note gothic minor/resolved arpeggio.

---

## 10. Phased Milestone Execution Plan

Execute milestones sequentially. **Run `npx tsc --noEmit` and `npm run build` at the end of EVERY milestone**, and inspect the live rendered page before moving to the next milestone.

### Milestone 0: Project Scaffold
1. Initialize Vite + TypeScript project (`three`, `@types/three`, `vite`, `typescript`).
2. Configure strict `tsconfig.json` and `index.html` with full-viewport canvas container and HUD mount div.
3. Create the directory structure in Section 3 with typed stubs.
4. Verify `npm run dev` and `npm run build` succeed cleanly.

### Milestone 1: Day-1 Look-Dev Sandbox *(Mandatory Visual Proof)*
Build a live visual vertical testbed BEFORE writing full wave/UI systems:
1. Implement `engine.ts` (`WebGLRenderer`, `OrthographicCamera`, `EffectComposer`), `inkOutlinePass.ts`, `UnrealBloomPass` (`threshold > 1.05`), and `celMaterial.ts` (3-band toon + world-space stone pattern + rim light).
2. Implement `cameraController.ts` (smooth pan, zoom, bounds clamp).
3. Build a test scene featuring:
   * Dark stone terrain slab + curved cobble road (`mapRenderer.ts`).
   * **Cozy Village Gate** with glowing amber lanterns + 2 pitched-roof cottages on one end.
   * **Stage 1 Warcamp** (tents + glowing campfire) on the opposite end.
   * All **3 base towers** placed on octagonal plinths along the road.
   * 1 **Witch Hunter** (with rotating `holyAura` ground shader) and 1 **Torchbearer** (with flickering flame) looping along the road with procedural walk animations.
4. **Milestone 1 Visual Gate:** Verify that:
   * Black ink outlines cleanly trace roofs, hats, pillars, and shields without noisy artifacts or z-fighting.
   * Crushed shadows look moody while lanterns, torches, crimson crystals, and holy runes glow vividly via HDR bloom.
   * Camera pan & zoom feel smooth at 60 FPS.

### Milestone 2: Core Tower Defense Loop (Map 1 Vertical Slice)
1. Implement `maps.ts` (`Map 1 — Lantern Hollow`) and `balance.ts`.
2. Implement `gameState.ts`, `pathing.ts`, `combat.ts`, and `waveManager.ts`.
3. Wire up fixed-timestep loop (`1x` / `2x` / `Pause`) in `main.ts`.
4. Implement raycast clicking on fixed tower plots -> `radialMenu.ts` (Build, Upgrade, Sell, Range Ring preview).
5. Implement `hud.ts` (Blood, Gate HP, Wave counter, Start Wave button, Pause/Speed) and `overlays.ts` (Victory / Defeat modal with clean Restart).
6. Verify playable end-to-end match on Map 1 with basic waves, Blood gain on kills, Gate HP reduction on leaks, and leak-free restart.

### Milestone 3: Full Combat Roster, Village Economy & Active Spells
1. Implement all **3 towers** with complete `Lv. 1 -> Lv. 2 -> Branch 3A / 3B` meshes, projectiles, and mechanics:
   * `Crimson Impale` armor-pierce + bonus vs. armored/disruptors; `Bat Roost` multi-target homing bats + Bleed.
   * `Boiling Miasma` DoT ground pools; `Clotting Tar` splash slow + center snare.
   * `Blood Tithe Monolith` damage amp + `+40%` Blood bonus; `Coven Beacon` `+25%` adjacent attack speed + Holy Aura immunity.
2. Implement all **4 enemies** (`Militia`, `Torchbearer`, `Silver-Clad Knight` flat armor, `Witch Hunter` Holy Aura slow + enemy heal + visual aura ring).
3. Implement per-tower targeting mode cycling (`First` / `Strongest` / `Weakest` / `Disruptor`).
4. Implement all **3 Cozy Village Civic Buildings** (`Blood Winery`, `Gloom-Lantern Apothecary`, `Village Belfry`) on the 3 village plots with visual building construction, Lv. 2 upgrades, end-of-wave income payout, and live passive perks.
5. Implement both **Cooldown Spells** (`Blood Mist` ground fog + aura silence; `Crimson Swoop` sweeping slash shader + execute `< 15%` HP) with ground target reticles and hotkey support (`1`, `2`).

### Milestone 4: Escalating Warcamp, Diegetic Staging, 10-Wave Curve & Audio
1. Implement all **3 Warcamp Stages** in `meshFactory.ts` and transition them smoothly (with dust/smoke burst + horn sound) when entering Wave 4 (Stage 2) and Wave 8 (Stage 3).
2. Implement **Diegetic Pre-Wave Staging**: between waves, spawn representative idle figurines of the upcoming wave outside the warcamp gate + hovering the warcamp or Start Wave button shows the wave roster preview.
3. Populate the complete **10-wave progression** in `balance.ts` and playtest balance (ensure a reasonable player mixing towers + 1–2 village upgrades can clear Wave 10 without exploits, while pure single-tower spam struggles against Knights/Witch Hunters).
4. Implement full procedural Web Audio SFX (`src/audio/sfx.ts`) hooked into all combat, spell, UI, and warcamp events.

### Milestone 5: Maps 2 & 3, Game Feel Polish & `?editor=1` Tool
1. Build **Map 2 — The Sunken Bridge** (dual approach paths + ravine/abyss glow + central bridge convergence) and **Map 3 — Moonlit Crossroads** (forking path where Torchbearers take the fast rocky flank).
2. Build the gothic **Title / Map Select Screen** (`overlays.ts`) displaying all 3 maps with difficulty badges and completion checkmarks (persisted in `localStorage`).
3. Add **Game Feel ("Juice") Polish**:
   * 80ms solid white `uHitFlash` on damaged enemies.
   * Floating `+Blood` and `EXECUTE!` popups projected cleanly over kills.
   * Subtle damped camera micro-shake on `Crimson Swoop` and Gate hits.
   * Death particle bursts (ink-black + crimson droplets) and pooled projectiles.
4. Implement `?editor=1` debug coordinate tool (`src/ui/mapEditor.ts`).
5. Final QA audit (Section 11).

---

## 11. Quality Assurance & Definition of Done

Before declaring the project complete, verify every item below:

* [ ] **Build & Type Safety:** `npx tsc --noEmit` and `npm run build` pass with zero errors and zero warnings about missing assets.
* [ ] **Zero External Dependencies/Assets:** Network tab shows zero requests to external CDNs, fonts, textures, or audio files.
* [ ] **Visual Standard:** Tested at `1280x720` and `1920x1080` — ink outlines are crisp, bloom only triggers on HDR emissives (lanterns, torches, blood VFX, runes), HUD never overlaps the Spell Bar or radial menu off-screen.
* [ ] **Mechanical Accuracy:**
  * Silver Knight flat armor demonstrably reduces weak hits while `Crimson Impale` bypasses it.
  * Witch Hunter aura visually shows a rotating gold ring, visibly slows affected towers (e.g., golden/dimmed icon indicator on debuffed tower), is silenced inside `Blood Mist`, and is blocked on towers inside `Coven Beacon`.
  * All 3 village civic buildings visibly construct/upgrade behind the gate, pay out Blood on wave end, and apply their perks (kill Blood bonus, Gate HP repair, spell cooldown reduction).
  * Warcamp physically evolves at Wave 4 and Wave 8, and upcoming wave troops visibly stage outside the camp gate between waves.
* [ ] **Lifecycle & Memory Hygiene:** Playing through a map, restarting, and switching across all 3 maps leaves zero ghost meshes, zero duplicate event listeners, zero runaway animation loops, and steady 60 FPS.