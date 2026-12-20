import './ui/styles.css';
import * as THREE from 'three';
import { Engine } from './render/engine';
import { CameraController } from './render/cameraController';
import { WorldView } from './render/sceneSync';
import { SFX } from './audio/sfx';
import { Hud, type BossBarInfo, type HudUiState } from './ui/hud';
import { RadialMenu, type RadialActions } from './ui/radialMenu';
import { Overlays, loadProgress, markMapCompleted, type OverlaysCallbacks } from './ui/overlays';
import { MapEditor } from './ui/mapEditor';
import { MAPS, hvToWorld, worldToHv } from './data/maps';
import {
  BUILDINGS,
  ENEMIES,
  SPELLS,
  SPELL_BLOODMOON,
  SPELL_FLOCK,
  SPELL_METEOR,
  SPELL_MIST,
  SPELL_NOVA,
  SPELL_VEIL,
  warcampStageName,
  waveCountForMap,
  waveDef,
} from './data/balance';
import { resolveDifficulty } from './data/difficulty';
import { computeEssenceReward } from './data/meta';
import { PALETTE } from './data/palette';
import type {
  DifficultyId,
  DifficultySliders,
  GameEvent,
  GameState,
  MapId,
  SpellId,
  TowerBranch,
  TowerType,
} from './types';
import {
  FIXED_DT,
  buildOrUpgradeCivic,
  buildTower,
  createGameState,
  cycleTowerTargeting,
  drainEvents,
  sellTower,
  specializeTower,
  stepSim,
  towerAtPlot,
  upgradeTower,
} from './sim/gameState';
import { getMapLanes, nearestLanePoint } from './sim/pathing';
import { tryCastSpell } from './sim/spells';
import { startWave, upcomingWaveNumber } from './sim/waveManager';
import {
  assignSpellSlot,
  bonusesForProfile,
  isMapUnlocked,
  loadProfile,
  loadoutForProfile,
  purchaseSkill,
  purchaseSpellUnlock,
  recordRun,
  resetProfile,
  saveProfile,
  type Profile,
} from './meta/profile';

/* ================================================================== */
/* DOM roots + feature flag                                            */
/* ================================================================== */

const params = new URLSearchParams(window.location.search);
const editorEnabled = params.get('editor') === '1';

const canvasContainer = document.getElementById('canvas-container') as HTMLElement;
const vfxOverlay = document.getElementById('vfx-overlay') as HTMLElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;
const radialRoot = document.getElementById('radial-root') as HTMLElement;
const overlayRoot = document.getElementById('overlay-root') as HTMLElement;
const editorRoot = document.getElementById('editor-root') as HTMLElement;
if (!editorEnabled) editorRoot.style.display = 'none';

/* ================================================================== */
/* App state                                                           */
/* ================================================================== */

type AppMode = 'boot' | 'title' | 'playing';
type TitleScreen = 'title' | 'maps' | 'codex';

const profile: Profile = loadProfile();

let mode: AppMode = 'boot';
let titleScreen: TitleScreen = 'title';
let world: WorldView | null = null;
let cameraCtrl: CameraController | null = null;
let state: GameState | null = null;
let currentMapId: MapId = profile.selectedMapId ?? 'lantern_hollow';

let paused = false;
let speed: 1 | 2 = 1;
let armedSpell: SpellId | null = null;
let accumulator = 0;
let titleInGame = false;
let pendingEnd: { result: 'victory' | 'defeat'; timer: number; essence: number } | null = null;
let lastGateToastAt = -1e9;
let lastSmiteToastAt = -1e9;
let lastSummonToastAt = -1e9;
let worldToken = 0;
let musicLevel = -1;

let warcampHoverActive = false;
const lastHover = { inCanvas: false, x: 0, y: 0 };
const tmpColorGold = new THREE.Color(PALETTE.gold);
const tmpColorCrimson = new THREE.Color(PALETTE.crimson);

/* ================================================================== */
/* Engine + subsystems                                                 */
/* ================================================================== */

const engine = new Engine(canvasContainer);
const sfx = new SFX();
sfx.installUnlock();

function stopAudioLoops(): void {
  (sfx as unknown as { stopAllLoops?: () => void }).stopAllLoops?.();
}

function applyAudioAndGameSettings(): void {
  sfx.setSfxVolume(profile.settings.sfxVolume);
  sfx.setMusicVolume(profile.settings.musicVolume);
  if (cameraCtrl) cameraCtrl.shakeEnabled = profile.settings.shake;
}
applyAudioAndGameSettings();

const overlayCallbacks: OverlaysCallbacks & { onOpenCodex?: () => void } = {
  onSelectMap: (mapId) => {
    if (!isMapUnlocked(profile, mapId)) {
      sfx.playError();
      return;
    }
    sfx.playUiClick();
    startMap(mapId);
  },
  onResume: () => resumeFromInGameSelect(),
  onPlayAgain: () => {
    sfx.playUiClick();
    startMap(currentMapId);
  },
  onEndMapSelect: () => {
    sfx.playUiClick();
    loadTitleWorld('maps');
  },
  onNextMap: (mapId) => {
    if (!isMapUnlocked(profile, mapId)) return;
    sfx.playUiClick();
    startMap(mapId);
  },
  onDifficultyChange: (id: DifficultyId, sliders: DifficultySliders) => {
    profile.difficultyId = id;
    if (sliders) profile.customSliders = { ...sliders };
    saveProfile(profile);
  },
  onSettingsChange: (patch) => {
    Object.assign(profile.settings, patch);
    saveProfile(profile);
    applyAudioAndGameSettings();
  },
  onResetProfile: () => {
    const fresh = resetProfile();
    Object.assign(profile, fresh);
    currentMapId = profile.selectedMapId;
    applyAudioAndGameSettings();
    if (mode === 'title') overlays.showTitle(titleScreen, false, profile);
    else if (titleInGame) overlays.showTitle('maps', true, profile);
  },
  onOpenCodex: () => {
    sfx.playUiClick();
    loadTitleWorld('codex');
  },
};

