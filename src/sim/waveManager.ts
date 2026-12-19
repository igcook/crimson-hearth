import { ENEMY_STATS, GAME_CONFIG, WAVES } from '../data/balance';
import type { EnemyEntity, GameState, SpawnTask, StagingUnit, WarcampStage } from '../types';
import { addBlood, getWaveCivicIncome } from './gameState';
import type { MapPathing } from './pathing';

export function getScaledGroupCount(
  enemyType: EnemyEntity['type'],
  baseCount: number,
  countScale: number,
  difficultyMult: number
): number {
  if (enemyType === 'inquisitor') {
    return difficultyMult >= 1.65 ? baseCount + 1 : baseCount;
  }
  return Math.max(1, Math.round(baseCount * countScale));
}

export function buildStagingUnits(state: GameState, pathing: MapPathing): void {
  const waveDef = WAVES[state.waveNumber - 1];
  if (!waveDef) {
    state.stagingUnits = [];
    return;
  }

  const preview: StagingUnit[] = [];
  let splitIdx = 0;
  const maxStaged = 16;

  // Gather proportional sample across all groups in next wave
  const pool: { type: StagingUnit['type']; laneId: string }[] = [];
  for (const g of waveDef.groups) {
    const scaledCount = getScaledGroupCount(
      g.enemyType,
      g.count,
      state.enemyCountScale,
      state.difficultyMultiplier
    );
    const take =
      g.enemyType === 'inquisitor'
        ? Math.min(2, scaledCount)
        : Math.max(1, Math.min(4, Math.ceil(scaledCount / 3)));
    for (let i = 0; i < take; i++) {
      const lane = pathing.pickLaneForEnemy(g.enemyType, g.laneSplit ? splitIdx++ : i, g.laneId);
      pool.push({ type: g.enemyType, laneId: lane.id });
    }
  }

  const chosen = pool.slice(0, maxStaged);
  const cols = 4;
  for (let i = 0; i < chosen.length; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const rowWidth = Math.min(cols, chosen.length - row * cols);
    const colCenter = (rowWidth - 1) * 0.5;
    preview.push({
      type: chosen[i].type,
      laneId: chosen[i].laneId,
      offsetX: (col - colCenter) * 0.92,
      offsetZ: row * 0.95,
      phase: i * 0.77,
      variant: i,
    });
  }

  state.stagingUnits = preview;
}

export function getWavePreviewCounts(
  waveNumber: number,
  countScale = 1.0,
  difficultyMult = 1.0
): Partial<Record<EnemyEntity['type'], number>> {
  const waveDef = WAVES[waveNumber - 1];
  if (!waveDef) return {};
  const counts: Partial<Record<EnemyEntity['type'], number>> = {};
  for (const g of waveDef.groups) {
    const scaled = getScaledGroupCount(g.enemyType, g.count, countScale, difficultyMult);
    counts[g.enemyType] = (counts[g.enemyType] ?? 0) + scaled;
  }
  return counts;
}

export function startWaveEarlyOrNow(state: GameState, pathing: MapPathing, isEarlyBonusAllowed = true): boolean {
  if (state.phase !== 'prep') return false;
  const waveDef = WAVES[state.waveNumber - 1];
  if (!waveDef) return false;

  // Award early start bonus on Wave 2+ when player starts during countdown
  if (isEarlyBonusAllowed && state.waveNumber > 1 && state.prepTimer > 0) {
    const ratio = Math.max(0, Math.min(1, state.prepTimer / waveDef.prepTime));
    const bonus = Math.round(
      GAME_CONFIG.EARLY_WAVE_BONUS_MIN +
        ratio * (GAME_CONFIG.EARLY_WAVE_BONUS_MAX - GAME_CONFIG.EARLY_WAVE_BONUS_MIN)
    );
    addBlood(state, bonus, undefined, undefined, `EARLY +${bonus}`);
  }

  // Upgrade warcamp stage if entering a new tier
  const prevStage = state.warcampStage;
  const nextStage: WarcampStage = waveDef.warcampStage;
  if (nextStage > prevStage) {
    state.warcampStage = nextStage;
    state.events.push({
      type: 'warcamp_upgrade',
      stage: nextStage,
    });
  }

  // Build deterministic spawn queue
  const queue: SpawnTask[] = [];
  const intervalMult = Math.max(0.45, Math.min(1.3, 1 / Math.pow(state.enemyCountScale, 0.72)));
  let splitIdx = 0;
  for (const g of waveDef.groups) {
    const scaledCount = getScaledGroupCount(
      g.enemyType,
      g.count,
      state.enemyCountScale,
      state.difficultyMultiplier
    );
    const shouldSplit = Boolean(g.laneSplit || scaledCount > g.count);
    const stepInterval = g.interval * intervalMult;
    for (let i = 0; i < scaledCount; i++) {
      const lane = pathing.pickLaneForEnemy(g.enemyType, shouldSplit ? splitIdx++ : i, g.laneId);
      queue.push({
        enemyType: g.enemyType,
        laneId: lane.id,
        spawnTime: g.startDelay + i * stepInterval,
        spawned: false,
      });
    }
  }
  queue.sort((a, b) => a.spawnTime - b.spawnTime);

  state.spawnQueue = queue;
  state.stagingUnits = [];
  state.waveTimer = 0;
  state.phase = 'wave';
  state.events.push({
    type: 'wave_start',
    amount: state.waveNumber,
    stage: state.warcampStage,
    label: waveDef.title,
  });
  return true;
}

