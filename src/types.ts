/** Shared domain types, enums and state interfaces for Crimson Hearth. */

export type EnemyType =
  | 'militia'
  | 'torchbearer'
  | 'knight'
  | 'witch_hunter'
  | 'crossbowman'
  | 'zealot'
  | 'cleric'
  | 'paladin'
  | 'battering_ram'
  | 'inquisitor'
  | 'crusader'
  | 'seraph';

/** Battlefield variations applied to any enemy (visual trim + stat multipliers). */
export type EnemyVariant = 'normal' | 'veteran' | 'elite';

export type TowerType = 'spire' | 'cauldron' | 'obelisk' | 'beam' | 'tesla' | 'ballista' | 'furnace';
export type TowerBranch = 'A' | 'B';
export type BuildingType = 'winery' | 'apothecary' | 'belfry';
export type TargetingMode = 'first' | 'strongest' | 'weakest' | 'disruptor';
export type SpellId = 'mist' | 'swoop' | 'nova' | 'bloodmoon' | 'flock' | 'meteor' | 'pact' | 'veil';
export type GamePhase = 'interwave' | 'wave' | 'victory' | 'defeat';
export type MapId = 'lantern_hollow' | 'sunken_bridge' | 'moonlit_crossroads' | 'emberfall_quarry' | 'drowned_abbey';
export type WarcampStage = 1 | 2 | 3;
export type DifficultyId = 'story' | 'normal' | 'veteran' | 'nightmare' | 'custom';

export type MapTheme = 'forest' | 'ravine' | 'crossroads' | 'quarry' | 'abbey';
export type WeatherKind = 'fireflies' | 'embers' | 'leaves' | 'mist' | 'snow' | 'ash';

/* ------------------------------------------------------------------ */
/* Maps                                                               */
/* ------------------------------------------------------------------ */

export interface MapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Anchor {
  x: number;
  z: number;
  rotationY: number;
}

export interface LanePathDef {
  id: string;
  name: string;
  waypoints: [number, number][];
  /** When omitted, every enemy type may use this lane. */
  allowedEnemies?: EnemyType[];
  /** Visual road width in world units. */
  width: number;
}

export interface TowerPlotDef {
  id: string;
  x: number;
  z: number;
}

export interface VillagePlotDef {
  id: string;
  buildingType: BuildingType;
  x: number;
  z: number;
  rotationY: number;
}

export type PropKind =
  | 'rock'
  | 'deadtree'
  | 'pine'
  | 'lantern'
  | 'ruin'
  | 'mushroom'
  | 'grave'
  | 'stump'
  | 'bush'
  | 'obelisk_ruin'
  | 'well'
  | 'cart'
  | 'barrel'
  | 'crate'
  | 'fence'
  | 'statue'
  | 'fountain'
  | 'stall'
  | 'haystack'
  | 'signpost'
  | 'crystal'
  | 'brazier'
  | 'arch'
  | 'pillar'
  | 'boat'
  | 'bones'
  | 'woodpile'
  | 'shrine'
  | 'scarecrow'
  | 'deadbush'
  | 'coffin'
  | 'banner';

export interface PropDef {
  kind: PropKind;
  x: number;
  z: number;
  rotationY?: number;
  scale?: number;
  variant?: number;
}

export interface CottageDef {
  x: number;
  z: number;
  rotationY: number;
  scale?: number;
  variant?: number;
}

export interface RavineDef {
  /** Center of the rectangular chasm. */
  x: number;
  z: number;
  /** Size along world X. */
  lengthX: number;
  /** Size along world Z. */
  widthZ: number;
  /** Optional CSS color for the glowing abyss floor (defaults to blue/violet). */
  glow?: string;
}

export interface BridgeDef {
  x: number;
  z: number;
  sizeX: number;
  sizeZ: number;
  rotationY?: number;
}

