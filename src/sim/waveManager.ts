import {
  CORE,
  ENEMIES,
  buildingIncome,
  getCivicPerks,
  stagingRosterForWave,
  warcampStageForWave,
  waveCountForMap,
  waveDef,
} from '../data/balance';
import type {
  EnemyType,
  GameState,
  SpawnEntry,
  WaveProgress,
} from '../types';
import { clearPendingBursts, extinguishAllBeams } from './combat';
import { getMapLanes } from './pathing';
import { spawnEnemy } from './enemySpawn';

export { spawnEnemy, spawnEnemyAt } from './enemySpawn';

/** Deterministic lane assignment for a spawned enemy. */
function chooseLaneIndex(
  lanes: ReturnType<typeof getMapLanes>,
  type: EnemyType,
  sequence: number,
): number {
  const candidates: number[] = [];
  for (const lane of lanes) {
    if (!lane.allowedEnemies || lane.allowedEnemies.includes(type)) candidates.push(lane.index);
  }
  if (candidates.length === 0) return 0;
  if (candidates.length === 1) return candidates[0];

  // Asymmetric fork (e.g. Moonlit Crossroads): a restricted lane (the flank)
  // takes a deterministic ~40% share of dual-allowed types like Militia, while
  // exclusively-allowed types (Torchbearers) always take it.
  const restricted = candidates.filter((i) => lanes[i].allowedEnemies !== undefined);
  if (restricted.length > 0 && restricted.length < candidates.length) {
    const r = restricted[0];
    const other = candidates.find((i) => i !== r) ?? candidates[0];
    return sequence % 5 === 1 || sequence % 5 === 3 ? r : other;
  }
  // Equal parallel lanes (Sunken Bridge) or all-open maps: cycle/alternate lanes.
  return candidates[sequence % candidates.length];
}

/** Expand a wave's group schedule into a timed spawn queue (density-scaled). */
export function buildSpawnQueue(state: GameState, waveNumber: number): SpawnEntry[] {
  const def = waveDef(waveNumber);
  const lanes = getMapLanes(state.map);
  const density = state.difficulty.mods.densityMul;
  const queue: SpawnEntry[] = [];
  let prevEnd = 0;
  let seq = 0;
  def.groups.forEach((group, gi) => {
    // Bosses & minibosses (crusader) never multiply with horde density.
    const gdef = ENEMIES[group.type];
    const isSpecial = gdef.boss === true || gdef.miniboss === true;
    const count = isSpecial ? group.count : Math.max(1, Math.round(group.count * density));
    const start = gi === 0 ? 0 : prevEnd + (group.delay ?? 0.8);
    for (let i = 0; i < count; i++) {
      const entry: SpawnEntry = {
        time: start + i * group.spacing,
        type: group.type,
        laneIndex: chooseLaneIndex(lanes, group.type, seq),
        groupIndex: gi,
      };
      if (group.variant) entry.variant = group.variant;
      queue.push(entry);
      seq++;
    }
    prevEnd = start + Math.max(0, count - 1) * group.spacing;
  });
  return queue;
}

/**
 * Begin the next wave. On Wave 1 the player starts manually from the idle
 * phase; between waves a manual early start during the countdown awards bonus
 * Blood scaled by the remaining prep timer.
 */
export function startWave(state: GameState, manual = true): boolean {
  if (state.phase !== 'interwave') return false;
  const waveNumber = state.waveIndex + 1;
  if (waveNumber > waveCountForMap(state.map.id)) return false;

  let bonus = 0;
  if (manual) {
    if (state.waveIndex === 0) {
      bonus = CORE.idleEarlyBonus;
    } else if (state.prepTimer > 0.05) {
      const frac = Math.min(1, state.prepTimer / state.prepDuration);
      bonus = Math.max(1, Math.min(CORE.maxPrepBonus, Math.ceil(CORE.maxPrepBonus * frac)));
    }
  }
  state.lastEarlyBonus = bonus;
  if (bonus > 0) {
    state.blood += bonus;
    state.stats.bloodEarned += bonus;
    state.events.push({
      type: 'popup',
      text: `EARLY START +${bonus}`,
      x: state.map.warcampAnchor.x,
      z: state.map.warcampAnchor.z,
      style: 'income',
    });
  }

  state.phase = 'wave';
  state.waveTime = 0;
  state.prepTimer = 0;
  state.spawnQueue = buildSpawnQueue(state, waveNumber);
  state.spawnCursor = 0;
  state.laneCounter = 0;
  state.events.push({ type: 'waveStart', wave: waveNumber, stage: state.warcampStage });
  return true;
}

