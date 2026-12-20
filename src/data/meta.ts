import { ZERO_META_BONUSES, type MetaBonuses, type ResolvedDifficulty, type MatchStats, type SpellId } from '../types';
import { SPELL_ORDER, SPELLS, STARTER_SPELLS, UNLOCKABLE_SPELLS } from './balance';

/* ------------------------------------------------------------------ */
/* The Codex Sanguinis — permanent skill tree                          */
/* ------------------------------------------------------------------ */

export type SkillBranchId = 'warlord' | 'sanguine' | 'covenant';

export interface SkillBranchDef {
  id: SkillBranchId;
  name: string;
  title: string;
  blurb: string;
  accent: string;
  icon: string;
}

export const SKILL_BRANCHES: SkillBranchDef[] = [
  {
    id: 'warlord',
    name: 'Warlord',
    title: 'Path of the Warlord',
    blurb: 'Sharpen fang and bolt. Every rank makes your towers hit harder, faster and farther.',
    accent: '#FF1E42',
    icon: 'spire',
  },
  {
    id: 'sanguine',
    name: 'Sanguine',
    title: 'Path of the Harvest',
    blurb: 'Rivers of Blood flow to those who invest wisely. Boost income, discounts and starting coffers.',
    accent: '#FFD166',
    icon: 'blood',
  },
  {
    id: 'covenant',
    name: 'Covenant',
    title: 'Path of the Covenant',
    blurb: 'Ancient pacts ward the village gate and hasten your battle spells.',
    accent: '#A832FF',
    icon: 'mist',
  },
];

export interface SkillNodeDef {
  id: string;
  branch: SkillBranchId;
  /** Row 0..4 (top to bottom). */
  tier: number;
  /** Column offset within the branch: -1 (left), 0 (centre), 1 (right). */
  col: -1 | 0 | 1;
  name: string;
  icon: string;
  maxRank: number;
  /** Essence cost for rank 1, 2, 3 … */
  costs: number[];
  /** Prerequisite node ids (each must have at least `requiresRank` ranks). */
  requires: { id: string; rank: number }[];
  /** Human readable per-rank effect, e.g. "+4% tower damage". */
  perRank: string;
  description: string;
  /** Effect added per purchased rank. */
  effect: Partial<MetaBonuses>;
}