const overlays = new Overlays(overlayRoot, overlayCallbacks);

const hud = new Hud(hudRoot, {
  onStartWave: () => handleStartWave(),
  onTogglePause: () => togglePause(),
  onToggleSpeed: () => toggleSpeed(),
  onToggleMute: () => toggleMute(),
  onOpenMaps: () => openInGameMapSelect(),
  onArmSpell: (spell) => toggleSpell(spell),
  onWaveHover: (show, anchor) => handleHudWaveHover(show, anchor),
});

const radialActions: RadialActions = {
  build: (plotId, type) => doRadialBuild(plotId, type),
  upgrade: (towerId) => doRadialUpgrade(towerId),
  specialize: (towerId, branch) => doRadialSpecialize(towerId, branch),
  cycleTargeting: (towerId) => doRadialCycleTargeting(towerId),
  sell: (towerId) => doRadialSell(towerId),
  civic: (plotId) => doRadialCivic(plotId),
  previewRange: (x, z, radius, color) => {
    if (!world || !profile.settings.showRangeOnSelect) return;
    world.vfx.resetRangeStyle();
    world.vfx.showRange(x, z, radius, color);
  },
  hideRangePreview: () => {
    if (!world) return;
    world.vfx.resetRangeStyle();
    world.vfx.hideRange();
  },
  sfxClick: () => sfx.playUiClick(),
};

const radial = new RadialMenu(radialRoot, engine, radialActions);
const editor: MapEditor | null = editorEnabled ? new MapEditor(editorRoot) : null;

/* ================================================================== */
/* Helpers                                                             */
/* ================================================================== */

function uiState(): HudUiState {
  const base: HudUiState = { paused, speed, muted: sfx.isMuted(), armedSpell };
  if (!state) return base;
  const st = state;
  const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));
  base.difficultyName = st.difficulty.name;
  base.difficultyAccent = st.difficulty.accent;
  const bosses: BossBarInfo[] = [];
  for (const e of st.enemies) {
    if (e.dead) continue;
    const def = ENEMIES[e.type];
    if (!def.boss && !def.miniboss) continue;
    bosses.push({
      name: def.name + (e.variant !== 'normal' ? ` · ${e.variant}` : ''),
      hpFrac: clamp01(e.hp / e.maxHp),
      shieldFrac: e.shieldMax > 0 ? clamp01(e.shield / e.shieldMax) : 0,
      kind: def.boss ? 'boss' : 'miniboss',
      enraged: e.enraged,
    });
  }
  // Stable sort: full bosses first (spawn order), then minibosses.
  bosses.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'boss' ? -1 : 1));
  base.bosses = bosses;
  const remain = st.bloodMoonUntil - st.clock;
  if (remain > 0) {
    const full = SPELL_BLOODMOON.duration + st.meta.bloodMoonDuration;
    base.bloodMoonFrac = clamp01(remain / Math.max(1, full));
  }
  const veilRemain = st.veilUntil - st.clock;
  if (veilRemain > 0) {
    const veilFull = SPELL_VEIL.duration * (1 + 0.2 * (st.meta.spellPower ?? 0));
    base.veilFrac = clamp01(veilRemain / Math.max(1, veilFull));
  }
  return base;
}

function resetHoverState(): void {
  warcampHoverActive = false;
  lastHover.inCanvas = false;
  overlays.hideWaveCard();
}

function isFormTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

function clampSpellPoint(x: number, z: number): [number, number] {
  if (!state) return [x, z];
  const b = state.map.hvBounds;
  const [h, v] = worldToHv(x, z);
  const hc = Math.min(Math.max(h, b.minH + 0.4), b.maxH - 0.4);
  const vc = Math.min(Math.max(v, b.minV + 0.4), b.maxV - 0.4);
  return hvToWorld(hc, vc);
}

/* ================================================================== */
/* World lifecycle                                                     */
/* ================================================================== */

function disposeActiveWorld(): void {
  overlays.hideWaveCard();
  overlays.hideEnd();
  overlays.hideTitle();
  radial.close();
  stopAudioLoops();
  if (cameraCtrl) {
    cameraCtrl.dispose();
    cameraCtrl = null;
  }
  if (world) {
    world.dispose();
    world = null;
  }
  state = null;
  pendingEnd = null;
  titleInGame = false;
  accumulator = 0;
  musicLevel = -1;
  resetHoverState();
  worldToken++;
}

/** Title screen backed by a live animated diorama of Lantern Hollow. */
function loadTitleWorld(screen: TitleScreen = 'title'): void {
  disposeActiveWorld();
  mode = 'title';
  titleScreen = screen;
  paused = false;
  speed = 1;
  armedSpell = null;
  currentMapId = 'lantern_hollow';
  document.body.classList.remove('spell-armed');

  const map = MAPS.lantern_hollow;
  world = new WorldView(engine, map, vfxOverlay, { showcase: true });
  engine.setScene(world.scene);
  cameraCtrl = new CameraController(engine, engine.canvas, map, {
    onHover: handleHover,
    onHoverEnd: handleHoverEnd,
  });
  cameraCtrl.shakeEnabled = profile.settings.shake;
  cameraCtrl.autoPan = {
    enabled: true,
    centerX: map.cameraStart.x,
    centerZ: map.cameraStart.z,
    radiusX: 2.1,
    radiusZ: 1.15,
    speed: 0.085,
    viewHeight: map.cameraStart.viewHeight * 0.97,
  };

  hud.setHidden(true);
  overlays.showTitle(screen, false, profile);
  editor?.setMap(map);
  resetHoverState();

  sfx.startMusic('title');
  sfx.startAmbience(map.theme);
  sfx.setMusicIntensity(0.12, 1, false);
}

