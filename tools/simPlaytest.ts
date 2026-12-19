import {
  ENEMIES,
  TOWERS,
  isAuraEnemy,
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
  drainEvents,
  specializeTower,
  stepSim,
  towerBuildCost,
  towerUpgradeCost,
  upgradeTower,
} from '../src/sim/gameState';
import { getMapLanes } from '../src/sim/pathing';
import { tryCastSpell } from '../src/sim/spells';
import { mistRadiusFor, novaRadiusFor } from '../src/sim/spellScaling';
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

/* ------------------------------------------------------------------ */
/* Plot scoring (layout-agnostic)                                      */
/* ------------------------------------------------------------------ */

function plotCoverage(
  state: GameState,
  x: number,
  z: number,
  range: number,
  lanes: ReturnType<typeof getMapLanes>,
): number {
  const r2 = range * range;
  let score = 0;
  for (const lane of lanes) {
    const spacing = lane.length / Math.max(1, lane.points.length - 1);
    const step = Math.max(1, Math.round(0.45 / Math.max(0.05, spacing)));
    for (let i = 0; i < lane.points.length; i += step) {
      const p = lane.points[i];
      const dx = p.x - x;
      const dz = p.z - z;
      if (dx * dx + dz * dz <= r2) score += 1;
    }
  }
  return score;
}

