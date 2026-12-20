import { ENEMIES, ENEMY_VARIANTS } from '../data/balance';
import type { EnemyState, EnemyType, EnemyVariant, GameState } from '../types';
import { sampleLane, type Lane } from './pathing';

/** Deterministic hash → [0, 1) for variant rolls seeded by entity id. */
function variantRoll(id: number): number {
  let x = (id + 0x9e3779b9) | 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Group override → deterministic elite/veteran roll. Bosses & minibosses are always normal. */
export function chooseVariant(state: GameState, type: EnemyType, id: number, forced?: EnemyVariant): EnemyVariant {
  const def = ENEMIES[type];
  if (def.boss || def.miniboss) return 'normal';
  if (forced) return forced;
  const mods = state.difficulty.mods;
  const waveNumber = state.waveIndex + 1;
  const r = variantRoll(id);
  if (r < mods.eliteChance) return 'elite';
  const vetChance = waveNumber >= 8 ? 0.25 : waveNumber >= 5 ? 0.15 : 0;
  if (vetChance > 0 && r < mods.eliteChance + vetChance) return 'veteran';
  return 'normal';
}

/**
 * Construct an enemy at a given distance along `lane` (variant + difficulty
 * modifiers + all V2 fields filled). Emits boss/miniboss spawn events and
 * registers `state.bossId` for real bosses; caller decides where to push it.
 */
export function buildEnemy(
  state: GameState,
  type: EnemyType,
  laneIndex: number,
  lane: Lane,
  dist: number,
  variant?: EnemyVariant,
): EnemyState {
  const def = ENEMIES[type];
  const mapScale = state.map.difficultyScale;
  const mods = state.difficulty.mods;
  const id = state.nextEntityId++;
  const resolvedVariant = chooseVariant(state, type, id, variant);
  const vdef = ENEMY_VARIANTS[resolvedVariant];
  const maxHp = Math.max(1, Math.round(def.maxHp * mapScale * mods.hpMul * vdef.hpMul * 100) / 100);
  const armor = def.armor + mods.armorBonus + vdef.armorBonus;
  const speed = def.speed * mods.speedMul * vdef.speedMul;
  const bloodReward = def.bloodReward * mods.bloodRewardMul * vdef.bloodMul;
  const clampedDist = Math.max(0, Math.min(lane.length, dist));
  const s = sampleLane(lane, clampedDist);
  const shieldMax = def.shieldPct ? maxHp * def.shieldPct : 0;
  const enemy: EnemyState = {
    id,
    type,
    variant: resolvedVariant,
    laneIndex,
    dist: clampedDist,
    laneLength: lane.length,
    t: clampedDist / lane.length,
    x: s.x,
    z: s.z,
    dirX: s.dirX,
    dirZ: s.dirZ,
    hp: maxHp,
    maxHp,
    armor,
    speed,
    gateDamage: def.gateDamage,
    bloodReward,
    hitFlash: 0,
    dead: false,
    slowTarUntil: 0,
    slowTarAmount: 0,
    rootUntil: 0,
    bleedUntil: 0,
    bleedDps: 0,
    cursedUntil: 0,
    curseAmp: 0,
    curseSlow: 0,
    titheUntil: 0,
    inMist: false,
    silenced: false,
    healedByAura: false,
    slowFactor: 0,
    auraActive: false,
    armorMark: null,
    shield: shieldMax,
    shieldMax,
    lastDamagedAt: -1e9,
    burnUntil: 0,
    burnDps: 0,
    armorShred: 0,
    armorShredUntil: 0,
    slowResist: 0,
    warded: false,
    hasteUntil: 0,
    hasteMult: 0,
    disableTimer: def.disableInterval ? def.disableInterval * 0.4 : 0,
    smiteTimer: def.smiteInterval ? def.smiteInterval * 0.6 : 0,
    rootImmune: def.rootImmune ?? false,
    shieldAbsorbed: 0,
    enraged: false,
    rallyTimer: def.rallyInterval ? def.rallyInterval * 0.55 : 0,
    summonTimer: def.summonInterval ? def.summonInterval * 0.55 : 0,
    summoned: 0,
  };
  if (def.boss) {
    state.bossId = enemy.id;
    state.events.push({ type: 'bossSpawn', enemyType: type, x: enemy.x, z: enemy.z });
  } else if (def.miniboss) {
    state.events.push({ type: 'minibossSpawn', enemyType: type, x: enemy.x, z: enemy.z });
  }
  return enemy;
}

/** Spawn a single living enemy at the start of its lane (returns it; caller pushes). */
export function spawnEnemy(
  state: GameState,
  type: EnemyType,
  laneIndex: number,
  lane: Lane,
  variant?: EnemyVariant,
): EnemyState {
  return buildEnemy(state, type, laneIndex, lane, 0, variant);
}

/** Spawn an enemy at a given lane distance and append it to `state.enemies` (summons / helpers). */
export function spawnEnemyAt(
  state: GameState,
  type: EnemyType,
  laneIndex: number,
  lane: Lane,
  dist: number,
  variant?: EnemyVariant,
): EnemyState {
  const enemy = buildEnemy(state, type, laneIndex, lane, dist, variant);
  state.enemies.push(enemy);
  return enemy;
}
