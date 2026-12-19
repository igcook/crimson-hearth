# Crimson Hearth — "Studio Edition" Upgrade Brief

This document is the shared contract for every subagent working on the upgrade. Read it fully before touching code.

## 1. Mission

Turn Crimson Hearth (pure-code 2.5D isometric gothic tower defense, Three.js + TypeScript + Vite) into an
"insane, studio quality" title: richer models & animations, denser architecture & clutter, explosive VFX,
7 towers, 10 enemies with Veteran/Elite variations, 4 spells, 5 bigger maps, difficulty presets + custom
sliders, 18-node metaprogression skill tree ("Codex Sanguinis"), adaptive procedural music & ambience,
and a polished HUD / title / radial / end-screen experience.

**Hard rules**
- Zero external assets/deps/fonts/audio URLs. Everything procedural (Three.js primitives, GLSL, Web Audio, inline SVG, CSS).
- TypeScript `strict: true`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`. Keep it clean.
- **Only edit files you own** (see ownership matrix). Other agents are editing other files concurrently:
  type errors in files you do not own are EXPECTED — never "fix" them, never reformat them.
- Stay inside `F:\vampireTDDeepSeek`. Do not write/delete anything outside it. Do not edit `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`.
- On Windows PowerShell in this environment `npm`/`npx` scripts are blocked by execution policy — run them as `cmd /c "npm run typecheck"` or `cmd /c "npx tsc --noEmit"`. `tsc` will report errors in other agents' in-progress files; filter for your own files. You can also run `cmd /c "npx tsc --noEmit 2>&1"` and grep your paths.
- Gameplay numbers live in `src/data/balance.ts`; only the sim-core agent may tune numeric values there after the first pass (never change exported names/shapes).
- Performance budget: target 60 FPS. Cache geometries/materials in `MeshKit`, avoid per-frame allocations in hot loops, avoid adding many real-time lights (mesh emissives + bloom carry the glow).

## 2. Content Roster (already defined in `src/types.ts`, `src/data/balance.ts`, `src/data/difficulty.ts`, `src/data/meta.ts`, `src/meta/profile.ts`)

### Towers (`TowerType`, 7 total, each Lv1 → Lv2 → Branch 3A | 3B)
| id | Name | Role | Branch 3A | Branch 3B |
|---|---|---|---|---|
| `spire` | Sanguine Spire | single-target bolts | Crimson Impale (AP lance) | Bat Roost (3 homing bats + bleed) |
| `cauldron` | Blood Boil Cauldron | lobbed splash | Boiling Miasma (DoT pool) | Clotting Tar (slow + snare) |
| `obelisk` | Mesmerizing Obelisk | support aura | Blood Tithe Monolith (+40% kill blood) | Coven Beacon (+25% ally speed, aura immunity) |
| `beam` | **Crimson Ray** | continuous ramping laser beam | **Eclipse Ray** (0.7u wide piercing line beam, armor melt, burn) | **Prism of Ruin** (3 simultaneous beams, crits) |
| `tesla` | **Stormfang Coil** | chain lightning | **Tempest Coil** (5 jumps + stun chance) | **Gore Arc** (crits + bleed arcs) |
| `ballista` | **Bone Ballista** | ultra-long-range sniper | **Harpoon Ballista** (pierce + root + pull-back) | **Repeater Ballista** (4-bolt burst, crits) |
| `furnace` | **Bloodflame Furnace** | short-range cone flamethrower | **Infernal Furnace** (melts armor + heavy burn) | **Gloom Censer** (slowing ash cloud + burn) |

`TowerBaseDef.targetKind`: `'single' | 'multi' | 'lob' | 'support' | 'beam' | 'chain' | 'sniper' | 'cone'`.

### Enemies (`EnemyType`, 10 total) + variants
Existing: `militia` (swarm), `torchbearer` (fast), `knight` (armor 10), `witch_hunter` (aura slow + heal).
New: `crossbowman` (periodically disables nearest tower 1.8s), `zealot` (fast; on death heals/hastens nearby humans),
`cleric` (Sanctuary Ward aura: +6 armor & 50% slow resistance; silenced by Blood Mist), `paladin` (regenerating absorb
shield = 35% max HP, recharges after 5s without damage), `battering_ram` (armor 16, root-immune, 10 gate dmg),
`inquisitor` (BOSS: 45% tower slow aura, 14 HP/s heal aura, smite disables a tower 2.4s every 6.5s; root-immune; silenced by Blood Mist).
Variants (`EnemyVariant`): `normal`, `veteran` (+35% HP, +1 armor, +15% blood, 1.07× scale, gold trim), `elite` (+80% HP, +3 armor, +8% speed, +30% blood, 1.15× scale, violet trim).

### Spells (`SpellId`, 4 total, hotkeys 1-4, zero Blood cost)
- `mist` Blood Mist (existing: slow + silence all auras) · `swoop` Crimson Swoop (existing crescent execute)
- `nova` **Blood Nova**: 3.6u radius, 140 AP damage, stuns non-boss enemies 1.2s, burn 10/s for 3s. CD 45s.
- `bloodmoon` **Blood Moon**: global 8s buff — towers +40% attack speed, humans slowed 20%, kills +25% Blood. CD 60s.

### Campaign
- 10 waves (see `WAVES`), warcamp stages 1-3. Wave 10 features the Grand Inquisitor boss.
- Maps (`MapId`): existing `lantern_hollow`, `sunken_bridge`, `moonlit_crossroads` (to be ENLARGED with more plots & clutter), plus new `emberfall_quarry` (theme 'quarry') and `drowned_abbey` (theme 'abbey').
- Difficulty: presets `story | normal | veteran | nightmare` + `custom` sliders (see `src/data/difficulty.ts`). Resolved modifiers live in `GameState.difficulty.mods`.
- Metaprogression: Essence earned per run → 18-node, 3-branch skill tree ("Codex Sanguinis") in `src/data/meta.ts`; persistent profile in `src/meta/profile.ts`.

## 3. Shared Contracts

### `src/types.ts` (authoritative — do not change shapes without lead approval)
Key additions to know:
- `EnemyState`: `variant`, `shield`, `shieldMax`, `lastDamagedAt`, `burnUntil`, `burnDps`, `armorShred`, `armorShredUntil`, `slowResist`, `warded`, `hasteUntil`, `hasteMult`, `disableTimer`, `smiteTimer`, `rootImmune`, `shieldAbsorbed`.
- `TowerState`: `disabledUntil`, `beamActive`, `beamHeat` (0..1 ramp heat), `beamTargetIds`, `aimX`, `aimZ`, `aimActive`.
- `ProjectileState`: `pierceLeft`, `rootDuration`, `pullBack`, `crit`. `ProjectileKind` adds `ballista_bolt`, `repeater_bolt`; `colorKind` adds `ballista`, `repeater`.
- `GameState`: `difficulty: ResolvedDifficulty`, `meta: MetaBonuses`, `bloodMoonUntil`, `bossId`.
- `GameEvent` new variants: `beamStart`, `beamEnd`, `teslaZap`, `ballistaShot`, `flamePulse`, `towerDisabled` (`towerId,x,z,fromX,fromZ,duration,source`), `shieldBreak`, `shieldRecharge`, `enemyHaste`, `bossSpawn`, `bossDeath`; `enemyDied` gains optional `variant`.
- `MapDefinition` adds required `theme: MapTheme` and `weather: WeatherKind`. `RavineDef.glow?: string`. `PropKind` adds 22 kinds: `well, cart, barrel, crate, fence, statue, fountain, stall, haystack, signpost, crystal, brazier, arch, pillar, boat, bones, woodpile, shrine, scarecrow, deadbush, coffin, banner`.
- `MatchStats` adds `bossesKilled`, `elitesKilled`. `EventPopupStyle` adds `'crit'`.
- `ZERO_META_BONUSES` / `MetaBonuses` fields: `towerDamage, towerFireRate, towerRange, critChance, critMult, armorPierce, upgradeDiscount, buildDiscount, startBlood, killBlood, civicIncome, civicDiscount, spellHaste, spellPower, gateMaxHp, gateRepair, sellRateBonus, essenceGain, bloodMoonDuration, executeThreshold` (all fractional bonuses are 0.05 = +5%; `critMult` is a multiplier ≥ 1.6).

### Balance helpers (`src/data/balance.ts`)
`CORE`, `WAVE_COUNT`, `TARGETING_*`, `ENEMIES`, `ENEMY_ORDER`, `ENEMY_VARIANTS`, `AURA_ENEMIES`, `TOWERS`, `TOWER_ORDER`,
`getTowerLevelDef`, `getTowerLevelDefFromState`, `towerInvestedAt`, `towerSellValue(tower, refundRate?)`, `BUILDINGS`, `BUILDING_ORDER`,
`buildingDef/Income/PerkValue`, `getCivicPerks`, `SPELLS`, `SPELL_MIST`, `SPELL_SWOOP`, `SPELL_NOVA`, `SPELL_BLOODMOON`, `SPELL_ORDER`,
`spellCooldownFor(spell, cdr)`, `WAVES`, `waveDef`, `warcampStageForWave/Name/Subtitle`, `waveComposition`, `waveTotalCount`,
`stagingRosterForWave`, `isAuraEnemy`, `isBonusVulnerable`.

### Render view interfaces (pinned!)
`src/render/meshFactory.ts`:
```ts
export interface EnemyView {
  group: THREE.Group; bob: THREE.Group; flashUniforms: CelUniforms[];
  flameTip?: THREE.Object3D; auraMesh?: THREE.Mesh;
  shieldMesh?: THREE.Mesh;   // absorb-shield bubble (paladin)
  glowTip?: THREE.Object3D;  // optional glowing weapon tip
  tick(time: number, dt: number): void;
}
export interface TowerTickState {
  auraSlowed: boolean; beaconBoosted: boolean; beaconProtected: boolean;
  disabled?: boolean; beamHeat?: number; firing?: boolean; aimYaw?: number;
}
export interface TowerView {
  group: THREE.Group; topY: number; recoil: number; muzzleY?: number;
  tick(time: number, dt: number, st: TowerTickState): void;
}
export function buildEnemy(k: MeshKit, type: EnemyType): EnemyView
export function buildTower(k: MeshKit, type: TowerType, level: 1|2|3, branch: TowerBranch|null): TowerView
```
`src/render/mapRenderer.ts`:
```ts
export interface StaticMapView {
  group: THREE.Group; plotPads: Map<string, THREE.Group>; gate: GateView; warcamp: WarcampView;
  cottageSmokes: THREE.Vector3[];
  propEmitters?: { kind: string; pos: THREE.Vector3 }[]; // kinds: 'brazier'|'campfire'|'torch'|'chimney'|'forge'|'mistVent'|'lantern'|'crystal'|'holy'|'embers'
  updateStatic(time: number, dt: number, gateHpFrac: number): void;
}
```
All previously exported `vfxShaders.ts` functions keep their signatures so `meshFactory.ts` can keep importing them:
`createCrimsonSlashMaterial, createSlashGeometry, createGroundMistMaterial, createHolyAuraMaterial, createBannerGeometry, createBannerWindMaterial, createCauldronBoilMaterial, createBeaconBeamMaterial, createGroundGlowMaterial`.

### Pinned sim exports (sim-core MUST provide these exact names; UI + main use them)
```ts
// src/sim/gameState.ts
export interface GameStartOptions { difficulty?: ResolvedDifficulty; meta?: MetaBonuses }
export function createGameState(map: MapDefinition, opts?: GameStartOptions): GameState; // default normal + zero meta
export function towerBuildCost(state: GameState, type: TowerType): number;              // after meta.buildDiscount
export function towerUpgradeCost(state: GameState, tower: TowerState, branch?: TowerBranch): number | null; // lv1→lv2 cost, or lv2→branch cost
export function towerSellQuote(state: GameState, tower: TowerState): number;             // floor(invested * (sellRefundRate + meta.sellRateBonus))
export function civicNextCost(state: GameState, plotId: string): number | null;          // after meta.civicDiscount
// plus all existing exports: buildTower, upgradeTower, specializeTower, sellTower, cycleTowerTargeting, buildOrUpgradeCivic, drainEvents, stepSim, getTower, towerAtPlot, FIXED_DT …
```
### Pinned UI callback contracts (ui-shell provides; lead's main.ts calls them)
```ts
// src/ui/hud.ts
export interface HudUiState { paused: boolean; speed: 1|2; muted: boolean; armedSpell: SpellId|null; difficultyName?: string; difficultyAccent?: string; bossName?: string; bossHpFrac?: number; bossShieldFrac?: number; bloodMoonFrac?: number }
export interface HudCallbacks { onStartWave(): void; onTogglePause(): void; onToggleSpeed(): void; onToggleMute(): void; onOpenMaps(): void; onArmSpell(spell: SpellId): void; onWaveHover(show: boolean, anchor: HTMLElement|null): void; onOpenSettings?(): void }
export class Hud { constructor(root: HTMLElement, cb: HudCallbacks); reset(): void; setHidden(hidden: boolean): void; show(): void; update(state: GameState, ui: HudUiState): void; toast(text: string, kind?: string): void; setSpellArmed(spell: SpellId|null): void }
export function waveRosterHtml(waveNumber: number): string
// src/ui/overlays.ts
export interface OverlaysCallbacks { onSelectMap(mapId: MapId): void; onResume(): void; onPlayAgain(): void; onEndMapSelect(): void; onNextMap?(mapId: MapId): void; onDifficultyChange?(id: DifficultyId, sliders: DifficultySliders): void; onSettingsChange?(patch: Partial<GameSettings>): void; onResetProfile?(): void }
export class Overlays {
  constructor(root: HTMLElement, cb: OverlaysCallbacks);
  showTitle(mode: 'title'|'maps'|'codex', inGame: boolean, profile: Profile): void;
  hideTitle(): void; isTitleOpen(): boolean;
  showEnd(result: 'victory'|'defeat', map: MapDefinition, stats: MatchStats, gateHp: number, gateMaxHp: number, extra?: { profile: Profile; essenceEarned: number; difficultyName: string; difficultyAccent: string }): void;
  hideEnd(): void; isEndOpen(): boolean;
  showWaveCard(waveNumber: number, anchor: HTMLElement | { x: number; y: number } | null): void; hideWaveCard(): void;
  destroy(): void;
}
export function formatDuration(seconds: number): string;
export function loadProgress(): Partial<Record<MapId, boolean>>;   // legacy helper kept for debug API
export function markMapCompleted(mapId: MapId): void;               // legacy helper kept for debug API
```
### Pinned VFXManager additions (render-vfx provides; main.ts + sceneSync call them)
```ts
teslaZap(points: { x: number; y: number; z: number }[], heavy?: boolean): void;
shieldBreak(x: number, z: number): void;
shieldRecharge(x: number, z: number): void;
enemyHastePulse(x: number, z: number, radius: number): void;
towerDisabled(x: number, z: number, fromX: number, fromZ: number, source: 'crossbow' | 'inquisitor'): void;
bossSpawn(x: number, z: number): void;
bossDeath(x: number, z: number): void;
flamePulse(towerId: string, x: number, z: number, angle: number, branch: TowerBranch | null): void;
spellNovaCast(x: number, z: number, radius: number): void;
spellBloodMoonCast(x: number, z: number): void;
syncBeams(towers: TowerState[], enemies: EnemyState[], time: number): void;   // called every frame by sceneSync
setWeather(kind: WeatherKind): void;                                          // called by sceneSync
setBloodMoon(activeFrac: number): void;                                       // 0 = off, >0 fading crimson moon vignette
```
### Pinned SFX additions (audio provides; main.ts calls them)
```ts
setSfxVolume(v: number): void; setMusicVolume(v: number): void; getSfxVolume(): number; getMusicVolume(): number;
playBeamStart(branch: TowerBranch | null): void; playBeamStop(): void;          // ref-counted internally
playTeslaZap(heavy: boolean): void; playBallistaFire(heavy: boolean, repeater: boolean): void;
playFurnacePulse(branch: TowerBranch | null): void; playShieldBreak(): void; playShieldRecharge(): void;
playTowerDisabled(source: 'crossbow' | 'inquisitor'): void; playEnemyHaste(): void;
playNovaCast(): void; playBloodMoonCast(): void; playBossSpawn(): void; playBossDeath(): void; playCrit(): void;
playPurchase(): void; playHover(): void;
startMusic(mode: 'title' | 'battle' | 'victory' | 'defeat'): void;
setMusicIntensity(level01: number, stage: number, bossAlive: boolean): void;
startAmbience(theme: MapTheme): void; stopAmbience(): void; setAmbienceTheme(theme: MapTheme): void;
```
### Engine / VFX / SFX entry points used by `main.ts`
- `VFXManager` (owned by render-vfx) must keep ALL existing public methods used by main.ts/sceneSync and ADD new ones documented in its task. `main.ts` will be updated by the lead.
- `SFX` (owned by audio) keeps every existing public method name and adds new methods; `main.ts` will call them.
- `WorldView.sync(state, dt)` / `syncShowcase(dt)` / `gateImpact()` / `dispose()` unchanged.

## 4. Ownership Matrix (edit ONLY these files)

| Agent | Owned files |
|---|---|
| lead | `src/types.ts`, `src/data/balance.ts`, `src/data/difficulty.ts`, `src/data/meta.ts`, `src/meta/profile.ts`, `src/main.ts`, `README.md`, `docs/**` |
| sim-core | `src/sim/**`, `tools/qaMechanics.ts`, `tools/simPlaytest.ts` (+ numeric tuning in `src/data/balance.ts` ONLY if required, keeping shapes) |
| render-models | `src/render/meshFactory.ts`, `src/render/mapRenderer.ts` |
| render-vfx | `src/render/shaders/vfxShaders.ts`, `src/render/vfxManager.ts`, `src/render/sceneSync.ts` |
| audio | `src/audio/sfx.ts` |
| ui-shell | `src/ui/hud.ts`, `src/ui/icons.ts`, `src/ui/overlays.ts`, `src/ui/skillTree.ts` (new), `src/ui/styles.css` |
| ui-radial | `src/ui/radialMenu.ts` (runs after/alongside ui-shell; no CSS edits — use existing classes + a small inline `<style>` block injected by radialMenu for its new classes, or coordinate via lead) |
| maps | `src/data/maps.ts`, `tools/validateLayout.ts` |

Files NOT owned by anyone except lead: `src/main.ts`, `index.html`, `src/render/engine.ts`, `src/render/cameraController.ts`, `src/render/shaders/celMaterial.ts`, `src/render/shaders/inkOutlinePass.ts`, `src/ui/mapEditor.ts`, `src/data/palette.ts`, `src/sim/pathing.ts` (unless sim-core needs small additions).

## 5. Integration Timeline
1. Lead writes contracts (done).
2. All agents implement their modules in parallel against the contracts.
3. Lead wires `src/main.ts`, runs `tsc`, `qa`, `maps:validate`, `playtest`, `build`, browser QA, and dispatches fix-up agents for any remaining issues.
