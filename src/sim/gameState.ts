import {
  BUILDINGS,
  CORE,
  DEFAULT_SPELL_LOADOUT,
  SPELLS,
  SPELL_ORDER,
  SPELL_SLOT_COUNT,
  TOWERS,
  nextTargetingMode,
  stagingRosterForWave,
  towerSellValue,
  warcampStageForWave,
} from '../data/balance';
import { resolveDifficulty } from '../data/difficulty';
import { ZERO_META_BONUSES } from '../types';
import type {
  BuildingType,
  GameEvent,
  GameState,
  MapDefinition,
  MetaBonuses,
  ResolvedDifficulty,
  SpellState,
  SpellId,
  TowerBranch,
  TowerState,
  TowerType,
} from '../types';
import { updateCombat } from './combat';
import { refreshSpellCooldownMaxes, updateSpells } from './spells';
import { finalizeWaveIfDone, updateWaveSpawning } from './waveManager';

export const FIXED_DT = 1 / 60;

export interface BuildResult {
  ok: boolean;
  reason?: string;
}

export interface GameStartOptions {
  difficulty?: ResolvedDifficulty;
  meta?: MetaBonuses;
  /** Equipped 4-slot spell loadout (sanitised; defaults to DEFAULT_SPELL_LOADOUT). */
  spellSlots?: SpellId[];
}

/**
 * Sanitise a loadout to 4 unique valid spell ids: keep valid unique picks in
 * order, then backfill from DEFAULT_SPELL_LOADOUT, then SPELL_ORDER.
 */
export function sanitizeSpellSlots(input?: readonly SpellId[] | null): SpellId[] {
  const out: SpellId[] = [];
  if (Array.isArray(input)) {
    for (const raw of input) {
      if (typeof raw !== 'string') continue;
      if (!(SPELL_ORDER as string[]).includes(raw)) continue;
      const id = raw as SpellId;
      if (out.includes(id)) continue;
      if (out.length >= SPELL_SLOT_COUNT) break;
      out.push(id);
    }
  }
  for (const id of [...DEFAULT_SPELL_LOADOUT, ...SPELL_ORDER]) {
    if (out.length >= SPELL_SLOT_COUNT) break;
    if (!out.includes(id)) out.push(id);
  }
  return out.slice(0, SPELL_SLOT_COUNT);
}

function fail(state: GameState, reason: string): BuildResult {
  state.events.push({ type: 'towerDenied', reason });
  return { ok: false, reason };
}

/** Apply a fractional discount with sensible rounding (never free). */
function applyDiscount(base: number, discount: number): number {
  const clamped = Math.max(0, Math.min(1, discount || 0));
  return Math.max(1, Math.round(base * (1 - clamped)));
}

/** Fresh deterministic match state for a map (defaults: Nightfall/Normal difficulty + zero meta). */
export function createGameState(map: MapDefinition, opts: GameStartOptions = {}): GameState {
  const difficulty: ResolvedDifficulty = opts.difficulty
    ? { ...opts.difficulty, mods: { ...opts.difficulty.mods } }
    : resolveDifficulty('normal');
  const meta: MetaBonuses = opts.meta ? { ...ZERO_META_BONUSES, ...opts.meta } : { ...ZERO_META_BONUSES };
  const mods = difficulty.mods;
  const gateMaxHp = Math.max(1, Math.round(CORE.gateMaxHp * mods.gateHpMul + meta.gateMaxHp));
  const startingBlood = Math.round(CORE.startingBlood * mods.startBloodMul) + meta.startBlood;

  const spells = {} as Record<SpellId, SpellState>;
  for (const id of SPELL_ORDER) {
    spells[id] = { cooldown: 0, cooldownMax: SPELLS[id].cooldown };
  }

  const state: GameState = {
    map,
    blood: startingBlood,
    gateHp: gateMaxHp,
    gateMaxHp,
    phase: 'interwave',
    waveIndex: 0,
    prepTimer: 0,
    prepDuration: mods.prepTime,
    waveTime: 0,
    spawnQueue: [],
    spawnCursor: 0,
    enemies: [],
    towers: [],
    buildings: map.villagePlots.map((vp) => ({
      plotId: vp.id,
      type: vp.buildingType,
      level: 0 as const,
      invested: 0,
    })),
    projectiles: [],
    zones: [],
    spells,
    warcampStage: warcampStageForWave(1),
    nextEntityId: 1,
    nextProjectileId: 1,
    time: 0,
    clock: 0,
    stats: {
      kills: 0,
      executions: 0,
      bloodEarned: 0,
      bloodSpent: 0,
      leaks: 0,
      towersBuilt: 0,
      wavesCleared: 0,
      timePlayed: 0,
      damageDealt: 0,
      bossesKilled: 0,
      elitesKilled: 0,
    },
    events: [],
    laneCounter: 0,
    activeMiasmaPools: 0,
    stagingRoster: stagingRosterForWave(1),
    lastEarlyBonus: 0,
    difficulty,
    meta,
    bloodMoonUntil: 0,
    veilUntil: 0,
    bossId: null,
    spellSlots: sanitizeSpellSlots(opts.spellSlots),
  };
  refreshSpellCooldownMaxes(state);
  return state;
}