export interface MapDefinition {
  id: MapId;
  name: string;
  subtitle: string;
  difficulty: string;
  difficultyScale: number;
  /** World-space AABB (derived from hvBounds) used for lighting & coarse checks. */
  bounds: MapBounds;
  /**
   * Screen-aligned ground-space bounds: h = screen-right axis, v = screen-up
   * axis (camera sits at the lower-v side). Terrain slab & camera clamping use
   * this rectangle, which renders as a crisp horizontal tabletop in iso view.
   */
  hvBounds: { minH: number; maxH: number; minV: number; maxV: number };
  warcampAnchor: Anchor;
  stagingAnchor: Anchor;
  villageGateAnchor: Anchor;
  paths: LanePathDef[];
  towerPlots: TowerPlotDef[];
  villagePlots: VillagePlotDef[];
  cottages: CottageDef[];
  props: PropDef[];
  ravines: RavineDef[];
  bridges: BridgeDef[];
  cameraStart: { x: number; z: number; viewHeight: number };
  accent: string;
  /** Visual biome theme consumed by the map renderer. */
  theme: MapTheme;
  /** Ambient weather particles for the VFX layer. */
  weather: WeatherKind;
}

/* ------------------------------------------------------------------ */
/* Balance definitions                                                */
/* ------------------------------------------------------------------ */

export type TowerTargetKind = 'single' | 'multi' | 'lob' | 'support' | 'beam' | 'chain' | 'sniper' | 'cone';

export interface TowerLevelDef {
  name: string;
  blurb: string;
  cost: number;
  /** Per-hit damage (single/lob/sniper), per-tick damage (cone) or DPS (beam). */
  damage: number;
  /** Shots / ticks / attack speed multiplier per second. */
  fireRate: number;
  range: number;
  projectileSpeed?: number;
  splashRadius?: number;
  flightTime?: number;
  armorPiercing?: boolean;
  bonusVsArmored?: number;
  batCount?: number;
  bleedDps?: number;
  bleedDuration?: number;
  /** Cauldron Branch 3A */
  poolRadius?: number;
  poolDuration?: number;
  poolDps?: number;
  /** Cauldron Branch 3B / generic slows */
  slowAmount?: number;
  slowDuration?: number;
  snareDuration?: number;
  snareRadius?: number;
  /** Obelisk */
  damageAmp?: number;
  slowPct?: number;
  titheBonus?: number;
  beaconAttackSpeed?: number;
  /* ---- Beam tower (continuous laser) ---- */
  /** Fractional DPS bonus gained per second locked on a target. */
  rampPerSec?: number;
  /** Maximum ramp multiplier bonus (e.g. 1.0 = up to +100% damage). */
  rampMax?: number;
  /** How many enemies the beam can pass through (0/undefined = 1 target). */
  pierceCount?: number;
  /** World-space beam width used for pierce hit testing & visuals. */
  beamWidth?: number;
  /** How many simultaneous beam strands (Prism of Ruin). */
  multiTargets?: number;
  /** Armor stripped per second while beamed (temporary shred). */
  armorShredPerSec?: number;
  /* ---- Stormfang Coil (chain lightning) ---- */
  chainCount?: number;
  chainRadius?: number;
  chainFalloff?: number;
  stunChance?: number;
  stunDuration?: number;
  /* ---- Bone Ballista (sniper) ---- */
  rootDuration?: number;
  pullBack?: number;
  burstCount?: number;
  burstInterval?: number;
  /* ---- Bloodflame Furnace (cone) ---- */
  coneAngle?: number;
  burnDps?: number;
  burnDuration?: number;
  /* ---- Generic ---- */
  critChance?: number;
  critMult?: number;
  armorShred?: number;
}

export interface TowerBranchDef {
  id: TowerBranch;
  name: string;
  perkBadge: string;
  description: string;
  level: TowerLevelDef;
}

export interface TowerBaseDef {
  type: TowerType;
  name: string;
  role: string;
  targetKind: TowerTargetKind;
  description: string;
  accent: string;
  levels: {
    lv1: TowerLevelDef;
    lv2: TowerLevelDef;
    branchA: TowerBranchDef;
    branchB: TowerBranchDef;
  };
}