/** Fresh match for the chosen map with current difficulty & Codex bonuses. */
function startMap(mapId: MapId): void {
  if (!isMapUnlocked(profile, mapId)) {
    sfx.playError();
    return;
  }
  disposeActiveWorld();
  mode = 'playing';
  titleScreen = 'maps';
  currentMapId = mapId;
  profile.selectedMapId = mapId;
  saveProfile(profile);

  const map = MAPS[mapId];
  const difficulty = resolveDifficulty(profile.difficultyId, profile.customSliders);
  const meta = bonusesForProfile(profile);
  const spellSlots = loadoutForProfile(profile);
  state = createGameState(map, { difficulty, meta, spellSlots });
  paused = false;
  speed = 1;
  accumulator = 0;
  armedSpell = null;
  titleInGame = false;
  pendingEnd = null;
  lastGateToastAt = -1e9;
  lastSmiteToastAt = -1e9;
  lastSummonToastAt = -1e9;

  world = new WorldView(engine, map, vfxOverlay, { showcase: false });
  engine.setScene(world.scene);
  cameraCtrl = new CameraController(engine, engine.canvas, map, {
    onClick: handleCanvasClick,
    onRightClick: handleCanvasRightClick,
    onHover: handleHover,
    onHoverEnd: handleHoverEnd,
  });
  cameraCtrl.shakeEnabled = profile.settings.shake;

  document.body.classList.remove('spell-armed');
  overlays.hideEnd();
  overlays.hideTitle();
  overlays.hideWaveCard();
  editor?.setMap(map);
  resetHoverState();

  hud.reset();
  hud.setHidden(false);
  hud.show();
  hud.update(state, uiState());
  hud.toast(
    `Defend ${map.name} · ${difficulty.name} — build on the octagonal plots, then press N to begin Wave 1.`,
    'info',
  );

  sfx.startMusic('battle');
  sfx.startAmbience(map.theme);
  sfx.setMusicIntensity(0.2, 1, false);
  // Drain anything emitted during setup.
  processEvents(drainEvents(state));
}

function openInGameMapSelect(): void {
  if (mode !== 'playing' || !state || titleInGame || overlays.isEndOpen()) return;
  titleInGame = true;
  paused = true;
  accumulator = 0;
  cancelSpellArm();
  radial.close();
  resetHoverState();
  hud.setHidden(true);
  overlays.showTitle('maps', true, profile);
  sfx.playUiClick();
}

function resumeFromInGameSelect(): void {
  if (mode !== 'playing' || overlays.isEndOpen()) return;
  sfx.playUiClick();
  overlays.hideTitle();
  if (titleInGame) {
    titleInGame = false;
    hud.setHidden(false);
    paused = false;
    accumulator = 0;
  }
}

/* ================================================================== */
/* HUD actions                                                         */
/* ================================================================== */

function handleStartWave(): void {
  if (mode !== 'playing' || !state || titleInGame || overlays.isEndOpen()) return;
  if (state.phase !== 'interwave') return;
  paused = false;
  accumulator = 0;
  cancelSpellArm();
  const ok = startWave(state, true);
  if (ok) processEvents(drainEvents(state));
}

function togglePause(): void {
  if (mode !== 'playing' || !state || titleInGame || overlays.isEndOpen()) return;
  if (state.phase === 'victory' || state.phase === 'defeat') return;
  paused = !paused;
  if (paused) accumulator = 0;
  sfx.playUiClick();
}

function toggleSpeed(): void {
  if (mode !== 'playing' || titleInGame || overlays.isEndOpen()) return;
  speed = speed === 1 ? 2 : 1;
  sfx.playUiClick();
}

function toggleMute(): void {
  const muted = sfx.toggleMute();
  if (!muted) sfx.playUiClick();
  hud.toast(muted ? 'Audio muted' : 'Audio unmuted', 'info');
}

function toggleSpell(spell: SpellId): void {
  if (mode !== 'playing' || !state || titleInGame || overlays.isEndOpen()) return;
  if (state.phase === 'victory' || state.phase === 'defeat') return;

  // Blood Moon, Sanguine Pact and Umbral Veil are global: cast immediately with no ground targeting.
  if (spell === 'bloodmoon' || spell === 'pact' || spell === 'veil') {
    const cd = state.spells[spell].cooldown;
    if (cd > 0) {
      sfx.playError();
      hud.toast(`${SPELLS[spell].name} is on cooldown — ${Math.ceil(cd)}s`, 'warn');
      return;
    }
    const gate = state.map.villageGateAnchor;
    castSpellAt(spell, gate.x, gate.z);
    return;
  }

  if (armedSpell === spell) {
    cancelSpellArm();
    sfx.playUiClick();
    return;
  }
  const cd = state.spells[spell].cooldown;
  if (cd > 0) {
    sfx.playError();
    hud.toast(`${SPELLS[spell].name} is on cooldown — ${Math.ceil(cd)}s`, 'warn');
    return;
  }
  // Arm spell: close any radial menu & show the ground reticle.
  radial.close();
  overlays.hideWaveCard();
  warcampHoverActive = false;
  armedSpell = spell;
  document.body.classList.add('spell-armed');
  hud.setSpellArmed(spell);
  sfx.playUiClick();
  if (world) {
    world.vfx.resetRangeStyle();
    world.vfx.hideRange();
    world.vfx.hideSwoopReticle();
  }
  updateArmedReticle();
}

function cancelSpellArm(): void {
  if (!armedSpell) return;
  armedSpell = null;
  document.body.classList.remove('spell-armed');
  hud.setSpellArmed(null);
  if (world) {
    world.vfx.resetRangeStyle();
    world.vfx.hideRange();
    world.vfx.hideSwoopReticle();
  }
}