export function spawnEnemy(state: GameState, pathing: MapPathing, task: SpawnTask): void {
  const stats = ENEMY_STATS[task.enemyType];
  const lane = pathing.getLane(task.laneId);
  const start = pathing.sampleAtDistance(lane.id, 0);
  const hp = Math.round(stats.maxHp * state.difficultyScale);
  const offset = (Math.random() - 0.5) * Math.min(0.65, lane.width * 0.28);

  const perpX = -start.tz;
  const perpZ = start.tx;

  const entityId = state.nextEntityId++;
  const adjArmor = stats.armor > 0 ? Math.max(0, stats.armor + state.enemyArmorBonus) : 0;

  const enemy: EnemyEntity = {
    id: entityId,
    type: task.enemyType,
    laneId: lane.id,
    distance: 0,
    maxDistance: lane.totalLength,
    t: 0,
    x: start.x + perpX * offset,
    z: start.z + perpZ * offset,
    vx: 0,
    vz: 0,
    heading: start.heading,
    laneOffset: offset,
    hp,
    maxHp: hp,
    armor: adjArmor,
    baseArmor: adjArmor,
    armorShredAmount: 0,
    armorShredTimer: 0,
    speed: stats.moveSpeed * state.enemySpeedScale,
    hitFlashTimer: 0,
    walkPhase: Math.random() * Math.PI * 2,
    bleedDps: 0,
    bleedTimer: 0,
    slowAmount: 0,
    slowTimer: 0,
    snareTimer: 0,
    stunTimer: 0,
    curseDamageAmp: 0,
    curseSlowAmount: 0,
    curseTimer: 0,
    bloodTitheTimer: 0,
    mistSlowAmount: 0,
    mistSilenced: false,
    auraHealTick: 0,
    attackCooldown: 1.5,
    bossPulseTimer: 4.5,
    isBoss: Boolean(stats.isBoss),
    variant: entityId % 12,
    dead: false,
    reachedGate: false,
  };
  state.enemies.push(enemy);
  state.events.push({ type: 'enemy_spawned', x: enemy.x, z: enemy.z, kind: enemy.type });
  if (enemy.isBoss) {
    state.events.push({
      type: 'boss_spawned',
      x: enemy.x,
      z: enemy.z,
      label: 'GRAND INQUISITOR',
      kind: enemy.type,
    });
  }
}

export function updateWaveManager(state: GameState, pathing: MapPathing, dt: number): void {
  if (state.phase === 'prep') {
    if (state.prepTimer > 0) {
      state.prepTimer -= dt;
      if (state.prepTimer <= 0) {
        state.prepTimer = 0;
        startWaveEarlyOrNow(state, pathing, false);
      }
    }
    return;
  }

  if (state.phase !== 'wave') return;

  state.waveTimer += dt;
  for (const task of state.spawnQueue) {
    if (!task.spawned && state.waveTimer >= task.spawnTime) {
      task.spawned = true;
      spawnEnemy(state, pathing, task);
    }
  }

  const allSpawned = state.spawnQueue.every((t) => t.spawned);
  const allCleared = state.enemies.length === 0;

  if (allSpawned && allCleared) {
    // Pay out wave completion + village civic income
    const civic = getWaveCivicIncome(state);
    const baseWaveBonus = 20 + state.waveNumber * 4;
    addBlood(state, baseWaveBonus, undefined, undefined, `WAVE +${baseWaveBonus}`);
    if (civic.blood > 0) {
      addBlood(state, civic.blood, undefined, undefined, `VILLAGE +${civic.blood}`);
      state.events.push({
        type: 'income_popup',
        amount: civic.blood,
        label: `Village +${civic.blood} Blood`,
      });
    }
    if (civic.gateHeal > 0 && state.gateHp < state.maxGateHp) {
      const healed = Math.min(state.maxGateHp - state.gateHp, civic.gateHeal);
      state.gateHp += healed;
      state.events.push({
        type: 'income_popup',
        amount: healed,
        label: `Gate +${healed} HP`,
        color: '#4ee69f',
      });
    }

    state.events.push({
      type: 'wave_complete',
      amount: state.waveNumber,
    });

    if (state.waveNumber >= state.totalWaves) {
      state.phase = 'victory';
      state.events.push({ type: 'victory' });
      return;
    }

    state.waveNumber += 1;
    state.phase = 'prep';
    state.prepTimer = WAVES[state.waveNumber - 1]?.prepTime ?? GAME_CONFIG.INTER_WAVE_PREP_SECONDS;
    buildStagingUnits(state, pathing);
  }
}
