export type TowerType = 'spire' | 'cauldron' | 'obelisk' | 'prism' | 'crypt';

export type TowerBranch = 'base' | 'A' | 'B';

export type TowerTier = 1 | 2 | 3;

export type TargetingMode = 'FIRST' | 'STRONGEST' | 'WEAKEST' | 'DISRUPTOR';

export type EnemyType =
  | 'militia'
  | 'torchbearer'
  | 'knight'
  | 'witch_hunter'
  | 'arbalest'
  | 'inquisitor';

export type VillageBuildingType =
  | 'winery'
  | 'apothecary'
  | 'belfry'
  | 'foundry'
  | 'manor';

export type SpellId =
  | 'blood_mist'
  | 'crimson_swoop'
  | 'blood_eclipse'
  | 'coven_verdict';

export type MatchPhase = 'title' | 'prep' | 'wave' | 'victory' | 'defeat';

export type SimSpeed = 0 | 1 | 2 | 3;

export type WarcampStage = 1 | 2 | 3;

export type MapTheme = 'hollow' | 'ravine' | 'crossroads' | 'cathedral';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Anchor {
  x: number;
  z: number;
  rotationY: number;
}

export interface MapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface LanePathDef {
  id: string;
  waypoints: [number, number][];
  width: number;
  allowedEnemies?: EnemyType[];
  isShortcut?: boolean;
}

export interface TowerPlotDef {
  id: string;
  x: number;
  z: number;
}

export interface VillagePlotDef {
  id: string;
  buildingType: VillageBuildingType;
  x: number;
  z: number;
  rotationY?: number;
}

export type PropType =
  | 'rock'
  | 'rock_cluster'
  | 'tree'
  | 'cypress_tree'
  | 'dead_tree'
  | 'lantern_post'
  | 'ruin_pillar'
  | 'ruin_arch'
  | 'grave'
  | 'cross'
  | 'bush'
  | 'barrel_stack'
  | 'crate'
  | 'cottage_deco'
  | 'fence'
  | 'iron_fence'
  | 'stone_wall'
  | 'brazier'
  | 'hay_bale'
  | 'cart'
  | 'market_stall'
  | 'mushroom_ring'
  | 'statue'
  | 'well'
  | 'fountain'
  | 'signpost'
  | 'banner_post'
  | 'cathedral_arch'
  | 'gargoyle_pillar'
  | 'blood_obelisk';

export interface MapPropDef {
  type: PropType;
  x: number;
  z: number;
  rotationY?: number;
  scale?: number;
}

export interface WaterPlaneDef {
  x: number;
  z: number;
  width: number;
  depth: number;
  color?: string;
}

export interface BridgeDef {
  x: number;
  z: number;
  width: number;
  length: number;
  rotationY: number;
}

export interface MapDefinition {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  difficultyLabel: string;
  difficultyScale: number;
  theme?: MapTheme;
  bounds: MapBounds;
  cameraCenter: Vec2;
  cameraDefaultZoom: number;
  warcampAnchor: Anchor;
  stagingAnchor: Anchor;
  villageGateAnchor: Anchor;
  paths: LanePathDef[];
  towerPlots: TowerPlotDef[];
  villagePlots: VillagePlotDef[];
  props: MapPropDef[];
  waterPlanes?: WaterPlaneDef[];
  bridges?: BridgeDef[];
  cottages: Anchor[];
  groundTint?: string;
}

export interface EnemyStats {
  id: EnemyType;
  name: string;
  shortName: string;
  maxHp: number;
  moveSpeed: number;
  armor: number;
  gateDamage: number;
  bloodReward: number;
  auraRadius?: number;
  auraSlowFactor?: number;
  auraHealPerSec?: number;
  suppressRange?: number;
  suppressCooldown?: number;
  suppressDuration?: number;
  isBoss?: boolean;
  description: string;
}