function castSpellAt(spell: SpellId, x: number, z: number): void {
  if (!state) return;
  const ok = tryCastSpell(state, spell, x, z);
  processEvents(drainEvents(state));
  if (ok || state.spells[spell].cooldown > 0) {
    if (armedSpell === spell) {
      armedSpell = null;
      document.body.classList.remove('spell-armed');
      hud.setSpellArmed(null);
      if (world) {
        world.vfx.resetRangeStyle();
        world.vfx.hideRange();
        world.vfx.hideSwoopReticle();
      }
    }
  }
}

function handleHudWaveHover(show: boolean, anchor: HTMLElement | null): void {
  if (mode !== 'playing' || !state || titleInGame || overlays.isEndOpen()) {
    overlays.hideWaveCard();
    return;
  }
  if (show) {
    warcampHoverActive = false;
    overlays.showWaveCard(upcomingWaveNumber(state), anchor);
  } else if (!warcampHoverActive) {
    overlays.hideWaveCard();
  }
}

/* ================================================================== */
/* Radial menu actions                                                 */
/* ================================================================== */

function doRadialBuild(plotId: string, type: TowerType): void {
  if (!state) return;
  const res = buildTower(state, plotId, type);
  processEvents(drainEvents(state));
  if (res.ok) {
    const tw = towerAtPlot(state, plotId);
    if (tw) radial.openTower(tw.id, state);
  }
}

function doRadialUpgrade(towerId: string): void {
  if (!state) return;
  upgradeTower(state, towerId);
  processEvents(drainEvents(state));
  if (radial.isOpen()) radial.refresh(state);
}

function doRadialSpecialize(towerId: string, branch: TowerBranch): void {
  if (!state) return;
  specializeTower(state, towerId, branch);
  processEvents(drainEvents(state));
  if (radial.isOpen()) radial.refresh(state);
}

function doRadialCycleTargeting(towerId: string): void {
  if (!state) return;
  cycleTowerTargeting(state, towerId);
  if (radial.isOpen()) radial.refresh(state);
}

function doRadialSell(towerId: string): void {
  if (!state) return;
  const res = sellTower(state, towerId);
  processEvents(drainEvents(state));
  if (res.ok) {
    radial.close();
  } else if (radial.isOpen()) {
    radial.refresh(state);
  }
}

function doRadialCivic(plotId: string): void {
  if (!state) return;
  buildOrUpgradeCivic(state, plotId);
  processEvents(drainEvents(state));
  if (radial.isOpen()) radial.refresh(state);
}

/* ================================================================== */
/* Canvas pointer handling (via CameraController callbacks)            */
/* ================================================================== */

function handleCanvasClick(clientX: number, clientY: number): void {
  if (mode !== 'playing' || !state || titleInGame || overlays.isEndOpen()) return;
  if (!world) return;

  if (editor && editor.isCapturingClicks()) {
    const g = engine.groundPointFromClient(clientX, clientY);
    if (g) {
      editor.recordClick(g.x, g.z);
      sfx.playUiClick();
    }
    return;
  }

  if (state.phase === 'victory' || state.phase === 'defeat') return;

  if (armedSpell) {
    const g = engine.groundPointFromClient(clientX, clientY);
    if (g) castSpellAt(armedSpell, g.x, g.z);
    return;
  }

  // Pick the closest projected plot (tower plot or village civic plot).
  let bestKind: 'tower' | 'village' | null = null;
  let bestId = '';
  let bestScore = 1;
  for (const p of state.map.towerPlots) {
    const occupied = state.towers.some((t) => t.plotId === p.id);
    const s = engine.projectToScreen(p.x, occupied ? 2.0 : 0.7, p.z);
    const score = Math.hypot(clientX - s.x, clientY - s.y) / (occupied ? 64 : 56);
    if (score < bestScore) {
      bestScore = score;
      bestKind = 'tower';
      bestId = p.id;
    }
  }
  for (const vp of state.map.villagePlots) {
    const s = engine.projectToScreen(vp.x, 1.2, vp.z);
    const score = Math.hypot(clientX - s.x, clientY - s.y) / 60;
    if (score < bestScore) {
      bestScore = score;
      bestKind = 'village';
      bestId = vp.id;
    }
  }

  if (bestKind === 'tower') {
    const tw = towerAtPlot(state, bestId);
    if (tw) radial.openTower(tw.id, state);
    else radial.openBuild(bestId, state);
    overlays.hideWaveCard();
    sfx.playUiClick();
  } else if (bestKind === 'village') {
    radial.openVillage(bestId, state);
    overlays.hideWaveCard();
    sfx.playUiClick();
  } else {
    radial.close();
  }
}

function handleCanvasRightClick(_clientX: number, _clientY: number): void {
  if (mode !== 'playing' || titleInGame || overlays.isEndOpen()) return;
  if (armedSpell) {
    cancelSpellArm();
    sfx.playUiClick();
    return;
  }
  if (radial.isOpen()) {
    radial.close();
    sfx.playUiClick();
  }
}

function handleHover(clientX: number, clientY: number, ground: THREE.Vector3 | null): void {
  lastHover.inCanvas = true;
  lastHover.x = clientX;
  lastHover.y = clientY;
  if (editor) editor.updateCursor(ground ? ground.x : null, ground ? ground.z : null);

  if (mode !== 'playing' || !state || titleInGame || overlays.isEndOpen()) return;

  // Warcamp hover card (inter-wave only): hover near the camp compound.
  if (state.phase === 'interwave' && !(editor && editor.isCapturingClicks())) {
    const camp = state.map.warcampAnchor;
    const scr = engine.projectToScreen(camp.x, 0.9, camp.z);
    const near = Math.hypot(clientX - scr.x, clientY - scr.y) < 132;
    if (near) {
      warcampHoverActive = true;
      overlays.showWaveCard(upcomingWaveNumber(state), { x: clientX, y: clientY });
    } else if (warcampHoverActive) {
      warcampHoverActive = false;
      overlays.hideWaveCard();
    }
  } else if (warcampHoverActive) {
    warcampHoverActive = false;
    overlays.hideWaveCard();
  }
}