export function drainEvents(state: GameState): GameEvent[] {
  if (state.events.length === 0) return [];
  const out = state.events;
  state.events = [];
  return out;
}

/**
 * One fixed simulation step. Rendering is entirely decoupled: the renderer
 * reads this mutated state + the drained event list.
 */
export function stepSim(state: GameState, dt: number = FIXED_DT): void {
  state.time += dt;
  if (state.phase === 'defeat' || state.phase === 'victory') return;
  state.clock += dt;
  state.stats.timePlayed += dt;

  updateWaveSpawning(state, dt);
  updateCombat(state, dt);
  updateSpells(state, dt);

  finalizeWaveIfDone(state);
}

/* ------------------------------------------------------------------ */
/* Blood helpers                                                       */
/* ------------------------------------------------------------------ */

export function gainBlood(state: GameState, amount: number): void {
  if (amount <= 0) return;
  state.blood += amount;
  state.stats.bloodEarned += amount;
}

function spendBlood(state: GameState, amount: number): boolean {
  if (state.blood < amount) return false;
  state.blood -= amount;
  state.stats.bloodSpent += amount;
  return true;
}

/* ------------------------------------------------------------------ */
/* Tower economy                                                       */
/* ------------------------------------------------------------------ */

export function getTower(state: GameState, towerId: string): TowerState | undefined {
  return state.towers.find((t) => t.id === towerId);
}

export function towerAtPlot(state: GameState, plotId: string): TowerState | undefined {
  return state.towers.find((t) => t.plotId === plotId);
}

/** Blood cost to build a fresh tower after Codex build discount. */
export function towerBuildCost(state: GameState, type: TowerType): number {
  return applyDiscount(TOWERS[type].levels.lv1.cost, state.meta.buildDiscount);
}

/** Upgrade cost (lv1→lv2, or lv2→branch) after Codex upgrade discount; null when maxed. */
export function towerUpgradeCost(state: GameState, tower: TowerState, branch?: TowerBranch): number | null {
  if (tower.level === 3) return null;
  const levels = TOWERS[tower.type].levels;
  let base: number;
  if (tower.level === 1) {
    base = levels.lv2.cost;
  } else {
    const b = branch ?? 'A';
    base = b === 'B' ? levels.branchB.level.cost : levels.branchA.level.cost;
  }
  return applyDiscount(base, state.meta.upgradeDiscount);
}

/** Blood refunded when selling a tower (floor of invested × effective refund rate). */
export function towerSellQuote(state: GameState, tower: TowerState): number {
  const rate = Math.max(0, CORE.sellRefundRate + (state.meta.sellRateBonus ?? 0));
  return towerSellValue(tower, rate);
}

export function buildTower(state: GameState, plotId: string, type: TowerType): BuildResult {
  if (state.phase === 'defeat' || state.phase === 'victory') return fail(state, 'The battle is over.');
  const plot = state.map.towerPlots.find((p) => p.id === plotId);
  if (!plot) return fail(state, 'Unknown tower plot.');
  if (towerAtPlot(state, plotId)) return fail(state, 'This plot already holds a tower.');
  const cost = towerBuildCost(state, type);
  if (state.blood < cost) return fail(state, `Not enough Blood (need ${cost}).`);
  if (!spendBlood(state, cost)) return fail(state, `Not enough Blood (need ${cost}).`);

  const tower: TowerState = {
    id: `tower_${state.nextEntityId++}`,
    type,
    plotId,
    x: plot.x,
    z: plot.z,
    level: 1,
    branch: null,
    targeting: 'first',
    invested: cost,
    cooldown: 0,
    auraSlowed: false,
    beaconBoosted: false,
    beaconProtected: false,
    pulseTimer: 0,
    shotsFired: 0,
    kills: 0,
    disabledUntil: 0,
    beamActive: false,
    beamHeat: 0,
    beamTargetIds: [],
    aimX: plot.x,
    aimZ: plot.z,
    aimActive: false,
  };
  state.towers.push(tower);
  state.stats.towersBuilt += 1;
  state.events.push({ type: 'towerBuilt', towerId: tower.id, towerType: type, x: plot.x, z: plot.z });
  return { ok: true };
}