export interface EnemyDef {
  type: EnemyType;
  name: string;
  role: string;
  maxHp: number;
  speed: number;
  armor: number;
  gateDamage: number;
  bloodReward: number;
  auraRadius?: number;
  auraHealPerSec?: number;
  description: string;
  accent: string;
  /** Boss enemies get a dedicated HUD bar & death fanfare. */
  boss?: boolean;
  /** Visual scale multiplier (default 1). */
  size?: number;
  /* Crossbowman: periodically disables a nearby tower. */
  disableInterval?: number;
  disableDuration?: number;
  disableRange?: number;
  /* Zealot: death burst heals & hastens nearby humans. */
  deathHealPct?: number;
  deathHaste?: number;
  deathHasteDuration?: number;
  deathRadius?: number;
  /* Cleric: protective ward aura. */
  wardRadius?: number;
  wardArmor?: number;
  wardSlowResist?: number;
  /* Paladin: regenerating absorb shield. */
  shieldPct?: number;
  shieldRecharge?: number;
  /* Ram / boss: immune to roots, snares and pulls. */
  rootImmune?: boolean;
  /* Inquisitor / Seraph: override attack-speed slow and periodic tower smite. */
  auraSlow?: number;
  smiteInterval?: number;
  smiteDisable?: number;
  /** How many towers a single smite can disable at once (default 1). */
  smiteTargets?: number;
  /* Crusader Marshal (miniboss): periodic rally pulse that heals & hastens nearby humans. */
  miniboss?: boolean;
  rallyInterval?: number;
  rallyRadius?: number;
  rallyHaste?: number;
  rallyHealPct?: number;
  /* Dawnbringer Seraph (apocalyptic boss): summons, phase-two enrage. */
  summonInterval?: number;
  summonCount?: number;
  summonType?: EnemyType;
  summonMax?: number;
  enrageThreshold?: number;
  enrageSpeedMul?: number;
  enrageAuraSlowBonus?: number;
  enrageSmiteMul?: number;
  enrageSummonMul?: number;
}

export interface BuildingLevelDef {
  name: string;
  income: number;
  perkLabel: string;
  perkValue: number;
  description: string;
}

export interface BuildingDef {
  type: BuildingType;
  name: string;
  description: string;
  accent: string;
  lv1Cost: number;
  lv2Cost: number;
  lv1: BuildingLevelDef;
  lv2: BuildingLevelDef;
}

export interface SpellDef {
  id: SpellId;
  name: string;
  hotkey: string;
  cooldown: number;
  description: string;
  accent: string;
}

export interface WaveGroupDef {
  type: EnemyType;
  count: number;
  spacing: number;
  /** Pause before this group begins, in seconds. */
  delay?: number;
  /** Optional forced variant for the whole group (e.g. veteran knights). */
  variant?: EnemyVariant;
}

export interface WaveDef {
  wave: number;
  title: string;
  lesson: string;
  groups: WaveGroupDef[];
}

/* ------------------------------------------------------------------ */
/* Difficulty & metaprogression                                        */
/* ------------------------------------------------------------------ */

export interface DifficultySliders {
  /** Enemy HP multiplier (0.55 – 2.6). */
  hpMul: number;
  /** Enemy move speed multiplier (0.8 – 1.5). */
  speedMul: number;
  /** Swarm density multiplier applied to wave group counts (0.7 – 1.7). */
  densityMul: number;
  /** Flat armor added to every enemy (-2 – +8). */
  armorBonus: number;
  /** Chance (0 – 0.5) that a spawned enemy is a purple Elite variant. */
  eliteChance: number;
  /** Starting Blood multiplier (0.5 – 2.0). */
  startBloodMul: number;
  /** Gate max HP multiplier (0.5 – 1.6). */
  gateHpMul: number;
  /** Blood reward multiplier (0.7 – 1.5). */
  bloodRewardMul: number;
  /** Inter-wave preparation countdown in seconds (5 – 20). */
  prepTime: number;
}

export interface ResolvedDifficulty {
  id: DifficultyId;
  name: string;
  accent: string;
  mods: DifficultySliders;
  /** Multiplier applied to end-of-match essence rewards. */
  rewardMul: number;
}