function handleHoverEnd(): void {
  lastHover.inCanvas = false;
  if (editor) editor.updateCursor(null, null);
  if (warcampHoverActive) {
    warcampHoverActive = false;
    overlays.hideWaveCard();
  }
  if (armedSpell && world) {
    world.vfx.resetRangeStyle();
    world.vfx.hideRange();
    world.vfx.hideSwoopReticle();
  }
}

function updateArmedReticle(): void {
  if (mode !== 'playing' || !state || !world || !armedSpell || titleInGame) return;
  if (!lastHover.inCanvas) {
    world.vfx.hideRange();
    world.vfx.hideSwoopReticle();
    return;
  }
  const g = engine.groundPointFromClient(lastHover.x, lastHover.y);
  if (!g) return;
  const [cx, cz] = clampSpellPoint(g.x, g.z);
  if (armedSpell === 'mist') {
    world.vfx.resetRangeStyle();
    world.vfx.hideRange();
    world.vfx.hideSwoopReticle();
    world.vfx.showMistReticle(cx, cz);
  } else if (armedSpell === 'flock') {
    world.vfx.resetRangeStyle();
    world.vfx.hideRange();
    world.vfx.hideSwoopReticle();
    world.vfx.showMistReticle(cx, cz, SPELL_FLOCK.radius);
  } else if (armedSpell === 'nova') {
    world.vfx.hideSwoopReticle();
    world.vfx.resetRangeStyle();
    world.vfx.showRange(cx, cz, SPELL_NOVA.radius, '#FF3860');
  } else if (armedSpell === 'meteor') {
    world.vfx.hideSwoopReticle();
    world.vfx.resetRangeStyle();
    world.vfx.showRange(cx, cz, SPELL_METEOR.radius, '#FF5A2A');
  } else {
    world.vfx.resetRangeStyle();
    world.vfx.hideRange();
    const hit = nearestLanePoint(getMapLanes(state.map), cx, cz);
    world.vfx.showSwoopReticle(cx, cz, hit.angle);
  }
}

/* ================================================================== */
/* Simulation events → audio / VFX / HUD                               */
/* ================================================================== */

function armoredOrElite(enemyType: string): boolean {
  return (
    enemyType === 'knight' ||
    enemyType === 'witch_hunter' ||
    enemyType === 'paladin' ||
    enemyType === 'battering_ram' ||
    enemyType === 'inquisitor' ||
    enemyType === 'crusader' ||
    enemyType === 'seraph' ||
    enemyType === 'cleric'
  );
}

