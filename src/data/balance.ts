import type {
  BuildingDef,
  BuildingType,
  EnemyDef,
  EnemyType,
  EnemyVariant,
  MapId,
  SpellDef,
  SpellId,
  TargetingMode,
  TowerBaseDef,
  TowerBranch,
  TowerLevelDef,
  TowerState,
  TowerType,
  WaveDef,
  WarcampStage,
} from '../types';

/* ------------------------------------------------------------------ */
/* Core economy constants                                              */
/* ------------------------------------------------------------------ */

export const CORE = {
  startingBlood: 160,
  gateMaxHp: 20,
  sellRefundRate: 0.75,
  prepDuration: 15,
  idleEarlyBonus: 15,
  maxPrepBonus: 10,
  maxSlow: 0.75,
  minDamageAfterArmor: 2,
  obeliskPulseInterval: 0.5,
  witchHunterAuraRadius: 4.8,
  witchHunterAttackSlow: 0.35,
  witchHunterHealPerSec: 8,
  bleedDps: 8,
  bleedDuration: 3,
  hitFlashDuration: 0.08,
  /** Maximum simultaneous enemies simulated (safety valve for extreme density). */
  maxEnemies: 220,
  /** Critical hit multiplier before skill bonuses. */
  baseCritMult: 1.6,
} as const;

/** Length of the full 20-wave campaign table. Each map plays a prefix of it. */
export const WAVE_COUNT = 20;

/** Number of waves each battlefield must survive to win. */
export const MAP_WAVE_COUNTS: Record<MapId, number> = {
  lantern_hollow: 10,
  sunken_bridge: 12,
  moonlit_crossroads: 15,
  emberfall_quarry: 18,
  drowned_abbey: 20,
};

/** Waves required to conquer a given map (defaults to 10 for unknown ids). */
export function waveCountForMap(mapId: MapId): number {
  return MAP_WAVE_COUNTS[mapId] ?? 10;
}

/* ------------------------------------------------------------------ */
/* Targeting                                                           */
/* ------------------------------------------------------------------ */

export const TARGETING_ORDER: TargetingMode[] = ['first', 'strongest', 'weakest', 'disruptor'];

export const TARGETING_LABELS: Record<TargetingMode, string> = {
  first: 'First',
  strongest: 'Strongest',
  weakest: 'Weakest',
  disruptor: 'Disruptor',
};

export const TARGETING_DESCRIPTIONS: Record<TargetingMode, string> = {
  first: 'Attacks the enemy furthest along the road.',
  strongest: 'Attacks the enemy with the highest current HP.',
  weakest: 'Attacks the enemy with the lowest current HP.',
  disruptor: 'Prioritizes aura enemies (Witch Hunters, Chaplains, Inquisitors), then the furthest along the road.',
};

export function nextTargetingMode(mode: TargetingMode): TargetingMode {
  const i = TARGETING_ORDER.indexOf(mode);
  return TARGETING_ORDER[(i + 1) % TARGETING_ORDER.length];
}

/* ------------------------------------------------------------------ */
/* Enemy roster                                                        */
/* ------------------------------------------------------------------ */

export const ENEMIES: Record<EnemyType, EnemyDef> = {
  militia: {
    type: 'militia',
    name: 'Peasant Militia',
    role: 'Baseline swarm',
    maxHp: 55,
    speed: 2.3,
    armor: 0,
    gateDamage: 1,
    bloodReward: 8,
    description: 'Angry villagers with pitchforks. They march in tight, hopeful clusters.',
    accent: '#C9B48E',
  },
  torchbearer: {
    type: 'torchbearer',
    name: 'Torchbearer',
    role: 'Fast sprinter',
    maxHp: 45,
    speed: 3.85,
    armor: 0,
    gateDamage: 1,
    bloodReward: 10,
    description: 'Burns through un-slowed corners with a flickering flame. Rewards slows and splash.',
    accent: '#FF6A00',
  },
  knight: {
    type: 'knight',
    name: 'Silver-Clad Knight',
    role: 'Heavy armor',
    maxHp: 240,
    speed: 1.55,
    armor: 10,
    gateDamage: 3,
    bloodReward: 24,
    description: 'Silver armor subtracts 10 from every non-piercing hit (minimum 2). DoTs and armor-piercing towers carve through.',
    accent: '#D6E2F0',
  },
  witch_hunter: {
    type: 'witch_hunter',
    name: 'Witch Hunter',
    role: 'Aura disruptor',
    maxHp: 175,
    speed: 1.95,
    armor: 4,
    gateDamage: 2,
    bloodReward: 28,
    auraRadius: CORE.witchHunterAuraRadius,
    auraHealPerSec: CORE.witchHunterHealPerSec,
    description:
      'Holy Aura slows nearby towers by 35% and heals humans for 8 HP/s. Silence it with Blood Mist or shield towers with Coven Beacon. Prioritized by Disruptor targeting.',
    accent: '#FFF0A8',
  },
  crossbowman: {
    type: 'crossbowman',
    name: 'Hunter Crossbowman',
    role: 'Tower saboteur',
    maxHp: 85,
    speed: 2.1,
    armor: 2,
    gateDamage: 1,
    bloodReward: 14,
    disableInterval: 5.5,
    disableDuration: 1.8,
    disableRange: 5.6,
    description:
      'Every few seconds looses a heavy bolt at the nearest tower within 5.6u, disabling it for 1.8s. Slay them early or silence them with Blood Mist.',
    accent: '#E0A45C',
  },
  zealot: {
    type: 'zealot',
    name: 'Flagellant Zealot',
    role: 'Death-burst support',
    maxHp: 95,
    speed: 3.05,
    armor: 0,
    gateDamage: 1,
    bloodReward: 16,
    deathHealPct: 0.08,
    deathHaste: 0.3,
    deathHasteDuration: 2.0,
    deathRadius: 2.8,
    description:
      'A whip-scarred fanatic who sprints in packs. When slain he erupts in zeal, healing nearby humans for 8% max HP and hastening them by 30% for 2s.',
    accent: '#FF5A7A',
  },
  cleric: {
    type: 'cleric',
    name: 'War Chaplain',
    role: 'Ward aura',
    maxHp: 150,
    speed: 1.85,
    armor: 3,
    gateDamage: 2,
    bloodReward: 26,
    auraRadius: 3.6,
    wardRadius: 3.6,
    wardArmor: 6,
    wardSlowResist: 0.5,
    description:
      'Chants a Sanctuary Ward: humans within 3.6u gain +6 armor and resist half of all slows. Blood Mist silences the ward — Disruptor towers target him first.',
    accent: '#FFE9A8',
  },
  paladin: {
    type: 'paladin',
    name: 'Templar Paladin',
    role: 'Shielded elite',
    maxHp: 420,
    speed: 1.4,
    armor: 14,
    gateDamage: 4,
    bloodReward: 46,
    shieldPct: 0.35,
    shieldRecharge: 5.0,
    description:
      'A living bulwark plated in blessed silver. A holy shield absorbs 35% of his health and recharges after 5s without taking damage.',
    accent: '#FFE07A',
  },
  battering_ram: {
    type: 'battering_ram',
    name: 'Siege Battering Ram',
    role: 'Armored juggernaut',
    maxHp: 900,
    speed: 0.85,
    armor: 16,
    gateDamage: 10,
    bloodReward: 70,
    rootImmune: true,
    size: 1.3,
    description:
      'An iron-capped ram that shakes the cobbles. Immune to stuns, roots and pulls, plated with 16 armor, and deals 10 damage to the gate if it arrives.',
    accent: '#A8683C',
  },
  inquisitor: {
    type: 'inquisitor',
    name: 'Grand Inquisitor',
    role: 'Boss · crusade commander',
    maxHp: 1800,
    speed: 1.15,
    armor: 8,
    gateDamage: 12,
    bloodReward: 250,
    boss: true,
    auraRadius: 6.0,
    auraHealPerSec: 14,
    auraSlow: 0.45,
    smiteInterval: 6.5,
    smiteDisable: 2.4,
    rootImmune: true,
    size: 1.45,
    description:
      'The crusade\'s shepherd. His Grand Aura slows towers by 45% and heals humans for 14 HP/s; every 6.5s he smites a tower offline for 2.4s. Blood Mist silences everything he does.',
    accent: '#FFF6C8',
  },
  crusader: {
    type: 'crusader',
    name: 'Crusader Marshal',
    role: 'Miniboss · vanguard champion',
    maxHp: 760,
    speed: 1.25,
    armor: 12,
    gateDamage: 5,
    bloodReward: 95,
    miniboss: true,
    size: 1.22,
    rallyInterval: 6.5,
    rallyRadius: 3.6,
    rallyHaste: 0.25,
    rallyHealPct: 0.04,
    description:
      'The vanguard\'s champion arrives at Wave 5. Every 6.5s he sounds a Rally: nearby humans are healed for 4% of their max HP and hastened by 25% for 2.5s. Blood Mist silences the rally.',
    accent: '#FFB03A',
  },
  seraph: {
    type: 'seraph',
    name: 'Dawnbringer Seraph',
    role: 'Apocalyptic boss · wave 20',
    maxHp: 3880,
    speed: 0.95,
    armor: 12,
    gateDamage: 20,
    bloodReward: 900,
    boss: true,
    size: 1.8,
    auraRadius: 7.0,
    auraHealPerSec: 18,
    auraSlow: 0.5,
    smiteInterval: 5.5,
    smiteDisable: 2.6,
    smiteTargets: 2,
    summonInterval: 10.0,
    summonCount: 2,
    summonType: 'zealot',
    summonMax: 12,
    enrageThreshold: 0.5,
    enrageSpeedMul: 1.3,
    enrageAuraSlowBonus: 0.1,
    enrageSmiteMul: 0.7,
    enrageSummonMul: 0.65,
    shieldPct: 0.18,
    shieldRecharge: 9.0,
    rootImmune: true,
    description:
      'The Last Dawn made flesh. A blazing halo of 7u slows towers by 50% and heals humans for 18 HP/s; every 5.5s it smites two towers offline, and every 10s it summons Zealots from the light. At half health it ignites into DAYBREAK: faster, deadlier, and relentless. Blood Mist silences everything it does.',
    accent: '#FFD36A',
  },
};

