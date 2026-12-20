import {
  ENEMIES,
  TOWERS,
  WAVES,
  isAuraEnemy,
  isBossEnemy,
  isMinibossEnemy,
  waveCountForMap,
  waveDef,
} from '../src/data/balance';
import { resolveDifficulty } from '../src/data/difficulty';
import { SKILL_NODES, computeMetaBonuses } from '../src/data/meta';
import { MAPS, MAP_ORDER } from '../src/data/maps';
import {
  FIXED_DT,
  buildOrUpgradeCivic,
  buildTower,
  civicNextCost,
  createGameState,
  cycleTowerTargeting,
  drainEvents,
  specializeTower,
  stepSim,
  towerBuildCost,
  towerUpgradeCost,
  upgradeTower,
} from '../src/sim/gameState';
import { getMapLanes } from '../src/sim/pathing';
import { tryCastSpell } from '../src/sim/spells';
import {
  flockRadiusFor,
  meteorRadiusFor,
  mistRadiusFor,
  novaRadiusFor,
} from '../src/sim/spellScaling';
import { startWave } from '../src/sim/waveManager';
import { ZERO_META_BONUSES } from '../src/types';
import type {
  EnemyState,
  EnemyType,
  GameState,
  MapDefinition,
  MapId,
  MetaBonuses,
  ResolvedDifficulty,
  SpellId,
  TowerBranch,
  TowerType,
} from '../src/types';

export interface AiOptions {
  verbose?: boolean;
  spells?: boolean;
  buildings?: boolean;
  /** Optional override of which plots to use (indices into map.towerPlots). */
  plotOrder?: number[];
  /** Difficulty preset for the run (defaults to Normal/Nightfall). */
  difficulty?: ResolvedDifficulty;
  /** Codex Sanguinis bonuses for the run (defaults to zero meta). */
  meta?: MetaBonuses;
}

const ALL_SPELLS: SpellId[] = ['mist', 'swoop', 'nova', 'bloodmoon', 'flock', 'meteor', 'pact', 'veil'];

function zeroSpellCounts(): Record<SpellId, number> {
  return { mist: 0, swoop: 0, nova: 0, bloodmoon: 0, flock: 0, meteor: 0, pact: 0, veil: 0 };
}

/* ------------------------------------------------------------------ */
/* Plot scoring (layout-agnostic): greedy marginal lane coverage       */
/* ------------------------------------------------------------------ */

interface LanePoint {
  x: number;
  z: number;
  /** Coverage weight: road nearer the village gate matters more (kill zone & final stand). */
  w: number;
}

const lanePointCache = new WeakMap<MapDefinition, LanePoint[]>();

/** Evenly sampled road points across every lane of the map (cached per map). */
function laneSamplePoints(map: MapDefinition): LanePoint[] {
  let pts = lanePointCache.get(map);
  if (pts) return pts;
  pts = [];
  for (const lane of getMapLanes(map)) {
    const spacing = lane.length / Math.max(1, lane.points.length - 1);
    const step = Math.max(1, Math.round(0.45 / Math.max(0.05, spacing)));
    const denom = Math.max(1, lane.points.length - 1);
    for (let i = 0; i < lane.points.length; i += step) {
      const p = lane.points[i];
      pts.push({ x: p.x, z: p.z, w: 0.75 + 0.75 * (i / denom) });
    }
  }
  lanePointCache.set(map, pts);
  return pts;
}

/**
 * Pick the empty plot that adds the most *uncovered* lane length for this
 * tower's range. Road already inside an existing tower's range is still worth
 * a little (kill-zone stacking), so defences spread across every lane first
 * and fill the gaps along each road afterwards.
 */
function bestEmptyPlot(state: GameState, type: TowerType, opts: AiOptions): string | null {
  const occupied = new Set(state.towers.map((t) => t.plotId));
  if (opts.plotOrder && opts.plotOrder.length > 0) {
    for (const idx of opts.plotOrder) {
      const p = state.map.towerPlots[idx];
      if (p && !occupied.has(p.id)) return p.id;
    }
  }
  const pts = laneSamplePoints(state.map);
  const rangeMul = 1 + (state.meta.towerRange ?? 0);
  const covered = new Uint8Array(pts.length);
  for (const t of state.towers) {
    const r = towerRangeFor(t) * rangeMul;
    const r2 = r * r;
    for (let i = 0; i < pts.length; i++) {
      if (covered[i]) continue;
      const dx = pts[i].x - t.x;
      const dz = pts[i].z - t.z;
      if (dx * dx + dz * dz <= r2) covered[i] = 1;
    }
  }
  const range = TOWERS[type].levels.lv1.range * rangeMul;
  const r2 = range * range;
  let best: string | null = null;
  let bestScore = -1;
  let bestRaw = 0;
  for (const p of state.map.towerPlots) {
    if (occupied.has(p.id)) continue;
    let score = 0;
    let raw = 0;
    for (let i = 0; i < pts.length; i++) {
      const dx = pts[i].x - p.x;
      const dz = pts[i].z - p.z;
      if (dx * dx + dz * dz <= r2) {
        raw += pts[i].w;
        score += (covered[i] ? 0.4 : 1) * pts[i].w;
      }
    }
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = p.id;
      bestRaw = raw;
    }
  }
  // A plot that barely reaches any lane (e.g. leftover short-range spots) is not worth a tower.
  return bestRaw >= 3 ? best : null;
}

