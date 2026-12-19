import { GAME_CONFIG, SPELL_DEFS, TOWER_DEFS, VILLAGE_DEFS, WAVES } from '../data/balance';
import type {
  GameState,
  MapDefinition,
  TargetingMode,
  TowerEntity,
  TowerLevelStats,
  TowerType,
  VillageBuildingEntity,
} from '../types';

export const TARGETING_ORDER: TargetingMode[] = ['FIRST', 'STRONGEST', 'WEAKEST', 'DISRUPTOR'];

export interface DifficultyModifiers {
  multiplier: number;
  countMult: number;
  spawnIntervalMult: number;
  hpMult: number;
  speedMult: number;
  startingBlood: number;
  armorBonus: number;
  tierLabel: string;
}

export function computeDifficultyModifiers(sliderMult: number): DifficultyModifiers {
  const multiplier = Math.round(Math.max(0.6, Math.min(2.0, sliderMult)) * 100) / 100;
  const countMult = Number(Math.max(0.55, Math.min(2.6, 1 + (multiplier - 1) * 1.45)).toFixed(2));
  const spawnIntervalMult = Number(
    Math.max(0.45, Math.min(1.3, 1 / Math.pow(countMult, 0.72))).toFixed(3)
  );
  const hpMult = Number(Math.max(0.84, Math.min(1.35, 1 + (multiplier - 1) * 0.3)).toFixed(2));
  const speedMult = Number(Math.max(0.92, Math.min(1.12, 1 + (multiplier - 1) * 0.1)).toFixed(2));
  const startingBlood = Math.round(
    Math.max(200, Math.min(290, GAME_CONFIG.STARTING_BLOOD * (1 - (multiplier - 1) * 0.12)))
  );
  const armorBonus =
    multiplier >= 1.65 ? 2 : multiplier >= 1.25 ? 1 : multiplier <= 0.75 ? -1 : 0;
  const tierLabel =
    multiplier < 0.85
      ? 'Novice'
      : multiplier <= 1.1
      ? 'Standard'
      : multiplier < 1.35
      ? 'Veteran'
      : multiplier < 1.7
      ? 'Bloodmoon'
      : 'Eternal Night';
  return {
    multiplier,
    countMult,
    spawnIntervalMult,
    hpMult,
    speedMult,
    startingBlood,
    armorBonus,
    tierLabel,
  };
}

export function createInitialGameState(
  map: MapDefinition,
  startInTitle = false,
  difficultyMultiplier = 1.0
): GameState {
  const mods = computeDifficultyModifiers(difficultyMultiplier);
  const villageBuildings: VillageBuildingEntity[] = map.villagePlots.map((p) => ({
    plotId: p.id,
    type: p.buildingType,
    x: p.x,
    z: p.z,
    rotationY: p.rotationY ?? 0,
    level: 0,
    totalInvested: 0,
  }));

  return {
    mapId: map.id,
    difficultyScale: Number((map.difficultyScale * mods.hpMult).toFixed(3)),
    difficultyMultiplier: mods.multiplier,
    enemyCountScale: mods.countMult,
    enemySpeedScale: mods.speedMult,
    enemyArmorBonus: mods.armorBonus,
    phase: startInTitle ? 'title' : 'prep',
    simSpeed: 1,
    elapsedTime: 0,
    blood: mods.startingBlood,
    gateHp: GAME_CONFIG.MAX_GATE_HP,
    maxGateHp: GAME_CONFIG.MAX_GATE_HP,
    waveNumber: 1,
    totalWaves: WAVES.length,
    waveTimer: 0,
    prepTimer: GAME_CONFIG.FIRST_WAVE_PREP_IDLE ? -1 : WAVES[0].prepTime,
    warcampStage: 1,
    towers: [],
    villageBuildings,
    enemies: [],
    projectiles: [],
    groundZones: [],
    spells: {
      blood_mist: {
        id: 'blood_mist',
        cooldownRemaining: 0,
        maxCooldown: SPELL_DEFS.blood_mist.cooldown,
      },
      crimson_swoop: {
        id: 'crimson_swoop',
        cooldownRemaining: 0,
        maxCooldown: SPELL_DEFS.crimson_swoop.cooldown,
      },
      blood_eclipse: {
        id: 'blood_eclipse',
        cooldownRemaining: 0,
        maxCooldown: SPELL_DEFS.blood_eclipse.cooldown,
      },
      coven_verdict: {
        id: 'coven_verdict',
        cooldownRemaining: 0,
        maxCooldown: SPELL_DEFS.coven_verdict.cooldown,
      },
    },
    spawnQueue: [],
    stagingUnits: [],
    nextEntityId: 1,
    stats: {
      kills: 0,
      executions: 0,
      spellsCast: 0,
      bloodEarned: 0,
      damageDealt: 0,
      gateHitsTaken: 0,
    },
    events: [],
  };
}