export const ENEMY_ORDER: EnemyType[] = [
  'militia',
  'torchbearer',
  'knight',
  'witch_hunter',
  'crossbowman',
  'zealot',
  'cleric',
  'paladin',
  'battering_ram',
  'inquisitor',
  'crusader',
  'seraph',
];

/** Enemies whose aura/ward/rally is silenced inside Blood Mist (and Carrion Flock). */
export const AURA_ENEMIES: EnemyType[] = ['witch_hunter', 'cleric', 'inquisitor', 'seraph'];

export interface EnemyVariantDef {
  id: EnemyVariant;
  name: string;
  hpMul: number;
  speedMul: number;
  armorBonus: number;
  bloodMul: number;
  scale: number;
  accent: string;
}

export const ENEMY_VARIANTS: Record<EnemyVariant, EnemyVariantDef> = {
  normal: { id: 'normal', name: '', hpMul: 1, speedMul: 1, armorBonus: 0, bloodMul: 1, scale: 1, accent: '#FFFFFF' },
  veteran: { id: 'veteran', name: 'Veteran', hpMul: 1.35, speedMul: 1.0, armorBonus: 1, bloodMul: 1.15, scale: 1.07, accent: '#FFD166' },
  elite: { id: 'elite', name: 'Elite', hpMul: 1.8, speedMul: 1.08, armorBonus: 3, bloodMul: 1.3, scale: 1.15, accent: '#C45BFF' },
};

/* ------------------------------------------------------------------ */
/* Tower roster                                                        */
/* ------------------------------------------------------------------ */