function towerRangeFor(t: { type: TowerType; level: 1 | 2 | 3; branch: TowerBranch | null }): number {
  const levels = TOWERS[t.type].levels;
  if (t.level <= 1) return levels.lv1.range;
  if (t.level === 2) return levels.lv2.range;
  return (t.branch === 'B' ? levels.branchB.level : levels.branchA.level).range;
}

/* ------------------------------------------------------------------ */
/* Build plan                                                          */
/* ------------------------------------------------------------------ */

const AI_PLAN: TowerType[] = [
  'spire',
  'spire',
  'cauldron',
  'furnace',
  'spire',
  'tesla',
  'cauldron',
  'beam',
  'ballista',
  'spire',
  'beam',
  'tesla',
  'obelisk',
  'furnace',
  'cauldron',
  'ballista',
  'beam',
  'tesla',
  'furnace',
  'obelisk',
];

// Spires always take Crimson Impale and Rays always take Eclipse Ray: armor-piercing
// single-target damage is far more valuable against bosses & paladins than the
// Bat Roost / Prism alternatives, which spread damage over weak targets.
const BRANCH_PLAN: Record<TowerType, [TowerBranch, TowerBranch]> = {
  spire: ['A', 'A'],
  cauldron: ['A', 'B'],
  obelisk: ['B', 'A'],
  beam: ['A', 'A'],
  tesla: ['A', 'B'],
  ballista: ['A', 'B'],
  furnace: ['A', 'B'],
};

/**
 * Preferred targeting per tower type: precision towers prioritize aura bearers
 * and bosses (Disruptor: clerics, witch hunters, inquisitors, the Seraph), AoE
 * towers stay on First to trim the front of the column before it reaches the gate.
 */
const AI_TARGETING: Partial<Record<TowerType, GameState['towers'][number]['targeting']>> = {
  spire: 'disruptor',
  beam: 'disruptor',
  ballista: 'disruptor',
  cauldron: 'first',
  tesla: 'first',
  furnace: 'first',
};

function branchFor(state: GameState, tower: { type: TowerType }): TowerBranch {
  const sameSpecialized = state.towers.filter((x) => x.type === tower.type && x.level === 3).length;
  return BRANCH_PLAN[tower.type][sameSpecialized % 2];
}

const AI_HEAVY: Set<EnemyType> = new Set([
  'knight',
  'witch_hunter',
  'cleric',
  'paladin',
  'battering_ram',
  'inquisitor',
  'seraph',
  'crusader',
]);

/* ------------------------------------------------------------------ */
/* Spending AI                                                         */
/* ------------------------------------------------------------------ */

function nextPlanType(towerCount: number): TowerType {
  return towerCount < AI_PLAN.length
    ? AI_PLAN[towerCount]
    : AI_PLAN[(towerCount - AI_PLAN.length) % AI_PLAN.length];
}

/** While a real boss is on the field, precision towers switch to Strongest to burn it down. */
function updateTargeting(state: GameState): void {
  let bossOnField = false;
  for (const e of state.enemies) {
    if (!e.dead && ENEMIES[e.type].boss) {
      bossOnField = true;
      break;
    }
  }
  for (const t of state.towers) {
    const base = AI_TARGETING[t.type];
    if (!base) continue;
    let desired = base;
    // Boss fight: every combat tower focuses the biggest threat in range (the boss) instead of front-line fodder.
    if (bossOnField) desired = 'strongest';
    if (t.targeting === desired) continue;
    let guard = 0;
    while (t.targeting !== desired && guard++ < 4) cycleTowerTargeting(state, t.id);
  }
}

