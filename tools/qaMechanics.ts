import {
  BUILDINGS,
  ENEMIES,
  ENEMY_ORDER,
  SPELLS,
  SPELL_BLOODMOON,
  SPELL_MIST,
  SPELL_NOVA,
  SPELL_SWOOP,
  TOWERS,
  TOWER_ORDER,
  WAVES,
  isBonusVulnerable,
  spellCooldownFor,
} from '../src/data/balance';
import { DIFFICULTY_PRESETS, resolveDifficulty, rewardMultiplierForSliders } from '../src/data/difficulty';
import { SKILL_NODES, computeEssenceReward, computeMetaBonuses } from '../src/data/meta';
import { MAPS } from '../src/data/maps';
import {
  FIXED_DT,
  buildOrUpgradeCivic,
  buildTower,
  civicNextCost,
  createGameState,
  drainEvents,
  sellTower,
  specializeTower,
  towerAtPlot,
  towerBuildCost,
  towerSellQuote,
  towerUpgradeCost,
  upgradeTower,
  type GameStartOptions,
} from '../src/sim/gameState';
import { applyDamage, updateCombat } from '../src/sim/combat';
import { getMapLanes, sampleLane } from '../src/sim/pathing';
import { refreshSpellCooldownMaxes, tryCastSpell, updateSpells } from '../src/sim/spells';
import { buildSpawnQueue, finalizeWaveIfDone, spawnEnemy, startWave, updateWaveSpawning } from '../src/sim/waveManager';
import { ZERO_META_BONUSES } from '../src/types';
import type {
  EnemyState,
  EnemyType,
  GameEvent,
  GameState,
  MapDefinition,
  MetaBonuses,
  SpellId,
  TowerBranch,
  TowerState,
  TowerType,
} from '../src/types';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed++;
    console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}