export const TOWERS: Record<TowerType, TowerBaseDef> = {
  spire: {
    type: 'spire',
    name: 'Sanguine Spire',
    role: 'Single-target ranged DPS',
    targetKind: 'single',
    description: 'A fluted obsidian obelisk hurling blood crystals at a single target.',
    accent: '#FF1E42',
    levels: {
      lv1: {
        name: 'Sanguine Spire',
        blurb: 'Reliable single-target blood bolts.',
        cost: 60,
        damage: 22,
        fireRate: 1.1,
        range: 5.8,
        projectileSpeed: 18,
      },
      lv2: {
        name: 'Sanguine Spire II',
        blurb: 'Faster, harder bolts and two orbiting ring shards.',
        cost: 55,
        damage: 34,
        fireRate: 1.25,
        range: 6.3,
        projectileSpeed: 18,
      },
      branchA: {
        id: 'A',
        name: 'Crimson Impale',
        perkBadge: 'ARMOR PIERCE',
        description: 'Twin obsidian blades launch an armor-piercing ruby lance dealing +25% damage to armored foes and aura-bearers.',
        level: {
          name: 'Crimson Impale',
          blurb: 'Armor-piercing lance, +25% vs. armored foes & Witch Hunters.',
          cost: 110,
          damage: 115,
          fireRate: 0.55,
          range: 7.8,
          projectileSpeed: 46,
          armorPiercing: true,
          bonusVsArmored: 0.25,
        },
      },
      branchB: {
        id: 'B',
        name: 'Bat Roost',
        perkBadge: '3x BLEED',
        description: 'Looses 3 homing bats per volley (16 dmg each) at up to 3 targets, applying Bleed for 8 dmg/s over 3s.',
        level: {
          name: 'Bat Roost',
          blurb: '3 homing bats per volley; inflicts Bleed (8/s for 3s).',
          cost: 105,
          damage: 16,
          fireRate: 1.35,
          range: 6.2,
          projectileSpeed: 13.5,
          batCount: 3,
          bleedDps: 8,
          bleedDuration: 3,
        },
      },
    },
  },
  cauldron: {
    type: 'cauldron',
    name: 'Blood Boil Cauldron',
    role: 'Lobbed AoE splash',
    targetKind: 'lob',
    description: 'A tripod iron cauldron lobbing boiling blood in a parabolic arc.',
    accent: '#FF7A2A',
    levels: {
      lv1: {
        name: 'Blood Boil Cauldron',
        blurb: 'Lobbed splash damage in a 1.8u radius.',
        cost: 75,
        damage: 26,
        fireRate: 0.55,
        range: 5.0,
        splashRadius: 1.8,
        flightTime: 0.55,
      },
      lv2: {
        name: 'Blood Boil Cauldron II',
        blurb: 'Bigger splash, rune rivets glow around the rim.',
        cost: 65,
        damage: 40,
        fireRate: 0.62,
        range: 5.4,
        splashRadius: 2.1,
        flightTime: 0.55,
      },
      branchA: {
        id: 'A',
        name: 'Boiling Miasma',
        perkBadge: 'MIASMA POOL',
        description: 'Leaves a 2.2u Boiling Miasma pool for 4s, scorching all enemies inside for 22 dmg/s that ignores armor.',
        level: {
          name: 'Boiling Miasma',
          blurb: 'Impact 45; leaves a 22 dmg/s armor-ignoring pool for 4s.',
          cost: 115,
          damage: 45,
          fireRate: 0.58,
          range: 5.6,
          splashRadius: 2.2,
          flightTime: 0.55,
          poolRadius: 2.2,
          poolDuration: 4.0,
          poolDps: 22,
        },
      },
      branchB: {
        id: 'B',
        name: 'Clotting Tar',
        perkBadge: '45% SLOW + SNARE',
        description: 'Thick violet tar slows everything hit by 45% for 3s and roots enemies near the impact center for 0.45s.',
        level: {
          name: 'Clotting Tar',
          blurb: 'Impact 36; 45% slow for 3s + 0.45s snare at the center.',
          cost: 110,
          damage: 36,
          fireRate: 0.65,
          range: 5.8,
          splashRadius: 2.5,
          flightTime: 0.55,
          slowAmount: 0.45,
          slowDuration: 3.0,
          snareDuration: 0.45,
          snareRadius: 1.2,
        },
      },
    },
  },
  obelisk: {
    type: 'obelisk',
    name: 'Mesmerizing Obelisk',
    role: 'Support aura / economy',
    targetKind: 'support',
    description: 'Floating monolith blocks pulse a sinister curse over the road.',
    accent: '#FFD166',
    levels: {
      lv1: {
        name: 'Mesmerizing Obelisk',
        blurb: 'Curses enemies in range: +15% damage taken and 15% slower.',
        cost: 65,
        damage: 0,
        fireRate: 0,
        range: 4.2,
        damageAmp: 0.15,
        slowPct: 0.15,
      },
      lv2: {
        name: 'Mesmerizing Obelisk II',
        blurb: 'Wider aura, crimson veins between the blocks: +22% amp, 20% slow.',
        cost: 60,
        damage: 0,
        fireRate: 0,
        range: 4.8,
        damageAmp: 0.22,
        slowPct: 0.2,
      },
      branchA: {
        id: 'A',
        name: 'Blood Tithe Monolith',
        perkBadge: '+40% KILL BLOOD',
        description: '+30% amp and 20% slow. Cursed enemies slain inside the aura burst for +40% bonus Blood.',
        level: {
          name: 'Blood Tithe Monolith',
          blurb: 'Aura +30% amp, 20% slow; kills in aura grant +40% Blood.',
          cost: 105,
          damage: 0,
          fireRate: 0,
          range: 5.4,
          damageAmp: 0.3,
          slowPct: 0.2,
          titheBonus: 0.4,
        },
      },
      branchB: {
        id: 'B',
        name: 'Coven Beacon',
        perkBadge: '+25% SPEED / AURA IMMUNITY',
        description: 'Towers in range gain +25% attack speed and are immune to Holy Aura slows. Retains the 20% enemy slow.',
        level: {
          name: 'Coven Beacon',
          blurb: 'Allied towers in range: +25% attack speed, immune to Holy Aura. Enemies: 20% slow.',
          cost: 105,
          damage: 0,
          fireRate: 0,
          range: 5.6,
          damageAmp: 0.1,
          slowPct: 0.2,
          beaconAttackSpeed: 0.25,
        },
      },
    },
  },
  beam: {
    type: 'beam',
    name: 'Crimson Ray',
    role: 'Continuous ramping laser beam',
    targetKind: 'beam',
    description: 'A hollow obelisk focuses a continuous ruby beam that burns hotter the longer it stays locked on a target.',
    accent: '#FF4D6A',
    levels: {
      lv1: {
        name: 'Crimson Ray',
        blurb: 'Continuous beam: 14 dmg/s, ramps +12%/s up to +80% while locked on.',
        cost: 85,
        damage: 14,
        fireRate: 1,
        range: 5.4,
        rampPerSec: 0.12,
        rampMax: 0.8,
        beamWidth: 0.26,
        pierceCount: 1,
      },
      lv2: {
        name: 'Crimson Ray II',
        blurb: '22 dmg/s beam with a sharper prism lens: ramps up to +105%.',
        cost: 70,
        damage: 22,
        fireRate: 1,
        range: 5.9,
        rampPerSec: 0.14,
        rampMax: 1.05,
        beamWidth: 0.3,
        pierceCount: 1,
      },
      branchA: {
        id: 'A',
        name: 'Eclipse Ray',
        perkBadge: 'PIERCING SOLAR BEAM',
        description:
          'A searing 0.7u-wide armor-piercing beam pierces every enemy in a line, ramps to +150%, melts armor (1.5/s) and scorches foes for 12 dmg/s.',
        level: {
          name: 'Eclipse Ray',
          blurb: '46 dmg/s piercing line beam; melts armor, ignites (12/s).',
          cost: 130,
          damage: 46,
          fireRate: 1,
          range: 7.0,
          rampPerSec: 0.16,
          rampMax: 1.5,
          beamWidth: 0.7,
          pierceCount: 99,
          armorPiercing: true,
          armorShredPerSec: 1.5,
          burnDps: 12,
          burnDuration: 1.5,
        },
      },
      branchB: {
        id: 'B',
        name: 'Prism of Ruin',
        perkBadge: '3 SPLIT BEAMS',
        description:
          'Splits the ray into 3 simultaneous beams (20 dmg/s each) at up to 3 targets. Each strand can critically strike for 2× damage.',
        level: {
          name: 'Prism of Ruin',
          blurb: '3 beams of 20 dmg/s each; each strand has a 20% crit chance (2×).',
          cost: 125,
          damage: 20,
          fireRate: 1,
          range: 6.4,
          rampPerSec: 0.1,
          rampMax: 0.8,
          beamWidth: 0.22,
          multiTargets: 3,
          critChance: 0.2,
          critMult: 2.0,
        },
      },
    },
  },
  tesla: {
    type: 'tesla',
    name: 'Stormfang Coil',
    role: 'Chain lightning',
    targetKind: 'chain',
    description: 'A caged blood-storm crackles between iron prongs, arcing crimson lightning from foe to foe.',
    accent: '#7AB8FF',
    levels: {
      lv1: {
        name: 'Stormfang Coil',
        blurb: '20 dmg bolt arcs to 2 extra enemies within 2.6u (80% falloff per jump).',
        cost: 95,
        damage: 20,
        fireRate: 0.8,
        range: 5.2,
        chainCount: 2,
        chainRadius: 2.6,
        chainFalloff: 0.8,
      },
      lv2: {
        name: 'Stormfang Coil II',
        blurb: '30 dmg bolt arcs to 3 extra enemies; wider 2.9u jump radius.',
        cost: 75,
        damage: 30,
        fireRate: 0.9,
        range: 5.6,
        chainCount: 3,
        chainRadius: 2.9,
        chainFalloff: 0.82,
      },
      branchA: {
        id: 'A',
        name: 'Tempest Coil',
        perkBadge: '5-CHAIN + STUN',
        description: '44 dmg bolt leaps to 5 extra enemies with a 35% chance to stun each for 0.55s.',
        level: {
          name: 'Tempest Coil',
          blurb: '44 dmg, 5 chains, 86% falloff, 35% stun (0.55s).',
          cost: 135,
          damage: 44,
          fireRate: 1.0,
          range: 6.2,
          chainCount: 5,
          chainRadius: 3.2,
          chainFalloff: 0.86,
          stunChance: 0.35,
          stunDuration: 0.55,
        },
      },
      branchB: {
        id: 'B',
        name: 'Gore Arc',
        perkBadge: 'CRIT + BLEED ARCS',
        description: '38 dmg bolt arcs to 4 extra enemies (90% falloff). Each arc has a 30% crit chance (2.2×) and inflicts Bleed (6/s for 2.5s).',
        level: {
          name: 'Gore Arc',
          blurb: '38 dmg, 4 chains, 30% crit (2.2×), causes Bleed (6/s for 2.5s).',
          cost: 130,
          damage: 38,
          fireRate: 1.15,
          range: 6.0,
          chainCount: 4,
          chainRadius: 3.0,
          chainFalloff: 0.9,
          critChance: 0.3,
          critMult: 2.2,
          bleedDps: 6,
          bleedDuration: 2.5,
        },
      },
    },
  },
  ballista: {
    type: 'ballista',
    name: 'Bone Ballista',
    role: 'Ultra-long-range sniper',
    targetKind: 'sniper',
    description: 'A colossal bone-and-iron ballista that skewers foes far down the road with armor-piercing bolts.',
    accent: '#E8D9B8',
    levels: {
      lv1: {
        name: 'Bone Ballista',
        blurb: '60 armor-piercing damage at 9.0u range; slow 0.42/s reload.',
        cost: 100,
        damage: 60,
        fireRate: 0.42,
        range: 9.0,
        projectileSpeed: 30,
        armorPiercing: true,
        pierceCount: 1,
      },
      lv2: {
        name: 'Bone Ballista II',
        blurb: '95 armor-piercing damage at 9.8u; bolts pierce up to 2 enemies.',
        cost: 80,
        damage: 95,
        fireRate: 0.46,
        range: 9.8,
        projectileSpeed: 32,
        armorPiercing: true,
        pierceCount: 2,
      },
      branchA: {
        id: 'A',
        name: 'Harpoon Ballista',
        perkBadge: 'HARPOON ROOT + PULL',
        description: '150 armor-piercing damage at 11u. Harpoons pierce 3 enemies, root them for 1.4s and drag them 0.9u back down the road.',
        level: {
          name: 'Harpoon Ballista',
          blurb: '150 AP dmg, 11u range, pierces 3; roots 1.4s & drags back 0.9u.',
          cost: 140,
          damage: 150,
          fireRate: 0.52,
          range: 11.0,
          projectileSpeed: 36,
          armorPiercing: true,
          pierceCount: 3,
          rootDuration: 1.4,
          pullBack: 0.9,
        },
      },
      branchB: {
        id: 'B',
        name: 'Repeater Ballista',
        perkBadge: '4-BOLT BURST',
        description: 'Fires a burst of 4 bolts (42 dmg each, +20% vs armored) every 2s. Each bolt has a 25% chance to crit for 2×.',
        level: {
          name: 'Repeater Ballista',
          blurb: '4-bolt burst of 42 dmg (+20% vs armored), 25% crit (2×).',
          cost: 135,
          damage: 42,
          fireRate: 0.5,
          range: 9.6,
          projectileSpeed: 34,
          armorPiercing: false,
          bonusVsArmored: 0.2,
          pierceCount: 1,
          burstCount: 4,
          burstInterval: 0.12,
          critChance: 0.25,
          critMult: 2.0,
        },
      },
    },
  },
  furnace: {
    type: 'furnace',
    name: 'Bloodflame Furnace',
    role: 'Short-range cone incinerator',
    targetKind: 'cone',
    description: 'An iron maw of ever-burning bloodflame that sprays a cone of fire over nearby road.',
    accent: '#FF8A2A',
    levels: {
      lv1: {
        name: 'Bloodflame Furnace',
        blurb: 'Sprays a 3.0u cone: 10 dmg × 4 ticks/s and ignites for 5/s over 2s.',
        cost: 70,
        damage: 10,
        fireRate: 4,
        range: 3.0,
        coneAngle: 60,
        burnDps: 5,
        burnDuration: 2.0,
      },
      lv2: {
        name: 'Bloodflame Furnace II',
        blurb: '15 dmg × 4 ticks/s in a 3.4u cone; burn 8/s over 2.5s.',
        cost: 60,
        damage: 15,
        fireRate: 4,
        range: 3.4,
        coneAngle: 64,
        burnDps: 8,
        burnDuration: 2.5,
      },
      branchA: {
        id: 'A',
        name: 'Infernal Furnace',
        perkBadge: 'ARMOR MELT + SCORCH',
        description: '24 dmg × 4.5 ticks/s in a 3.9u cone. Melts 6 armor for 3s and burns for 16/s over 3s.',
        level: {
          name: 'Infernal Furnace',
          blurb: '24 dmg × 4.5/s cone; -6 armor for 3s; burn 16/s over 3s.',
          cost: 120,
          damage: 24,
          fireRate: 4.5,
          range: 3.9,
          coneAngle: 72,
          burnDps: 16,
          burnDuration: 3.0,
          armorShred: 6,
        },
      },
      branchB: {
        id: 'B',
        name: 'Gloom Censer',
        perkBadge: 'SLOWING ASH CLOUD',
        description: '18 dmg × 4 ticks/s in a 3.8u cone. Choking ash slows everything hit by 30% for 1.6s and burns for 10/s over 3s.',
        level: {
          name: 'Gloom Censer',
          blurb: '18 dmg × 4/s cone; 30% slow for 1.6s; burn 10/s over 3s.',
          cost: 115,
          damage: 18,
          fireRate: 4,
          range: 3.8,
          coneAngle: 78,
          burnDps: 10,
          burnDuration: 3.0,
          slowAmount: 0.3,
          slowDuration: 1.6,
        },
      },
    },
  },
};