export function aiSpend(state: GameState, opts: AiOptions = {}): void {
  const useBuildings = opts.buildings !== false;
  const waveNum = state.waveIndex + 1;
  const towerCap = Math.min(state.map.towerPlots.length, waveNum + 3);
  updateTargeting(state);

  let guard = 0;
  while (guard++ < 48) {
    let acted = false;

    // --- 1. New tower first: cheap early spires / splash cover every lane before luxuries. ---
    if (state.towers.length < towerCap) {
      const nextType = nextPlanType(state.towers.length);
      const cost = towerBuildCost(state, nextType);
      if (state.blood >= cost) {
        const plotId = bestEmptyPlot(state, nextType, opts);
        if (plotId && buildTower(state, plotId, nextType).ok) {
          const built = state.towers[state.towers.length - 1];
          const wantMode = AI_TARGETING[nextType];
          let guardMode = 0;
          while (wantMode && built.targeting !== wantMode && guardMode++ < 4) {
            cycleTowerTargeting(state, built.id);
          }
          acted = true;
          continue;
        }
      }
    }
    const nextTowerCost = state.towers.length < towerCap ? towerBuildCost(state, nextPlanType(state.towers.length)) : 6;

    // --- 2. Civic buildings: only once a solid tower line exists and the next tower stays affordable. ---
    if (useBuildings) {
      const wants: {
        type: 'winery' | 'apothecary' | 'belfry';
        lv1Wave: number;
        lv1Towers: number;
        lv2Wave: number;
        lv2Towers: number;
      }[] = [
        { type: 'winery', lv1Wave: 1, lv1Towers: 2, lv2Wave: 4, lv2Towers: 5 },
        { type: 'apothecary', lv1Wave: 3, lv1Towers: 4, lv2Wave: 7, lv2Towers: 7 },
        { type: 'belfry', lv1Wave: 4, lv1Towers: 5, lv2Wave: 8, lv2Towers: 8 },
      ];
      for (const w of wants) {
        // Support maps with one or several plots of each civic building type.
        for (const b of state.buildings) {
          if (b.type !== w.type || b.level >= 2) continue;
          const minWave = b.level === 0 ? w.lv1Wave : w.lv2Wave;
          const minTowers = b.level === 0 ? w.lv1Towers : w.lv2Towers;
          if (waveNum < minWave || state.towers.length < minTowers) continue;
          const cost = civicNextCost(state, b.plotId);
          if (cost === null) continue;
          if (state.blood >= cost + nextTowerCost) {
            if (buildOrUpgradeCivic(state, b.plotId).ok) {
              acted = true;
              break;
            }
          }
        }
        if (acted) break;
      }
      if (acted) continue;
    }

    // --- 3. Upgrade Level 1 - Level 2 (cheapest first). ---
    const level1 = state.towers.filter((t) => t.level === 1);
    level1.sort((a, b) => (towerUpgradeCost(state, a) ?? Infinity) - (towerUpgradeCost(state, b) ?? Infinity));
    for (const t of level1) {
      const cost = towerUpgradeCost(state, t);
      if (cost !== null && state.blood >= cost) {
        if (upgradeTower(state, t.id).ok) {
          acted = true;
          break;
        }
      }
    }
    if (acted) continue;

    // --- 4. Specialize Level 2 - Branch 3A / 3B (cheapest first, alternating branches per type). ---
    const level2 = state.towers.filter((t) => t.level === 2);
    level2.sort((a, b) => {
      const ca = towerUpgradeCost(state, a, branchFor(state, a)) ?? Infinity;
      const cb = towerUpgradeCost(state, b, branchFor(state, b)) ?? Infinity;
      return ca - cb;
    });
    for (const t of level2) {
      const branch = branchFor(state, t);
      const cost = towerUpgradeCost(state, t, branch);
      if (cost !== null && state.blood >= cost) {
        if (specializeTower(state, t.id, branch).ok) {
          acted = true;
          break;
        }
      }
    }
    if (!acted) break;
  }
}

/* ------------------------------------------------------------------ */
/* Spellcasting AI (loadout-aware, supports all 8 spells)              */
/* ------------------------------------------------------------------ */

function densestCluster(
  state: GameState,
  radius: number,
): { enemy: EnemyState; count: number; heavy: number; score: number } {
  const enemies = state.enemies;
  let best = enemies[0];
  let bestScore = -1;
  let bestCount = 0;
  let bestHeavy = 0;
  const r2 = radius * radius;
  for (const a of enemies) {
    let count = 0;
    let heavy = 0;
    for (const b of enemies) {
      if (b.dead) continue;
      const dx = a.x - b.x;
      const dz = a.z - b.z;
      if (dx * dx + dz * dz <= r2) {
        count++;
        if (AI_HEAVY.has(b.type)) heavy++;
      }
    }
    const score = count + heavy * 1.5;
    if (score > bestScore) {
      bestScore = score;
      best = a;
      bestCount = count;
      bestHeavy = heavy;
    }
  }
  return { enemy: best, count: bestCount, heavy: bestHeavy, score: bestScore };
}