export function upgradeTower(state: GameState, towerId: string): BuildResult {
  if (state.phase === 'defeat' || state.phase === 'victory') return fail(state, 'The battle is over.');
  const tower = getTower(state, towerId);
  if (!tower) return fail(state, 'Tower not found.');
  if (tower.level !== 1) return fail(state, tower.level === 2 ? 'Choose a Level 3 specialization.' : 'Already fully upgraded.');
  const cost = towerUpgradeCost(state, tower);
  if (cost === null) return fail(state, 'Already fully upgraded.');
  if (!spendBlood(state, cost)) return fail(state, `Not enough Blood (need ${cost}).`);
  tower.level = 2;
  tower.invested += cost;
  state.events.push({ type: 'towerUpgraded', towerId: tower.id, level: 2, branch: null, x: tower.x, z: tower.z });
  return { ok: true };
}

export function specializeTower(state: GameState, towerId: string, branch: TowerBranch): BuildResult {
  if (state.phase === 'defeat' || state.phase === 'victory') return fail(state, 'The battle is over.');
  const tower = getTower(state, towerId);
  if (!tower) return fail(state, 'Tower not found.');
  if (tower.level !== 2) return fail(state, 'Upgrade to Level 2 before specializing.');
  const cost = towerUpgradeCost(state, tower, branch);
  if (cost === null) return fail(state, 'Already fully upgraded.');
  if (!spendBlood(state, cost)) return fail(state, `Not enough Blood (need ${cost}).`);
  tower.level = 3;
  tower.branch = branch;
  tower.invested += cost;
  state.events.push({ type: 'towerUpgraded', towerId: tower.id, level: 3, branch, x: tower.x, z: tower.z });
  return { ok: true };
}

export function sellTower(state: GameState, towerId: string): BuildResult & { refund?: number } {
  if (state.phase === 'defeat' || state.phase === 'victory') return fail(state, 'The battle is over.');
  const tower = getTower(state, towerId);
  if (!tower) return fail(state, 'Tower not found.');
  const refund = towerSellQuote(state, tower);
  if (tower.beamActive) {
    state.events.push({ type: 'beamEnd', towerId: tower.id });
    tower.beamActive = false;
  }
  state.towers = state.towers.filter((t) => t.id !== towerId);
  state.blood += refund;
  state.events.push({ type: 'towerSold', x: tower.x, z: tower.z, refund });
  return { ok: true, refund };
}

export function cycleTowerTargeting(state: GameState, towerId: string): TowerState | null {
  const tower = getTower(state, towerId);
  if (!tower) return null;
  tower.targeting = nextTargetingMode(tower.targeting);
  return tower;
}

/* ------------------------------------------------------------------ */
/* Village civic buildings                                             */
/* ------------------------------------------------------------------ */

/** Next civic upgrade cost after Codex civic discount; null when maxed or unknown plot. */
export function civicNextCost(state: GameState, plotId: string): number | null {
  const b = state.buildings.find((x) => x.plotId === plotId);
  if (!b) return null;
  if (b.level >= 2) return null;
  const def = BUILDINGS[b.type];
  const base = b.level === 0 ? def.lv1Cost : def.lv2Cost;
  return applyDiscount(base, state.meta.civicDiscount);
}

export function buildOrUpgradeCivic(state: GameState, plotId: string): BuildResult {
  if (state.phase === 'defeat' || state.phase === 'victory') return fail(state, 'The battle is over.');
  const b = state.buildings.find((x) => x.plotId === plotId);
  if (!b) return fail(state, 'Unknown village plot.');
  if (b.level >= 2) return fail(state, 'Already fully upgraded.');
  const cost = civicNextCost(state, plotId);
  if (cost === null) return fail(state, 'Already fully upgraded.');
  if (!spendBlood(state, cost)) return fail(state, `Not enough Blood (need ${cost}).`);
  b.level = (b.level + 1) as 1 | 2;
  b.invested += cost;
  if (b.type === 'belfry') refreshSpellCooldownMaxes(state);
  state.events.push({ type: 'civicBuilt', plotId, buildingType: b.type as BuildingType, level: b.level });
  return { ok: true };
}

/** Sum of invested Blood across everything (used by end screens). */
export function totalInvested(state: GameState): number {
  return (
    state.towers.reduce((s, t) => s + t.invested, 0) +
    state.buildings.reduce((s, b) => s + b.invested, 0)
  );
}