export const TOWER_ORDER: TowerType[] = ['spire', 'cauldron', 'obelisk', 'beam', 'tesla', 'ballista', 'furnace'];

/** Resolve the active stat block for a built tower. */
export function getTowerLevelDef(type: TowerType, level: 1 | 2 | 3, branch: TowerBranch | null): TowerLevelDef {
  const def = TOWERS[type].levels;
  if (level <= 1) return def.lv1;
  if (level === 2) return def.lv2;
  // Support towers use A as the default when branch is unset.
  return branch === 'B' ? def.branchB.level : def.branchA.level;
}

export function getTowerLevelDefFromState(tower: Pick<TowerState, 'type' | 'level' | 'branch'>): TowerLevelDef {
  return getTowerLevelDef(tower.type, tower.level, tower.branch);
}

/** Total Blood sunk into a tower at a given progression step. */
export function towerInvestedAt(type: TowerType, level: 1 | 2 | 3, branch: TowerBranch | null): number {
  const def = TOWERS[type].levels;
  if (level <= 1) return def.lv1.cost;
  if (level === 2) return def.lv1.cost + def.lv2.cost;
  return def.lv1.cost + def.lv2.cost + (branch === 'B' ? def.branchB.level.cost : def.branchA.level.cost);
}

export function towerSellValue(tower: Pick<TowerState, 'invested'>, refundRate: number = CORE.sellRefundRate): number {
  return Math.floor(tower.invested * refundRate);
}