export interface TowerLevelStats {
  id: string;
  name: string;
  cost: number;
  range: number;
  fireRate: number; // shots/pulses per second (or ticks/sec for beam)
  damage: number;
  projectileSpeed?: number;
  splashRadius?: number;
  flightTime?: number;
  armorPiercing?: boolean;
  bonusVsSpecial?: number;
  multiTargetCount?: number;
  bleedDps?: number;
  bleedDuration?: number;
  miasmaDps?: number;
  miasmaDuration?: number;
  miasmaRadius?: number;
  slowAmount?: number;
  slowDuration?: number;
  snareDuration?: number;
  snareRadius?: number;
  damageAmp?: number;
  bloodBonusMult?: number;
  hasteAura?: number;
  grantsAuraImmunity?: boolean;
  // Prism beam & chain lightning
  isBeam?: boolean;
  beamRampMax?: number; // e.g. 2.6x damage at max lock-on
  chainCount?: number; // e.g. 4 targets for Arcing Bloodcoil
  // Crypt bone spikes & soul skulls
  armorShred?: number;
  armorShredDuration?: number;
  executeThreshold?: number;
  description: string;
  perkTag?: string;
}

export interface TowerDef {
  id: TowerType;
  name: string;
  role: string;
  lv1: TowerLevelStats;
  lv2: TowerLevelStats;
  branchA: TowerLevelStats;
  branchB: TowerLevelStats;
}

export interface VillageLevelStats {
  cost: number;
  incomePerWave: number;
  killBloodBonus?: number;
  gateHealPerWave?: number;
  spellCooldownReduction?: number;
  towerDamageBonus?: number; // fraction, e.g. 0.08 = +8%
  spellPowerBonus?: number; // fraction, e.g. 0.30 = +30%
  perkLabel: string;
}

export interface VillageBuildingDef {
  id: VillageBuildingType;
  name: string;
  shortName: string;
  description: string;
  lv1: VillageLevelStats;
  lv2: VillageLevelStats;
}

export interface SpellDef {
  id: SpellId;
  name: string;
  hotkey: string;
  cooldown: number;
  radius: number;
  duration: number;
  slowAmount?: number;
  damage?: number;
  executeThreshold?: number;
  executeBonusBlood?: number;
  arcLength?: number;
  arcWidth?: number;
  meteorCount?: number;
  stunDuration?: number;
  armorShred?: number;
  bloodPerHit?: number;
  description: string;
}

export interface WaveGroupDef {
  enemyType: EnemyType;
  count: number;
  interval: number;
  startDelay: number;
  laneId?: string;
  laneSplit?: boolean;
}

export interface WaveDef {
  waveNumber: number;
  warcampStage: WarcampStage;
  title: string;
  groups: WaveGroupDef[];
  prepTime: number;
}

export interface TowerEntity {
  id: number;
  plotId: string;
  type: TowerType;
  x: number;
  z: number;
  tier: TowerTier;
  branch: TowerBranch;
  totalInvested: number;
  targeting: TargetingMode;
  cooldown: number;
  aimAngle: number;
  recoilTimer: number;
  pulseTimer: number;
  auraDebuffed: boolean;
  beaconBuffed: boolean;
  beaconImmune: boolean;
  // Suppression by Silver Arbalest
  suppressedTimer: number;
  // Prism continuous lock-on beam state
  beamTargetId: number | null;
  beamTargetX: number;
  beamTargetZ: number;
  beamHeat: number; // 0..1
  beamActive: boolean;
  // Kill & damage stats for end screen MVP
  damageDealt: number;
  kills: number;
}

export interface VillageBuildingEntity {
  plotId: string;
  type: VillageBuildingType;
  x: number;
  z: number;
  rotationY: number;
  level: 0 | 1 | 2;
  totalInvested: number;
}

export interface EnemyEntity {
  id: number;
  type: EnemyType;
  laneId: string;
  distance: number;
  maxDistance: number;
  t: number; // 0..1 progress
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  laneOffset: number;
  hp: number;
  maxHp: number;
  armor: number;
  baseArmor: number;
  armorShredAmount: number;
  armorShredTimer: number;
  speed: number;
  hitFlashTimer: number;
  walkPhase: number;
  bleedDps: number;
  bleedTimer: number;
  slowAmount: number;
  slowTimer: number;
  snareTimer: number;
  stunTimer: number;
  curseDamageAmp: number;
  curseSlowAmount: number;
  curseTimer: number;
  bloodTitheTimer: number;
  mistSlowAmount: number;
  mistSilenced: boolean;
  auraHealTick: number;
  attackCooldown: number;
  bossPulseTimer: number;
  isBoss: boolean;
  variant: number;
  dead: boolean;
  reachedGate: boolean;
}