export function aiCastSpells(state: GameState): Record<SpellId, number> {
  const counts = zeroSpellCounts();
  if (state.phase === 'victory' || state.phase === 'defeat') return counts;
  const slots = new Set<SpellId>(state.spellSlots);
  if (slots.size === 0) return counts;
  const spells = state.spells;
  const gateX = state.map.villageGateAnchor.x;
  const gateZ = state.map.villageGateAnchor.z;

  // Sanguine Pact is pure income: cast the moment it is ready (also between waves).
  if (slots.has('pact') && spells.pact.cooldown <= 0) {
    if (tryCastSpell(state, 'pact', gateX, gateZ)) counts.pact++;
  }

  if (state.phase !== 'wave' || state.enemies.length === 0) return counts;
  const readyForWave = ALL_SPELLS.some((id) => id !== 'pact' && slots.has(id) && spells[id].cooldown <= 0);
  if (!readyForWave) return counts;

  const enemies = state.enemies;
  const sp = state.meta.spellPower ?? 0;
  const bossAlive = state.bossId !== null;
  const boss = bossAlive ? enemies.find((e) => ENEMIES[e.type].boss) ?? null : null;
  const miniboss = enemies.find((e) => ENEMIES[e.type].miniboss) ?? null;
  const heavyThreat = bossAlive || !!miniboss;

  // 1. Umbral Veil: during boss fights or large pushes, if not already active.
  if (slots.has('veil') && spells.veil.cooldown <= 0 && state.clock >= state.veilUntil) {
    if (heavyThreat || enemies.length >= 8) {
      if (tryCastSpell(state, 'veil', gateX, gateZ)) counts.veil++;
    }
  }

  // 2. Blood Moon: boss/miniboss fight or a real horde on the field.
  if (slots.has('bloodmoon') && spells.bloodmoon.cooldown <= 0) {
    if (heavyThreat || enemies.length >= 5) {
      let anchor = enemies[0];
      for (const e of enemies) if (e.t > anchor.t) anchor = e;
      if (tryCastSpell(state, 'bloodmoon', anchor.x, anchor.z)) counts.bloodmoon++;
    }
  }

  // 3. Blood Nova: dense cluster, heavy pair, or the boss.
  if (slots.has('nova') && spells.nova.cooldown <= 0) {
    const cluster = densestCluster(state, novaRadiusFor(sp) * 0.8);
    if (cluster.count >= 3 || (cluster.count >= 2 && cluster.heavy >= 1) || bossAlive) {
      const target = boss ?? cluster.enemy;
      if (tryCastSpell(state, 'nova', target.x, target.z)) counts.nova++;
    }
  }

  // 4. Crimson Meteor: huge armor-piercing burst; use eagerly on pairs / bosses / minibosses.
  if (slots.has('meteor') && spells.meteor.cooldown <= 0) {
    const cluster = densestCluster(state, meteorRadiusFor(sp) * 0.8);
    if (cluster.count >= 2 || heavyThreat) {
      const target = boss ?? miniboss ?? cluster.enemy;
      if (tryCastSpell(state, 'meteor', target.x, target.z)) counts.meteor++;
    }
  }

  // 5. Blood Mist: silence aura enemies (chaplain, witch hunter, inquisitor, seraph) or blanket a big pack.
  if (slots.has('mist') && spells.mist.cooldown <= 0) {
    let target: EnemyState | null = null;
    for (const e of enemies) {
      if (!isAuraEnemy(e.type) || e.inMist) continue;
      if (ENEMIES[e.type].boss) {
        target = e;
        break;
      }
      let near = 0;
      for (const b of enemies) {
        const dx = e.x - b.x;
        const dz = e.z - b.z;
        if (dx * dx + dz * dz <= 2.4 * 2.4) near++;
      }
      if (near >= 3) {
        target = e;
        break;
      }
    }
    if (!target) {
      const cluster = densestCluster(state, mistRadiusFor(sp) * 0.8);
      if (cluster.count >= 5) target = cluster.enemy;
    }
    if (target && tryCastSpell(state, 'mist', target.x, target.z)) counts.mist++;
  }

  // 6. Carrion Flock: DoT + silence + slow; similar trigger to Mist but also good on packs.
  if (slots.has('flock') && spells.flock.cooldown <= 0) {
    let target: EnemyState | null = null;
    for (const e of enemies) {
      if (!isAuraEnemy(e.type) || e.inMist) continue;
      if (ENEMIES[e.type].boss) {
        target = e;
        break;
      }
      let near = 0;
      for (const b of enemies) {
        const dx = e.x - b.x;
        const dz = e.z - b.z;
        if (dx * dx + dz * dz <= 2.4 * 2.4) near++;
      }
      if (near >= 3) {
        target = e;
        break;
      }
    }
    if (!target) {
      const cluster = densestCluster(state, flockRadiusFor(sp) * 0.8);
      if (cluster.count >= 4) target = cluster.enemy;
    }
    if (target && tryCastSpell(state, 'flock', target.x, target.z)) counts.flock++;
  }

  // 7. Crimson Swoop: slash clusters or finish a wounded heavy.
  if (slots.has('swoop') && spells.swoop.cooldown <= 0) {
    const cluster = densestCluster(state, 2.0);
    const woundedHeavy = enemies.find((e) => AI_HEAVY.has(e.type) && e.hp / e.maxHp <= 0.45);
    if (cluster.count >= 3 || (cluster.count >= 2 && cluster.heavy >= 1)) {
      if (tryCastSpell(state, 'swoop', cluster.enemy.x, cluster.enemy.z)) counts.swoop++;
    } else if (woundedHeavy) {
      if (tryCastSpell(state, 'swoop', woundedHeavy.x, woundedHeavy.z)) counts.swoop++;
    }
  }

  return counts;
}