/* ------------------------------------------------------------------ */
/* Cozy village civic buildings                                        */
/* ------------------------------------------------------------------ */

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  winery: {
    type: 'winery',
    name: 'Blood Winery',
    description: 'A vine-draped cellar with a glowing ruby press vat. Coins in Blood every wave and sweetens every kill.',
    accent: '#FF1E42',
    lv1Cost: 80,
    lv2Cost: 120,
    lv1: {
      name: 'Blood Winery',
      income: 25,
      perkLabel: '+10% Blood from all kills',
      perkValue: 0.1,
      description: 'Barrel cellar with a steep vine-draped roof and ruby press vat.',
    },
    lv2: {
      name: 'Blood Winery II',
      income: 55,
      perkLabel: '+20% Blood from all kills',
      perkValue: 0.2,
      description: 'Adds a wine tower and crimson banners. +55 Blood each wave.',
    },
  },
  apothecary: {
    type: 'apothecary',
    name: 'Gloom-Lantern Apothecary',
    description: 'A bay-window cottage with a warm herb greenhouse. Mends the village gate after every wave.',
    accent: '#5CFFB0',
    lv1Cost: 70,
    lv2Cost: 105,
    lv1: {
      name: 'Gloom-Lantern Apothecary',
      income: 15,
      perkLabel: 'Repairs +2 Gate HP after each wave',
      perkValue: 2,
      description: 'Curved bay-window cottage with an emerald-amber herb greenhouse and lantern sign.',
    },
    lv2: {
      name: 'Gloom-Lantern Apothecary II',
      income: 35,
      perkLabel: 'Repairs +4 Gate HP after each wave',
      perkValue: 4,
      description: 'Adds an alchemical chimney and brighter lantern arch. +35 Blood each wave.',
    },
  },
  belfry: {
    type: 'belfry',
    name: 'Village Belfry',
    description: 'A gothic timber-and-stone clock tower with a swinging bronze bell. Its chimes hasten your spells.',
    accent: '#FFD166',
    lv1Cost: 75,
    lv2Cost: 110,
    lv1: {
      name: 'Village Belfry',
      income: 15,
      perkLabel: '-15% Active Spell Cooldowns',
      perkValue: 0.15,
      description: 'Tall gothic clock tower with a swinging bronze bell.',
    },
    lv2: {
      name: 'Village Belfry II',
      income: 35,
      perkLabel: '-25% Active Spell Cooldowns',
      perkValue: 0.25,
      description: 'Crowned with a pointed iron spire and glowing gold belfry windows. +35 Blood each wave.',
    },
  },
};

export const BUILDING_ORDER: BuildingType[] = ['winery', 'apothecary', 'belfry'];

export function buildingDef(type: BuildingType): BuildingDef {
  return BUILDINGS[type];
}

export function buildingIncome(type: BuildingType, level: 0 | 1 | 2): number {
  const def = BUILDINGS[type];
  return level === 2 ? def.lv2.income : level === 1 ? def.lv1.income : 0;
}

export function buildingPerkValue(type: BuildingType, level: 0 | 1 | 2): number {
  const def = BUILDINGS[type];
  return level === 2 ? def.lv2.perkValue : level === 1 ? def.lv1.perkValue : 0;
}

/** Aggregate civic perks across every built village building. */
export function getCivicPerks(
  buildings: { type: BuildingType; level: 0 | 1 | 2 }[],
): { killBloodBonus: number; gateRepair: number; spellCooldownReduction: number } {
  let killBloodBonus = 0;
  let gateRepair = 0;
  let spellCooldownReduction = 0;
  for (const b of buildings) {
    if (b.level <= 0) continue;
    if (b.type === 'winery') killBloodBonus = Math.max(killBloodBonus, buildingPerkValue('winery', b.level));
    else if (b.type === 'apothecary') gateRepair = Math.max(gateRepair, buildingPerkValue('apothecary', b.level));
    else if (b.type === 'belfry') spellCooldownReduction = Math.max(spellCooldownReduction, buildingPerkValue('belfry', b.level));
  }
  return { killBloodBonus, gateRepair, spellCooldownReduction };
}

/* ------------------------------------------------------------------ */
/* Active vampire spells                                               */
/* ------------------------------------------------------------------ */