function near(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

/* ================================================================== */
/* Fixtures                                                            */
/* ================================================================== */

/**
 * Synthetic straight two-lane arena used by the mechanic tests so assertions
 * never depend on the evolving campaign map layouts.
 *   lane 0 (main): x = 0,   z = dist
 *   lane 1 (side): x = 2.5, z = dist
 */
const ARENA_MAP: MapDefinition = {
  id: 'lantern_hollow',
  name: 'QA Arena',
  subtitle: '',
  difficulty: 'Normal',
  difficultyScale: 1,
  bounds: { minX: -20, maxX: 20, minZ: -5, maxZ: 45 },
  hvBounds: { minH: -70, maxH: 70, minV: -70, maxV: 70 },
  warcampAnchor: { x: 0, z: -2, rotationY: 0 },
  stagingAnchor: { x: 0, z: -1, rotationY: 0 },
  villageGateAnchor: { x: 0, z: 40, rotationY: 0 },
  paths: [
    { id: 'main', name: 'Main', waypoints: [[0, 0], [0, 10], [0, 40]], width: 2.2 },
    { id: 'side', name: 'Side', waypoints: [[2.5, 0], [2.5, 10], [2.5, 40]], width: 2.2 },
  ],
  towerPlots: [
    { id: 'p0', x: 2.5, z: 5 },
    { id: 'p1', x: -2.5, z: 8 },
    { id: 'p2', x: 2.5, z: 12 },
    { id: 'p3', x: -2.5, z: 16 },
    { id: 'p4', x: 2.5, z: 20 },
    { id: 'p5', x: -2.5, z: 24 },
    { id: 'p6', x: 2.5, z: 28 },
    { id: 'p7', x: -2.5, z: 32 },
  ],
  villagePlots: [
    { id: 'v_winery', buildingType: 'winery', x: 4, z: 2, rotationY: 0 },
    { id: 'v_apo', buildingType: 'apothecary', x: -4, z: 2, rotationY: 0 },
    { id: 'v_belfry', buildingType: 'belfry', x: 4, z: 6, rotationY: 0 },
  ],
  cottages: [],
  props: [],
  ravines: [],
  bridges: [],
  cameraStart: { x: 0, z: 10, viewHeight: 20 },
  accent: '#ffffff',
  theme: 'forest',
  weather: 'fireflies',
};

function fresh(mapId: MapId = 'lantern_hollow', blood = 5000): GameState {
  const state = createGameState(MAPS[mapId]);
  state.blood = blood;
  return state;
}

function arenaState(opts: GameStartOptions = {}, blood = 5000): GameState {
  const state = createGameState(ARENA_MAP, opts);
  state.blood = blood;
  return state;
}

function meta(patch: Partial<MetaBonuses> = {}): MetaBonuses {
  return { ...ZERO_META_BONUSES, ...patch };
}

function fullMeta(): MetaBonuses {
  const skills: Record<string, number> = {};
  for (const n of SKILL_NODES) skills[n.id] = n.maxRank;
  return computeMetaBonuses(skills);
}

/** Difficulty object with directly overridden modifiers (bypasses slider clamping for edge tests). */
function customDifficulty(patch: Partial<ReturnType<typeof resolveDifficulty>['mods']>) {
  const base = resolveDifficulty('normal');
  return { ...base, id: 'custom' as const, name: 'QA Custom', mods: { ...base.mods, eliteChance: 0, ...patch } };
}

function resolveProjectiles(st: GameState, maxTicks = 120): number {
  let ticks = 0;
  do {
    updateCombat(st, FIXED_DT);
    ticks++;
  } while (st.projectiles.length > 0 && ticks < maxTicks);
  return ticks;
}

function enemyAt(state: GameState, type: EnemyType, dist: number, laneIndex = 0): EnemyState {
  const lanes = getMapLanes(state.map);
  const lane = lanes[laneIndex] ?? lanes[0];
  const def = ENEMIES[type];
  const s = sampleLane(lane, dist);
  return {
    id: state.nextEntityId++,
    type,
    laneIndex: lane.index,
    dist,
    laneLength: lane.length,
    t: dist / lane.length,
    x: s.x,
    z: s.z,
    dirX: s.dirX,
    dirZ: s.dirZ,
    hp: def.maxHp,
    maxHp: def.maxHp,
    armor: def.armor,
    speed: def.speed,
    gateDamage: def.gateDamage,
    bloodReward: def.bloodReward,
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
    variant: 'normal',
    shield: 0,
    shieldMax: 0,
    lastDamagedAt: -1e9,
    burnUntil: 0,
    burnDps: 0,
    armorShred: 0,
    armorShredUntil: 0,
    slowResist: 0,
    warded: false,
    hasteUntil: 0,
    hasteMult: 0,
    disableTimer: 0,
    smiteTimer: 0,
    rootImmune: def.rootImmune ?? false,
    shieldAbsorbed: 0,
  };
}

function putEnemy(state: GameState, type: EnemyType, dist: number, laneIndex = 0, tweak?: Partial<EnemyState>): EnemyState {
  const e = enemyAt(state, type, dist, laneIndex);
  if (tweak) Object.assign(e, tweak);
  state.enemies.push(e);
  return e;
}

function addTower(
  state: GameState,
  type: TowerType,
  x: number,
  z: number,
  level: 1 | 2 | 3 = 1,
  branch: TowerBranch | null = null,
): TowerState {
  const t: TowerState = {
    id: `tower_${state.nextEntityId++}`,
    type,
    plotId: `qa_plot_${state.towers.length}`,
    x,
    z,
    level,
    branch,
    targeting: 'first',
    invested: 0,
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
    aimX: x,
    aimZ: z,
    aimActive: false,
  };
  state.towers.push(t);
  return t;
}

function civicPlot(state: GameState, type: 'winery' | 'apothecary' | 'belfry'): string {
  const b = state.buildings.find((x) => x.type === type);
  if (!b) throw new Error(`No civic plot of type ${type}`);
  return b.plotId;
}

function hasEvent(events: GameEvent[], pred: (e: GameEvent) => boolean): boolean {
  return events.some(pred);
}

/* ================================================================== */
console.log('\n[1] Silver-Clad Knight armor & Crimson Impale armor piercing');
{
  const st = fresh();
  const k = enemyAt(st, 'knight', 4);
  applyDamage(st, k, 30, {});
  check('Knight 30 non-AP → 20 (armor 10)', near(k.hp, 220), `hp=${k.hp}`);
  applyDamage(st, k, 5, {});
  check('Knight weak 5 non-AP clamps to 2', near(k.hp, 218), `hp=${k.hp}`);
  // Crimson Impale: 115 damage, AP, +25% vs Knight/Witch Hunter
  const e = st.events.length;
  applyDamage(st, k, 115, { armorPiercing: true, bonusVsArmored: 0.25 });
  check('Crimson Impale deals 143.75 AP to Knight (ignores armor)', near(k.hp, 218 - 143.75), `hp=${k.hp}`);
  check('Crimson Impale did not clamp to armor minimum', st.events.length === e && !k.dead);
  applyDamage(st, k, 10, { dot: true, armorPiercing: true });
  check('DoT ignores armor (10 dmg from 10 raw)', near(k.hp, 218 - 143.75 - 10), `hp=${k.hp.toFixed(2)}`);
}

/* ================================================================== */
console.log('\n[2] Obelisk curse amplification, slow cap & multiplicative slows');
{
  const st = fresh();
  st.clock = 0;
  const m = enemyAt(st, 'militia', 4);
  m.cursedUntil = 5;
  m.curseAmp = 0.3;
  m.armor = 0;
  const before = m.hp;
  applyDamage(st, m, 20, {});
  check('Cursed enemy takes +30% damage (20 → 26)', near(before - m.hp, 26), `dealt=${before - m.hp}`);

  // Slow cap: tar 45% + curse slow 20% + mist 50% => 1 - .55*.8*.5 = .78 → capped at .75
  const st2 = fresh();
  const lanes = getMapLanes(st2.map);
  const lane = lanes[0];
  const dist = lane.length * 0.5;
  const s = sampleLane(lane, dist);
  const e = enemyAt(st2, 'knight', dist);
  e.slowTarUntil = 10;
  e.slowTarAmount = 0.45;
  e.cursedUntil = 10;
  e.curseSlow = 0.2;
  st2.enemies.push(e);
  st2.zones.push({ id: 1, kind: 'mist', x: s.x, z: s.z, radius: 3.2, remaining: 5, duration: 5, dps: 0 });
  st2.clock = 0;
  const x0 = e.x;
  const z0 = e.z;
  updateCombat(st2, FIXED_DT);
  check('Total slow capped at 75% (tar .45 + curse .2 + mist .5)', near(e.slowFactor, 0.75, 1e-4), `slowFactor=${e.slowFactor.toFixed(4)}`);
  const moved = Math.hypot(e.x - x0, e.z - z0);
  check('Mist slows movement to ~25% speed', moved <= e.speed * FIXED_DT * 0.26 && moved > 0, `moved=${moved.toFixed(4)}`);
  // Without cap: curse slow .2 + mist .5 => 1 - .8*.5 = .6
  const st3 = fresh();
  const e3 = enemyAt(st3, 'knight', 4);
  e3.cursedUntil = 5;
  e3.curseSlow = 0.2;
  st3.clock = 0;
  st3.enemies.push(e3);
  const p3 = { x: e3.x, z: e3.z };
  st3.zones.push({ id: 1, kind: 'mist', x: p3.x, z: p3.z, radius: 3.2, remaining: 5, duration: 5, dps: 0 });
  updateCombat(st3, FIXED_DT);
  check('Mist + Obelisk slow stack multiplicatively (.2 & .5 → .6)', near(e3.slowFactor, 0.6, 1e-4), `slowFactor=${e3.slowFactor.toFixed(4)}`);
}

/* ================================================================== */
console.log('\n[3] Witch Hunter Holy Aura: tower slow, silence in Blood Mist, healing & Coven Beacon immunity');
{
  const st = arenaState();
  // Support obelisk cannot kill the Witch Hunter, keeping healing measurable.
  const obelisk = addTower(st, 'obelisk', 0, 4);
  const wh = putEnemy(st, 'witch_hunter', 4);
  const whD = Math.hypot(wh.x - obelisk.x, wh.z - obelisk.z);
  updateCombat(st, FIXED_DT);
  check('Witch Hunter spawns with active Holy Aura within range of tower', whD < 4.8 && wh.auraActive, `dist=${whD.toFixed(2)}`);
  check('Tower inside aura is slowed (auraSlowed)', obelisk.auraSlowed);
  // Blood Mist silences aura
  st.zones.push({ id: 77, kind: 'mist', x: wh.x, z: wh.z, radius: 3.2, remaining: 5, duration: 5, dps: 0 });
  updateCombat(st, FIXED_DT);
  check('Witch Hunter inside Blood Mist is silenced', wh.silenced && wh.inMist && !wh.auraActive);
  check('Silenced aura no longer slows towers', !obelisk.auraSlowed);
  // Remove mist and test healing (no attacking towers)
  st.zones.length = 0;
  wh.hp = 100;
  updateCombat(st, FIXED_DT);
  const hpAfter = wh.hp;
  check('Active aura heals nearby humans (8 HP/s → ~0.133/tick)', hpAfter > 100 && hpAfter <= 100 + 8 * FIXED_DT + 1e-6, `+${(hpAfter - 100).toFixed(4)}`);

  // Coven Beacon: built nearby another tower, should boost & immunize it even with active Witch Hunter.
  const st2 = arenaState();
  addTower(st2, 'obelisk', 0, 4, 3, 'B');
  const spire = addTower(st2, 'spire', 0, 4.8);
  const w2 = putEnemy(st2, 'witch_hunter', 4.2);
  updateCombat(st2, FIXED_DT);
  check('Coven Beacon boosts spire attack speed', spire.beaconBoosted && spire.beaconProtected);
  check('Coven Beacon immunizes spire against Holy Aura slow', !spire.auraSlowed && w2.auraActive);
  check('Immunized spire still fires at a Witch Hunter in range', spire.shotsFired >= 1, `shots=${spire.shotsFired}`);
  const defB = TOWERS.obelisk.levels.branchB.level;
  check('Coven Beacon retains 20% enemy slow', near(defB.slowPct ?? 0, 0.2) && w2.cursedUntil > st2.clock && near(w2.curseSlow, 0.2), `curseSlow=${w2.curseSlow}`);
}

/* ================================================================== */
console.log('\n[4] Blood Tithe Monolith +40% kill Blood & Winery * Apothecary * Belfry perks');
{
  // Winery Lv2: +20% kill blood
  const st = arenaState();
  buildOrUpgradeCivic(st, civicPlot(st, 'winery'));
  buildOrUpgradeCivic(st, civicPlot(st, 'winery'));
  const k = enemyAt(st, 'knight', 4);
  k.hp = 10;
  const wineryBloodBefore = st.blood;
  applyDamage(st, k, 100, { armorPiercing: true });
  check('Blood Winery Lv2 gives +20% Blood (Knight 24 → 28)', st.blood - wineryBloodBefore === Math.floor(24 * 1.2), `gain=${st.blood - wineryBloodBefore}`);

  // Blood Tithe aura tithe bonus on cursed enemy killed inside aura
  const st2 = arenaState();
  addTower(st2, 'obelisk', 0, 4, 3, 'A');
  const m = putEnemy(st2, 'knight', 4);
  m.hp = 100;
  updateCombat(st2, FIXED_DT);
  check('Tithe Monolith curses enemy (+30% amp, 20% slow)', m.cursedUntil > st2.clock && near(m.curseAmp, 0.3) && near(m.curseSlow, 0.2));
  // kill through curse: raw 500 AP * 1.3 amp = 650
  const beforeBlood = st2.blood;
  applyDamage(st2, m, 500, { armorPiercing: true });
  check('Tithe cursed kill grants +40% bonus Blood (Knight 24 → 33)', m.dead && st2.blood - beforeBlood === Math.floor(24 * 1.4), `gain=${st2.blood - beforeBlood}`);

  // Belfry cooldown reduction -25% at Lv2
  const st3 = arenaState();
  buildOrUpgradeCivic(st3, civicPlot(st3, 'belfry'));
  buildOrUpgradeCivic(st3, civicPlot(st3, 'belfry'));
  check('Village Belfry Lv2 reduces spell cooldowns by 25%', near(st3.spells.mist.cooldownMax, 15) && near(st3.spells.swoop.cooldownMax, 35 * 0.75), `mist=${st3.spells.mist.cooldownMax}, swoop=${st3.spells.swoop.cooldownMax}`);

  // Apothecary repair + civic income on wave completion
  const st4 = arenaState();
  buildOrUpgradeCivic(st4, civicPlot(st4, 'apothecary'));
  buildOrUpgradeCivic(st4, civicPlot(st4, 'apothecary'));
  buildOrUpgradeCivic(st4, civicPlot(st4, 'winery')); // Lv1 income 25
  st4.gateHp = 10;
  st4.waveIndex = 0;
  st4.phase = 'wave';
  st4.spawnQueue = [];
  st4.spawnCursor = 0;
  st4.enemies = [];
  const bloodBefore = st4.blood;
  finalizeWaveIfDone(st4);
  check('Apothecary Lv2 repairs +4 Gate HP after wave', st4.gateHp === 14, `gate=${st4.gateHp}`);
  check('Civic income paid at wave end (+35 Apo +25 Winery = +60)', st4.blood - bloodBefore === 60, `gain=${st4.blood - bloodBefore}`);
  check('Wave advances to inter-wave prep with countdown', st4.phase === 'interwave' && st4.waveIndex === 1 && st4.prepTimer > 0);
}

/* ================================================================== */
console.log('\n[5] Spells: Blood Mist silence/slow & Crimson Swoop AP + <15% execute bonus');
{
  const st = arenaState();
  const lane = getMapLanes(st.map)[0];
  const mid = lane.length * 0.5;
  const s = sampleLane(lane, mid);
  const e = putEnemy(st, 'militia', mid);
  const ok = tryCastSpell(st, 'mist', s.x, s.z);
  check('Blood Mist casts at target point', ok && st.zones.some((z) => z.kind === 'mist' && near(z.radius, 3.2) && near(z.duration, 5)));
  const beforeCd = st.spells.mist.cooldown;
  const denied = tryCastSpell(st, 'mist', s.x, s.z);
  check('Blood Mist rejects recast while on cooldown', !denied && st.spells.mist.cooldown === beforeCd);
  updateCombat(st, FIXED_DT);
  check('Militia inside Blood Mist slowed by 50%', e.inMist && near(e.slowFactor, 0.5, 1e-4), `slow=${e.slowFactor}`);

  // Crimson Swoop execute test: Knight at 115 HP → 85 AP leaves 30 (<15% of 240 = 36) → executed +5 bonus Blood
  const st2 = arenaState({}, 0);
  const lane2 = getMapLanes(st2.map)[0];
  const mid2 = lane2.length * 0.5;
  const s2 = sampleLane(lane2, mid2);
  const knight = putEnemy(st2, 'knight', mid2);
  knight.hp = 115;
  const execOk = tryCastSpell(st2, 'swoop', s2.x, s2.z);
  check('Crimson Swoop casts and aligns to nearest road tangent', execOk);
  check('Crimson Swoop deals 85 AP (115 → 30) then executes <15% HP', knight.dead && st2.stats.executions === 1, `dead=${knight.dead}, exec=${st2.stats.executions}`);
  check('Execution grants +5 bonus Blood + normal kill reward (24 + 5 = 29)', st2.blood === 29, `blood=${st2.blood}`);
  check('Swoop cooldown = 35s (no belfry)', near(st2.spells.swoop.cooldown, 35));

  // Non-execution: Torchbearer 45 HP dies to 85 AP outright, no execution count
  const st3 = arenaState({}, 0);
  const lane3 = getMapLanes(st3.map)[0];
  const mid3 = lane3.length * 0.5;
  const s3 = sampleLane(lane3, mid3);
  const tb = putEnemy(st3, 'torchbearer', mid3);
  st3.enemies.push(tb);
  tryCastSpell(st3, 'swoop', s3.x, s3.z);
  check('Swoop kill on healthy Torchbearer does not count as execution', tb.dead && st3.stats.executions === 0 && st3.blood === 10);
}

/* ================================================================== */
console.log('\n[6] Wave 1 idle start, early bonus, warcamp tiers & Torchbearer flank lane');
{
  const st = fresh();
  check('Game starts inter-wave at Wave 1 with prepTimer 0 (waits for player)', st.phase === 'interwave' && st.waveIndex === 0 && st.prepTimer === 0);
  // No auto-start even after simulating 30s
  for (let i = 0; i < 1800; i++) updateWaveSpawning(st, FIXED_DT);
  check('Wave 1 never auto-starts while idle', st.phase === 'interwave' && st.waveIndex === 0);
  const bloodBefore = st.blood;
  startWave(st, true);
  check('Wave 1 manual start grants flat +15 early bonus', st.phase === 'wave' && st.blood === bloodBefore + 15);
  // Complete wave 1 quickly by clearing the queues & calling finalize
  st.spawnQueue = [];
  st.spawnCursor = 0;
  st.enemies = [];
  finalizeWaveIfDone(st);
  check('After Wave 1 → intermission countdown (15s), Stage stays Scouting Camp', st.phase === 'interwave' && st.prepTimer > 14 && st.warcampStage === 1 && st.stagingRoster.length > 0);
  const bonusBlood = st.blood;
  startWave(st, true);
  check('Early start during countdown scales bonus (+1..10)', st.blood > bonusBlood && st.blood - bonusBlood <= 10, `+${st.blood - bonusBlood}`);

  // Advance to wave 4 stage and wave 8 stage via quick wave clears
  const st2 = fresh();
  for (let w = 1; w <= 10; w++) {
    if (st2.phase === 'interwave') startWave(st2, false);
    st2.spawnQueue = [];
    st2.spawnCursor = 0;
    st2.enemies = [];
    finalizeWaveIfDone(st2);
    if (w === 3) check('Warcamp escalates to Stage 2 before Wave 4', st2.warcampStage === 2 && st2.waveIndex === 3);
    if (w === 7) check('Warcamp escalates to Stage 3 before Wave 8', st2.warcampStage === 3 && st2.waveIndex === 7);
    if (w === 10) check('Clearing Wave 10 triggers Victory', st2.phase === 'victory' && st2.waveIndex === 10);
  }

  // Moonlit Crossroads lane routing: Torchbearers flank; dual-allowed Militia split ~40%
  const lanes = getMapLanes(fresh('moonlit_crossroads').map);
  const st4 = fresh('moonlit_crossroads');
  st4.waveIndex = 1;
  startWave(st4, true);
  const torchEntries = (st4.spawnQueue as { type: string; laneIndex: number }[]).filter((q) => q.type === 'torchbearer');
  const militiaEntries = (st4.spawnQueue as { type: string; laneIndex: number }[]).filter((q) => q.type === 'militia');
  const torchAllowed = new Set(
    lanes.filter((l) => !l.allowedEnemies || l.allowedEnemies.includes('torchbearer')).map((l) => l.index),
  );
  check('Moonlit Crossroads: all Torchbearers take a lane that allows them', torchEntries.length > 0 && torchEntries.every((q) => torchAllowed.has(q.laneIndex)));
  // The flank is the restricted lane that allows both Torchbearers and Militia.
  const flankLane = lanes.find((l) => l.allowedEnemies && l.allowedEnemies.includes('torchbearer') && l.allowedEnemies.includes('militia'));
  if (flankLane) {
    const flankMilitia = militiaEntries.filter((q) => q.laneIndex === flankLane.index).length;
    check('Moonlit Crossroads: ~40% of Militia take the flank shortcut', flankMilitia > 0 && flankMilitia < militiaEntries.length, `${flankMilitia}/${militiaEntries.length} militia on flank`);
  } else {
    check('Moonlit Crossroads: wave entries stay on allowed lanes', torchEntries.length > 0 && militiaEntries.length > 0);
  }
}

/* ================================================================== */
console.log('\n[7] Sunken Bridge dual-lane split & target priority targeting');
{
  const st = fresh('sunken_bridge');
  startWave(st, true);
  const q = st.spawnQueue as { type: string; laneIndex: number }[];
  const sbLanes = getMapLanes(st.map);
  const n0 = q.filter((e) => e.laneIndex === 0).length;
  const n1 = q.filter((e) => e.laneIndex === 1).length;
  const waveEntriesAllowed = q.every((e) => {
    const l = sbLanes[e.laneIndex];
    return !!l && (!l.allowedEnemies || l.allowedEnemies.includes(e.type as EnemyType));
  });
  if (sbLanes.length === 2 && sbLanes.every((l) => !l.allowedEnemies)) {
    check('Sunken Bridge splits wave entries across both lanes', n0 > 0 && n1 > 0 && Math.abs(n0 - n1) <= 1, `north=${n0}, south=${n1}`);
  } else {
    check('Sunken Bridge routes every entry onto an allowed lane', waveEntriesAllowed && new Set(q.map((e) => e.laneIndex)).size >= 1);
  }

  // Targeting priority: Disruptor picks Witch Hunter over further militia; First picks furthest t.
  const st2 = arenaState();
  const tw = addTower(st2, 'spire', 0, 4);
  const militia = putEnemy(st2, 'militia', 6);
  const wh = putEnemy(st2, 'witch_hunter', 5);
  st2.clock = 0;
  tw.targeting = 'first';
  updateCombat(st2, FIXED_DT);
  const projFirst = st2.projectiles[0];
  check('First targeting shoots the enemy furthest along the lane', !!projFirst && projFirst.targetId === militia.id);
  st2.projectiles = [];
  tw.cooldown = 0;
  tw.targeting = 'disruptor';
  updateCombat(st2, FIXED_DT);
  const projDis = st2.projectiles[0];
  check('Disruptor targeting prioritizes Witch Hunter', !!projDis && projDis.targetId === wh.id);
  st2.projectiles = [];
  tw.cooldown = 0;
  militia.hp = 20;
  tw.targeting = 'weakest';
  updateCombat(st2, FIXED_DT);
  const projWeak = st2.projectiles[0];
  check('Weakest targeting picks the lowest-HP enemy', !!projWeak && projWeak.targetId === militia.id);
  st2.projectiles = [];
  tw.cooldown = 0;
  wh.hp = 175;
  militia.hp = 55;
  tw.targeting = 'strongest';
  updateCombat(st2, FIXED_DT);
  const projStrong = st2.projectiles[0];
  check('Strongest targeting picks the highest-HP enemy', !!projStrong && projStrong.targetId === wh.id);
}

/* ================================================================== */
console.log('\n[8] Spell cooldown recovery & civic building costs');
{
  const st = arenaState();
  st.spells.mist.cooldown = 0.05;
  updateSpells(st, 0.16);
  const evs = drainEvents(st);
  check('Spell cooldown reaches 0 and emits spellReady', st.spells.mist.cooldown === 0 && evs.some((e) => e.type === 'spellReady' && e.spell === 'mist'));
  check('Building definitions match the balance spec', BUILDINGS.winery.lv1Cost === 80 && BUILDINGS.winery.lv2Cost === 120 && BUILDINGS.apothecary.lv1Cost === 70 && BUILDINGS.apothecary.lv2Cost === 105 && BUILDINGS.belfry.lv1Cost === 75 && BUILDINGS.belfry.lv2Cost === 110);
  const st2 = arenaState({}, 100);
  const res = buildTower(st2, 'p0', 'cauldron');
  check('Tower costs deducted and sell refunds 75% (floor)', res.ok && st2.blood === 25 && TOWERS.cauldron.levels.lv1.cost === 75);
  const sellRes = sellTower(st2, st2.towers[0].id);
  check('Selling cauldron refunds floor(75 * 0.75) = 56', sellRes.ok && sellRes.refund === 56 && st2.blood === 81);
}

/* ================================================================== */
console.log('\n[9] createGameState defaults, difficulty presets, meta economy helpers');
{
  const base = createGameState(ARENA_MAP);
  check('Default difficulty = normal preset', base.difficulty.id === 'normal' && base.difficulty.rewardMul === DIFFICULTY_PRESETS.normal.rewardMul);
  check('Default meta = ZERO_META_BONUSES', (Object.keys(ZERO_META_BONUSES) as (keyof MetaBonuses)[]).every((k) => base.meta[k] === ZERO_META_BONUSES[k]));
  check('Defaults: gate 20, blood 160, prepDuration 15, wave 0 interwave', base.gateMaxHp === 20 && base.gateHp === 20 && base.blood === 160 && base.prepDuration === 15 && base.phase === 'interwave' && base.waveIndex === 0);
  check('Defaults: bloodMoonUntil 0, bossId null, new stats zeroed', base.bloodMoonUntil === 0 && base.bossId === null && base.stats.bossesKilled === 0 && base.stats.elitesKilled === 0);
  check('All 4 spells initialized with base cooldownMax', (['mist', 'swoop', 'nova', 'bloodmoon'] as SpellId[]).every((id) => base.spells[id].cooldown === 0 && near(base.spells[id].cooldownMax, SPELLS[id].cooldown)));

  // Nightmare preset formula
  const nm = resolveDifficulty('nightmare');
  const sNm = createGameState(ARENA_MAP, { difficulty: nm });
  const nmMeta = fullMeta();
  check('Nightmare: gateMaxHp = round(20 * 0.8) = 16', sNm.gateMaxHp === 16 && sNm.gateHp === 16, `gate=${sNm.gateMaxHp}`);
  check('Nightmare: starting blood = round(160 * 0.9) = 144', sNm.blood === 144, `blood=${sNm.blood}`);
  check('Nightmare: prepDuration = 10', sNm.prepDuration === 10);
  check('Difficulty mods copied onto state', near(sNm.difficulty.mods.hpMul, 1.7) && near(sNm.difficulty.mods.densityMul, 1.32));

  // Story + full meta: gate = round(20*1.25 + 9) = 34; blood = round(160*1.35) + 105 = 321; prep = 18
  const sStory = createGameState(ARENA_MAP, { difficulty: resolveDifficulty('story'), meta: nmMeta });
  check('Story + full meta: gateMaxHp 34, blood 321, prep 18', sStory.gateMaxHp === 34 && sStory.blood === 321 && sStory.prepDuration === 18, `gate=${sStory.gateMaxHp}, blood=${sStory.blood}`);
  check('Story + full meta: gateHp starts full', sStory.gateHp === 34);
  const sMeta = createGameState(ARENA_MAP, { meta: meta({ startBlood: 50, gateMaxHp: 5, buildDiscount: 0.1, upgradeDiscount: 0.2, sellRateBonus: 0.05, civicDiscount: 0.1 }) });
  check('Meta: blood 160 + 50 = 210, gate 20 + 5 = 25', sMeta.blood === 210 && sMeta.gateMaxHp === 25 && sMeta.meta.startBlood === 50);

  // Build / upgrade / specialize / sell economy with discounts
  const st = arenaState({ meta: meta({ buildDiscount: 0.1, upgradeDiscount: 0.2, sellRateBonus: 0.05 }) }, 1000);
  check('towerBuildCost: spire 60 * 0.9 = 54', towerBuildCost(st, 'spire') === 54, `cost=${towerBuildCost(st, 'spire')}`);
  check('towerBuildCost: beam 85 * 0.9 = 77 (round 76.5)', towerBuildCost(st, 'beam') === 77);
  const bres = buildTower(st, 'p0', 'spire');
  const t = st.towers[0];
  check('buildTower deducts discounted cost & records invested', bres.ok && st.blood === 1000 - 54 && t.invested === 54 && st.stats.bloodSpent === 54);
  check('towerAtPlot finds tower; duplicate build denied', towerAtPlot(st, 'p0')?.id === t.id && !buildTower(st, 'p0', 'spire').ok);
  check('towerUpgradeCost lv1→lv2: round(55 * 0.8) = 44', towerUpgradeCost(st, t) === 44, `cost=${towerUpgradeCost(st, t)}`);
  check('towerUpgradeCost with branch B at lv1 still lv2 cost', towerUpgradeCost(st, t, 'B') === 44);
  const ures = upgradeTower(st, t.id);
  check('upgradeTower deducts 44; level 2; invested 98', ures.ok && t.level === 2 && t.invested === 98 && st.blood === 1000 - 54 - 44);
  check('towerUpgradeCost lv2→A: round(110 * 0.8) = 88; lv2→B: 126? no 105*.8=84', towerUpgradeCost(st, t, 'A') === 88 && towerUpgradeCost(st, t, 'B') === 84);
  const sres = specializeTower(st, t.id, 'A');
  check('specializeTower A deducts 88; level 3 branch A; invested 186', sres.ok && t.level === 3 && t.branch === 'A' && t.invested === 186 && st.blood === 1000 - 186);
  check('towerUpgradeCost at level 3 → null', towerUpgradeCost(st, t, 'A') === null && towerUpgradeCost(st, t) === null);
  check('towerSellQuote: floor(186 * (0.75 + 0.05)) = 148', towerSellQuote(st, t) === 148, `quote=${towerSellQuote(st, t)}`);
  const bloodBeforeSell = st.blood;
  const sold = sellTower(st, t.id);
  check('sellTower refunds quote and removes tower', sold.ok && sold.refund === 148 && st.blood === bloodBeforeSell + 148 && st.towers.length === 0);
  check('Selling unknown tower fails', !sellTower(st, 'nope').ok);
  check('Specializing / upgrading missing tower fails', !upgradeTower(st, 'nope').ok && !specializeTower(st, 'nope', 'A').ok);

  // Civic discount helpers
  const sc = arenaState({ meta: meta({ civicDiscount: 0.1 }) }, 1000);
  check('civicNextCost: winery lv1 round(80*.9) = 72', civicNextCost(sc, 'v_winery') === 72, `cost=${civicNextCost(sc, 'v_winery')}`);
  check('buildOrUpgradeCivic deducts 72', buildOrUpgradeCivic(sc, 'v_winery').ok && sc.blood === 928 && sc.buildings.find((b) => b.plotId === 'v_winery')!.invested === 72);
  check('civicNextCost: winery lv2 round(120*.9) = 108', civicNextCost(sc, 'v_winery') === 108);
  buildOrUpgradeCivic(sc, 'v_winery');
  check('civicNextCost null at level 2 and unknown plot', civicNextCost(sc, 'v_winery') === null && civicNextCost(sc, 'nope') === null);
  check('buildOrUpgradeCivic fails at max level & unknown plot', !buildOrUpgradeCivic(sc, 'v_winery').ok && !buildOrUpgradeCivic(sc, 'nope').ok);
  check('Tower build denied with insufficient blood emits towerDenied', !buildTower(arenaState({}, 0), 'p0', 'spire').ok);
}

/* ================================================================== */
console.log('\n[10] Enemy spawning: variants, difficulty modifiers, boss lifecycle');
{
  const lane = getMapLanes(ARENA_MAP)[0];

  // Difficulty modifiers on a forced-normal militia
  const diff = customDifficulty({ hpMul: 2, speedMul: 1.2, densityMul: 1, armorBonus: 2, eliteChance: 0, startBloodMul: 1, gateHpMul: 1, bloodRewardMul: 0.5, prepTime: 15 });
  const st = arenaState({ difficulty: diff });
  const m = spawnEnemy(st, 'militia', 0, lane, 'normal');
  check('Custom difficulty modifiers applied (hp 110, armor 2, speed 2.76, blood 4)', m.maxHp === 110 && m.hp === 110 && m.armor === 2 && near(m.speed, 2.76) && near(m.bloodReward, 4), `hp=${m.maxHp} armor=${m.armor} spd=${m.speed} blood=${m.bloodReward}`);
  check('spawnEnemy fills new EnemyState fields', m.variant === 'normal' && m.shield === 0 && m.shieldMax === 0 && m.burnDps === 0 && m.armorShred === 0 && m.slowResist === 0 && !m.warded && m.hasteMult === 0 && m.disableTimer === 0 && m.smiteTimer === 0 && m.rootImmune === false && m.shieldAbsorbed === 0 && m.lastDamagedAt < -1000);

  // Variant overrides
  const vet = spawnEnemy(st, 'militia', 0, lane, 'veteran');
  check('Veteran override: hp *1.35, armor +1, speed *1, blood *1.15', near(vet.maxHp, 55 * 2 * 1.35) && vet.armor === 3 && near(vet.speed, 2.76) && near(vet.bloodReward, 4 * 1.15) && vet.variant === 'veteran');
  const elite = spawnEnemy(st, 'militia', 0, lane, 'elite');
  check('Elite override: hp *1.8, armor +3, speed *1.08, blood *1.3', near(elite.maxHp, 55 * 2 * 1.8) && elite.armor === 5 && near(elite.speed, 2.76 * 1.08) && near(elite.bloodReward, 4 * 1.3) && elite.variant === 'elite');

  // Elite roll: eliteChance 1 → always elite; boss stays normal
  const stElite = arenaState({ difficulty: customDifficulty({ eliteChance: 1, densityMul: 1, hpMul: 1, speedMul: 1, armorBonus: 0, startBloodMul: 1, gateHpMul: 1, bloodRewardMul: 1, prepTime: 15 }) });
  const rolled = spawnEnemy(stElite, 'militia', 0, lane);
  check('eliteChance 1 rolls elite variant', rolled.variant === 'elite' && near(rolled.maxHp, 55 * 1.8));
  const boss = spawnEnemy(stElite, 'inquisitor', 0, lane);
  check('Bosses always normal variant (even with eliteChance 1 / forced)', boss.variant === 'normal' && spawnEnemy(stElite, 'inquisitor', 0, lane, 'elite').variant === 'normal');

  // Veteran rolls only from wave 5 (15%) and wave 8 (25%)
  const stRoll = arenaState({ difficulty: customDifficulty({ eliteChance: 0, densityMul: 1, hpMul: 1, speedMul: 1, armorBonus: 0, startBloodMul: 1, gateHpMul: 1, bloodRewardMul: 1, prepTime: 15 }) });
  stRoll.waveIndex = 3; // wave 4
  const w4 = Array.from({ length: 80 }, () => spawnEnemy(stRoll, 'militia', 0, lane).variant);
  stRoll.waveIndex = 4; // wave 5
  const w5 = Array.from({ length: 120 }, () => spawnEnemy(stRoll, 'militia', 0, lane).variant);
  stRoll.waveIndex = 7; // wave 8
  const w8 = Array.from({ length: 200 }, () => spawnEnemy(stRoll, 'militia', 0, lane).variant);
  const w5Vets = w5.filter((v) => v === 'veteran').length;
  const w8Vets = w8.filter((v) => v === 'veteran').length;
  check('Wave 4 has no veteran rolls', w4.every((v) => v === 'normal'));
  check('Wave 5 rolls ~15% veterans (no elites)', w5Vets > 4 && w5Vets < 35 && w5.every((v) => v !== 'elite'), `${w5Vets}/120`);
  check('Wave 8 rolls ~25% veterans', w8Vets > 30 && w8Vets < 75 && w8.every((v) => v !== 'elite'), `${w8Vets}/200`);

  // Special spawn fields
  const pal = spawnEnemy(arenaState(), 'paladin', 0, lane, 'normal');
  check('Paladin spawns with 35% max HP absorb shield', near(pal.shieldMax, 420 * 0.35) && pal.shield === pal.shieldMax && pal.shield > 0);
  const xb = spawnEnemy(arenaState(), 'crossbowman', 0, lane, 'normal');
  check('Crossbowman disableTimer initialised to 0.4 * 5.5 = 2.2', near(xb.disableTimer, 2.2));
  const inq = spawnEnemy(arenaState(), 'inquisitor', 0, lane, 'normal');
  check('Inquisitor smiteTimer initialised to 0.6 * 6.5 = 3.9 & rootImmune', near(inq.smiteTimer, 3.9) && inq.rootImmune === true);
  const ram2 = spawnEnemy(arenaState(), 'battering_ram', 0, lane, 'normal');
  check('Battering ram is rootImmune', ram2.rootImmune === true);

  // Boss lifecycle
  const stB = arenaState({}, 0);
  const lanes = getMapLanes(stB.map);
  const b = spawnEnemy(stB, 'inquisitor', 0, lanes[0], 'normal');
  stB.enemies.push(b);
  const spawnEv = drainEvents(stB);
  check('Boss spawn sets bossId & emits bossSpawn', stB.bossId === b.id && hasEvent(spawnEv, (e) => e.type === 'bossSpawn' && e.enemyType === 'inquisitor'));
  applyDamage(stB, b, 99999, { armorPiercing: true });
  const deathEv = drainEvents(stB);
  check('Boss death clears bossId, emits bossDeath, increments bossesKilled', stB.bossId === null && stB.stats.bossesKilled === 1 && hasEvent(deathEv, (e) => e.type === 'bossDeath' && e.enemyType === 'inquisitor'));
  const died = deathEv.find((e) => e.type === 'enemyDied');
  check('enemyDied carries variant & blood for boss', !!died && died.type === 'enemyDied' && died.variant === 'normal' && died.blood === 250);

  // Elite kill telemetry
  const stE = arenaState({}, 0);
  const el = spawnEnemy(stE, 'militia', 0, lanes[0], 'elite');
  stE.enemies.push(el);
  drainEvents(stE);
  applyDamage(stE, el, 9999, { armorPiercing: true });
  const eEv = drainEvents(stE);
  check('Killing an elite increments elitesKilled & enemyDied.variant = elite', stE.stats.elitesKilled === 1 && stE.stats.kills === 1 && hasEvent(eEv, (e) => e.type === 'enemyDied' && e.variant === 'elite'));
  check('All 10 enemy types covered', ENEMY_ORDER.length === 10);
}

/* ================================================================== */
console.log('\n[11] Waves: density multiplier, forced variants, meta civic bonuses, spell cooldown maxima');
{
  // Density scaling
  const stD = arenaState({ difficulty: customDifficulty({ densityMul: 1.5, eliteChance: 0, hpMul: 1, speedMul: 1, armorBonus: 0, startBloodMul: 1, gateHpMul: 1, bloodRewardMul: 1, prepTime: 15 }) });
  const q1 = buildSpawnQueue(stD, 1);
  check('densityMul 1.5: wave 1 militia count 8 → 12', q1.length === 12 && q1.every((e) => e.type === 'militia'), `count=${q1.length}`);
  const q10 = buildSpawnQueue(stD, 10);
  const bossEntries = q10.filter((e) => e.type === 'inquisitor').length;
  check('densityMul 1.5: boss group stays at exactly 1 Inquisitor', bossEntries === 1, `bosses=${bossEntries}`);
  const stD07 = arenaState({ difficulty: customDifficulty({ densityMul: 0.7, eliteChance: 0, hpMul: 1, speedMul: 1, armorBonus: 0, startBloodMul: 1, gateHpMul: 1, bloodRewardMul: 1, prepTime: 15 }) });
  check('densityMul 0.7: wave 1 militia count round(8*0.7) = 6', buildSpawnQueue(stD07, 1).length === 6);

  // Forced group variant flows through queue → updateWaveSpawning → spawnEnemy
  const w1 = WAVES[0];
  const savedGroups = w1.groups;
  try {
    w1.groups = [{ type: 'knight', count: 1, spacing: 1, variant: 'veteran' }];
    const stV = arenaState();
    const queue = buildSpawnQueue(stV, 1);
    check('buildSpawnQueue copies group.variant onto entries', queue.length === 1 && queue[0].variant === 'veteran');
    startWave(stV, false);
    updateWaveSpawning(stV, FIXED_DT);
    check('updateWaveSpawning spawns forced veteran variant', stV.enemies.length === 1 && stV.enemies[0].variant === 'veteran' && stV.enemies[0].type === 'knight');
  } finally {
    w1.groups = savedGroups;
  }

  // Meta civic income & gate repair on wave completion
  const stM = arenaState({ meta: meta({ civicIncome: 0.5, civicDiscount: 0.1, gateRepair: 2 }) }, 5000);
  buildOrUpgradeCivic(stM, civicPlot(stM, 'winery'));
  buildOrUpgradeCivic(stM, civicPlot(stM, 'apothecary'));
  stM.waveIndex = 0;
  stM.phase = 'wave';
  stM.spawnQueue = [];
  stM.spawnCursor = 0;
  stM.enemies = [];
  stM.gateHp = stM.gateMaxHp - 10;
  const beforeBlood = stM.blood;
  const beforeGate = stM.gateHp;
  drainEvents(stM);
  finalizeWaveIfDone(stM);
  const fEv = drainEvents(stM);
  const civic = fEv.find((e) => e.type === 'civicIncome');
  check('Meta civicIncome +50%: round(25*1.5)=38 + round(15*1.5)=23 → 61', stM.blood - beforeBlood === 61, `gain=${stM.blood - beforeBlood}`);
  check('Meta gateRepair +2 stacks with Apothecary Lv1 (+2) → +4', stM.gateHp - beforeGate === 4, `repaired=${stM.gateHp - beforeGate}`);
  check('civicIncome event reports boosted entries & repaired', !!civic && civic.type === 'civicIncome' && civic.total === 61 && civic.repaired === 4 && civic.entries.every((en) => en.income === 38 || en.income === 23));

  // Spell cooldown maxima: belfry + meta spellHaste, capped at -65%, proportional progress preserved
  const stC = arenaState({ meta: meta({ spellHaste: 0.1 }) }, 10000);
  check('Spell cooldowns with meta spellHaste 0.1: mist = 18', near(stC.spells.mist.cooldownMax, 18), `max=${stC.spells.mist.cooldownMax}`);
  stC.spells.mist.cooldown = 9; // 9 / 18 = 0.5 progress
  refreshSpellCooldownMaxes(stC);
  check('refreshSpellCooldownMaxes without changes keeps cooldown', near(stC.spells.mist.cooldown, 9));
  buildOrUpgradeCivic(stC, civicPlot(stC, 'belfry')); // +0.15 → cdr .25
  check('Belfry Lv1 + meta .1: mist max = 20 * 0.75 = 15', near(stC.spells.mist.cooldownMax, 15) && near(stC.spells.nova.cooldownMax, 45 * 0.75) && near(stC.spells.bloodmoon.cooldownMax, 60 * 0.75));
  check('refreshSpellCooldownMaxes preserves proportional progress on belfry build (9/18 → 7.5/15)', near(stC.spells.mist.cooldown, 7.5), `cd=${stC.spells.mist.cooldown}`);
  buildOrUpgradeCivic(stC, civicPlot(stC, 'belfry')); // +0.25 → cdr .35 → max 13
  check('Belfry Lv2 + meta .1: mist max = 13, cooldown 7.5*13/15 = 6.5', near(stC.spells.mist.cooldownMax, 13) && near(stC.spells.mist.cooldown, 6.5), `cd=${stC.spells.mist.cooldown}`);
  const sCap = createGameState(ARENA_MAP, { meta: meta({ spellHaste: 0.6 }) });
  sCap.blood = 1000;
  buildOrUpgradeCivic(sCap, civicPlot(sCap, 'belfry'));
  buildOrUpgradeCivic(sCap, civicPlot(sCap, 'belfry')); // .6 + .25 = .85 → capped .65
  check('Spell haste capped at 65% (meta .6 + belfry .25): mist max 7', near(sCap.spells.mist.cooldownMax, 7), `max=${sCap.spells.mist.cooldownMax}`);
  check('spellCooldownFor clamps reduction to 0.65', near(spellCooldownFor('mist', 1), 7) && near(spellCooldownFor('bloodmoon', 0.15), 51));
}

/* ================================================================== */
console.log('\n[12] Beam towers: Crimson Ray ramp/stickiness, Eclipse Ray pierce/shred/burn, Prism of Ruin');
{
  // Crimson Ray lv1
  const st = arenaState();
  const tower = addTower(st, 'beam', 0, 4);
  const e1 = putEnemy(st, 'militia', 6.5, 0, { hp: 1e6, maxHp: 1e6, speed: 0 });
  drainEvents(st);
  updateCombat(st, FIXED_DT);
  const heat1 = 0.12 * FIXED_DT;
  const dmg1 = 14 * (1 + heat1) * FIXED_DT;
  let evs = drainEvents(st);
  check('Crimson Ray locks on: beamActive, aimActive, aim at target, beamTargetIds=[target]', tower.beamActive && tower.aimActive && near(tower.aimX, e1.x) && near(tower.aimZ, e1.z) && tower.beamTargetIds.length === 1 && tower.beamTargetIds[0] === e1.id);
  check('beamStart emitted with targets=1, branch null; shotsFired = 1', hasEvent(evs, (e) => e.type === 'beamStart' && e.towerId === tower.id && e.branch === null && e.targets === 1) && tower.shotsFired === 1);
  check('beamHeat grows by rampPerSec * dt', near(tower.beamHeat, heat1, 1e-9), `heat=${tower.beamHeat}`);
  check('Beam tick damage = damage * (1 + heat) * dt', near(1e6 - e1.hp, dmg1, 1e-6), `dealt=${1e6 - e1.hp}`);

  // Ramp to cap over 8 more seconds
  drainEvents(st);
  for (let i = 0; i < 480; i++) updateCombat(st, FIXED_DT);
  evs = drainEvents(st);
  check('beamHeat ramps to rampMax (0.8) and clamps', near(tower.beamHeat, 0.8, 1e-9), `heat=${tower.beamHeat}`);
  check('No duplicate beamStart while locked on; shotsFired stays 1', !hasEvent(evs, (e) => e.type === 'beamStart' || e.type === 'beamEnd') && tower.shotsFired === 1);
  const hpBefore = e1.hp;
  updateCombat(st, FIXED_DT);
  check('At max ramp DPS = damage * (1 + 0.8)', near(hpBefore - e1.hp, 14 * 1.8 * FIXED_DT, 1e-6), `dealt=${hpBefore - e1.hp}`);

  // Stickiness: new higher-priority target does not steal the beam
  const e2 = putEnemy(st, 'militia', 8, 0, { hp: 1e6, maxHp: 1e6, speed: 0 });
  updateCombat(st, FIXED_DT);
  check('Beam keeps previous primary while alive & in range', tower.beamTargetIds[0] === e1.id && near(tower.aimX, e1.x) && near(tower.aimZ, e1.z));
  applyDamage(st, e1, 2e6, { armorPiercing: true });
  updateCombat(st, FIXED_DT);
  check('Beam switches to next target when primary dies (no re-start)', tower.beamTargetIds[0] === e2.id && tower.beamActive && tower.shotsFired === 1 && near(tower.aimX, e2.x));
  drainEvents(st);
  applyDamage(st, e2, 2e6, { armorPiercing: true });
  updateCombat(st, FIXED_DT);
  evs = drainEvents(st);
  check('No target → beamEnd, heat resets 0, beamActive/aimActive false', !tower.beamActive && !tower.aimActive && tower.beamHeat === 0 && tower.beamTargetIds.length === 0 && hasEvent(evs, (e) => e.type === 'beamEnd' && e.towerId === tower.id));
  const e3 = putEnemy(st, 'militia', 7, 0, { hp: 1e6, maxHp: 1e6, speed: 0 });
  drainEvents(st);
  updateCombat(st, FIXED_DT);
  evs = drainEvents(st);
  check('Re-acquiring a target emits a fresh beamStart & increments shotsFired', hasEvent(evs, (e) => e.type === 'beamStart' && e.targets === 1) && tower.beamActive && tower.shotsFired === 2 && near(tower.beamHeat, 0.12 * FIXED_DT, 1e-9));

  // Disabled beam tower is off
  const hpE3 = e3.hp;
  tower.disabledUntil = 10;
  drainEvents(st);
  updateCombat(st, FIXED_DT);
  evs = drainEvents(st);
  check('Disabled tower turns beam off (beamEnd, heat 0, no damage)', !tower.beamActive && tower.beamHeat === 0 && e3.hp === hpE3 && hasEvent(evs, (e) => e.type === 'beamEnd'));
  tower.disabledUntil = 0;
  updateCombat(st, FIXED_DT);
  check('Beam resumes after disable ends', tower.beamActive && tower.shotsFired === 3);

  // Crimson Ray vs armor: armor behaves as armor-per-second on the continuous beam (14 dps - 10 armor = ~4 dps, never 120 dps)
  const stArm = arenaState();
  addTower(stArm, 'beam', 0, 4);
  const armKnight = putEnemy(stArm, 'knight', 6.5, 0, { hp: 1000, maxHp: 1000, speed: 0 });
  updateCombat(stArm, FIXED_DT);
  const armLoss = 1000 - armKnight.hp;
  check('Crimson Ray vs knight armor 10: ~(14 dps - 10 armor) per second, not per-tick floor', near(armLoss, (14 * (1 + 0.12 * FIXED_DT) - 10) * FIXED_DT, 1e-6), `loss=${armLoss.toFixed(5)}`);
  check('Crimson Ray lv1 does not pierce a second enemy behind the primary target', (() => {
    const st2b = arenaState();
    addTower(st2b, 'beam', 0, 4);
    putEnemy(st2b, 'militia', 6.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
    // Side-lane enemy is in range (2.5u away) but off the beam line; lower t so it is not the primary.
    const second = putEnemy(st2b, 'militia', 4, 1, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
    updateCombat(st2b, FIXED_DT);
    return second.hp === 1000;
  })());

  // Meta modifiers on beam: towerDamage, towerFireRate multiply dps & ramp
  const stM = arenaState({ meta: meta({ towerDamage: 0.5, towerFireRate: 0.2 }) });
  const tM = addTower(stM, 'beam', 0, 4);
  const em = putEnemy(stM, 'militia', 6.5, 0, { hp: 1e6, maxHp: 1e6, speed: 0 });
  updateCombat(stM, FIXED_DT);
  check('Meta towerDamage & fireRate scale beam dps & ramp (heat=.12*dt*1.2)', near(tM.beamHeat, 0.12 * FIXED_DT * 1.2, 1e-9) && near(1e6 - em.hp, 14 * 1.5 * (1 + tM.beamHeat) * 1.2 * FIXED_DT, 1e-6));

  // Eclipse Ray: pierce corridor, AP, armor shred, burn
  const stE = arenaState();
  const tE = addTower(stE, 'beam', 0, 6, 3, 'A');
  const eA = putEnemy(stE, 'militia', 9.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 10 });
  const eB = putEnemy(stE, 'militia', 11, 0, { hp: 1000, maxHp: 1000, speed: 0 });
  const eC = putEnemy(stE, 'militia', 12.5, 0, { hp: 1000, maxHp: 1000, speed: 0 });
  const eBehind = putEnemy(stE, 'militia', 3, 0, { hp: 1000, maxHp: 1000, speed: 0 });
  drainEvents(stE);
  updateCombat(stE, FIXED_DT);
  const heatE = 0.16 * FIXED_DT;
  const dmgE = 46 * (1 + heatE) * FIXED_DT;
  evs = drainEvents(stE);
  check('Eclipse Ray beams the furthest target in range', tE.beamActive && tE.beamTargetIds[0] === eC.id && hasEvent(evs, (e) => e.type === 'beamStart' && e.branch === 'A'));
  check('Eclipse Ray pierces every enemy along the corridor (3 ahead)', near(1000 - eC.hp, dmgE, 1e-5) && near(1000 - eB.hp, dmgE, 1e-5) && near(1000 - eA.hp, dmgE, 1e-5), `dmg=${(1000 - eC.hp).toFixed(4)}`);
  check('Eclipse Ray armor-piercing (armor 10 ignored) and misses enemy behind tower', near(1000 - eA.hp, dmgE, 1e-5) && eBehind.hp === 1000);
  check('Eclipse Ray accumulates armorShred 1.5/s & armorShredUntil = now + 0.4', near(eA.armorShred, 1.5 * FIXED_DT, 1e-9) && near(eA.armorShredUntil, 0.4, 1e-9) && near(eB.armorShred, 1.5 * FIXED_DT, 1e-9));
  check('Eclipse Ray applies burn 12 dps for 1.5s', near(eA.burnDps, 12) && near(eA.burnUntil, 1.5, 1e-9) && near(eC.burnDps, 12));
  eB.armorShred = 11.99;
  eB.armorShredUntil = 10;
  updateCombat(stE, FIXED_DT);
  check('Eclipse Ray armorShred caps at 12', near(eB.armorShred, 12, 1e-9), `shred=${eB.armorShred}`);
  // Burn DoT: disable beam, burn ignores armor & curse would amplify; test raw burn on armored target
  tE.disabledUntil = 100;
  eB.armor = 100;
  const hpB = eB.hp;
  updateCombat(stE, FIXED_DT);
  check('Burn DoT ticks 12/s ignoring 100 armor while active', near(hpB - eB.hp, 12 * FIXED_DT, 1e-6), `loss=${(hpB - eB.hp).toFixed(5)}`);

  // Prism of Ruin: 3 strands, per-strand crits (negative meta crit chance neutralises the 20% base roll for the non-crit check)
  const stP = arenaState({ meta: meta({ critChance: -0.2 }) });
  const tP = addTower(stP, 'beam', 0, 4, 3, 'B');
  const p1 = putEnemy(stP, 'militia', 6.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  const p2 = putEnemy(stP, 'militia', 8, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  const p3 = putEnemy(stP, 'militia', 9.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  const p4 = putEnemy(stP, 'militia', 11.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  drainEvents(stP);
  updateCombat(stP, FIXED_DT);
  evs = drainEvents(stP);
  const heatP = 0.1 * FIXED_DT;
  const dmgP = 20 * (1 + heatP) * FIXED_DT;
  check('Prism emits beamStart targets=3, branch B, shotsFired 1', hasEvent(evs, (e) => e.type === 'beamStart' && e.targets === 3 && e.branch === 'B') && tP.shotsFired === 1);
  check('Prism hits 3 distinct targets for 20 dps each, 4th out of range untouched', tP.beamTargetIds.length === 3 && new Set(tP.beamTargetIds).size === 3 && near(1000 - p1.hp, dmgP, 1e-6) && near(1000 - p2.hp, dmgP, 1e-6) && near(1000 - p3.hp, dmgP, 1e-6) && p4.hp === 1000, `dmg=${(1000 - p1.hp).toFixed(5)}/${(1000 - p2.hp).toFixed(5)}/${(1000 - p3.hp).toFixed(5)}/${(1000 - p4.hp).toFixed(5)} exp=${dmgP.toFixed(5)} heat=${tP.beamHeat}`);
  check('Prism crit target order: furthest first (9.5, 8, 6.5)', tP.beamTargetIds[0] === p3.id && tP.beamTargetIds[1] === p2.id && tP.beamTargetIds[2] === p1.id);

  const stPC = arenaState({ meta: meta({ critChance: 1, critMult: 1.6 }) });
  addTower(stPC, 'beam', 0, 4, 3, 'B');
  const c1 = putEnemy(stPC, 'militia', 6.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  updateCombat(stPC, FIXED_DT);
  const dmgPC = 20 * (1 + 0.1 * FIXED_DT) * FIXED_DT * 2.0;
  check('Prism crit: chance .2 + meta 1, critMult max(2.0, 1.6) = 2.0', near(1000 - c1.hp, dmgPC, 1e-6), `dealt=${1000 - c1.hp}`);
  const stPC2 = arenaState({ meta: meta({ critChance: 1, critMult: 2.5 }) });
  addTower(stPC2, 'beam', 0, 4, 3, 'B');
  const c2 = putEnemy(stPC2, 'militia', 6.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  updateCombat(stPC2, FIXED_DT);
  check('Prism critMult uses max(def 2.0, meta 2.5) = 2.5', near(1000 - c2.hp, dmgPC * 1.25, 1e-6), `dealt=${1000 - c2.hp}`);
  check('Beam tower defs match spec (TOWER_ORDER contains beam)', TOWER_ORDER.includes('beam') && TOWERS.beam.levels.lv1.rampPerSec === 0.12 && TOWERS.beam.levels.lv1.rampMax === 0.8);
}

/* ================================================================== */
console.log('\n[13] Tesla: Stormfang Coil chain lightning, Tempest stun, Gore Arc crit+bleed');
{
  // Lv1 chain with falloff
  const st = arenaState();
  const t = addTower(st, 'tesla', 0, 4);
  const e1 = putEnemy(st, 'militia', 9, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  const e2 = putEnemy(st, 'militia', 7.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  const e3 = putEnemy(st, 'militia', 6, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  const eFar = putEnemy(st, 'militia', 14, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  drainEvents(st);
  updateCombat(st, FIXED_DT);
  const evs = drainEvents(st);
  check('Tesla hits primary for 20, then 16 (80%), then 12.8', near(1000 - e1.hp, 20) && near(1000 - e2.hp, 16) && near(1000 - e3.hp, 12.8) && eFar.hp === 1000, `hp=${1000 - e1.hp}/${1000 - e2.hp}/${1000 - e3.hp}`);
  check('Tesla sets shotsFired 1 & cooldown 1/fireRate = 1.25', t.shotsFired === 1 && near(t.cooldown, 1 / 0.8));
  const zap = evs.find((e) => e.type === 'teslaZap');
  check('teslaZap event: points start at tower (y 1.6) then enemy points (y .75), heavy false', !!zap && zap.type === 'teslaZap' && zap.points.length === 4 && near(zap.points[0].x, 0) && near(zap.points[0].y, 1.6) && near(zap.points[0].z, 4) && zap.points.slice(1).every((p) => p.y === 0.75) && zap.heavy === false);

  // Armor applies to non-AP coil
  const stA = arenaState();
  addTower(stA, 'tesla', 0, 4);
  const ka = putEnemy(stA, 'knight', 9, 0, { hp: 1000, maxHp: 1000, speed: 0 });
  const ma = putEnemy(stA, 'militia', 7.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  updateCombat(stA, FIXED_DT);
  check('Tesla is not AP: knight takes 20 - 10 armor = 10, militia takes 16', near(1000 - ka.hp, 10) && near(1000 - ma.hp, 16));

  // Meta crit on tesla (base critMult 1.6)
  const stC = arenaState({ meta: meta({ critChance: 1 }) });
  addTower(stC, 'tesla', 0, 4);
  const ce1 = putEnemy(stC, 'militia', 9, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  const ce2 = putEnemy(stC, 'militia', 7.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  const ce3 = putEnemy(stC, 'militia', 6, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  updateCombat(stC, FIXED_DT);
  check('Meta critChance 1 crits every tesla hit (×1.6): 32, 25.6, 20.48', near(1000 - ce1.hp, 32) && near(1000 - ce2.hp, 25.6) && near(1000 - ce3.hp, 20.48));

  // Gore Arc: crit chance .3 + meta .7 = 1 → ×2.2, + bleed 6/s for 2.5s
  const stG = arenaState({ meta: meta({ critChance: 0.7 }) });
  addTower(stG, 'tesla', 0, 4, 3, 'B');
  const ge = putEnemy(stG, 'militia', 9, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  drainEvents(stG);
  updateCombat(stG, FIXED_DT);
  const gev = drainEvents(stG);
  check('Gore Arc crits for 38 * 2.2 = 83.6 & applies bleed (6 dps, 2.5s)', near(1000 - ge.hp, 83.6) && near(ge.bleedDps, 6) && near(ge.bleedUntil, 2.5), `dealt=${1000 - ge.hp}`);
  const gz = gev.find((e) => e.type === 'teslaZap');
  check('Gore Arc zap event heavy=false (branch B)', !!gz && gz.type === 'teslaZap' && gz.heavy === false);

  // Tempest: 5 chains, stun chance (forced to 1 for deterministic test), rootImmune immune
  const defA = TOWERS.tesla.levels.branchA.level;
  const oldChance = defA.stunChance;
  try {
    defA.stunChance = 1;
    const stT = arenaState();
    addTower(stT, 'tesla', 0, 4, 3, 'A');
    const targets: EnemyState[] = [];
    const dists = [10, 9.4, 8.8, 8.2, 7.6, 7.0, 6.4, 5.8];
    for (let i = 0; i < dists.length; i++) {
      targets.push(putEnemy(stT, i === 1 ? 'battering_ram' : 'militia', dists[i], 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 }));
    }
    drainEvents(stT);
    updateCombat(stT, FIXED_DT);
    const tev = drainEvents(stT);
    const hitCount = targets.filter((e) => e.hp < 1000).length;
    check('Tempest Coil hits primary + 5 jumps = 6 enemies, leaves 2 unhit', hitCount === 6 && near(1000 - targets[0].hp, 44) && targets[6].hp === 1000 && targets[7].hp === 1000, `hit=${hitCount}`);
    check('Tempest stuns non-rootImmune targets for 0.55s', near(targets[0].rootUntil, 0.55, 1e-9) && near(targets[2].rootUntil, 0.55, 1e-9), `root=${targets[0].rootUntil}`);
    check('Tempest stun skipped for rootImmune ram (still damaged)', targets[1].rootUntil === 0 && targets[1].hp < 1000);
    check('Tempest zap event heavy=true & cooldown 1/1.0 = 1', !!tev.find((e) => e.type === 'teslaZap' && e.heavy === true));
  } finally {
    defA.stunChance = oldChance;
  }
}

/* ================================================================== */
console.log('\n[14] Ballista: sniper bolts, crits, Harpoon pierce/root/pull, Repeater burst');
{
  // Lv1 sniper AP hit
  const st = arenaState();
  const t = addTower(st, 'ballista', 0, 2);
  const k = putEnemy(st, 'knight', 9, 0, { hp: 500, maxHp: 500 });
  drainEvents(st);
  updateCombat(st, FIXED_DT);
  const evs = drainEvents(st);
  const bolt = st.projectiles[0];
  check('Ballista fires immediately: ballista_bolt toward target, 60 AP, no pierce/root/crit', !!bolt && bolt.kind === 'ballista_bolt' && bolt.colorKind === 'ballista' && bolt.damage === 60 && bolt.armorPiercing && bolt.pierceLeft === 0 && bolt.rootDuration === 0 && bolt.pullBack === 0 && !bolt.crit && bolt.targetId === k.id);
  check('ballistaShot event {heavy:false, repeater:false}', hasEvent(evs, (e) => e.type === 'ballistaShot' && !e.heavy && !e.repeater) && t.shotsFired === 1);
  let guard = 0;
  while (st.projectiles.length > 0 && guard++ < 90) updateCombat(st, FIXED_DT);
  check('Bolt impacts and deals 60 AP to knight (ignores armor 10)', near(k.hp, 440), `hp=${k.hp}`);
  check('Ballista cooldown still counting down from 1/0.42 after impact', t.cooldown > 0 && t.cooldown < 1 / 0.42, `cd=${t.cooldown.toFixed(3)}`);

  // Crit meta
  const stC = arenaState({ meta: meta({ critChance: 1 }) });
  addTower(stC, 'ballista', 0, 2);
  const kc = putEnemy(stC, 'knight', 9, 0, { hp: 500, maxHp: 500 });
  updateCombat(stC, FIXED_DT);
  const critBolt = stC.projectiles[0];
  check('Meta crit on ballista: damage 60 * 1.6 = 96, crit flag true', !!critBolt && critBolt.damage === 96 && critBolt.crit === true);
  guard = 0;
  while (stC.projectiles.length > 0 && guard++ < 90) updateCombat(stC, FIXED_DT);
  check('Crit bolt deals 96 AP', near(kc.hp, 404), `hp=${kc.hp}`);

  // Lv2 pierces 2 enemies
  const st2 = arenaState();
  addTower(st2, 'ballista', 0, 12, 2, null);
  const p10 = putEnemy(st2, 'militia', 10, 0, { hp: 500, maxHp: 500, speed: 0, armor: 0 });
  const p9 = putEnemy(st2, 'militia', 9, 0, { hp: 500, maxHp: 500, speed: 0, armor: 0 });
  const p8 = putEnemy(st2, 'militia', 8, 0, { hp: 500, maxHp: 500, speed: 0, armor: 0 });
  const ticks2 = resolveProjectiles(st2);
  check('Bone Ballista II pierces 2 enemies for 95 AP each, third unharmed', ticks2 < 120 && near(500 - p10.hp, 95) && near(500 - p9.hp, 95) && p8.hp === 500, `hits=${500 - p10.hp}/${500 - p9.hp}/${500 - p8.hp}`);

  // Harpoon: 3 pierce, root 1.4s, pull 0.9; heavy event
  const stH = arenaState();
  addTower(stH, 'ballista', 0, 12, 3, 'A');
  const h10 = putEnemy(stH, 'militia', 10, 0, { hp: 500, maxHp: 500, armor: 0, speed: 0 });
  const h9 = putEnemy(stH, 'militia', 9, 0, { hp: 500, maxHp: 500, armor: 0, speed: 0 });
  const h8 = putEnemy(stH, 'militia', 8, 0, { hp: 500, maxHp: 500, armor: 0, speed: 0 });
  drainEvents(stH);
  const ticksH = resolveProjectiles(stH);
  const hev = drainEvents(stH);
  check('Harpoon Ballista emits ballistaShot {heavy:true, repeater:false}', hasEvent(hev, (e) => e.type === 'ballistaShot' && e.heavy && !e.repeater));
  check('Harpoon pierces 3 enemies for 150 AP each', ticksH < 120 && near(500 - h10.hp, 150) && near(500 - h9.hp, 150) && near(500 - h8.hp, 150), `hits=${500 - h10.hp}/${500 - h9.hp}/${500 - h8.hp}`);
  check('Harpoon roots each hit enemy for 1.4s (rootUntil = now + 1.4)', near(h10.rootUntil, 1.4) && near(h9.rootUntil, 1.4) && near(h8.rootUntil, 1.4), `root=${h10.rootUntil}/${h9.rootUntil}/${h8.rootUntil}`);
  check('Harpoon pulls each hit enemy 0.9u back along the lane (10→9.1, 9→8.1, 8→7.1)', near(h10.dist, 9.1, 0.03) && near(h9.dist, 8.1, 0.03) && near(h8.dist, 7.1, 0.03), `dist=${h10.dist.toFixed(2)}/${h9.dist.toFixed(2)}/${h8.dist.toFixed(2)}`);

  // Harpoon vs rootImmune ram: no root, no pull
  const stR = arenaState();
  addTower(stR, 'ballista', 0, 12, 3, 'A');
  const ram = putEnemy(stR, 'battering_ram', 10, 0, { hp: 900, maxHp: 900 });
  resolveProjectiles(stR);
  check('Harpoon vs Siege Ram: 150 AP damage, no root, no pull', near(ram.hp, 750) && ram.rootUntil === 0 && ram.dist > 10, `hp=${ram.hp} root=${ram.rootUntil} dist=${ram.dist.toFixed(2)}`);

  // Repeater: 4-bolt burst, crits, cooldown
  const stRp = arenaState();
  const trp = addTower(stRp, 'ballista', 0, 2, 3, 'B');
  const rp = putEnemy(stRp, 'militia', 9, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  drainEvents(stRp);
  updateCombat(stRp, FIXED_DT);
  let revs = drainEvents(stRp);
  check('Repeater fires first repeater_bolt & ballistaShot {repeater:true, heavy:false}', stRp.projectiles[0]?.kind === 'repeater_bolt' && stRp.projectiles[0]?.colorKind === 'repeater' && stRp.projectiles[0]?.damage === 42 && hasEvent(revs, (e) => e.type === 'ballistaShot' && e.repeater && !e.heavy));
  check('Repeater cooldown = 1/0.5 = 2', near(trp.cooldown, 2, 1e-9), `cd=${trp.cooldown}`);
  for (let i = 0; i < 60; i++) updateCombat(stRp, FIXED_DT);
  revs = drainEvents(stRp);
  const rpDmg = 1000 - rp.hp;
  const rpHits = rpDmg / 42;
  check('Repeater fires a 4-bolt burst of 42 (+25% crit ×2): 4 hits, single volley event', trp.shotsFired === 4 && Math.abs(rpHits - Math.round(rpHits)) < 1e-9 && rpHits >= 4 && rpHits <= 8 && revs.filter((e) => e.type === 'ballistaShot').length === 0, `dmg=${rpDmg}, shots=${trp.shotsFired}`);
  check('Repeater did not start a second volley within 1s (cooldown > 0.5)', revs.length === 0 && trp.cooldown > 0.5, `cd=${trp.cooldown.toFixed(3)}`);

  const stRpC = arenaState({ meta: meta({ critChance: 1 }) });
  addTower(stRpC, 'ballista', 0, 2, 3, 'B');
  const rpc = putEnemy(stRpC, 'militia', 9, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  for (let i = 0; i < 60; i++) updateCombat(stRpC, FIXED_DT);
  check('Repeater crits: 25% + meta 100% → every bolt crits ×max(2.0,1.6)=2.0 (4 * 84 = 336)', near(1000 - rpc.hp, 336, 1e-6), `dmg=${1000 - rpc.hp}`);

  check('Ballista defs & projectile kinds match spec', TOWERS.ballista.levels.branchA.level.pierceCount === 3 && TOWERS.ballista.levels.branchB.level.burstCount === 4 && TOWERS.ballista.levels.lv1.range === 9);
}

/* ================================================================== */
console.log('\n[15] Furnace: cone pulses, burn, armor melt, slowing ash, crits');
{
  // Lv1 cone: primary hit, off-cone side enemy & behind enemy spared
  const st = arenaState();
  const t = addTower(st, 'furnace', 0, 4);
  const front = putEnemy(st, 'militia', 6.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  const side = putEnemy(st, 'militia', 5.33, 1, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  const behind = putEnemy(st, 'militia', 2.6, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  drainEvents(st);
  updateCombat(st, FIXED_DT);
  const evs = drainEvents(st);
  check('Furnace aims at primary (aimActive, aimX/Z = target)', t.aimActive && near(t.aimX, front.x) && near(t.aimZ, front.z));
  check('Furnace pulse hits front enemy for 10 and spares off-cone (62°) & behind enemies', near(1000 - front.hp, 10) && side.hp === 1000 && behind.hp === 1000, `front=${1000 - front.hp} side=${side.hp - 1000} behind=${behind.hp - 1000}`);
  check('Furnace cooldown = 1/4 - dt = 0.2333; shotsFired 1', near(t.cooldown, 0.25 - FIXED_DT, 1e-9) && t.shotsFired === 1, `cd=${t.cooldown}`);
  check('Furnace applies burn 5 dps for 2s', near(front.burnDps, 5) && near(front.burnUntil, 2, 1e-9) && front.burnDps > 0);
  const fp = evs.find((e) => e.type === 'flamePulse');
  check('flamePulse event carries towerId, position, angle atan2(dx,dz)=0, branch null', !!fp && fp.type === 'flamePulse' && fp.towerId === t.id && near(fp.x, 0) && near(fp.z, 4) && near(fp.angle, Math.atan2(front.x - 0, front.z - 4), 1e-9) && fp.branch === null);

  // Disable tower: aimActive false, burn keeps ticking (ignores armor)
  front.armor = 100;
  t.disabledUntil = 10;
  const hpBefore = front.hp;
  updateCombat(st, FIXED_DT);
  check('Disabled furnace: aimActive false and burn ticks 5*dt ignoring 100 armor', !t.aimActive && near(hpBefore - front.hp, 5 * FIXED_DT, 1e-9), `loss=${(hpBefore - front.hp).toFixed(5)}`);
  st.clock = 3; // burnUntil 2 expired
  const hpExpired = front.hp;
  updateCombat(st, FIXED_DT);
  check('Burn expires after burnUntil and clears burnDps', front.hp === hpExpired && front.burnDps === 0);

  // Crit meta on furnace
  const stC = arenaState({ meta: meta({ critChance: 1 }) });
  addTower(stC, 'furnace', 0, 4);
  const fc = putEnemy(stC, 'militia', 6.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  updateCombat(stC, FIXED_DT);
  check('Furnace crit with meta: 10 * 1.6 = 16', near(1000 - fc.hp, 16), `dealt=${1000 - fc.hp}`);

  // Infernal Furnace: armor shred 6 for 3s & burn 16 dps for 3s
  const stI = arenaState();
  const ti = addTower(stI, 'furnace', 0, 4, 3, 'A');
  const kn = putEnemy(stI, 'knight', 6, 0, { hp: 1000, maxHp: 1000, speed: 0 });
  drainEvents(stI);
  updateCombat(stI, FIXED_DT);
  check('Infernal pulse: 24 - 10 armor = 14; burn 16 dps 3s; shred 6 for 3s', near(1000 - kn.hp, 14) && near(kn.burnDps, 16) && near(kn.burnUntil, 3) && near(kn.armorShred, 6) && near(kn.armorShredUntil, 3), `hp=${kn.hp} shred=${kn.armorShred}`);
  ti.disabledUntil = 10;
  const knHpBefore = kn.hp;
  updateCombat(stI, FIXED_DT);
  check('Infernal burn ticks 16*dt ignoring armor', near(knHpBefore - kn.hp, 16 * FIXED_DT, 1e-9));
  const knHp2 = kn.hp;
  applyDamage(stI, kn, 30, {});
  check('Melted armor: knight effective armor 10 - 6 = 4 → 30 dmg deals 26', near(knHp2 - kn.hp, 26, 1e-6), `dealt=${knHp2 - kn.hp}`);

  // Gloom Censer: 30% slow for 1.6s + burn 10 dps for 3s
  const stG = arenaState();
  addTower(stG, 'furnace', 0, 4, 3, 'B');
  const gm = putEnemy(stG, 'militia', 6.5, 0, { hp: 1000, maxHp: 1000, speed: 0, armor: 0 });
  drainEvents(stG);
  updateCombat(stG, FIXED_DT);
  const gev = drainEvents(stG);
  check('Gloom Censer pulse: 18 dmg, slow 30% for 1.6s, burn 10 dps 3s', near(1000 - gm.hp, 18) && near(gm.slowTarAmount, 0.3) && near(gm.slowTarUntil, 1.6) && near(gm.burnDps, 10) && near(gm.burnUntil, 3));
  check('Gloom flamePulse event branch B', hasEvent(gev, (e) => e.type === 'flamePulse' && e.branch === 'B'));

  // No target → aimActive false
  const stN = arenaState();
  const tn = addTower(stN, 'furnace', 0, 4);
  updateCombat(stN, FIXED_DT);
  check('Furnace with no target: aimActive false, no pulse', !tn.aimActive && tn.shotsFired === 0);
  check('Furnace defs exist for all branches', TOWERS.furnace.levels.lv1.fireRate === 4 && TOWERS.furnace.levels.branchA.level.armorShred === 6 && TOWERS.furnace.levels.branchB.level.slowAmount === 0.3);
}

/* ================================================================== */
console.log('\n[16] New enemy mechanics: crossbowman, zealot, cleric, paladin, ram, inquisitor');
{
  // --- Crossbowman disables nearest tower ---
  const st = arenaState();
  const spire = addTower(st, 'spire', 0, 4.5);
  const xb = putEnemy(st, 'crossbowman', 5, 0, { disableTimer: 0.01, speed: 0 });
  drainEvents(st);
  updateCombat(st, FIXED_DT);
  let evs = drainEvents(st);
  const tdEv = evs.find((e) => e.type === 'towerDisabled');
  check('Crossbowman disables nearest tower for 1.8s & emits towerDisabled', spire.disabledUntil === 1.8 && near(xb.disableTimer, 5.5) && !!tdEv && tdEv.type === 'towerDisabled' && tdEv.source === 'crossbow' && tdEv.towerId === spire.id && tdEv.duration === 1.8 && near(tdEv.x, 0) && near(tdEv.z, 4.5) && near(tdEv.fromX, xb.x) && near(tdEv.fromZ, xb.z), `until=${spire.disabledUntil}`);
  check('Disabled tower does not fire that tick', spire.shotsFired === 0 && st.projectiles.length === 0);
  // retry when no tower in range
  const stR = arenaState();
  const xbR = putEnemy(stR, 'crossbowman', 5, 0, { disableTimer: 0.01, speed: 0 });
  updateCombat(stR, FIXED_DT);
  check('Crossbowman with no target in reach retries in 0.4s', near(xbR.disableTimer, 0.4));
  // silenced by Blood Mist: timer paused, no disable
  const stM = arenaState();
  const spireM = addTower(stM, 'spire', 0, 4.5);
  const xbM = putEnemy(stM, 'crossbowman', 5, 0, { disableTimer: 0.01, speed: 0 });
  stM.zones.push({ id: 1, kind: 'mist', x: 0, z: 5, radius: 3.2, remaining: 5, duration: 5, dps: 0 });
  drainEvents(stM);
  updateCombat(stM, FIXED_DT);
  evs = drainEvents(stM);
  check('Silenced crossbowman (in mist) does not fire disabling bolt; timer paused; tower fires', xbM.inMist && xbM.disableTimer === 0.01 && spireM.disabledUntil === 0 && spireM.shotsFired === 1 && !hasEvent(evs, (e) => e.type === 'towerDisabled'));
  // skips already-disabled and beacon-protected towers
  const stB = arenaState();
  addTower(stB, 'obelisk', 0, 4.2, 3, 'B');
  const spireB = addTower(stB, 'spire', 0, 4.8);
  const xbB = putEnemy(stB, 'crossbowman', 5, 0, { disableTimer: 0.01, speed: 0 });
  updateCombat(stB, FIXED_DT);
  check('Crossbowman skips Coven Beacon protected towers (retries 0.4s)', spireB.beaconProtected && spireB.disabledUntil === 0 && near(xbB.disableTimer, 0.4));
  const stD = arenaState();
  const spireD = addTower(stD, 'spire', 0, 4.5);
  spireD.disabledUntil = 1;
  const xbD = putEnemy(stD, 'crossbowman', 5, 0, { disableTimer: 0.01, speed: 0 });
  updateCombat(stD, FIXED_DT);
  check('Crossbowman skips already-disabled towers', spireD.disabledUntil === 1 && near(xbD.disableTimer, 0.4));

  // --- Zealot death burst ---
  const stZ = arenaState();
  const zealot = putEnemy(stZ, 'zealot', 5, 0, { hp: 1, speed: 0 });
  const ally = putEnemy(stZ, 'militia', 5.6, 0, { hp: 20, speed: 0 });
  const farAlly = putEnemy(stZ, 'militia', 12, 0, { hp: 20, speed: 0 });
  drainEvents(stZ);
  applyDamage(stZ, zealot, 100, { armorPiercing: true });
  evs = drainEvents(stZ);
  check('Zealot death heals nearby enemies 8% max HP (55 → +4.4) and leaves far ones untouched', near(ally.hp, 24.4) && farAlly.hp === 20, `ally=${ally.hp}`);
  check('Zealot death grants nearby haste (mult .3, until now+2) & emits enemyHaste', ally.hasteMult === 0.3 && near(ally.hasteUntil, 2) && farAlly.hasteMult === 0 && farAlly.hasteUntil === 0 && hasEvent(evs, (e) => e.type === 'enemyHaste' && near(e.radius, 2.8) && near(e.x, zealot.x)));
  // Haste moves faster
  const stH = arenaState();
  const hasted = putEnemy(stH, 'militia', 5, 0, { speed: 2.3, hasteUntil: 1, hasteMult: 0.3 });
  const normal = putEnemy(stH, 'militia', 20, 0, { speed: 2.3 });
  updateCombat(stH, FIXED_DT);
  check('Haste multiplies move speed by 1 + hasteMult (1.3×)', near(hasted.dist - 5, 2.3 * 1.3 * FIXED_DT, 1e-9) && near(normal.dist - 20, 2.3 * FIXED_DT, 1e-9), `d=${(hasted.dist - 5).toFixed(5)}`);

  // --- Cleric ward aura ---
  const stC = arenaState();
  const cleric = putEnemy(stC, 'cleric', 5, 0, { speed: 0 });
  const wardKnight = putEnemy(stC, 'knight', 6, 0, { speed: 0, slowTarUntil: 10, slowTarAmount: 0.5 });
  updateCombat(stC, FIXED_DT);
  check('Cleric ward: active aura, self & nearby knight warded + 50% slow resist', cleric.auraActive && !cleric.silenced && cleric.warded && wardKnight.warded && near(wardKnight.slowResist, 0.5));
  check('Ward halves slow: tar 50% → 25% slowFactor', near(wardKnight.slowFactor, 0.25, 1e-6), `slow=${wardKnight.slowFactor}`);
  const whpBefore = wardKnight.hp;
  applyDamage(stC, wardKnight, 30, {});
  check('Warded knight armor 10 + 6 = 16 → 30 dmg deals 14', near(whpBefore - wardKnight.hp, 14), `dealt=${whpBefore - wardKnight.hp}`);
  stC.zones.push({ id: 1, kind: 'mist', x: 0, z: 5.5, radius: 3.2, remaining: 5, duration: 5, dps: 0 });
  updateCombat(stC, FIXED_DT);
  check('Blood Mist silences cleric: ward gone, slowResist reset, enemy warded false', cleric.inMist && !cleric.auraActive && !cleric.warded && !wardKnight.warded && wardKnight.slowResist === 0);
  // effective armor formula: armor - shred - meta armorPierce + ward
  const stW = arenaState({ meta: meta({ armorPierce: 2 }) });
  const wk = putEnemy(stW, 'knight', 5, 0, { hp: 240, warded: true, armorShred: 4, armorShredUntil: 5 });
  applyDamage(stW, wk, 30, {});
  check('Effective armor: 10 - 4 shred - 2 pierce + 6 ward = 10 → 20 dmg', near(240 - wk.hp, 20), `dealt=${240 - wk.hp}`);
  wk.warded = false;
  const wkHp = wk.hp;
  applyDamage(stW, wk, 30, {});
  check('Effective armor without ward: 10 - 4 - 2 = 4 → 26 dmg', near(wkHp - wk.hp, 26));

  // --- Paladin absorb shield & recharge ---
  const stP = arenaState();
  const lanesP = getMapLanes(stP.map);
  const pal = spawnEnemy(stP, 'paladin', 0, lanesP[0], 'normal');
  stP.enemies.push(pal);
  drainEvents(stP);
  check('Spawned paladin shield = 35% max HP', near(pal.shield, 147) && pal.shield === pal.shieldMax && pal.hp === 420);
  applyDamage(stP, pal, 50, { armorPiercing: true });
  check('Shield absorbs damage before HP (50 absorbed: shield 97, hp 420)', pal.shield === 97 && pal.hp === 420 && pal.shieldAbsorbed === 50 && pal.lastDamagedAt === 0);
  applyDamage(stP, pal, 100, { armorPiercing: true });
  evs = drainEvents(stP);
  check('Shield break emits shieldBreak; overflow 3 hits HP (420 → 417)', pal.shield === 0 && pal.hp === 417 && pal.shieldAbsorbed === 147 && hasEvent(evs, (e) => e.type === 'shieldBreak'));
  stP.clock = 4;
  updateCombat(stP, FIXED_DT);
  evs = drainEvents(stP);
  check('Shield does not recharge before 5s without damage', pal.shield === 0 && !hasEvent(evs, (e) => e.type === 'shieldRecharge'));
  stP.clock = 5.01;
  updateCombat(stP, FIXED_DT);
  evs = drainEvents(stP);
  check('Shield recharges after 5s without damage & emits shieldRecharge', pal.shield === pal.shieldMax && hasEvent(evs, (e) => e.type === 'shieldRecharge' && Math.hypot(e.x - pal.x, e.z - pal.z) < 0.05));
  // Partial shield also snaps back after recharge delay, but damage resets timer
  applyDamage(stP, pal, 30, { armorPiercing: true });
  check('Partial shield hit reduces shield only', near(pal.shield, 117) && pal.hp === 417);
  stP.clock = 9;
  updateCombat(stP, FIXED_DT);
  check('Partial shield stays below max before 5s', near(pal.shield, 117));
  stP.clock = 14.05;
  updateCombat(stP, FIXED_DT);
  check('Partial shield recharges to full after 5s', near(pal.shield, 147));
  const pal2 = spawnEnemy(arenaState(), 'paladin', 0, lanesP[0], 'normal');
  applyDamage(arenaState(), pal2, 10000, { armorPiercing: true });
  check('Lethal damage breaks shield then kills paladin', pal2.dead && pal2.hp === 0);

  // --- Root immunity ---
  const stRoot = arenaState();
  const ramR = putEnemy(stRoot, 'battering_ram', 5, 0, { rootUntil: 100, speed: 0.85 });
  const milR = putEnemy(stRoot, 'militia', 5, 1, { rootUntil: 100, speed: 2.3 });
  updateCombat(stRoot, FIXED_DT);
  check('Root-immune ram ignores rootUntil and marches; militia stays rooted', near(ramR.dist - 5, 0.85 * FIXED_DT, 1e-9) && milR.dist === 5);
  const inqR = putEnemy(arenaState(), 'inquisitor', 5, 0);
  check('Inquisitor is rootImmune; regular enemies are not', inqR.rootImmune === true && enemyAt(arenaState(), 'militia', 5).rootImmune === false);

  // --- Inquisitor: smite, aura slow, silence, heal stacking ---
  const stI = arenaState();
  const inq = putEnemy(stI, 'inquisitor', 10, 0, { speed: 0, hp: 1e6, maxHp: 1e6, smiteTimer: 0.01 });
  const towerI = addTower(stI, 'spire', 0, 4.5);
  drainEvents(stI);
  updateCombat(stI, FIXED_DT);
  evs = drainEvents(stI);
  const smEv = evs.find((e) => e.type === 'towerDisabled');
  check('Inquisitor smites nearest tower within 8u for 2.4s (source inquisitor)', towerI.disabledUntil === 2.4 && near(inq.smiteTimer, 6.5) && !!smEv && smEv.type === 'towerDisabled' && smEv.source === 'inquisitor' && smEv.towerId === towerI.id && smEv.duration === 2.4 && near(smEv.fromX, inq.x) && near(smEv.fromZ, inq.z), `until=${towerI.disabledUntil}`);
  check('Inquisitor aura slows towers 45% & marks auraSlowed', inq.auraActive && towerI.auraSlowed);
  check('Smitten tower does not fire that tick', towerI.shotsFired === 0);

  // Aura slow slows cooldown ticks by 45%
  const stS = arenaState();
  putEnemy(stS, 'inquisitor', 10, 0, { speed: 0, hp: 1e6, maxHp: 1e6, smiteTimer: 100 });
  const towerS = addTower(stS, 'spire', 0, 4.5);
  updateCombat(stS, FIXED_DT);
  const cdAfterFire = towerS.cooldown;
  updateCombat(stS, FIXED_DT);
  check('Inquisitor aura slows spire attack speed to 55% (cooldown delta = dt * 0.55)', towerS.shotsFired === 1 && near(cdAfterFire, 1 / 1.1) && near(cdAfterFire - towerS.cooldown, FIXED_DT * 0.55, 1e-9), `delta=${(cdAfterFire - towerS.cooldown).toFixed(6)}`);

  // Mist silences inquisitor: timer paused, no smite, no tower slow
  const stSi = arenaState();
  const inqSi = putEnemy(stSi, 'inquisitor', 10, 0, { speed: 0, hp: 1e6, maxHp: 1e6, smiteTimer: 0.01 });
  const towerSi = addTower(stSi, 'spire', 0, 4.5);
  stSi.zones.push({ id: 1, kind: 'mist', x: 0, z: 10, radius: 3.2, remaining: 5, duration: 5, dps: 0 });
  drainEvents(stSi);
  updateCombat(stSi, FIXED_DT);
  evs = drainEvents(stSi);
  check('Mist silences Inquisitor: auraActive false, smite timer paused, no disable, tower unslowed & fires', inqSi.inMist && inqSi.silenced && !inqSi.auraActive && inqSi.smiteTimer === 0.01 && !hasEvent(evs, (e) => e.type === 'towerDisabled') && !towerSi.auraSlowed && towerSi.shotsFired === 1);

  // Heal auras are non-stacking: strongest active rate only (14/s rather than 14+8)
  const stHeal = arenaState();
  putEnemy(stHeal, 'inquisitor', 10, 0, { speed: 0, hp: 1e6, maxHp: 1e6, smiteTimer: 100 });
  putEnemy(stHeal, 'witch_hunter', 10.5, 0, { speed: 0 });
  const hk = putEnemy(stHeal, 'knight', 10.2, 0, { speed: 0, hp: 100 });
  updateCombat(stHeal, FIXED_DT);
  check('Non-stacking heal auras: knight heals max(14, 8) = 14/s not 22/s', near(hk.hp, 100 + 14 * FIXED_DT, 1e-9), `hp=${hk.hp}`);
  const stHeal2 = arenaState();
  putEnemy(stHeal2, 'witch_hunter', 10.5, 0, { speed: 0 });
  const hk2 = putEnemy(stHeal2, 'knight', 10.2, 0, { speed: 0, hp: 100 });
  updateCombat(stHeal2, FIXED_DT);
  check('Witch Hunter alone heals 8/s', near(hk2.hp, 100 + 8 * FIXED_DT, 1e-9), `hp=${hk2.hp}`);
}

/* ================================================================== */
console.log('\n[17] Status effects: burn & bleed, curse amp, blood moon slow, slow resist cap');
{
  // Burn ignores armor and is amplified by curse
  const st = arenaState();
  const k = putEnemy(st, 'knight', 5, 0, { hp: 100, speed: 0, burnDps: 10, burnUntil: 2, cursedUntil: 2, curseAmp: 0.5 });
  updateCombat(st, FIXED_DT);
  check('Burn DoT ignores armor 10 & is amplified by curse +50% (10 * 1.5 * dt)', near(k.hp, 100 - 15 * FIXED_DT, 1e-9), `loss=${(100 - k.hp).toFixed(5)}`);
  const stB2 = arenaState();
  const k2 = putEnemy(stB2, 'knight', 5, 0, { hp: 100, speed: 0, bleedDps: 8, bleedUntil: 2, cursedUntil: 2, curseAmp: 0.5 });
  updateCombat(stB2, FIXED_DT);
  check('Bleed DoT ignores armor & is amplified by curse (8 * 1.5 * dt)', near(k2.hp, 100 - 12 * FIXED_DT, 1e-9), `loss=${(100 - k2.hp).toFixed(5)}`);
  const stE = arenaState();
  const k3 = putEnemy(stE, 'knight', 5, 0, { hp: 100, speed: 0, burnDps: 10, burnUntil: 2, bleedDps: 8, bleedUntil: 2 });
  stE.clock = 3;
  updateCombat(stE, FIXED_DT);
  check('Expired burn/bleed stop ticking and clear dps fields', k3.hp === 100 && k3.burnDps === 0 && k3.bleedDps === 0);

  // Slow resist caps? (slow = (1 - product) * (1 - resist), capped at maxSlow .75) — via blood moon + mist
  const stM = arenaState();
  const mm = putEnemy(stM, 'militia', 5, 0, { speed: 0, slowTarUntil: 10, slowTarAmount: 0.5, cursedUntil: 10, curseSlow: 0.2 });
  stM.bloodMoonUntil = 10;
  const lanePos = sampleLane(getMapLanes(stM.map)[0], 5);
  stM.zones.push({ id: 1, kind: 'mist', x: lanePos.x, z: lanePos.z, radius: 3.2, remaining: 5, duration: 5, dps: 0 });
  updateCombat(stM, FIXED_DT);
  // remaining = .5 * .8 * .5 * .8 = .16 → slow .84 → capped .75
  check('Tar + curse + mist + Blood Moon slow stacks then caps at 75%', mm.inMist && near(mm.slowFactor, 0.75, 1e-6), `slow=${mm.slowFactor}`);

  // Blood Moon slow alone is 20%
  const stBm = arenaState();
  const bm = putEnemy(stBm, 'militia', 5, 0, { speed: 2.3 });
  stBm.bloodMoonUntil = 10;
  updateCombat(stBm, FIXED_DT);
  check('Blood Moon slows enemies 20%', near(bm.slowFactor, 0.2, 1e-9) && near(bm.dist - 5, 2.3 * 0.8 * FIXED_DT, 1e-9), `slow=${bm.slowFactor}`);
}

/* ================================================================== */
console.log('\n[18] Spells: Blood Nova, Blood Moon, spell power scaling, all cooldowns');
{
  // Nova zero meta
  const st = arenaState();
  const spot = sampleLane(getMapLanes(st.map)[0], 10.2);
  const mil = putEnemy(st, 'militia', 10, 0, { hp: 20 });
  const kn = putEnemy(st, 'knight', 10.5, 0);
  const ram = putEnemy(st, 'battering_ram', 10.2, 0);
  const inq = putEnemy(st, 'inquisitor', 10.3, 0);
  const far = putEnemy(st, 'militia', 30, 0);
  drainEvents(st);
  const ok = tryCastSpell(st, 'nova', spot.x, spot.z);
  const evs = drainEvents(st);
  check('Blood Nova casts & emits spellCast nova', ok && hasEvent(evs, (e) => e.type === 'spellCast' && e.spell === 'nova'));
  check('Nova deals 140 AP: militia (20hp) dies, knight 240→100 (armor ignored), ram 900→760, inq 2200→2060', mil.dead && near(kn.hp, 100) && near(ram.hp, 760) && near(inq.hp, 2060) && far.hp === 55);
  check('Nova stuns non-rootImmune enemies 1.2s; ram & inquisitor unaffected', near(kn.rootUntil, 1.2) && ram.rootUntil === 0 && inq.rootUntil === 0);
  check('Nova ignites survivors: burn 10 dps for 3s', near(kn.burnDps, 10) && near(kn.burnUntil, 3) && near(ram.burnDps, 10) && near(inq.burnDps, 10));
  check('Nova cooldown = 45s', near(st.spells.nova.cooldown, 45));

  // Nova with spellPower 0.5
  const stSp = arenaState({ meta: meta({ spellPower: 0.5 }) });
  const knIn = putEnemy(stSp, 'knight', 13.75, 0);
  const knOut = putEnemy(stSp, 'knight', 6.1, 0);
  tryCastSpell(stSp, 'nova', 0, 10);
  // radius 3.6 * 1.075 = 3.87; knIn at 3.75 hit, knOut at 3.9 missed
  check('Nova spellPower .5: radius 3.87 hits enemy at 3.75u, misses at 3.9u', near(240 - knIn.hp, 210) && knOut.hp === 240, `in=${knIn.hp} out=${knOut.hp}`);
  check('Nova spellPower .5: stun 1.35s & burn 15 dps for 3s', near(knIn.rootUntil, 1.35) && near(knIn.burnDps, 15) && near(knIn.burnUntil, 3));

  // Blood Moon
  const stBm = arenaState({ meta: meta({ bloodMoonDuration: 4 }) }, 0);
  stBm.clock = 3;
  const bmOk = tryCastSpell(stBm, 'bloodmoon', 0, 10);
  check('Blood Moon: bloodMoonUntil = clock + 8 + meta.bloodMoonDuration (3 + 12 = 15)', bmOk && near(stBm.bloodMoonUntil, 15) && near(stBm.spells.bloodmoon.cooldown, 60));
  const bmKill = putEnemy(stBm, 'militia', 10, 0, { hp: 1, speed: 0, bloodReward: 8 });
  applyDamage(stBm, bmKill, 100, { armorPiercing: true });
  check('Blood Moon kill grants +25% Blood (militia 8 → 10)', bmKill.dead && stBm.blood === 10, `blood=${stBm.blood}`);
  // Tower attack speed +40% under Blood Moon: cooldown ticks by dt * 1.4
  const stBmT = arenaState();
  stBmT.bloodMoonUntil = 10;
  const towerBm = addTower(stBmT, 'spire', 0, 4);
  putEnemy(stBmT, 'militia', 6, 0, { hp: 1000, maxHp: 1000, speed: 0 });
  updateCombat(stBmT, FIXED_DT);
  const cd0 = towerBm.cooldown;
  updateCombat(stBmT, FIXED_DT);
  check('Blood Moon gives towers +40% attack speed (cooldown delta = dt * 1.4)', near(cd0, 1 / 1.1) && near(cd0 - towerBm.cooldown, FIXED_DT * 1.4, 1e-9));
  // Beam dps & ramp also +40%
  const stBmB = arenaState();
  stBmB.bloodMoonUntil = 10;
  const beamBm = addTower(stBmB, 'beam', 0, 4);
  const eBm = putEnemy(stBmB, 'militia', 6.5, 0, { hp: 1e6, maxHp: 1e6, speed: 0 });
  updateCombat(stBmB, FIXED_DT);
  check('Blood Moon beam: ramp & dps ×1.4', near(beamBm.beamHeat, 0.12 * FIXED_DT * 1.4, 1e-9) && near(1e6 - eBm.hp, 14 * (1 + beamBm.beamHeat) * 1.4 * FIXED_DT, 1e-6));

  // Mist scaling with spellPower .2 → slow .6, radius 3.2*1.03, duration 5*1.03
  const stMs = arenaState({ meta: meta({ spellPower: 0.2 }) });
  const msPos = sampleLane(getMapLanes(stMs.map)[0], 10);
  const msEnemy = putEnemy(stMs, 'militia', 10, 0, { speed: 0 });
  const msOk = tryCastSpell(stMs, 'mist', msPos.x, msPos.z);
  const msZone = stMs.zones[0];
  updateCombat(stMs, FIXED_DT);
  check('Mist spellPower .2: radius 3.296, duration 5.15, slow 60%', msOk && near(msZone.radius, 3.2 * 1.03, 1e-9) && near(msZone.duration, 5 * 1.03, 1e-9) && near(msEnemy.slowFactor, 0.6, 1e-6), `slow=${msEnemy.slowFactor}`);

  // Swoop scaling: spellPower .2 (102 dmg) + executeThreshold +.05 (.20 threshold)
  const stSw = arenaState({ meta: meta({ spellPower: 0.2, executeThreshold: 0.05 }) }, 5000);
  const swPos = sampleLane(getMapLanes(stSw.map)[0], 20);
  const swKnight = putEnemy(stSw, 'knight', 20, 0, { hp: 144 });
  tryCastSpell(stSw, 'swoop', swPos.x, swPos.z);
  // 144 - 102 = 42 → 42/240 = .175 < .20 → executed (+5 bonus blood on top of 24)
  check('Swoop spellPower .2 deals 102 AP; executeThreshold +.05 executes at 17.5% HP', near(swKnight.hp, 0) && swKnight.dead && stSw.stats.executions === 1 && stSw.blood === 5029, `hp=${swKnight.hp} blood=${stSw.blood}`);
  const stSw0 = arenaState({}, 5000);
  const swPos0 = sampleLane(getMapLanes(stSw0.map)[0], 20);
  const swKnight0 = putEnemy(stSw0, 'knight', 20, 0, { hp: 144 });
  tryCastSpell(stSw0, 'swoop', swPos0.x, swPos0.z);
  check('Swoop zero meta: 85 AP leaves 59 HP (24.6% > 15%) → not executed', !swKnight0.dead && near(swKnight0.hp, 59) && stSw0.stats.executions === 0 && stSw0.blood === 5000, `hp=${swKnight0.hp}`);

  // updateSpells iterates all 4 spells in SPELL_ORDER
  const stCd = arenaState();
  for (const id of ['mist', 'swoop', 'nova', 'bloodmoon'] as SpellId[]) stCd.spells[id].cooldown = 0.05;
  drainEvents(stCd);
  updateSpells(stCd, 0.1);
  const ready = drainEvents(stCd).filter((e) => e.type === 'spellReady') as Extract<GameEvent, { type: 'spellReady' }>[];
  check('updateSpells ticks all 4 spells and emits spellReady in SPELL_ORDER', ready.length === 4 && ready.map((e) => e.spell).join(',') === 'mist,swoop,nova,bloodmoon' && (['mist', 'swoop', 'nova', 'bloodmoon'] as SpellId[]).every((id) => stCd.spells[id].cooldown === 0));
  check('Spell defs present: nova 45s, bloodmoon 60s, constants', SPELLS.nova.cooldown === 45 && SPELLS.bloodmoon.cooldown === 60 && SPELL_NOVA.damage === 140 && SPELL_SWOOP.damage === 85 && SPELL_MIST.radius === 3.2 && SPELL_BLOODMOON.towerHaste === 0.4);
}

/* ================================================================== */
console.log('\n[19] Essence reward formula, skill aggregation & difficulty ordering');
{
  const all = fullMeta();
  check('Full skill tree aggregates Warlord bonuses', near(all.towerDamage, 0.22) && near(all.towerFireRate, 0.18) && near(all.towerRange, 0.1) && near(all.critChance, 0.15) && near(all.armorPierce, 2) && near(all.critMult, 1.6));
  check('Full skill tree aggregates Sanguine bonuses', near(all.startBlood, 105) && near(all.killBlood, 0.35) && near(all.civicIncome, 0.5) && near(all.civicDiscount, 0.12) && near(all.buildDiscount, 0.08) && near(all.upgradeDiscount, 0.18) && near(all.sellRateBonus, 0.06));
  check('Full skill tree aggregates Covenant bonuses', near(all.gateMaxHp, 9) && near(all.gateRepair, 2) && near(all.spellHaste, 0.31) && near(all.spellPower, 0.48) && near(all.essenceGain, 0.2) && near(all.bloodMoonDuration, 4) && near(all.executeThreshold, 0.05));
  check('computeMetaBonuses clamps ranks to maxRank & ignores unknown nodes', near(computeMetaBonuses({ c_haste: 99 }).spellHaste, 0.15) && near(computeMetaBonuses({ w_crit: 99 }).critChance, 0.15) && near(computeMetaBonuses({ nope: 5 }).towerDamage, 0) && computeMetaBonuses({}).critMult === 1.6);

  // Essence formula
  const stats = { wavesCleared: 10, kills: 100, executions: 5, bossesKilled: 1, elitesKilled: 4 };
  const diff0 = { rewardMul: 1 };
  const meta0 = { essenceGain: 0 };
  // base = 70 + 30 + 6 + 25 + 6 = 137; victory +45 + 35 = 217
  check('Essence victory (100% gate, ×1): 217', computeEssenceReward('victory', stats, diff0, meta0, 20, 20) === 217, `val=${computeEssenceReward('victory', stats, diff0, meta0, 20, 20)}`);
  check('Essence victory half gate (10/20): 137 + 45 + 17.5 = 199.5 → 200', computeEssenceReward('victory', stats, diff0, meta0, 10, 20) === 200);
  check('Essence defeat: 137 (no victory bonus)', computeEssenceReward('defeat', stats, diff0, meta0, 0, 20) === 137);
  check('Essence difficulty ×1.6 & essenceGain +20%: round(217*1.6*1.2) = 417', computeEssenceReward('victory', stats, { rewardMul: 1.6 }, { essenceGain: 0.2 }, 20, 20) === 417);
  check('Essence defeat on story (×0.6): round(137 * 0.6) = 82', computeEssenceReward('defeat', stats, { rewardMul: 0.6 }, meta0, 0, 20) === 82);
  check('Essence floor of 1 for empty defeat', computeEssenceReward('defeat', { wavesCleared: 0, kills: 0, executions: 0, bossesKilled: 0, elitesKilled: 0 }, { rewardMul: 0.3 }, meta0, 0, 20) === 1);
  check('Essence scales with elites & bosses', computeEssenceReward('defeat', { ...stats, elitesKilled: 0, bossesKilled: 0 }, diff0, meta0, 0, 20) === 137 - 25 - 6);

  // Difficulty ordering & custom reward multiplier
  check('Difficulty reward ordering: story .6 < normal 1 < veteran 1.6 < nightmare 2.4', DIFFICULTY_PRESETS.story.rewardMul === 0.6 && DIFFICULTY_PRESETS.normal.rewardMul === 1 && DIFFICULTY_PRESETS.veteran.rewardMul === 1.6 && DIFFICULTY_PRESETS.nightmare.rewardMul === 2.4);
  check('Preset reward uses fixed rewardMul; custom computes from sliders', resolveDifficulty('normal').rewardMul === 1 && resolveDifficulty('nightmare').rewardMul === 2.4 && rewardMultiplierForSliders(DIFFICULTY_PRESETS.normal.sliders) > 0);
  const harder = rewardMultiplierForSliders({ ...DIFFICULTY_PRESETS.normal.sliders, hpMul: 1.5 });
  check('Custom reward multiplier increases with hpMul', harder > rewardMultiplierForSliders(DIFFICULTY_PRESETS.normal.sliders), `harder=${harder}`);

  // Tower roster coverage
  check('All 7 towers defined with branch A/B and 4 spells defined', TOWER_ORDER.length === 7 && TOWER_ORDER.every((t) => !!TOWERS[t].levels.lv1 && !!TOWERS[t].levels.lv2 && !!TOWERS[t].levels.branchA.level && !!TOWERS[t].levels.branchB.level) && ENEMY_ORDER.length === 10 && SPELLS.nova && SPELLS.bloodmoon);
  check('isBonusVulnerable covers armored/disruptor units', isBonusVulnerable('knight') && isBonusVulnerable('witch_hunter') && isBonusVulnerable('cleric') && isBonusVulnerable('paladin') && isBonusVulnerable('battering_ram') && isBonusVulnerable('inquisitor') && !isBonusVulnerable('militia') && !isBonusVulnerable('crossbowman'));
}

console.log(`\n================ QA SUMMARY: ${passed} passed, ${failed} failed ================\n`);
if (failed > 0) process.exit(1);