/* ------------------------------------------------------------------ */
/* Playthrough driver                                                  */
/* ------------------------------------------------------------------ */

export interface PlaythroughEvents {
  minibossSpawns: number;
  crusaderSpawns: number;
  bossSpawns: number;
  bossDeaths: number;
  seraphSpawns: number;
  seraphDeaths: number;
  enrages: number;
  seraphEnrages: number;
  summons: number;
  seraphSummons: number;
}

export interface PlaythroughResult {
  mapId: string;
  difficultyId: string;
  waveCount: number;
  result: 'victory' | 'defeat';
  wavesCleared: number;
  gateHp: number;
  gateMaxHp: number;
  blood: number;
  timePlayed: number;
  stats: GameState['stats'];
  towers: { type: string; level: number; branch: string | null; shots: number; kills: number }[];
  buildings: { type: string; level: number }[];
  spellsUsed: Record<SpellId, number>;
  events: PlaythroughEvents;
  log: string[];
}

export function playthrough(mapId: keyof typeof MAPS, opts: AiOptions = {}): PlaythroughResult {
  const map: MapDefinition = MAPS[mapId];
  const difficulty = opts.difficulty ?? resolveDifficulty('normal');
  const state = createGameState(map, { difficulty, meta: opts.meta ?? ZERO_META_BONUSES });
  const waveCount = waveCountForMap(map.id);
  const log: string[] = [];
  let simTime = 0;
  let waveStartClock = 0;
  const spellsUsed = zeroSpellCounts();
  const seen: PlaythroughEvents = {
    minibossSpawns: 0,
    crusaderSpawns: 0,
    bossSpawns: 0,
    bossDeaths: 0,
    seraphSpawns: 0,
    seraphDeaths: 0,
    enrages: 0,
    seraphEnrages: 0,
    summons: 0,
    seraphSummons: 0,
  };
  const maxSimSeconds = 60 * 90;
  let thinkTimer = 0;

  const castSpells = (): void => {
    if (opts.spells === false) return;
    const cast = aiCastSpells(state);
    for (const id of ALL_SPELLS) spellsUsed[id] += cast[id];
  };

  while (state.phase !== 'victory' && state.phase !== 'defeat' && simTime < maxSimSeconds) {
    if (state.phase === 'interwave') {
      // Cast instant globals (Pact) before spending, then start the wave right away.
      castSpells();
      aiSpend(state, opts);
      if (startWave(state, true)) {
        log.push(
          `  Wave ${state.waveIndex + 1}/${waveCount} start at t=${simTime.toFixed(1)}s blood=${state.blood} gate=${state.gateHp}/${state.gateMaxHp} towers=${state.towers.length} enemies=${state.spawnQueue.length}`,
        );
      }
      thinkTimer = 0;
    } else {
      thinkTimer -= FIXED_DT;
      if (thinkTimer <= 0) {
        aiSpend(state, opts);
        thinkTimer = 0.25;
      }
      castSpells();
    }
    stepSim(state, FIXED_DT);
    simTime += FIXED_DT;
    for (const ev of drainEvents(state)) {
      if (ev.type === 'waveComplete') {
        const dur = simTime - waveStartClock;
        waveStartClock = simTime;
        log.push(
          `  Wave ${ev.wave}/${waveCount} COMPLETE t=${simTime.toFixed(1)}s (${dur.toFixed(1)}s) gate=${state.gateHp}/${state.gateMaxHp} blood=${state.blood} kills=${state.stats.kills} leaks=${state.stats.leaks}`,
        );
      } else if (ev.type === 'warcampUpgraded') {
        log.push(`  Warcamp upgraded to stage ${ev.stage} at t=${simTime.toFixed(1)}s`);
      } else if (ev.type === 'minibossSpawn') {
        seen.minibossSpawns += 1;
        if (ev.enemyType === 'crusader') seen.crusaderSpawns += 1;
        log.push(`  MINIBOSS SPAWN ${ev.enemyType} at t=${simTime.toFixed(1)}s`);
      } else if (ev.type === 'bossSpawn') {
        seen.bossSpawns += 1;
        if (ev.enemyType === 'seraph') seen.seraphSpawns += 1;
        log.push(`  BOSS SPAWN ${ev.enemyType} at t=${simTime.toFixed(1)}s`);
      } else if (ev.type === 'bossDeath') {
        seen.bossDeaths += 1;
        if (ev.enemyType === 'seraph') seen.seraphDeaths += 1;
        log.push(`  BOSS SLAIN ${ev.enemyType} at t=${simTime.toFixed(1)}s`);
      } else if (ev.type === 'enrage') {
        seen.enrages += 1;
        if (ev.enemyType === 'seraph') seen.seraphEnrages += 1;
        log.push(`  ENRAGE ${ev.enemyType} at t=${simTime.toFixed(1)}s`);
      } else if (ev.type === 'summon') {
        seen.summons += 1;
        if (ev.enemyType === 'seraph') seen.seraphSummons += 1;
        log.push(`  SUMMON ${ev.enemyType} - ${ev.count}x ${ev.summonedType} at t=${simTime.toFixed(1)}s`);
      }
    }
  }
  log.push(
    `RESULT ${state.phase.toUpperCase()} on ${map.name} [${difficulty.name}]: waves=${state.stats.wavesCleared}/${waveCount} gate=${state.gateHp}/${state.gateMaxHp} blood=${state.blood} kills=${state.stats.kills} leaks=${state.stats.leaks} bosses=${state.stats.bossesKilled} elites=${state.stats.elitesKilled} time=${simTime.toFixed(1)}s spells(mist=${spellsUsed.mist}, swoop=${spellsUsed.swoop}, nova=${spellsUsed.nova}, bloodmoon=${spellsUsed.bloodmoon}, flock=${spellsUsed.flock}, meteor=${spellsUsed.meteor}, pact=${spellsUsed.pact}, veil=${spellsUsed.veil})`,
  );
  return {
    mapId,
    difficultyId: difficulty.id,
    waveCount,
    result: state.phase === 'victory' ? 'victory' : 'defeat',
    wavesCleared: state.stats.wavesCleared,
    gateHp: state.gateHp,
    gateMaxHp: state.gateMaxHp,
    blood: state.blood,
    timePlayed: simTime,
    stats: state.stats,
    towers: state.towers.map((t) => ({ type: t.type, level: t.level, branch: t.branch, shots: t.shotsFired, kills: t.kills })),
    buildings: state.buildings.map((b) => ({ type: b.type, level: b.level })),
    spellsUsed,
    events: seen,
    log,
  };
}