/** Advance the inter-wave countdown (auto-start) and release scheduled spawns. */
export function updateWaveSpawning(state: GameState, dt: number): void {
  if (state.phase === 'interwave') {
    // Wave 1 waits indefinitely; later intermissions count down and auto-start.
    if (state.waveIndex > 0 && state.waveIndex < waveCountForMap(state.map.id)) {
      state.prepTimer -= dt;
      if (state.prepTimer <= 0) {
        state.prepTimer = 0;
        startWave(state, false);
      }
    }
    return;
  }
  if (state.phase !== 'wave') return;

  state.waveTime += dt;
  const lanes = getMapLanes(state.map);
  while (
    state.spawnCursor < state.spawnQueue.length &&
    state.spawnQueue[state.spawnCursor].time <= state.waveTime
  ) {
    const entry = state.spawnQueue[state.spawnCursor];
    state.spawnCursor += 1;
    const lane = lanes[entry.laneIndex] ?? lanes[0];
    state.enemies.push(spawnEnemy(state, entry.type, lane.index, lane, entry.variant));
  }
}

/**
 * If the active wave has finished spawning and every enemy is dead or leaked,
 * pay civic income & repairs, advance the wave counter and stage the warcamp.
 */
export function finalizeWaveIfDone(state: GameState): void {
  if (state.phase !== 'wave') return;
  if (state.spawnCursor < state.spawnQueue.length) return;
  if (state.enemies.length > 0) return;

  const completed = state.waveIndex + 1;
  const mapWaves = waveCountForMap(state.map.id);
  state.stats.wavesCleared = completed;
  state.waveTime = 0;
  state.projectiles = [];
  state.zones = [];
  clearPendingBursts(state);
  state.events.push({ type: 'waveComplete', wave: completed });

  // Civic income payouts (+ Codex civic income bonus) + Apothecary/Codex gate repairs.
  const incomeMul = 1 + (state.meta.civicIncome ?? 0);
  let total = 0;
  const entries: { plotId: string; buildingType: import('../types').BuildingType; income: number; x: number; z: number }[] = [];
  for (const b of state.buildings) {
    if (b.level <= 0) continue;
    const income = Math.round(buildingIncome(b.type, b.level) * incomeMul);
    total += income;
    const plot = state.map.villagePlots.find((v) => v.id === b.plotId);
    entries.push({
      plotId: b.plotId,
      buildingType: b.type,
      income,
      x: plot?.x ?? state.map.villageGateAnchor.x,
      z: plot?.z ?? state.map.villageGateAnchor.z,
    });
  }
  const perks = getCivicPerks(state.buildings);
  const before = state.gateHp;
  state.gateHp = Math.min(state.gateMaxHp, state.gateHp + perks.gateRepair + (state.meta.gateRepair ?? 0));
  const repaired = state.gateHp - before;
  if (total > 0) {
    state.blood += total;
    state.stats.bloodEarned += total;
  }
  if (entries.length > 0 || repaired > 0) {
    state.events.push({ type: 'civicIncome', entries, total, repaired });
  }

  // Advance to the next wave index.
  state.waveIndex = completed;
  if (completed >= mapWaves) {
    state.phase = 'victory';
    state.warcampStage = 3;
    state.stagingRoster = [];
    extinguishAllBeams(state);
    state.events.push({ type: 'gameOver', result: 'victory' });
    return;
  }

  state.phase = 'interwave';
  state.prepTimer = state.prepDuration;
  state.spawnQueue = [];
  state.spawnCursor = 0;
  state.stagingRoster = stagingRosterForWave(completed + 1);

  const newStage = warcampStageForWave(completed + 1);
  if (newStage !== state.warcampStage) {
    state.warcampStage = newStage;
    state.events.push({ type: 'warcampUpgraded', stage: newStage });
  }
}

export function waveProgress(state: GameState): WaveProgress {
  if (state.phase !== 'wave') return { spawned: 0, total: 0, remaining: 0 };
  return {
    spawned: state.spawnCursor,
    total: state.spawnQueue.length,
    remaining: state.enemies.length,
  };
}

/** 1-based wave number currently active or being prepared (clamped to the map's wave count). */
export function upcomingWaveNumber(state: GameState): number {
  return Math.min(state.waveIndex + 1, waveCountForMap(state.map.id));
}