export const SPELLS: Record<SpellId, SpellDef> = {
  mist: {
    id: 'mist',
    name: 'Blood Mist',
    hotkey: '1',
    cooldown: 20,
    description:
      'Blankets a 3.2u area in crimson fog for 5s. Humans inside are slowed 50% (stacks multiplicatively, 75% cap) and all auras, wards, healing & smites are silenced.',
    accent: '#FF1E42',
  },
  swoop: {
    id: 'swoop',
    name: 'Crimson Swoop',
    hotkey: '2',
    cooldown: 35,
    description:
      'A sweeping crescent slash (5.0u x 2.6u) dealing 85 armor-piercing damage. Instantly executes enemies left below 15% HP for +5 bonus Blood.',
    accent: '#FF5A7A',
  },
  nova: {
    id: 'nova',
    name: 'Blood Nova',
    hotkey: '3',
    cooldown: 45,
    description:
      'Detonates a 3.6u crimson nova dealing 140 armor-piercing damage and stunning every non-boss enemy for 1.2s. Ignites foes for 10 dmg/s over 3s.',
    accent: '#FF3860',
  },
  bloodmoon: {
    id: 'bloodmoon',
    name: 'Blood Moon',
    hotkey: '4',
    cooldown: 60,
    description:
      'The crimson moon rises for 8s: all towers gain +40% attack speed, all humans are slowed 20%, and every kill grants +25% Blood.',
    accent: '#FFB347',
  },
  flock: {
    id: 'flock',
    name: 'Carrion Flock',
    hotkey: '1',
    cooldown: 28,
    description:
      'Unleash a 3.2u swirling bat swarm for 4.5s. Humans inside are slowed 25%, silenced (all auras, wards, rallies, smites & disabling bolts stop) and shredded for 16 dmg/s that ignores armor.',
    accent: '#B67CFF',
  },
  meteor: {
    id: 'meteor',
    name: 'Crimson Meteor',
    hotkey: '2',
    cooldown: 42,
    description:
      'Call down a 3.2u crimson comet: 260 armor-piercing damage, a 1.0s stun on non-boss enemies and a 14 dmg/s ignite for 3s.',
    accent: '#FF5A2A',
  },
  pact: {
    id: 'pact',
    name: 'Sanguine Pact',
    hotkey: '3',
    cooldown: 85,
    description:
      'A dark bargain struck instantly: gain 110 Blood, plus 6 more for every wave already cleared. Casts immediately with no targeting.',
    accent: '#FF3860',
  },
  veil: {
    id: 'veil',
    name: 'Umbral Veil',
    hotkey: '4',
    cooldown: 55,
    description:
      'Draw a night-black veil across the battlefield for 8s. All towers gain +30% range and +20% critical strike chance, and become immune to Holy Aura slows and tower-disabling bolts.',
    accent: '#7AB8FF',
  },
};

export const SPELL_MIST = {
  radius: 3.2,
  duration: 5.0,
  slow: 0.5,
} as const;

export const SPELL_SWOOP = {
  damage: 85,
  executeThreshold: 0.15,
  executeBonusBlood: 5,
  length: 5.0,
  width: 2.6,
  halfLength: 2.5,
  halfWidth: 1.3,
  cooldown: 35,
} as const;

export const SPELL_NOVA = {
  radius: 3.6,
  damage: 140,
  stunDuration: 1.2,
  burnDps: 10,
  burnDuration: 3.0,
} as const;

export const SPELL_BLOODMOON = {
  duration: 8.0,
  towerHaste: 0.4,
  enemySlow: 0.2,
  killBloodBonus: 0.25,
} as const;

export const SPELL_FLOCK = {
  radius: 3.2,
  duration: 4.5,
  dps: 16,
  slow: 0.25,
  cooldown: 28,
} as const;

export const SPELL_METEOR = {
  radius: 3.2,
  damage: 260,
  stunDuration: 1.0,
  burnDps: 14,
  burnDuration: 3.0,
  cooldown: 42,
} as const;

export const SPELL_PACT = {
  bloodBase: 110,
  bloodPerWave: 6,
  cooldown: 85,
} as const;

export const SPELL_VEIL = {
  duration: 8.0,
  rangeBonus: 0.3,
  critBonus: 0.2,
  cooldown: 55,
} as const;

/** All 8 spells in canonical order. */
export const SPELL_ORDER: SpellId[] = ['mist', 'swoop', 'nova', 'bloodmoon', 'flock', 'meteor', 'pact', 'veil'];

/** The 4 starter spells that every profile owns from the start. */
export const STARTER_SPELLS: SpellId[] = ['mist', 'swoop', 'nova', 'bloodmoon'];

/** Default 4-slot loadout for a fresh profile / any run without an explicit loadout. */
export const DEFAULT_SPELL_LOADOUT: SpellId[] = ['mist', 'swoop', 'nova', 'bloodmoon'];

/** Number of active spell slots (always 4, regardless of how many spells are unlocked). */
export const SPELL_SLOT_COUNT = 4;

/** Spells that must be unlocked in the Codex Sanguinis before they can be slotted. */
export const UNLOCKABLE_SPELLS: SpellId[] = ['flock', 'meteor', 'pact', 'veil'];

/** Effective cooldown after civic Belfry + Codex covenant bonuses (capped at -65%). */
export function spellCooldownFor(spell: SpellId, cooldownReduction: number): number {
  return SPELLS[spell].cooldown * (1 - Math.min(0.65, Math.max(0, cooldownReduction)));
}

/* ------------------------------------------------------------------ */
/* 10-wave escalation curve                                            */
/* ------------------------------------------------------------------ */