/* ------------------------------------------------------------------ */
/* Full verification suite (`all`)                                     */
/* ------------------------------------------------------------------ */

function fullSkillMeta(): MetaBonuses {
  const skills: Record<string, number> = {};
  for (const n of SKILL_NODES) skills[n.id] = n.maxRank;
  return computeMetaBonuses(skills);
}

function bossesInWaves(waves: number): number {
  let total = 0;
  for (let w = 1; w <= waves; w++) {
    for (const g of waveDef(w).groups) if (isBossEnemy(g.type)) total += g.count;
  }
  return total;
}

function minibossesInWaves(waves: number): number {
  let total = 0;
  for (let w = 1; w <= waves; w++) {
    for (const g of waveDef(w).groups) if (isMinibossEnemy(g.type)) total += g.count;
  }
  return total;
}

function runVerification(): void {
  const mapIds = MAP_ORDER.filter((id) => !!MAPS[id]) as MapId[];
  const metaFull = fullSkillMeta();
  let checksPassed = 0;
  let checksFailed = 0;
  const ok = (msg: string): void => {
    checksPassed++;
    console.log(`  PASS  ${msg}`);
  };
  const fail = (msg: string): void => {
    checksFailed++;
    console.log(`  FAIL  ${msg}`);
  };
  const summarize = (label: string, id: MapId, res: PlaythroughResult): void => {
    console.log(
      `${label.padEnd(20)} ${id.padEnd(18)} ${res.result.toUpperCase().padEnd(7)} waves=${res.wavesCleared}/${res.waveCount} gate=${res.gateHp}/${res.gateMaxHp} leaks=${res.stats.leaks} kills=${res.stats.kills} elites=${res.stats.elitesKilled} bosses=${res.stats.bossesKilled} time=${res.timePlayed.toFixed(0)}s spells=${JSON.stringify(res.spellsUsed)}`,
    );
  };

  console.log(`\n=== CRIMSON HEARTH V2 PLAYTEST - ${mapIds.length} maps (10/12/15/18/20 waves) ===`);

  /* 0. Static roster checks: miniboss / boss waves exist & are composed as designed. */
  console.log('\n[Wave table] miniboss & boss compositions');
  const sWavesOk = WAVES.length === 20 && waveCountForMap('lantern_hollow') === 10 && waveCountForMap('sunken_bridge') === 12 && waveCountForMap('moonlit_crossroads') === 15 && waveCountForMap('emberfall_quarry') === 18 && waveCountForMap('drowned_abbey') === 20;
  if (sWavesOk) ok('WAVES has 20 waves; map wave counts are 10/12/15/18/20');
  else fail('Wave table / map wave counts mismatch');
  const countType = (w: number, type: EnemyType): number => waveDef(w).groups.filter((g) => g.type === type).reduce((s, g) => s + g.count, 0);
  if (countType(5, 'crusader') === 1) ok('Wave 5 contains the Crusader Marshal miniboss');
  else fail(`Wave 5 crusader count = ${countType(5, 'crusader')}`);
  if (countType(10, 'inquisitor') === 1 && countType(10, 'seraph') === 0) ok('Wave 10 contains 1 Grand Inquisitor');
  else fail('Wave 10 boss composition mismatch');
  if (countType(15, 'inquisitor') === 2) ok('Wave 15 contains 2 Grand Inquisitors');
  else fail(`Wave 15 inquisitor count = ${countType(15, 'inquisitor')}`);
  if (countType(20, 'seraph') === 1 && countType(20, 'inquisitor') === 2) ok('Wave 20 contains the Dawnbringer Seraph + 2 Grand Inquisitors');
  else fail(`Wave 20 composition mismatch (seraph=${countType(20, 'seraph')}, inquisitors=${countType(20, 'inquisitor')})`);

  /* 1. Normal / zero meta: every map must be cleared with a mixed roster, buildings & spells. */
  console.log('\n[Normal - zero meta] clear every map at its own wave count with mixed towers, civic buildings & spells');
  const normalRuns = new Map<MapId, PlaythroughResult>();
  for (const id of mapIds) {
    const res = playthrough(id, { difficulty: resolveDifficulty('normal'), meta: ZERO_META_BONUSES });
    normalRuns.set(id, res);
    summarize('normal', id, res);
    const needWaves = waveCountForMap(id);
    if (res.result !== 'victory' || res.wavesCleared !== needWaves) {
      fail(`Normal: ${id} not cleared (waves=${res.wavesCleared}/${needWaves}, gate=${res.gateHp}/${res.gateMaxHp})`);
    } else {
      ok(`Normal: ${id} cleared ${needWaves}/${needWaves} waves (gate ${res.gateHp}/${res.gateMaxHp}, leaks ${res.stats.leaks})`);
    }
    const types = new Set(res.towers.map((t) => t.type));
    const built = res.buildings.filter((b) => b.level > 0).map((b) => b.type);
    const specialized = res.towers.filter((t) => t.level === 3).length;
    const spellsCast = Object.values(res.spellsUsed).reduce((a, b) => a + b, 0);
    if (res.towers.length < 3 || types.size < 3) fail(`Normal: ${id} did not field a mixed tower roster (${[...types].join(', ') || 'none'})`);
    if (new Set(built).size < 2) fail(`Normal: ${id} did not build mixed civic buildings (${built.join(', ') || 'none'})`);
    if (specialized < 1) fail(`Normal: ${id} did not specialize any tower`);
    if (spellsCast < 1) fail(`Normal: ${id} did not cast any spells`);

    const expMini = minibossesInWaves(needWaves);
    if (res.events.crusaderSpawns >= expMini && res.events.minibossSpawns >= expMini) {
      ok(`Normal: ${id} spawned the Crusader Marshal miniboss on wave 5`);
    } else {
      fail(`Normal: ${id} missing crusader miniboss spawn (${res.events.crusaderSpawns})`);
    }
    const expBosses = bossesInWaves(needWaves);
    if (res.events.bossSpawns >= expBosses && res.events.bossDeaths >= expBosses && res.stats.bossesKilled >= expBosses) {
      ok(`Normal: ${id} spawned & slew all ${expBosses} boss(es) across its campaign`);
    } else {
      fail(`Normal: ${id} boss mismatch (spawns=${res.events.bossSpawns}, deaths=${res.events.bossDeaths}, killed=${res.stats.bossesKilled}, expected=${expBosses})`);
    }
    if (needWaves >= 20) {
      if (res.events.seraphSpawns >= 1 && res.events.seraphDeaths >= 1 && res.events.seraphEnrages >= 1) {
        ok(`Normal: ${id} - Seraph spawned, entered Daybreak enrage during wave 20 and was slain`);
      } else {
        fail(`Normal: ${id} - Seraph enrage/death not observed (spawns=${res.events.seraphSpawns}, enrages=${res.events.seraphEnrages}, deaths=${res.events.seraphDeaths})`);
      }
    }
  }

  /* 2. Story must be easier than Normal. */
  console.log('\n[Difficulty sanity] Story easier than Normal (same AI, zero meta)');
  const storyMods = resolveDifficulty('story').mods;
  const normalMods = resolveDifficulty('normal').mods;
  if (
    storyMods.hpMul < normalMods.hpMul &&
    storyMods.speedMul < normalMods.speedMul &&
    storyMods.densityMul < normalMods.densityMul &&
    storyMods.eliteChance < normalMods.eliteChance &&
    storyMods.gateHpMul > normalMods.gateHpMul &&
    storyMods.startBloodMul > normalMods.startBloodMul
  ) {
    ok('Story modifiers are strictly gentler than Normal');
  } else {
    fail('Story modifiers are not gentler than Normal');
  }
  for (const id of mapIds) {
    const normal = normalRuns.get(id)!;
    const story = playthrough(id, { difficulty: resolveDifficulty('story'), meta: ZERO_META_BONUSES });
    summarize('story', id, story);
    const easier =
      story.result === 'victory' &&
      story.wavesCleared >= normal.wavesCleared &&
      story.gateHp >= normal.gateHp &&
      story.stats.leaks <= normal.stats.leaks;
    if (!easier) {
      fail(`Story: ${id} not at least as easy as Normal (waves ${story.wavesCleared} vs ${normal.wavesCleared}, gate ${story.gateHp} vs ${normal.gateHp}, leaks ${story.stats.leaks} vs ${normal.stats.leaks})`);
    } else {
      ok(`Story: ${id} at least as easy as Normal (gate ${story.gateHp} vs ${normal.gateHp}, leaks ${story.stats.leaks} vs ${normal.stats.leaks})`);
    }
  }

  /* 3. Fully-skilled Codex Sanguinis must beat Veteran & Nightmare on every map. */
  console.log('\n[Codex Sanguinis - full skill tree] Veteran & Nightmare must fall on all maps');
  for (const diffId of ['veteran', 'nightmare'] as const) {
    for (const id of mapIds) {
      const res = playthrough(id, { difficulty: resolveDifficulty(diffId), meta: metaFull });
      summarize(`meta+${diffId}`, id, res);
      const needWaves = waveCountForMap(id);
      if (res.result !== 'victory' || res.wavesCleared !== needWaves) {
        fail(`Full-meta ${diffId}: ${id} not cleared (waves=${res.wavesCleared}/${needWaves}, gate=${res.gateHp}/${res.gateMaxHp})`);
      } else {
        ok(`Full-meta ${diffId}: ${id} cleared ${needWaves}/${needWaves} waves (gate ${res.gateHp}/${res.gateMaxHp}, leaks=${res.stats.leaks})`);
      }
    }
  }

  console.log(`\n================ PLAYTEST SUMMARY: ${checksPassed} passed, ${checksFailed} failed ================\n`);
  process.exitCode = checksFailed > 0 ? 1 : 0;
}

// CLI entry
const isMain = typeof process !== 'undefined' && process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('simPlaytest.ts');
if (isMain) {
  const which = process.argv[2] as string | undefined;
  if (which && which !== 'all' && (MAPS as Record<string, MapDefinition>)[which]) {
    const res = playthrough(which as keyof typeof MAPS, { verbose: true });
    console.log(`\n=== ${which} ===`);
    for (const l of res.log) console.log(l);
    console.log('towers', res.towers);
    console.log('buildings', res.buildings);
    process.exitCode = res.result === 'victory' ? 0 : 1;
  } else {
    runVerification();
  }
}