/** Persistent permanent-upgrade bonuses aggregated from the skill tree. */
export interface MetaBonuses {
  /** +fraction tower damage. */
  towerDamage: number;
  /** +fraction tower attack speed. */
  towerFireRate: number;
  /** +fraction tower range. */
  towerRange: number;
  /** +fraction critical hit chance. */
  critChance: number;
  /** Critical hit damage multiplier (base 1.6). */
  critMult: number;
  /** Flat armor ignored by every tower hit. */
  armorPierce: number;
  /** Fraction off Level 2 / branch upgrade costs. */
  upgradeDiscount: number;
  /** Fraction off tower build costs. */
  buildDiscount: number;
  /** Flat bonus starting Blood. */
  startBlood: number;
  /** +fraction Blood from kills. */
  killBlood: number;
  /** +fraction civic building income. */
  civicIncome: number;
  /** Fraction off civic building costs. */
  civicDiscount: number;
  /** +fraction active spell cooldown reduction. */
  spellHaste: number;
  /** +fraction spell potency (damage, radius, duration). */
  spellPower: number;
  /** Flat bonus Gate max HP. */
  gateMaxHp: number;
  /** Flat bonus Gate HP repaired after each wave. */
  gateRepair: number;
  /** +fraction added to the sell refund rate. */
  sellRateBonus: number;
  /** +fraction essence earned from runs. */
  essenceGain: number;
  /** +seconds added to Blood Moon duration. */
  bloodMoonDuration: number;
  /** +fraction added to Crimson Swoop's execute threshold. */
  executeThreshold: number;
}

export const ZERO_META_BONUSES: MetaBonuses = {
  towerDamage: 0,
  towerFireRate: 0,
  towerRange: 0,
  critChance: 0,
  critMult: 1.6,
  armorPierce: 0,
  upgradeDiscount: 0,
  buildDiscount: 0,
  startBlood: 0,
  killBlood: 0,
  civicIncome: 0,
  civicDiscount: 0,
  spellHaste: 0,
  spellPower: 0,
  gateMaxHp: 0,
  gateRepair: 0,
  sellRateBonus: 0,
  essenceGain: 0,
  bloodMoonDuration: 0,
  executeThreshold: 0,
};

/* ------------------------------------------------------------------ */
/* Game state (pure simulation, no Three.js objects)                  */
/* ------------------------------------------------------------------ */

export interface SpawnEntry {
  time: number;
  type: EnemyType;
  laneIndex: number;
  groupIndex: number;
  variant?: EnemyVariant;
}

export interface EnemyState {
  id: number;
  type: EnemyType;
  variant: EnemyVariant;
  laneIndex: number;
  dist: number;
  laneLength: number;
  t: number;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  hp: number;
  maxHp: number;
  armor: number;
  speed: number;
  gateDamage: number;
  bloodReward: number;
  hitFlash: number;
  dead: boolean;
  // Status effects
  slowTarUntil: number;
  slowTarAmount: number;
  rootUntil: number;
  bleedUntil: number;
  bleedDps: number;
  cursedUntil: number;
  curseAmp: number;
  curseSlow: number;
  titheUntil: number;
  inMist: boolean;
  silenced: boolean;
  healedByAura: boolean;
  /** Visual/telemetry helpers */
  slowFactor: number;
  auraActive: boolean;
  armorMark?: 'ap' | 'normal' | null;
  // Expanded mechanics
  /** Remaining absorb shield (Paladin). */
  shield: number;
  shieldMax: number;
  /** Clock timestamp of last damage taken (shield recharge). */
  lastDamagedAt: number;
  /** Burn DoT (ignores armor). */
  burnUntil: number;
  burnDps: number;
  /** Temporary armor shred (Furnace / Eclipse Ray). */
  armorShred: number;
  armorShredUntil: number;
  /** Slow resistance granted by Chaplain wards (0..0.8). */
  slowResist: number;
  /** True while standing inside a Chaplain ward. */
  warded: boolean;
  /** Haste granted by Zealot death bursts. */
  hasteUntil: number;
  hasteMult: number;
  /** Crossbowman tower-disable cooldown. */
  disableTimer: number;
  /** Inquisitor smite cooldown. */
  smiteTimer: number;
  /** Immune to roots, stuns & pulls. */
  rootImmune: boolean;
  /** Total damage absorbed by shield so far (telemetry). */
  shieldAbsorbed: number;
  /** Seraph phase-two "Daybreak" enrage triggered. */
  enraged: boolean;
  /** Crusader Marshal rally pulse cooldown. */
  rallyTimer: number;
  /** Dawnbringer Seraph summon cooldown. */
  summonTimer: number;
  /** How many reinforcements this enemy has summoned so far. */
  summoned: number;
}