/** Pick the empty plot covering the most lane length for this tower's range. */
function bestEmptyPlot(state: GameState, type: TowerType, opts: AiOptions): string | null {
  const occupied = new Set(state.towers.map((t) => t.plotId));
  if (opts.plotOrder && opts.plotOrder.length > 0) {
    for (const idx of opts.plotOrder) {
      const p = state.map.towerPlots[idx];
      if (p && !occupied.has(p.id)) return p.id;
    }
  }
  const lanes = getMapLanes(state.map);
  const range = TOWERS[type].levels.lv1.range;
  let best: string | null = null;
  let bestScore = -1;
  for (const p of state.map.towerPlots) {
    if (occupied.has(p.id)) continue;
    const score = plotCoverage(state, p.x, p.z, range, lanes);
    if (score > bestScore) {
      bestScore = score;
      best = p.id;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Build plan                                                          */
/* ------------------------------------------------------------------ */

const AI_PLAN: TowerType[] = [
  'cauldron',
  'spire',
  'furnace',
  'spire',
  'tesla',
  'beam',
  'cauldron',
  'ballista',
  'tesla',
  'beam',
  'furnace',
  'obelisk',
  'spire',
  'cauldron',
  'beam',
  'tesla',
  'ballista',
  'furnace',
  'obelisk',
  'ballista',
];

const BRANCH_PLAN: Record<TowerType, [TowerBranch, TowerBranch]> = {
  spire: ['A', 'B'],
  cauldron: ['A', 'B'],
  obelisk: ['B', 'A'],
  beam: ['A', 'B'],
  tesla: ['A', 'B'],
  ballista: ['A', 'B'],
  furnace: ['A', 'B'],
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
]);

/* ------------------------------------------------------------------ */
/* Spending AI                                                         */
/* ------------------------------------------------------------------ */

export function aiSpend(state: GameState, opts: AiOptions = {}): void {
  const useBuildings = opts.buildings !== false;
  const waveNum = state.waveIndex + 1;
  const towerCap = Math.min(state.map.towerPlots.length, waveNum + 3);

  let guard = 0;
  while (guard++ < 40) {
    let acted = false;

    // --- Civic buildings: winery early, apothecary wave 3, belfry wave 4; upgrades later. ---
    if (useBuildings) {
      const wants: { type: 'winery' | 'apothecary' | 'belfry'; minWave: number; minTowers: number; maxLevel: number }[] = [
        { type: 'winery', minWave: 1, minTowers: 2, maxLevel: 2 },
        { type: 'apothecary', minWave: 3, minTowers: 3, maxLevel: 2 },
        { type: 'belfry', minWave: 4, minTowers: 4, maxLevel: 2 },
      ];
      for (const w of wants) {
        // Support maps with one or several plots of each civic building type.
        for (const b of state.buildings) {
          if (b.type !== w.type || b.level >= w.maxLevel) continue;
          const minWave = b.level === 0 ? w.minWave : w.minWave + 3;
          const minTowers = b.level === 0 ? w.minTowers : w.minTowers + 1;
          if (waveNum < minWave || state.towers.length < minTowers) continue;
          const cost = civicNextCost(state, b.plotId);
          if (cost === null) continue;
          const reserve = state.towers.length >= towerCap ? 0 : 15;
          if (state.blood >= cost + reserve) {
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

    // --- Build a new tower following the mixed roster plan. ---
    if (state.towers.length < towerCap) {
      const planIdx = state.towers.length;
      const nextType =
        planIdx < AI_PLAN.length ? AI_PLAN[planIdx] : AI_PLAN[(planIdx - AI_PLAN.length) % AI_PLAN.length];
      const cost = towerBuildCost(state, nextType);
      if (state.blood >= cost) {
        const plotId = bestEmptyPlot(state, nextType, opts);
        if (plotId) {
          if (buildTower(state, plotId, nextType).ok) {
            acted = true;
            continue;
          }
        }
      }
    }

    // --- Upgrade Level 1 → Level 2 (cheapest first). ---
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

    // --- Specialize Level 2 → Branch 3A / 3B (cheapest first, alternating branches per type). ---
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
/* Spellcasting AI                                                     */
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

function aiCastSpells(state: GameState): Record<SpellId, number> {
  const counts: Record<SpellId, number> = { mist: 0, swoop: 0, nova: 0, bloodmoon: 0 };
  if (state.phase !== 'wave' || state.enemies.length === 0) return counts;
  const spells = state.spells;
  if (
    spells.mist.cooldown > 0 &&
    spells.swoop.cooldown > 0 &&
    spells.nova.cooldown > 0 &&
    spells.bloodmoon.cooldown > 0
  ) {
    return counts;
  }
  const enemies = state.enemies;
  const sp = state.meta.spellPower ?? 0;
  const bossAlive = state.bossId !== null;
  const boss = bossAlive ? enemies.find((e) => ENEMIES[e.type].boss) ?? null : null;

  // 1. Blood Moon: boss fight or a real horde on the field.
  if (spells.bloodmoon.cooldown <= 0) {
    if (bossAlive || enemies.length >= 5) {
      let anchor = enemies[0];
      for (const e of enemies) if (e.t > anchor.t) anchor = e;
      if (tryCastSpell(state, 'bloodmoon', anchor.x, anchor.z)) counts.bloodmoon++;
    }
  }

  // 2. Blood Nova: dense cluster, or the boss (massive AoE around him).
  if (spells.nova.cooldown <= 0) {
    const cluster = densestCluster(state, novaRadiusFor(sp) * 0.8);
    if (cluster.count >= 3 || (cluster.count >= 2 && cluster.heavy >= 1) || bossAlive) {
      const target = boss ?? cluster.enemy;
      if (tryCastSpell(state, 'nova', target.x, target.z)) counts.nova++;
    }
  }

  // 3. Blood Mist: silence aura enemies (chaplain, witch hunter, inquisitor) or blanket a big pack.
  if (spells.mist.cooldown <= 0) {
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

  // 4. Crimson Swoop: slash clusters or finish a wounded heavy.
  if (spells.swoop.cooldown <= 0) {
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

export interface PlaythroughResult {
  mapId: string;
  difficultyId: string;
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
  log: string[];
}

export function playthrough(mapId: keyof typeof MAPS, opts: AiOptions = {}): PlaythroughResult {
  const map: MapDefinition = MAPS[mapId];
  const difficulty = opts.difficulty ?? resolveDifficulty('normal');
  const state = createGameState(map, { difficulty, meta: opts.meta ?? ZERO_META_BONUSES });
  const log: string[] = [];
  let simTime = 0;
  let waveStartClock = 0;
  const spellsUsed: Record<SpellId, number> = { mist: 0, swoop: 0, nova: 0, bloodmoon: 0 };
  const maxSimSeconds = 60 * 45;
  let thinkTimer = 0;

  while (state.phase !== 'victory' && state.phase !== 'defeat' && simTime < maxSimSeconds) {
    if (state.phase === 'interwave') {
      aiSpend(state, opts);
      // Start the wave right away (claims the early-start bonus).
      if (startWave(state, true)) {
        log.push(
          `  Wave ${state.waveIndex + 1} start at t=${simTime.toFixed(1)}s blood=${state.blood} gate=${state.gateHp}/${state.gateMaxHp} towers=${state.towers.length} enemies=${state.spawnQueue.length}`,
        );
      }
      thinkTimer = 0;
    } else {
      thinkTimer -= FIXED_DT;
      if (thinkTimer <= 0) {
        aiSpend(state, opts);
        thinkTimer = 0.25;
      }
      if (opts.spells !== false) {
        const cast = aiCastSpells(state);
        spellsUsed.mist += cast.mist;
        spellsUsed.swoop += cast.swoop;
        spellsUsed.nova += cast.nova;
        spellsUsed.bloodmoon += cast.bloodmoon;
      }
    }
    stepSim(state, FIXED_DT);
    simTime += FIXED_DT;
    for (const ev of drainEvents(state)) {
      if (ev.type === 'waveComplete') {
        const dur = simTime - waveStartClock;
        waveStartClock = simTime;
        log.push(
          `  Wave ${ev.wave} COMPLETE t=${simTime.toFixed(1)}s (${dur.toFixed(1)}s) gate=${state.gateHp}/${state.gateMaxHp} blood=${state.blood} kills=${state.stats.kills} leaks=${state.stats.leaks}`,
        );
      } else if (ev.type === 'warcampUpgraded') {
        log.push(`  Warcamp upgraded to stage ${ev.stage} at t=${simTime.toFixed(1)}s`);
      } else if (ev.type === 'bossSpawn') {
        log.push(`  BOSS SPAWN ${ev.enemyType} at t=${simTime.toFixed(1)}s`);
      } else if (ev.type === 'bossDeath') {
        log.push(`  BOSS SLAIN ${ev.enemyType} at t=${simTime.toFixed(1)}s`);
      }
    }
  }
  log.push(
    `RESULT ${state.phase.toUpperCase()} on ${map.name} [${difficulty.name}]: waves=${state.stats.wavesCleared}/10 gate=${state.gateHp}/${state.gateMaxHp} blood=${state.blood} kills=${state.stats.kills} leaks=${state.stats.leaks} time=${simTime.toFixed(1)}s spells(mist=${spellsUsed.mist}, swoop=${spellsUsed.swoop}, nova=${spellsUsed.nova}, bloodmoon=${spellsUsed.bloodmoon})`,
  );
  return {
    mapId,
    difficultyId: difficulty.id,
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
      `${label.padEnd(20)} ${id.padEnd(18)} ${res.result.toUpperCase().padEnd(7)} waves=${res.wavesCleared}/10 gate=${res.gateHp}/${res.gateMaxHp} leaks=${res.stats.leaks} kills=${res.stats.kills} elites=${res.stats.elitesKilled} bosses=${res.stats.bossesKilled} time=${res.timePlayed.toFixed(0)}s spells=${JSON.stringify(res.spellsUsed)}`,
    );
  };

  console.log(`\n=== CRIMSON HEARTH PLAYTEST — ${mapIds.length} maps ===`);

  /* 1. Normal / zero meta: every map must be cleared with a mixed roster, buildings & spells. */
  console.log('\n[Normal · zero meta] clear every map with mixed towers, civic buildings & spells');
  const normalRuns = new Map<MapId, PlaythroughResult>();
  for (const id of mapIds) {
    const res = playthrough(id, { difficulty: resolveDifficulty('normal'), meta: ZERO_META_BONUSES });
    normalRuns.set(id, res);
    summarize('normal', id, res);
    if (res.result !== 'victory') {
      fail(`Normal: ${id} not cleared (waves=${res.wavesCleared}, gate=${res.gateHp}/${res.gateMaxHp})`);
    } else {
      ok(`Normal: ${id} cleared (gate ${res.gateHp}/${res.gateMaxHp}, leaks ${res.stats.leaks})`);
    }
    const types = new Set(res.towers.map((t) => t.type));
    const built = res.buildings.filter((b) => b.level > 0).map((b) => b.type);
    const specialized = res.towers.filter((t) => t.level === 3).length;
    const spellsCast = Object.values(res.spellsUsed).reduce((a, b) => a + b, 0);
    if (res.towers.length < 3 || types.size < 3) {
      fail(`Normal: ${id} did not field a mixed tower roster (${[...types].join(', ') || 'none'})`);
    }
    if (built.length < 2) fail(`Normal: ${id} did not build mixed civic buildings (${built.join(', ') || 'none'})`);
    if (specialized < 1) fail(`Normal: ${id} did not specialize any tower`);
    if (spellsCast < 1) fail(`Normal: ${id} did not cast any spells`);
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
      fail(`Story: ${id} not at least as easy as Normal (gate ${story.gateHp} vs ${normal.gateHp}, leaks ${story.stats.leaks} vs ${normal.stats.leaks})`);
    } else {
      ok(`Story: ${id} at least as easy as Normal (gate ${story.gateHp} vs ${normal.gateHp}, leaks ${story.stats.leaks} vs ${normal.stats.leaks})`);
    }
  }

  /* 3. Fully-skilled Codex Sanguinis must beat Veteran & Nightmare on every map. */
  console.log('\n[Codex Sanguinis · full skill tree] Veteran & Nightmare must fall');
  for (const diffId of ['veteran', 'nightmare'] as const) {
    for (const id of mapIds) {
      const res = playthrough(id, { difficulty: resolveDifficulty(diffId), meta: metaFull });
      summarize(`meta+${diffId}`, id, res);
      if (res.result !== 'victory') {
        fail(`Full-meta ${diffId}: ${id} not cleared (waves=${res.wavesCleared}, gate=${res.gateHp}/${res.gateMaxHp})`);
      } else {
        ok(`Full-meta ${diffId}: ${id} cleared (gate ${res.gateHp}/${res.gateMaxHp}, leaks=${res.stats.leaks})`);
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