function processEvents(events: GameEvent[]): void {
  if (!state || !world) return;
  const vfx = world.vfx;
  for (const ev of events) {
    switch (ev.type) {
      case 'towerBuilt':
        sfx.playBuild();
        vfx.dustBurst(ev.x, ev.z, 1.0, false);
        break;
      case 'towerUpgraded':
        sfx.playUpgrade();
        vfx.dustBurst(ev.x, ev.z, 1.15, false);
        vfx.risingMotes(ev.x, ev.z, 1.1, tmpColorGold, 9);
        break;
      case 'towerSold':
        sfx.playSell();
        vfx.dustBurst(ev.x, ev.z, 0.9, false);
        hud.toast(`Tower sold · +${ev.refund} Blood`, 'gold');
        break;
      case 'towerDenied':
        sfx.playError();
        hud.toast(ev.reason, 'warn');
        break;
      case 'spireShot':
        if (ev.heavy) {
          sfx.playImpaleFire();
          cameraCtrl?.addShake(0.035);
        } else {
          sfx.playSpireFire();
        }
        break;
      case 'batsVolley':
        sfx.playBatsVolley();
        break;
      case 'cauldronLob':
        break;
      case 'cauldronImpact':
        sfx.playCauldronSplash();
        vfx.cauldronExplosion(ev.x, ev.z, ev.radius, ev.colorKind, ev.branch);
        cameraCtrl?.addShake(0.05);
        break;
      case 'beamStart':
        sfx.playBeamStart(ev.branch);
        cameraCtrl?.addShake(ev.branch === 'A' ? 0.05 : 0.025);
        break;
      case 'beamEnd':
        sfx.playBeamStop();
        break;
      case 'teslaZap':
        sfx.playTeslaZap(ev.heavy);
        vfx.teslaZap(ev.points, ev.heavy);
        cameraCtrl?.addShake(ev.heavy ? 0.05 : 0.025);
        break;
      case 'ballistaShot':
        sfx.playBallistaFire(ev.heavy, ev.repeater);
        if (ev.heavy) cameraCtrl?.addShake(0.06);
        break;
      case 'flamePulse':
        sfx.playFurnacePulse(ev.branch);
        vfx.flamePulse(ev.towerId, ev.x, ev.z, ev.angle, ev.branch);
        break;
      case 'towerDisabled':
        sfx.playTowerDisabled(ev.source);
        vfx.towerDisabled(ev.x, ev.z, ev.fromX, ev.fromZ, ev.source);
        if (ev.source === 'inquisitor') {
          cameraCtrl?.addShake(0.14);
          const nowMs = performance.now();
          if (nowMs - lastSmiteToastAt > 1600) {
            lastSmiteToastAt = nowMs;
            hud.toast('The Grand Inquisitor smites a tower offline!', 'warn');
          }
        }
        break;
      case 'shieldBreak':
        sfx.playShieldBreak();
        vfx.shieldBreak(ev.x, ev.z);
        break;
      case 'shieldRecharge':
        sfx.playShieldRecharge();
        vfx.shieldRecharge(ev.x, ev.z);
        break;
      case 'enemyHaste':
        sfx.playEnemyHaste();
        vfx.enemyHastePulse(ev.x, ev.z, ev.radius);
        break;
      case 'bossSpawn':
        sfx.playBossSpawn();
        vfx.bossSpawn(ev.x, ev.z);
        cameraCtrl?.addShake(ev.enemyType === 'seraph' ? 0.55 : 0.4);
        hud.toast(`${ENEMIES[ev.enemyType].name} enters the battlefield!`, 'crimson');
        break;
      case 'bossDeath':
        sfx.playBossDeath();
        vfx.bossDeath(ev.x, ev.z);
        cameraCtrl?.addShake(ev.enemyType === 'seraph' ? 0.7 : 0.5);
        hud.toast(`${ENEMIES[ev.enemyType].name} is slain!`, 'gold');
        break;
      case 'minibossSpawn':
        sfx.playMinibossSpawn();
        vfx.minibossSpawn(ev.x, ev.z);
        cameraCtrl?.addShake(0.22);
        hud.toast(`${ENEMIES[ev.enemyType].name} — the vanguard's champion enters the field!`, 'gold');
        break;
      case 'enrage':
        sfx.playEnrage();
        vfx.seraphEnrage(ev.x, ev.z);
        cameraCtrl?.addShake(0.45);
        hud.toast(`${ENEMIES[ev.enemyType].name} ignites — DAYBREAK!`, 'crimson');
        break;
      case 'summon': {
        sfx.playSummon();
        vfx.seraphSummon(ev.x, ev.z);
        const nowMs = performance.now();
        if (nowMs - lastSummonToastAt > 4000) {
          lastSummonToastAt = nowMs;
          hud.toast(`The ${ENEMIES[ev.enemyType].name} summons reinforcements!`, 'warn');
        }
        break;
      }
      case 'enemyDied':
        sfx.playBloodHarvest();
        if (ev.enemyType === 'zealot') sfx.playZealotDeath();
        vfx.enemyDeath(ev.x, ev.z, ev.enemyType);
        if (profile.settings.damageNumbers) vfx.spawnBloodPopup(ev.x, ev.z, ev.blood, ev.titheBonus);
        if (armoredOrElite(ev.enemyType) || ev.variant === 'elite') {
          vfx.spawnBloodOrb(ev.x, ev.z);
        }
        break;
      case 'enemyLeaked': {
        sfx.playGateHit();
        world.gateImpact();
        cameraCtrl?.addShake(ev.damage >= 4 ? 0.5 : 0.34);
        vfx.gateImpact(ev.x, ev.z);
        vfx.spawnPopup(`-${ev.damage} Gate`, ev.x, ev.z, 'warn');
        const nowMs = performance.now();
        if (nowMs - lastGateToastAt > 1300) {
          lastGateToastAt = nowMs;
          hud.toast(
            `The humans broke through! Gate −${ev.damage} (${ev.gateHp}/${state.gateMaxHp} HP left)`,
            'warn',
          );
        }
        break;
      }
      case 'execute':
        sfx.playExecute();
        vfx.executeBurst(ev.x, ev.z);
        cameraCtrl?.addShake(0.07);
        break;
      case 'popup':
        vfx.spawnPopup(ev.text, ev.x, ev.z, ev.style);
        break;
      case 'bloodOrb':
        vfx.spawnBloodOrb(ev.x, ev.z);
        break;
      case 'waveStart': {
        sfx.playWarcampHorn(ev.stage);
        cameraCtrl?.addShake(ev.stage >= 2 ? 0.22 : 0.12);
        const totalWaves = waveCountForMap(state.map.id);
        const climactic = waveDef(ev.wave).groups.some((g) => ENEMIES[g.type].boss || ENEMIES[g.type].miniboss);
        hud.toast(
          `Wave ${ev.wave} / ${totalWaves} — ${waveDef(ev.wave).title}`,
          climactic || ev.wave >= totalWaves - 1 ? 'crimson' : 'gold',
        );
        break;
      }
      case 'waveComplete':
        sfx.playWaveComplete();
        hud.toast(`Wave ${ev.wave} cleared!`, 'gold');
        break;
      case 'warcampUpgraded':
        sfx.playUpgrade();
        cameraCtrl?.addShake(0.2);
        hud.toast(`${warcampStageName(ev.stage)} — the warcamp transforms!`, ev.stage === 3 ? 'crimson' : 'gold');
        break;
      case 'civicBuilt': {
        const vp = state.map.villagePlots.find((v) => v.id === ev.plotId);
        const px = vp?.x ?? state.map.villageGateAnchor.x;
        const pz = vp?.z ?? state.map.villageGateAnchor.z;
        if (ev.level >= 2) sfx.playUpgrade();
        else sfx.playBuild();
        vfx.dustBurst(px, pz, 1.35, false);
        vfx.risingMotes(px, pz, 1.15, tmpColorGold, 12);
        const bdef = BUILDINGS[ev.buildingType];
        hud.toast(`${bdef.name} ${ev.level === 1 ? 'built' : 'upgraded'}!`, 'gold');
        break;
      }
      case 'civicIncome': {
        if (ev.total > 0 || ev.repaired > 0) {
          sfx.playIncome();
          for (const entry of ev.entries) {
            vfx.spawnPopup(`+${entry.income}`, entry.x, entry.z, 'blood');
            vfx.spawnBloodOrb(entry.x, entry.z);
          }
          if (ev.repaired > 0) {
            const gate = state.map.villageGateAnchor;
            vfx.spawnPopup(`+${ev.repaired} Gate Repaired`, gate.x, gate.z, 'income');
            vfx.risingMotes(gate.x, gate.z, 1.0, tmpColorGold, 8);
          }
          const parts: string[] = [];
          if (ev.total > 0) parts.push(`Village income +${ev.total} Blood`);
          if (ev.repaired > 0) parts.push(`Gate repaired +${ev.repaired}`);
          hud.toast(parts.join(' · '), 'gold');
        }
        break;
      }
      case 'spellCast':
        if (ev.spell === 'mist') {
          sfx.playBloodMist();
          vfx.spellMistCast(ev.x, ev.z, SPELL_MIST.radius);
          cameraCtrl?.addShake(0.06);
        } else if (ev.spell === 'swoop') {
          sfx.playCrimsonSwoop();
          vfx.spellSwoopCast(ev.x, ev.z, ev.angle);
          cameraCtrl?.addShake(0.25);
        } else if (ev.spell === 'nova') {
          sfx.playNovaCast();
          vfx.spellNovaCast(ev.x, ev.z, SPELL_NOVA.radius);
          cameraCtrl?.addShake(0.3);
        } else if (ev.spell === 'bloodmoon') {
          sfx.playBloodMoonCast();
          vfx.spellBloodMoonCast(ev.x, ev.z);
          cameraCtrl?.addShake(0.15);
          hud.toast('The Blood Moon rises! +40% attack speed · enemies slowed · +25% kill Blood', 'crimson');
        } else if (ev.spell === 'flock') {
          sfx.playFlockCast();
          vfx.spellFlockCast(ev.x, ev.z, SPELL_FLOCK.radius);
          cameraCtrl?.addShake(0.06);
        } else if (ev.spell === 'meteor') {
          sfx.playMeteorCast();
          vfx.spellMeteorCast(ev.x, ev.z, SPELL_METEOR.radius);
          cameraCtrl?.addShake(0.45);
        } else if (ev.spell === 'pact') {
          sfx.playPactCast();
          vfx.spellPactCast(ev.x, ev.z);
          cameraCtrl?.addShake(0.08);
        } else {
          sfx.playVeilCast();
          vfx.spellVeilCast(ev.x, ev.z);
          cameraCtrl?.addShake(0.15);
          hud.toast('Umbral Veil shrouds the field! +30% range · +20% crit · slow & disable immunity', 'info');
        }
        break;
      case 'spellReady':
        sfx.playUiClick();
        break;
      case 'spellDenied':
        sfx.playError();
        hud.toast(ev.reason, 'warn');
        break;
      case 'gameOver': {
        cancelSpellArm();
        radial.close();
        overlays.hideWaveCard();
        warcampHoverActive = false;
        const essence = computeEssenceReward(
          ev.result,
          state.stats,
          state.difficulty,
          state.meta,
          state.gateHp,
          state.gateMaxHp,
        );
        recordRun(profile, {
          mapId: state.map.id,
          result: ev.result,
          stats: state.stats,
          gateHp: state.gateHp,
          difficulty: state.difficulty,
          essence,
        });
        markMapCompleted(state.map.id);
        pendingEnd = { result: ev.result, timer: ev.result === 'victory' ? 1.5 : 1.15, essence };
        stopAudioLoops();
        if (ev.result === 'victory') {
          sfx.playVictory();
          sfx.startMusic('victory');
        } else {
          sfx.playDefeat();
          sfx.startMusic('defeat');
        }
        accReset();
        break;
      }
      default:
        break;
    }
  }
}