export const SKILL_NODES: SkillNodeDef[] = [
  /* ------------------------- WARLORD ------------------------- */
  {
    id: 'w_dmg',
    branch: 'warlord',
    tier: 0,
    col: 0,
    name: 'Bloodedge',
    icon: 'spire',
    maxRank: 3,
    costs: [30, 55, 95],
    requires: [],
    perRank: '+4% tower damage',
    description: 'Every vampire bolt, blade and flame bites a little deeper.',
    effect: { towerDamage: 0.04 },
  },
  {
    id: 'w_rate',
    branch: 'warlord',
    tier: 1,
    col: -1,
    name: 'Frenzy',
    icon: 'bats',
    maxRank: 3,
    costs: [45, 80, 130],
    requires: [{ id: 'w_dmg', rank: 1 }],
    perRank: '+4% tower attack speed',
    description: 'The hunger quickens. Towers fire, channel and pulse faster.',
    effect: { towerFireRate: 0.04 },
  },
  {
    id: 'w_range',
    branch: 'warlord',
    tier: 1,
    col: 1,
    name: 'Hawkeye',
    icon: 'range',
    maxRank: 2,
    costs: [40, 85],
    requires: [{ id: 'w_dmg', rank: 1 }],
    perRank: '+5% tower range',
    description: 'Night eyes see farther down the cobbles.',
    effect: { towerRange: 0.05 },
  },
  {
    id: 'w_crit',
    branch: 'warlord',
    tier: 2,
    col: 0,
    name: 'Cruel Precision',
    icon: 'execute',
    maxRank: 3,
    costs: [60, 105, 160],
    requires: [{ id: 'w_rate', rank: 1 }],
    perRank: '+5% critical strike chance',
    description: 'Critical hits deal 1.6× damage (flames and beams crit per tick).',
    effect: { critChance: 0.05 },
  },
  {
    id: 'w_ap',
    branch: 'warlord',
    tier: 3,
    col: 0,
    name: 'Sunder',
    icon: 'impale',
    maxRank: 2,
    costs: [110, 170],
    requires: [
      { id: 'w_crit', rank: 1 },
      { id: 'w_range', rank: 1 },
    ],
    perRank: 'Ignore 1 Silver armor on every tower hit',
    description: 'Silver plate means nothing when every strike slips between the seams.',
    effect: { armorPierce: 1 },
  },
  {
    id: 'w_ascend',
    branch: 'warlord',
    tier: 4,
    col: 0,
    name: "Warlord's Ascension",
    icon: 'trophy',
    maxRank: 2,
    costs: [220, 320],
    requires: [{ id: 'w_ap', rank: 1 }],
    perRank: '-6% upgrade cost, +5% damage, +3% attack speed',
    description: "A true warlord's arsenal bends to your will.",
    effect: { upgradeDiscount: 0.06, towerDamage: 0.05, towerFireRate: 0.03 },
  },

  /* ------------------------- SANGUINE ------------------------ */
  {
    id: 's_start',
    branch: 'sanguine',
    tier: 0,
    col: 0,
    name: 'Old Money',
    icon: 'blood',
    maxRank: 3,
    costs: [25, 50, 85],
    requires: [],
    perRank: '+15 starting Blood',
    description: 'Ancient coffers buried beneath the village begin every night richer.',
    effect: { startBlood: 15 },
  },
  {
    id: 's_kill',
    branch: 'sanguine',
    tier: 1,
    col: -1,
    name: 'Exsanguinate',
    icon: 'skull',
    maxRank: 3,
    costs: [40, 75, 120],
    requires: [{ id: 's_start', rank: 1 }],
    perRank: '+5% Blood from kills',
    description: 'Drain every last drop from the fallen.',
    effect: { killBlood: 0.05 },
  },
  {
    id: 's_civic',
    branch: 'sanguine',
    tier: 1,
    col: 1,
    name: 'Patron of the Arts',
    icon: 'winery',
    maxRank: 2,
    costs: [40, 80],
    requires: [{ id: 's_start', rank: 1 }],
    perRank: '-6% civic building cost',
    description: 'The village masons work for less when the Count pays in advance.',
    effect: { civicDiscount: 0.06 },
  },
  {
    id: 's_income',
    branch: 'sanguine',
    tier: 2,
    col: 0,
    name: 'Bountiful Harvest',
    icon: 'coin',
    maxRank: 3,
    costs: [55, 95, 150],
    requires: [{ id: 's_kill', rank: 1 }],
    perRank: '+10% civic building income',
    description: 'Wineries, apothecaries and belfries pay out more Blood each wave.',
    effect: { civicIncome: 0.1 },
  },
  {
    id: 's_build',
    branch: 'sanguine',
    tier: 3,
    col: 0,
    name: 'Master Architect',
    icon: 'spire',
    maxRank: 2,
    costs: [110, 170],
    requires: [{ id: 's_income', rank: 1 }],
    perRank: '-4% build cost, -3% upgrade cost, +3% sell refund',
    description: 'Clever foundations and salvage rights make every Blood stretch further.',
    effect: { buildDiscount: 0.04, upgradeDiscount: 0.03, sellRateBonus: 0.03 },
  },
  {
    id: 's_dynasty',
    branch: 'sanguine',
    tier: 4,
    col: 0,
    name: 'Crimson Dynasty',
    icon: 'trophy',
    maxRank: 2,
    costs: [220, 320],
    requires: [{ id: 's_build', rank: 1 }],
    perRank: '+10% kill Blood, +10% civic income, +30 starting Blood',
    description: 'Your dynasty endures — and every corner of the village prospers.',
    effect: { killBlood: 0.1, civicIncome: 0.1, startBlood: 30 },
  },

  /* ------------------------- COVENANT ------------------------ */
  {
    id: 'c_gate',
    branch: 'covenant',
    tier: 0,
    col: 0,
    name: 'Warded Gate',
    icon: 'gate',
    maxRank: 3,
    costs: [30, 55, 95],
    requires: [],
    perRank: '+3 maximum Gate HP',
    description: 'Runes carved into the gatehouse threshold harden the oak and iron.',
    effect: { gateMaxHp: 3 },
  },
  {
    id: 'c_repair',
    branch: 'covenant',
    tier: 1,
    col: -1,
    name: 'Mending Masonry',
    icon: 'heart',
    maxRank: 2,
    costs: [45, 85],
    requires: [{ id: 'c_gate', rank: 1 }],
    perRank: '+1 Gate HP repaired after each wave',
    description: 'Gargoyles and village masons patch the gate between assaults.',
    effect: { gateRepair: 1 },
  },
  {
    id: 'c_haste',
    branch: 'covenant',
    tier: 1,
    col: 1,
    name: 'Quickened Blood',
    icon: 'clock',
    maxRank: 3,
    costs: [40, 75, 125],
    requires: [{ id: 'c_gate', rank: 1 }],
    perRank: '-5% active spell cooldowns',
    description: 'Your veins hum with borrowed time. Spells return sooner.',
    effect: { spellHaste: 0.05 },
  },
  {
    id: 'c_power',
    branch: 'covenant',
    tier: 2,
    col: 0,
    name: 'Nightfall Mastery',
    icon: 'swoop',
    maxRank: 3,
    costs: [60, 100, 155],
    requires: [{ id: 'c_haste', rank: 1 }],
    perRank: '+8% spell power',
    description: 'Increases spell damage, radius, slow intensity and buff duration.',
    effect: { spellPower: 0.08 },
  },
  {
    id: 'c_moon',
    branch: 'covenant',
    tier: 3,
    col: 0,
    name: 'Blood Moon Rite',
    icon: 'moon',
    maxRank: 2,
    costs: [110, 170],
    requires: [{ id: 'c_power', rank: 1 }],
    perRank: '+2s Blood Moon duration, +2.5% execute threshold',
    description: 'The crimson moon lingers, and Crimson Swoop claims the wounded sooner.',
    effect: { bloodMoonDuration: 2, executeThreshold: 0.025 },
  },
  {
    id: 'c_sovereign',
    branch: 'covenant',
    tier: 4,
    col: 0,
    name: 'Night Sovereign',
    icon: 'trophy',
    maxRank: 2,
    costs: [220, 320],
    requires: [
      { id: 'c_moon', rank: 1 },
      { id: 'c_repair', rank: 1 },
    ],
    perRank: '+12% spell power, -8% spell cooldowns, +10% Essence gain',
    description: 'The night itself answers when you call.',
    effect: { spellPower: 0.12, spellHaste: 0.08, essenceGain: 0.1 },
  },
];