export function getTowerStats(tower: TowerEntity): TowerLevelStats {
  const def = TOWER_DEFS[tower.type];
  if (tower.tier === 1) return def.lv1;
  if (tower.tier === 2) return def.lv2;
  return tower.branch === 'B' ? def.branchB : def.branchA;
}

export function getKillBloodMultiplier(state: GameState): number {
  let mult = 1.0;
  for (const b of state.villageBuildings) {
    if (b.level <= 0) continue;
    const stats = b.level === 2 ? VILLAGE_DEFS[b.type].lv2 : VILLAGE_DEFS[b.type].lv1;
    if (stats.killBloodBonus) mult += stats.killBloodBonus;
  }
  if (state.enemyCountScale > 1) {
    mult *= Math.max(0.62, 1 / Math.pow(state.enemyCountScale, 0.55));
  }
  return mult;
}

export function getSpellCooldownMultiplier(state: GameState): number {
  let reduction = 0;
  for (const b of state.villageBuildings) {
    if (b.level <= 0) continue;
    const stats = b.level === 2 ? VILLAGE_DEFS[b.type].lv2 : VILLAGE_DEFS[b.type].lv1;
    if (stats.spellCooldownReduction) reduction += stats.spellCooldownReduction;
  }
  return Math.max(0.5, 1.0 - reduction);
}

export function getTowerDamageMultiplier(state: GameState): number {
  let bonus = 0;
  for (const b of state.villageBuildings) {
    if (b.level <= 0) continue;
    const stats = b.level === 2 ? VILLAGE_DEFS[b.type].lv2 : VILLAGE_DEFS[b.type].lv1;
    if (stats.towerDamageBonus) bonus += stats.towerDamageBonus;
  }
  return 1.0 + bonus;
}

export function getSpellPowerMultiplier(state: GameState): number {
  let bonus = 0;
  for (const b of state.villageBuildings) {
    if (b.level <= 0) continue;
    const stats = b.level === 2 ? VILLAGE_DEFS[b.type].lv2 : VILLAGE_DEFS[b.type].lv1;
    if (stats.spellPowerBonus) bonus += stats.spellPowerBonus;
  }
  return 1.0 + bonus;
}

export function getWaveCivicIncome(state: GameState): { blood: number; gateHeal: number } {
  let blood = 0;
  let gateHeal = 0;
  for (const b of state.villageBuildings) {
    if (b.level <= 0) continue;
    const stats = b.level === 2 ? VILLAGE_DEFS[b.type].lv2 : VILLAGE_DEFS[b.type].lv1;
    blood += stats.incomePerWave;
    if (stats.gateHealPerWave) gateHeal += stats.gateHealPerWave;
  }
  return { blood, gateHeal };
}

export function getSellRefund(tower: TowerEntity): number {
  return Math.floor(tower.totalInvested * GAME_CONFIG.SELL_REFUND_RATE);
}

export function addBlood(state: GameState, amount: number, x?: number, z?: number, label?: string): void {
  const rounded = Math.round(amount);
  if (rounded <= 0) return;
  state.blood += rounded;
  state.stats.bloodEarned += rounded;
  state.events.push({
    type: 'blood_gain',
    amount: rounded,
    x,
    z,
    label,
  });
}