export interface TowerState {
  id: string;
  type: TowerType;
  plotId: string;
  x: number;
  z: number;
  level: 1 | 2 | 3;
  branch: TowerBranch | null;
  targeting: TargetingMode;
  invested: number;
  cooldown: number;
  /** Runtime aura flags refreshed every sim tick (for HUD/dimmed visuals). */
  auraSlowed: boolean;
  beaconBoosted: boolean;
  beaconProtected: boolean;
  pulseTimer: number;
  shotsFired: number;
  kills: number;
  /** Clock time until which a disabling bolt/smite silences this tower. */
  disabledUntil: number;
  /** Continuous beam state (rendered by the VFX layer). */
  beamActive: boolean;
  /** 0..1 normalised ramp heat for beam visuals. */
  beamHeat: number;
  /** Enemy ids currently being hit by beam strands. */
  beamTargetIds: number[];
  /** Current aim point (world) for beam / cone visuals. */
  aimX: number;
  aimZ: number;
  /** True while a cone/beam is actively firing this tick. */
  aimActive: boolean;
}

export interface BuildingState {
  plotId: string;
  type: BuildingType;
  level: 0 | 1 | 2;
  invested: number;
}

export type ProjectileKind = 'spire_bolt' | 'impale_lance' | 'bat' | 'cauldron_glob' | 'ballista_bolt' | 'repeater_bolt';

export interface ProjectileState {
  id: number;
  kind: ProjectileKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  targetId: number;
  damage: number;
  armorPiercing: boolean;
  bonusVsArmored: number;
  bleedDps: number;
  bleedDuration: number;
  towerId: string;
  towerType: TowerType;
  // Cauldron lob data
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toY: number;
  toZ: number;
  elapsed: number;
  flightTime: number;
  arcHeight: number;
  splashRadius: number;
  branch: TowerBranch | null;
  colorKind: 'spire' | 'impale' | 'bat' | 'cauldron' | 'miasma' | 'tar' | 'ballista' | 'repeater';
  /** Remaining enemies a sniper bolt may pierce after its primary hit. */
  pierceLeft: number;
  /** Root applied on hit (Harpoon Ballista). */
  rootDuration: number;
  /** Units dragged backwards along the lane on hit (Harpoon Ballista). */
  pullBack: number;
  /** Critical hit flag (computed at fire time). */
  crit: boolean;
}

export type GroundZoneKind = 'mist' | 'miasma' | 'flock';

export interface GroundZoneState {
  id: number;
  kind: GroundZoneKind;
  x: number;
  z: number;
  radius: number;
  remaining: number;
  duration: number;
  dps: number;
  /** Slow fraction applied to enemies inside (Carrion Flock). */
  slow?: number;
}

export interface SpellState {
  cooldown: number;
  cooldownMax: number;
}

export interface WaveProgress {
  spawned: number;
  total: number;
  remaining: number;
}

export interface MatchStats {
  kills: number;
  executions: number;
  bloodEarned: number;
  bloodSpent: number;
  leaks: number;
  towersBuilt: number;
  wavesCleared: number;
  timePlayed: number;
  damageDealt: number;
  bossesKilled: number;
  elitesKilled: number;
}

export type EventPopupStyle = 'blood' | 'execute' | 'income' | 'info' | 'warn' | 'crit';