/* ------------------------------------------------------------------ */
/* Forbidden Grimoire — unlockable spells (very expensive, permanent)  */
/* ------------------------------------------------------------------ */

/** One-time Essence cost to unlock each forbidden spell in the Codex Sanguinis. */
export const SPELL_UNLOCK_COSTS: Partial<Record<SpellId, number>> = {
  flock: 450,
  meteor: 600,
  pact: 500,
  veil: 650,
};

export interface GrimoireSpellDef {
  id: SpellId;
  name: string;
  icon: string;
  accent: string;
  /** Essence cost for a one-time unlock, or null for starter spells. */
  cost: number | null;
  starter: boolean;
  description: string;
  cooldown: number;
}

const SPELL_ICONS: Record<SpellId, string> = {
  mist: 'mist',
  swoop: 'swoop',
  nova: 'nova',
  bloodmoon: 'bloodmoon',
  flock: 'flock',
  meteor: 'meteor',
  pact: 'pact',
  veil: 'veil',
};

/** All 8 spells in canonical order with unlock metadata for the Codex UI. */
export const GRIMOIRE_SPELLS: GrimoireSpellDef[] = SPELL_ORDER.map((id) => ({
  id,
  name: SPELLS[id].name,
  icon: SPELL_ICONS[id],
  accent: SPELLS[id].accent,
  cost: SPELL_UNLOCK_COSTS[id] ?? null,
  starter: STARTER_SPELLS.includes(id),
  description: SPELLS[id].description,
  cooldown: SPELLS[id].cooldown,
}));

/** Essence cost to unlock a spell, or null if it is a starter / already free. */
export function spellUnlockCost(spell: SpellId): number | null {
  return SPELL_UNLOCK_COSTS[spell] ?? null;
}

/** True when the spell is one of the 4 forbidden spells bought in the Codex. */
export function isForbiddenSpell(spell: SpellId): boolean {
  return UNLOCKABLE_SPELLS.includes(spell);
}