function accReset(): void {
  accumulator = 0;
}

/* ================================================================== */
/* Global hotkeys                                                      */
/* ================================================================== */

/** Maps hotkey digits 1-4 to the 0-based slot index of the current 4-slot spell loadout. */
function spellSlotForKey(code: string): number | null {
  switch (code) {
    case 'Digit1':
    case 'Numpad1':
      return 0;
    case 'Digit2':
    case 'Numpad2':
      return 1;
    case 'Digit3':
    case 'Numpad3':
      return 2;
    case 'Digit4':
    case 'Numpad4':
      return 3;
    default:
      return null;
  }
}

function handleGlobalKeyDown(e: KeyboardEvent): void {
  if (isFormTarget(e.target)) return;
  if (e.code === 'Escape') {
    if (mode === 'playing' && titleInGame) {
      resumeFromInGameSelect();
      return;
    }
    if (mode === 'playing' && !overlays.isEndOpen() && state) {
      if (armedSpell) {
        cancelSpellArm();
        sfx.playUiClick();
      } else if (radial.isOpen()) {
        radial.close();
        sfx.playUiClick();
      }
    }
    return;
  }
  if (mode !== 'playing' || !state) return;
  if (overlays.isEndOpen() || titleInGame) return;
  if (e.repeat) return;

  const slotIdx = spellSlotForKey(e.code);
  if (slotIdx !== null) {
    const spell = state.spellSlots[slotIdx];
    if (spell) toggleSpell(spell);
    return;
  }

  switch (e.code) {
    case 'Space':
      e.preventDefault();
      togglePause();
      break;
    case 'KeyF':
      toggleSpeed();
      break;
    case 'KeyN':
      e.preventDefault();
      handleStartWave();
      break;
    case 'KeyR':
      cameraCtrl?.recenter();
      break;
    case 'KeyM':
      toggleMute();
      break;
    default:
      break;
  }
}

window.addEventListener('keydown', handleGlobalKeyDown);

/* ================================================================== */
/* Main loop                                                           */
/* ================================================================== */

let lastTime = performance.now();
let musicFrame = 0;