export const WAVES: WaveDef[] = [
  {
    wave: 1,
    title: 'First Sparks',
    lesson: 'Place your first tower & drink in the cozy village.',
    groups: [{ type: 'militia', count: 6, spacing: 1.5 }],
  },
  {
    wave: 2,
    title: 'Torchlight',
    lesson: 'Fast sprinters reward splash and slows.',
    groups: [
      { type: 'militia', count: 8, spacing: 1.15 },
      { type: 'torchbearer', count: 4, spacing: 0.95, delay: 2.4 },
    ],
  },
  {
    wave: 3,
    title: 'Burning Fields',
    lesson: 'Crossbowmen shoot your towers offline — spread your defenses and cut them down fast.',
    groups: [
      { type: 'militia', count: 6, spacing: 1.0 },
      { type: 'torchbearer', count: 4, spacing: 0.5, delay: 1.8 },
      { type: 'crossbowman', count: 2, spacing: 2.4, delay: 1.8 },
      { type: 'torchbearer', count: 4, spacing: 0.5, delay: 1.6 },
    ],
  },
  {
    wave: 4,
    title: 'Steel Oath',
    lesson: 'Heavy silver armor arrives — the warcamp raises its palisade!',
    groups: [
      { type: 'militia', count: 5, spacing: 1.0 },
      { type: 'knight', count: 2, spacing: 2.6, delay: 1.8 },
      { type: 'crossbowman', count: 2, spacing: 2.3, delay: 1.7 },
      { type: 'militia', count: 4, spacing: 0.9, delay: 1.8 },
    ],
  },
  {
    wave: 5,
    title: 'Hammer and Flame',
    lesson: 'MINIBOSS: The Crusader Marshal rallies nearby humans with heals & haste. Silence him with Blood Mist and burn him down first.',
    groups: [
      { type: 'torchbearer', count: 8, spacing: 0.65 },
      { type: 'crusader', count: 1, spacing: 1.0, delay: 1.4 },
      { type: 'zealot', count: 3, spacing: 1.0, delay: 1.5 },
      { type: 'knight', count: 3, spacing: 2.2, delay: 2.0 },
    ],
  },
  {
    wave: 6,
    title: 'Censer and Ash',
    lesson: 'War Chaplains ward nearby humans with armor & slow resistance. Silence them with Blood Mist or Disruptor targeting.',
    groups: [
      { type: 'militia', count: 7, spacing: 0.95 },
      { type: 'cleric', count: 2, spacing: 2.8, delay: 1.8 },
      { type: 'witch_hunter', count: 2, spacing: 2.6, delay: 1.8 },
      { type: 'knight', count: 2, spacing: 2.2, delay: 1.8 },
    ],
  },
  {
    wave: 7,
    title: 'The Long Procession',
    lesson: 'High tempo punishes thin AoE coverage. Chain lightning and cone flames shine.',
    groups: [
      { type: 'torchbearer', count: 12, spacing: 0.5 },
      { type: 'zealot', count: 4, spacing: 0.85, delay: 1.6 },
      { type: 'witch_hunter', count: 3, spacing: 2.2, delay: 1.8 },
      { type: 'crossbowman', count: 3, spacing: 1.8, delay: 1.8 },
      { type: 'militia', count: 6, spacing: 0.75, delay: 1.8 },
    ],
  },
  {
    wave: 8,
    title: 'Crusade Fortress',
    lesson: 'The warcamp becomes a crusade fortress. Templar Paladins raise recharging holy shields — burst them down!',
    groups: [
      { type: 'knight', count: 4, spacing: 1.9, delay: 0.8 },
      { type: 'paladin', count: 2, spacing: 3.2, delay: 2.0 },
      { type: 'cleric', count: 2, spacing: 2.8, delay: 1.8 },
      { type: 'witch_hunter', count: 3, spacing: 2.1, delay: 1.8 },
      { type: 'militia', count: 8, spacing: 0.65, delay: 1.8 },
    ],
  },
  {
    wave: 9,
    title: 'Storm of Steel',
    lesson: 'A Siege Ram shrugs off stuns and roots. Bring armor-piercing beams, harpoons and fire.',
    groups: [
      { type: 'torchbearer', count: 12, spacing: 0.5 },
      { type: 'knight', count: 5, spacing: 1.7, delay: 1.6 },
      { type: 'battering_ram', count: 1, spacing: 1.5, delay: 1.8 },
      { type: 'crossbowman', count: 3, spacing: 1.7, delay: 1.7 },
      { type: 'witch_hunter', count: 3, spacing: 1.9, delay: 1.6 },
      { type: 'paladin', count: 2, spacing: 3.2, delay: 1.9 },
    ],
  },
  {
    wave: 10,
    title: 'Grand Crusade',
    lesson: 'The Grand Inquisitor leads everything they have. Time Blood Mist, Blood Moon and Crimson Swoop — hold the gate!',
    groups: [
      { type: 'militia', count: 10, spacing: 0.65 },
      { type: 'inquisitor', count: 1, spacing: 1.0, delay: 2.6 },
      { type: 'knight', count: 6, spacing: 1.5, delay: 2.0 },
      { type: 'cleric', count: 2, spacing: 2.5, delay: 1.6 },
      { type: 'paladin', count: 2, spacing: 3.2, delay: 1.7 },
      { type: 'witch_hunter', count: 4, spacing: 1.8, delay: 1.5 },
      { type: 'battering_ram', count: 1, spacing: 1.0, delay: 2.0 },
      { type: 'torchbearer', count: 10, spacing: 0.45, delay: 1.9 },
    ],
  },
  {
    wave: 11,
    title: 'Ashfall Vigil',
    lesson: 'The crusade rebuilds its ranks. Layer slows, chain lightning and armor melt.',
    groups: [
      { type: 'torchbearer', count: 10, spacing: 0.55 },
      { type: 'zealot', count: 4, spacing: 0.8, delay: 1.6 },
      { type: 'crossbowman', count: 3, spacing: 1.7, delay: 1.7 },
      { type: 'knight', count: 5, spacing: 1.6, delay: 1.7 },
      { type: 'cleric', count: 2, spacing: 2.6, delay: 1.6 },
    ],
  },
  {
    wave: 12,
    title: 'The Iron Tide',
    lesson: 'Paladins shoulder to shoulder behind silver knights. Burst the shields before the chaplains mend them.',
    groups: [
      { type: 'knight', count: 6, spacing: 1.6 },
      { type: 'paladin', count: 2, spacing: 3.2, delay: 1.8 },
      { type: 'crossbowman', count: 3, spacing: 1.6, delay: 1.6 },
      { type: 'cleric', count: 2, spacing: 2.6, delay: 1.6 },
      { type: 'militia', count: 9, spacing: 0.6, delay: 1.6 },
    ],
  },
  {
    wave: 13,
    title: 'Choir of Cinders',
    lesson: 'A fanatical procession of zealots, torchbearers and chaplains. Wide AoE and silences win the night.',
    groups: [
      { type: 'militia', count: 9, spacing: 0.6 },
      { type: 'torchbearer', count: 12, spacing: 0.45, delay: 1.5 },
      { type: 'zealot', count: 6, spacing: 0.75, delay: 1.6 },
      { type: 'witch_hunter', count: 3, spacing: 2.0, delay: 1.6 },
      { type: 'cleric', count: 2, spacing: 2.6, delay: 1.6 },
    ],
  },
  {
    wave: 14,
    title: 'Breaking of Walls',
    lesson: 'Two Siege Rams lead the column. They shrug off stuns — meet them with armor-piercing beams, harpoons and fire.',
    groups: [
      { type: 'battering_ram', count: 2, spacing: 3.2 },
      { type: 'knight', count: 6, spacing: 1.5, delay: 1.7 },
      { type: 'paladin', count: 2, spacing: 3.2, delay: 1.8 },
      { type: 'crossbowman', count: 3, spacing: 1.6, delay: 1.7 },
      { type: 'zealot', count: 5, spacing: 0.8, delay: 1.6 },
    ],
  },
  {
    wave: 15,
    title: 'The Crimson Tribunal',
    lesson: 'BOSS WAVE: Two Grand Inquisitors descend together. Blood Mist, Blood Moon and every cooldown you have — now!',
    groups: [
      { type: 'militia', count: 8, spacing: 0.65 },
      { type: 'inquisitor', count: 1, spacing: 1.0, delay: 2.2 },
      { type: 'knight', count: 5, spacing: 1.6, delay: 1.8 },
      { type: 'cleric', count: 2, spacing: 2.6, delay: 1.6 },
      { type: 'inquisitor', count: 1, spacing: 1.0, delay: 2.6 },
      { type: 'paladin', count: 2, spacing: 3.2, delay: 1.7 },
      { type: 'witch_hunter', count: 3, spacing: 1.9, delay: 1.6 },
      { type: 'torchbearer', count: 10, spacing: 0.45, delay: 1.8 },
    ],
  },
  {
    wave: 16,
    title: 'Storm of Silver',
    lesson: 'Templars in gleaming plate, screened by crossbowmen. Strip their shields while the chaplains still stand.',
    groups: [
      { type: 'paladin', count: 3, spacing: 3.0 },
      { type: 'knight', count: 7, spacing: 1.45, delay: 1.7 },
      { type: 'crossbowman', count: 4, spacing: 1.5, delay: 1.7 },
      { type: 'cleric', count: 2, spacing: 2.6, delay: 1.5 },
      { type: 'zealot', count: 6, spacing: 0.75, delay: 1.6 },
    ],
  },
  {
    wave: 17,
    title: 'The Longest Night',
    lesson: 'An unbroken tide of bodies and steel. Use the terrain, Blood Moon and your ultimates with care.',
    groups: [
      { type: 'militia', count: 11, spacing: 0.55 },
      { type: 'torchbearer', count: 13, spacing: 0.42, delay: 1.6 },
      { type: 'zealot', count: 7, spacing: 0.7, delay: 1.6 },
      { type: 'crossbowman', count: 4, spacing: 1.5, delay: 1.6 },
      { type: 'knight', count: 6, spacing: 1.5, delay: 1.6 },
      { type: 'witch_hunter', count: 3, spacing: 1.9, delay: 1.6 },
      { type: 'cleric', count: 2, spacing: 2.6, delay: 1.6 },
    ],
  },
  {
    wave: 18,
    title: "Titan's March",
    lesson: 'Three Siege Rams and a wall of paladins. Burn them down before they reach the gate!',
    groups: [
      { type: 'battering_ram', count: 2, spacing: 3.0 },
      { type: 'paladin', count: 3, spacing: 3.0, delay: 1.9 },
      { type: 'knight', count: 7, spacing: 1.45, delay: 1.6 },
      { type: 'crossbowman', count: 4, spacing: 1.5, delay: 1.6 },
      { type: 'cleric', count: 2, spacing: 2.6, delay: 1.5 },
      { type: 'zealot', count: 6, spacing: 0.75, delay: 1.6 },
    ],
  },
  {
    wave: 19,
    title: 'Crusade Eternal',
    lesson: 'Veteran champions lead every company. The sky is already turning gold — the Seraph is coming.',
    groups: [
      { type: 'militia', count: 10, spacing: 0.55 },
      { type: 'torchbearer', count: 12, spacing: 0.42, delay: 1.5 },
      { type: 'knight', count: 4, spacing: 1.6, delay: 1.6, variant: 'veteran' },
      { type: 'paladin', count: 2, spacing: 3.0, delay: 1.8, variant: 'veteran' },
      { type: 'crossbowman', count: 4, spacing: 1.5, delay: 1.6 },
      { type: 'witch_hunter', count: 3, spacing: 1.9, delay: 1.5 },
      { type: 'cleric', count: 2, spacing: 2.6, delay: 1.5 },
      { type: 'zealot', count: 6, spacing: 0.75, delay: 1.5 },
      { type: 'battering_ram', count: 1, spacing: 2.8, delay: 2.0 },
    ],
  },
  {
    wave: 20,
    title: 'Daybreak',
    lesson: 'FINAL BOSS WAVE: The Dawnbringer Seraph ignites into Daybreak at half health — flanked by two Grand Inquisitors. Hold the gate until the last light dies.',
    groups: [
      { type: 'militia', count: 8, spacing: 0.65 },
      { type: 'seraph', count: 1, spacing: 1.0, delay: 2.2 },
      { type: 'paladin', count: 2, spacing: 3.2, delay: 2.4 },
      { type: 'cleric', count: 2, spacing: 2.8, delay: 2.0 },
      { type: 'inquisitor', count: 1, spacing: 1.0, delay: 2.8 },
      { type: 'knight', count: 5, spacing: 1.6, delay: 2.0 },
      { type: 'inquisitor', count: 1, spacing: 1.0, delay: 2.8 },
      { type: 'witch_hunter', count: 3, spacing: 1.9, delay: 1.8 },
      { type: 'crossbowman', count: 3, spacing: 1.7, delay: 1.8 },
      { type: 'battering_ram', count: 1, spacing: 2.6, delay: 2.2 },
      { type: 'torchbearer', count: 10, spacing: 0.45, delay: 2.0 },
      { type: 'zealot', count: 5, spacing: 0.75, delay: 2.0 },
    ],
  },
];