export const SKILL_NODE_MAP: Record<string, SkillNodeDef> = Object.fromEntries(SKILL_NODES.map((n) => [n.id, n]));

export function skillNodesForBranch(branch: SkillBranchId): SkillNodeDef[] {
  return SKILL_NODES.filter((n) => n.branch === branch);
}

export function skillRank(skills: Record<string, number>, nodeId: string): number {
  const def = SKILL_NODE_MAP[nodeId];
  if (!def) return 0;
  const r = skills[nodeId] ?? 0;
  return Math.max(0, Math.min(def.maxRank, Math.floor(r)));
}

/** Why a node cannot be purchased right now ('' when purchasable). */
export function skillBlockReason(skills: Record<string, number>, essence: number, nodeId: string): string {
  const def = SKILL_NODE_MAP[nodeId];
  if (!def) return 'Unknown talent.';
  const rank = skillRank(skills, nodeId);
  if (rank >= def.maxRank) return 'Mastered.';
  for (const req of def.requires) {
    if (skillRank(skills, req.id) < req.rank) {
      return `Requires ${SKILL_NODE_MAP[req.id]?.name ?? req.id}.`;
    }
  }
  const cost = def.costs[rank];
  if (essence < cost) return `Need ${cost} Essence.`;
  return '';
}

export function skillCostAtRank(nodeId: string, currentRank: number): number | null {
  const def = SKILL_NODE_MAP[nodeId];
  if (!def || currentRank >= def.maxRank) return null;
  return def.costs[Math.max(0, currentRank)];
}

/** Aggregate every purchased skill rank into flat run bonuses. */
export function computeMetaBonuses(skills: Record<string, number> | undefined | null): MetaBonuses {
  const out: MetaBonuses = { ...ZERO_META_BONUSES };
  if (!skills) return out;
  for (const node of SKILL_NODES) {
    const rank = skillRank(skills, node.id);
    if (rank <= 0) continue;
    for (const key of Object.keys(node.effect) as (keyof MetaBonuses)[]) {
      const per = node.effect[key];
      if (per === undefined) continue;
      out[key] += per * rank;
    }
  }
  // Cap crit chance sanely; cooldown & discounts cannot remove the full cost.
  out.critChance = Math.min(0.6, out.critChance);
  out.spellHaste = Math.min(0.6, out.spellHaste);
  out.upgradeDiscount = Math.min(0.5, out.upgradeDiscount);
  out.buildDiscount = Math.min(0.4, out.buildDiscount);
  out.civicDiscount = Math.min(0.4, out.civicDiscount);
  out.sellRateBonus = Math.min(0.2, out.sellRateBonus);
  out.armorPierce = Math.min(8, out.armorPierce);
  return out;
}

/** Total Essence sunk into the skill tree so far. */
export function totalEssenceInvested(skills: Record<string, number>): number {
  let total = 0;
  for (const node of SKILL_NODES) {
    const rank = skillRank(skills, node.id);
    for (let i = 0; i < rank; i++) total += node.costs[i] ?? 0;
  }
  return total;
}

/**
 * Essence earned for finishing (or failing) a run. Scales with waves cleared,
 * kills, difficulty and the Night Sovereign essence bonus.
 */
export function computeEssenceReward(
  result: 'victory' | 'defeat',
  stats: Pick<MatchStats, 'wavesCleared' | 'kills' | 'executions' | 'bossesKilled' | 'elitesKilled'>,
  difficulty: Pick<ResolvedDifficulty, 'rewardMul'>,
  meta: Pick<MetaBonuses, 'essenceGain'>,
  gateHp = 0,
  gateMaxHp = 20,
): number {
  let base = stats.wavesCleared * 7 + stats.kills * 0.3 + stats.executions * 1.2 + stats.bossesKilled * 25 + stats.elitesKilled * 1.5;
  if (result === 'victory') {
    const gateFrac = gateMaxHp > 0 ? Math.max(0, Math.min(1, gateHp / gateMaxHp)) : 0;
    base += 45 + gateFrac * 35;
  }
  const total = base * difficulty.rewardMul * (1 + (meta.essenceGain ?? 0));
  return Math.max(1, Math.round(total));
}