function updateAdaptiveMusic(): void {
  if (!state) return;
  if (mode !== 'playing') return;
  const finishing = state.phase === 'victory' || state.phase === 'defeat' || overlays.isEndOpen();
  if (finishing) return;
  musicFrame++;
  if (musicFrame % 12 !== 0) return;
  const inWave = state.phase === 'wave';
  const totalWaves = waveCountForMap(state.map.id);
  const waveFrac = inWave
    ? (state.waveIndex + Math.min(1, state.waveTime / 42)) / totalWaves
    : state.waveIndex / totalWaves;
  const enemyBoost = inWave ? Math.min(0.18, state.enemies.length * 0.012) : 0;
  const level = Math.max(0.2, Math.min(1, 0.18 + waveFrac * 0.72 + enemyBoost));
  if (Math.abs(level - musicLevel) > 0.02 || musicLevel < 0) {
    musicLevel = level;
  }
  const seraphAlive = state.enemies.some((e) => !e.dead && e.type === 'seraph');
  sfx.setMusicIntensity(musicLevel, state.warcampStage, state.bossId !== null, seraphAlive);
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  const rawDt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.1);
  lastTime = now;

  if (mode === 'title') {
    if (world) world.syncShowcase(rawDt);
    cameraCtrl?.update(rawDt);
    engine.render(rawDt);
    return;
  }

  if (mode !== 'playing' || !world || !state) {
    engine.render(rawDt);
    return;
  }

  const endOpen = overlays.isEndOpen();
  const simActive = !paused && !titleInGame && !endOpen && (state.phase === 'interwave' || state.phase === 'wave');

  if (simActive) {
    accumulator += rawDt * (speed === 2 ? 2 : 1);
    let steps = 0;
    while (accumulator >= FIXED_DT && steps < 16) {
      stepSim(state, FIXED_DT);
      accumulator -= FIXED_DT;
      steps++;
      if (state.phase === 'victory' || state.phase === 'defeat') {
        accumulator = 0;
        break;
      }
    }
    if (steps >= 16) accumulator = 0;
    const events = drainEvents(state);
    if (events.length > 0) processEvents(events);
  } else {
    accumulator = 0;
  }

  // Visual sync + camera run every frame, even while paused (ambient life).
  world.sync(state, rawDt);
  cameraCtrl?.update(rawDt);
  hud.update(state, uiState());
  if (radial.isOpen()) radial.refresh(state);
  updateArmedReticle();
  updateAdaptiveMusic();

  // Delayed Victory/Defeat modal so the final blow can breathe.
  if (pendingEnd && !titleInGame && !overlays.isEndOpen()) {
    pendingEnd.timer -= rawDt;
    if (pendingEnd.timer <= 0) {
      const { result, essence } = pendingEnd;
      pendingEnd = null;
      radial.close();
      hud.setHidden(true);
      overlays.showEnd(result, state.map, state.stats, state.gateHp, state.gateMaxHp, {
        profile,
        essenceEarned: essence,
        difficultyName: state.difficulty.name,
        difficultyAccent: state.difficulty.accent,
      });
    }
  }

  engine.render(rawDt);
}

/* ================================================================== */
/* Debug / QA bridge (harmless in production, used for automated QA)   */
/* ================================================================== */

const debugApi = {
  get state() {
    return state;
  },
  get mode() {
    return mode;
  },
  get world() {
    return world;
  },
  get camera() {
    return cameraCtrl;
  },
  get profile() {
    return profile;
  },
  engine,
  sfx,
  startMap,
  loadTitleWorld,
  handleStartWave,
  togglePause,
  toggleSpeed,
  toggleSpell,
  castSpellAt,
  build: doRadialBuild,
  upgrade: doRadialUpgrade,
  specialize: doRadialSpecialize,
  sell: doRadialSell,
  civic: doRadialCivic,
  targeting: doRadialCycleTargeting,
  buySkill(nodeId: string) {
    const ok = purchaseSkill(profile, nodeId);
    if (mode === 'title') overlays.showTitle(titleScreen, false, profile);
    return ok;
  },
  grantEssence(n: number) {
    profile.essence = Math.max(0, profile.essence + Math.round(n));
    saveProfile(profile);
    if (mode === 'title') overlays.showTitle(titleScreen, false, profile);
  },
  unlockSpell(spell: SpellId) {
    const ok = purchaseSpellUnlock(profile, spell);
    if (mode === 'title') overlays.showTitle(titleScreen, false, profile);
    return ok;
  },
  setSpellSlot(slotIndex: number, spell: SpellId) {
    const ok = assignSpellSlot(profile, slotIndex, spell);
    if (mode === 'title') overlays.showTitle(titleScreen, false, profile);
    return ok;
  },
  setDifficulty(id: DifficultyId, custom?: Partial<DifficultySliders>) {
    profile.difficultyId = id;
    if (custom) Object.assign(profile.customSliders, custom);
    saveProfile(profile);
    if (mode === 'title') overlays.showTitle(titleScreen, false, profile);
  },
  showTitleScreen(screen: TitleScreen) {
    loadTitleWorld(screen);
  },
  getUi() {
    return {
      paused,
      speed,
      armedSpell,
      titleInGame,
      endOpen: overlays.isEndOpen(),
      titleOpen: overlays.isTitleOpen(),
      titleScreen,
      radialOpen: radial.isOpen(),
      radialMode: radial.getMode(),
      progress: loadProgress(),
      worldToken,
      profile,
    };
  },
  setPaused(v: boolean) {
    paused = v;
    accumulator = 0;
  },
  /** QA helper: deterministically advance the simulation while paused. */
  advance(seconds: number) {
    if (!state) return null;
    paused = true;
    accumulator = 0;
    const steps = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < steps; i++) {
      stepSim(state, FIXED_DT);
      const evs = drainEvents(state);
      if (evs.length > 0) processEvents(evs);
      if (state.phase === 'victory' || state.phase === 'defeat') break;
    }
    if (radial.isOpen()) radial.refresh(state);
    return {
      phase: state.phase,
      wave: state.waveIndex + 1,
      blood: state.blood,
      gate: state.gateHp,
      enemies: state.enemies.length,
    };
  },
  setSpeed(v: 1 | 2) {
    speed = v;
  },
  openRadialAtPlot(plotId: string) {
    if (!state) return;
    radial.openBuild(plotId, state);
  },
  openTowerRadial(towerId: string) {
    if (!state) return;
    radial.openTower(towerId, state);
  },
  openVillageRadial(plotId: string) {
    if (!state) return;
    radial.openVillage(plotId, state);
  },
  closeRadial() {
    radial.close();
  },
  tmpColorCrimson,
};
(window as unknown as { __crimson: typeof debugApi }).__crimson = debugApi;

/* ================================================================== */
/* Boot                                                                */
/* ================================================================== */

loadTitleWorld('title');
lastTime = performance.now();
requestAnimationFrame(frame);