export type GameEvent =
  | { type: 'towerBuilt'; towerId: string; towerType: TowerType; x: number; z: number }
  | { type: 'towerUpgraded'; towerId: string; level: number; branch: TowerBranch | null; x: number; z: number }
  | { type: 'towerSold'; x: number; z: number; refund: number }
  | { type: 'towerDenied'; reason: string }
  | { type: 'spireShot'; x: number; z: number; heavy: boolean }
  | { type: 'batsVolley'; x: number; z: number }
  | { type: 'cauldronLob'; x: number; z: number }
  | { type: 'cauldronImpact'; x: number; z: number; radius: number; branch: TowerBranch | null; colorKind: ProjectileState['colorKind'] }
  | { type: 'beamStart'; towerId: string; x: number; z: number; branch: TowerBranch | null; targets: number }
  | { type: 'beamEnd'; towerId: string }
  | { type: 'teslaZap'; x: number; z: number; points: { x: number; y: number; z: number }[]; heavy: boolean }
  | { type: 'ballistaShot'; x: number; z: number; heavy: boolean; repeater: boolean }
  | { type: 'flamePulse'; towerId: string; x: number; z: number; angle: number; branch: TowerBranch | null }
  | { type: 'towerDisabled'; towerId: string; x: number; z: number; fromX: number; fromZ: number; duration: number; source: 'crossbow' | 'inquisitor' }
  | { type: 'shieldBreak'; x: number; z: number }
  | { type: 'shieldRecharge'; x: number; z: number }
  | { type: 'enemyHaste'; x: number; z: number; radius: number }
  | { type: 'bossSpawn'; enemyType: EnemyType; x: number; z: number }
  | { type: 'bossDeath'; enemyType: EnemyType; x: number; z: number }
  | { type: 'minibossSpawn'; enemyType: EnemyType; x: number; z: number }
  | { type: 'enrage'; enemyType: EnemyType; x: number; z: number }
  | { type: 'summon'; enemyType: EnemyType; summonedType: EnemyType; x: number; z: number; count: number }
  | { type: 'enemyDied'; enemyType: EnemyType; x: number; z: number; blood: number; titheBonus: boolean; byTowerId: string | null; variant?: EnemyVariant }
  | { type: 'enemyLeaked'; enemyType: EnemyType; damage: number; gateHp: number; x: number; z: number }
  | { type: 'execute'; x: number; z: number; bonus: number }
  | { type: 'waveStart'; wave: number; stage: number }
  | { type: 'waveComplete'; wave: number }
  | { type: 'warcampUpgraded'; stage: number }
  | { type: 'civicBuilt'; plotId: string; buildingType: BuildingType; level: number }
  | { type: 'civicIncome'; entries: { plotId: string; buildingType: BuildingType; income: number; x: number; z: number }[]; total: number; repaired: number }
  | { type: 'spellCast'; spell: SpellId; x: number; z: number; angle: number }
  | { type: 'spellReady'; spell: SpellId }
  | { type: 'spellDenied'; spell: SpellId; reason: string }
  | { type: 'popup'; text: string; x: number; z: number; style: EventPopupStyle }
  | { type: 'bloodOrb'; x: number; z: number }
  | { type: 'gateHealed'; amount: number }
  | { type: 'gameOver'; result: 'victory' | 'defeat' };

export interface GameState {
  map: MapDefinition;
  blood: number;
  gateHp: number;
  gateMaxHp: number;
  phase: GamePhase;
  /** Index of the NEXT wave to start (0-based). During a wave it is the active wave. */
  waveIndex: number;
  prepTimer: number;
  prepDuration: number;
  waveTime: number;
  spawnQueue: SpawnEntry[];
  spawnCursor: number;
  enemies: EnemyState[];
  towers: TowerState[];
  buildings: BuildingState[];
  projectiles: ProjectileState[];
  zones: GroundZoneState[];
  spells: Record<SpellId, SpellState>;
  warcampStage: WarcampStage;
  nextEntityId: number;
  nextProjectileId: number;
  time: number;
  /** Total wave-time across the match, used for status effects. */
  clock: number;
  stats: MatchStats;
  events: GameEvent[];
  /** Monotonic counter for deterministic lane assignment. */
  laneCounter: number;
  activeMiasmaPools: number;
  /** Preview roster of the next wave, refreshed at inter-wave boundaries. */
  stagingRoster: EnemyType[];
  lastEarlyBonus: number;
  /** Resolved run difficulty (never mutated mid-match). */
  difficulty: ResolvedDifficulty;
  /** Aggregated permanent skill-tree bonuses for this run. */
  meta: MetaBonuses;
  /** Clock time until which Blood Moon global buff is active (0 = inactive). */
  bloodMoonUntil: number;
  /** Clock time until which Umbral Veil global buff is active (0 = inactive). */
  veilUntil: number;
  /** Enemy id of a living boss, if any (primary reference for music/telemetry). */
  bossId: number | null;
  /** The 4 equipped spell slots for this run (slot 1..4 order). */
  spellSlots: SpellId[];
}