export interface ProjectileEntity {
  id: number;
  kind:
    | 'spire_bolt'
    | 'impale_lance'
    | 'bat'
    | 'cauldron_lob'
    | 'soul_skull'
    | 'arbalest_bolt';
  sourceTowerId: number;
  startX: number;
  startY: number;
  startZ: number;
  x: number;
  y: number;
  z: number;
  targetId: number | null;
  targetX: number;
  targetZ: number;
  speed: number;
  flightTime: number;
  elapsed: number;
  damage: number;
  armorPiercing: boolean;
  bonusVsSpecial: number;
  splashRadius: number;
  bleedDps: number;
  bleedDuration: number;
  miasmaDps: number;
  miasmaDuration: number;
  miasmaRadius: number;
  slowAmount: number;
  slowDuration: number;
  snareDuration: number;
  snareRadius: number;
  armorShred: number;
  armorShredDuration: number;
  executeThreshold: number;
  color: string;
  done: boolean;
}

export interface GroundZoneEntity {
  id: number;
  kind: 'blood_mist' | 'miasma' | 'tar' | 'blood_eclipse' | 'scorch';
  x: number;
  z: number;
  radius: number;
  elapsed: number;
  duration: number;
  dps: number;
  slowAmount: number;
  silencesAura: boolean;
  tickAccum: number;
  meteorsLeft?: number;
  meteorInterval?: number;
  meteorDamage?: number;
  done: boolean;
}

export interface SimEvent {
  type:
    | 'enemy_spawned'
    | 'enemy_hit'
    | 'enemy_killed'
    | 'enemy_executed'
    | 'enemy_reached_gate'
    | 'tower_built'
    | 'tower_upgraded'
    | 'tower_sold'
    | 'tower_fired'
    | 'tower_suppressed'
    | 'cauldron_splash'
    | 'chain_arc'
    | 'bone_spike'
    | 'eclipse_meteor'
    | 'verdict_nova'
    | 'boss_spawned'
    | 'boss_pulse'
    | 'village_built'
    | 'village_upgraded'
    | 'blood_gain'
    | 'blood_tithe_orb'
    | 'wave_start'
    | 'wave_complete'
    | 'warcamp_upgrade'
    | 'spell_cast'
    | 'victory'
    | 'defeat'
    | 'footstep_dust'
    | 'obelisk_pulse'
    | 'income_popup';
  x?: number;
  y?: number;
  z?: number;
  targetX?: number;
  targetZ?: number;
  angle?: number;
  amount?: number;
  color?: string;
  label?: string;
  kind?: string;
  stage?: WarcampStage;
  radius?: number;
  chainPoints?: { x: number; y: number; z: number }[];
}

export interface StagingUnit {
  type: EnemyType;
  laneId: string;
  offsetX: number;
  offsetZ: number;
  phase: number;
  variant?: number;
}

export interface SpawnTask {
  enemyType: EnemyType;
  laneId: string;
  spawnTime: number;
  spawned: boolean;
}

export interface SpellState {
  id: SpellId;
  cooldownRemaining: number;
  maxCooldown: number;
}

export interface GameState {
  mapId: string;
  difficultyScale: number;
  difficultyMultiplier: number;
  enemyCountScale: number;
  enemySpeedScale: number;
  enemyArmorBonus: number;
  phase: MatchPhase;
  simSpeed: SimSpeed;
  elapsedTime: number;
  blood: number;
  gateHp: number;
  maxGateHp: number;
  waveNumber: number; // 1..10
  totalWaves: number;
  waveTimer: number;
  prepTimer: number;
  warcampStage: WarcampStage;
  towers: TowerEntity[];
  villageBuildings: VillageBuildingEntity[];
  enemies: EnemyEntity[];
  projectiles: ProjectileEntity[];
  groundZones: GroundZoneEntity[];
  spells: Record<SpellId, SpellState>;
  spawnQueue: SpawnTask[];
  stagingUnits: StagingUnit[];
  nextEntityId: number;
  stats: {
    kills: number;
    executions: number;
    spellsCast: number;
    bloodEarned: number;
    damageDealt: number;
    gateHitsTaken: number;
  };
  events: SimEvent[];
}