export function waveDef(waveNumber: number): WaveDef {
  return WAVES[Math.min(Math.max(waveNumber, 1), WAVES.length) - 1];
}

export function warcampStageForWave(waveNumber: number): WarcampStage {
  if (waveNumber <= 3) return 1;
  if (waveNumber <= 7) return 2;
  return 3;
}

export function warcampStageName(stage: number): string {
  return stage === 1 ? 'Scouting Camp' : stage === 2 ? 'Siege Outpost' : 'Crusade Fortress';
}

export function warcampStageSubtitle(stage: WarcampStage): string {
  if (stage === 1) return 'Canvas tents & a roaring campfire';
  if (stage === 2) return 'Timber palisade, watchtowers & field forge';
  return 'Spiked barricades, war pavilion & holy braziers';
}

/** Total count and type breakdown for a wave (used by HUD badges / hover cards). */
export function waveComposition(waveNumber: number): { type: EnemyType; count: number }[] {
  const def = waveDef(waveNumber);
  const map = new Map<EnemyType, number>();
  for (const g of def.groups) map.set(g.type, (map.get(g.type) ?? 0) + g.count);
  return ENEMY_ORDER.filter((t) => map.has(t)).map((type) => ({ type, count: map.get(type)! }));
}

export function waveTotalCount(waveNumber: number): number {
  return waveDef(waveNumber).groups.reduce((sum, g) => sum + g.count, 0);
}

/**
 * Compress the next wave into at most `maxCount` representative staging
 * figurines, preserving the order in which groups will march.
 */
export function stagingRosterForWave(waveNumber: number, maxCount = 16): EnemyType[] {
  const expanded: EnemyType[] = [];
  for (const g of waveDef(waveNumber).groups) {
    for (let i = 0; i < g.count; i++) expanded.push(g.type);
  }
  if (expanded.length <= maxCount) return expanded;
  const out: EnemyType[] = [];
  let last = -1;
  for (let i = 0; i < maxCount; i++) {
    let idx = Math.round((i * (expanded.length - 1)) / (maxCount - 1));
    if (idx === last) idx = Math.min(expanded.length - 1, idx + 1);
    last = idx;
    out.push(expanded[idx]);
  }
  return out;
}

/** True for enemies whose attacks can be interrupted by Blood Mist / Carrion Flock. */
export function isAuraEnemy(type: EnemyType): boolean {
  return AURA_ENEMIES.includes(type);
}

/** True for full bosses (Inquisitor, Dawnbringer Seraph). */
export function isBossEnemy(type: EnemyType): boolean {
  return ENEMIES[type].boss === true;
}

/** True for minibosses (Crusader Marshal). */
export function isMinibossEnemy(type: EnemyType): boolean {
  return ENEMIES[type].miniboss === true;
}

/** True for enemies that count as "armored or disruptor" for bonus damage. */
export function isBonusVulnerable(type: EnemyType): boolean {
  return ENEMIES[type].armor >= 4 || AURA_ENEMIES.includes(type) || type === 'paladin' || type === 'battering_ram' || type === 'inquisitor' || type === 'crusader' || type === 'seraph';
}