export function buildTower(
  state: GameState,
  map: MapDefinition,
  plotId: string,
  type: TowerType
): TowerEntity | null {
  if (state.phase !== 'prep' && state.phase !== 'wave') return null;
  if (state.towers.some((t) => t.plotId === plotId)) return null;
  const plot = map.towerPlots.find((p) => p.id === plotId);
  if (!plot) return null;

  const cost = TOWER_DEFS[type].lv1.cost;
  if (state.blood < cost) return null;

  state.blood -= cost;
  const tower: TowerEntity = {
    id: state.nextEntityId++,
    plotId,
    type,
    x: plot.x,
    z: plot.z,
    tier: 1,
    branch: 'base',
    totalInvested: cost,
    targeting: 'FIRST',
    cooldown: 0.15,
    aimAngle: 0,
    recoilTimer: 0,
    pulseTimer: 0,
    auraDebuffed: false,
    beaconBuffed: false,
    beaconImmune: false,
    suppressedTimer: 0,
    beamTargetId: null,
    beamTargetX: 0,
    beamTargetZ: 0,
    beamHeat: 0,
    beamActive: false,
    damageDealt: 0,
    kills: 0,
  };
  state.towers.push(tower);
  state.events.push({ type: 'tower_built', x: tower.x, z: tower.z, kind: type });
  return tower;
}

export function upgradeTower(
  state: GameState,
  towerId: number,
  branchChoice?: 'A' | 'B'
): boolean {
  if (state.phase !== 'prep' && state.phase !== 'wave') return false;
  const tower = state.towers.find((t) => t.id === towerId);
  if (!tower) return false;
  const def = TOWER_DEFS[tower.type];

  if (tower.tier === 1) {
    const cost = def.lv2.cost;
    if (state.blood < cost) return false;
    state.blood -= cost;
    tower.tier = 2;
    tower.totalInvested += cost;
    state.events.push({ type: 'tower_upgraded', x: tower.x, z: tower.z, kind: `${tower.type}_2` });
    return true;
  }

  if (tower.tier === 2 && (branchChoice === 'A' || branchChoice === 'B')) {
    const stats = branchChoice === 'A' ? def.branchA : def.branchB;
    if (state.blood < stats.cost) return false;
    state.blood -= stats.cost;
    tower.tier = 3;
    tower.branch = branchChoice;
    tower.totalInvested += stats.cost;
    state.events.push({
      type: 'tower_upgraded',
      x: tower.x,
      z: tower.z,
      kind: `${tower.type}_3${branchChoice.toLowerCase()}`,
    });
    return true;
  }

  return false;
}

export function sellTower(state: GameState, towerId: number): number {
  const idx = state.towers.findIndex((t) => t.id === towerId);
  if (idx < 0) return 0;
  const tower = state.towers[idx];
  const refund = getSellRefund(tower);
  state.blood += refund;
  state.towers.splice(idx, 1);
  state.events.push({
    type: 'tower_sold',
    x: tower.x,
    z: tower.z,
    amount: refund,
    label: `+${refund}`,
  });
  return refund;
}

export function cycleTowerTargeting(state: GameState, towerId: number): TargetingMode | null {
  const tower = state.towers.find((t) => t.id === towerId);
  if (!tower) return null;
  const idx = TARGETING_ORDER.indexOf(tower.targeting);
  tower.targeting = TARGETING_ORDER[(idx + 1) % TARGETING_ORDER.length];
  return tower.targeting;
}

export function upgradeVillageBuilding(state: GameState, plotId: string): boolean {
  if (state.phase !== 'prep' && state.phase !== 'wave') return false;
  const building = state.villageBuildings.find((b) => b.plotId === plotId);
  if (!building || building.level >= 2) return false;
  const def = VILLAGE_DEFS[building.type];
  const nextStats = building.level === 0 ? def.lv1 : def.lv2;
  if (state.blood < nextStats.cost) return false;

  state.blood -= nextStats.cost;
  building.level = (building.level + 1) as 1 | 2;
  building.totalInvested += nextStats.cost;

  // Refresh spell max cooldown immediately if belfry upgraded
  if (building.type === 'belfry') {
    const mult = getSpellCooldownMultiplier(state);
    state.spells.blood_mist.maxCooldown = SPELL_DEFS.blood_mist.cooldown * mult;
    state.spells.crimson_swoop.maxCooldown = SPELL_DEFS.crimson_swoop.cooldown * mult;
    state.spells.blood_eclipse.maxCooldown = SPELL_DEFS.blood_eclipse.cooldown * mult;
    state.spells.coven_verdict.maxCooldown = SPELL_DEFS.coven_verdict.cooldown * mult;
  }

  state.events.push({
    type: building.level === 1 ? 'village_built' : 'village_upgraded',
    x: building.x,
    z: building.z,
    kind: building.type,
  });
  return true;
}
