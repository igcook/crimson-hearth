import { MAP_ORDER } from '../data/maps';
import { clampSliders, STANDARD_SLIDERS } from '../data/difficulty';
import { SKILL_NODE_MAP, SPELL_UNLOCK_COSTS, computeMetaBonuses, skillBlockReason, skillRank } from '../data/meta';
import { DEFAULT_SPELL_LOADOUT, SPELL_ORDER, SPELL_SLOT_COUNT, STARTER_SPELLS } from '../data/balance';
import type {
  DifficultyId,
  DifficultySliders,
  MapId,
  MatchStats,
  MetaBonuses,
  ResolvedDifficulty,
  SpellId,
} from '../types';

const PROFILE_KEY = 'crimson-hearth-profile-v2';
const LEGACY_PROGRESS_KEY = 'crimson-hearth-progress-v1';
export const PROFILE_VERSION = 2;

export interface MapRecord {
  cleared: boolean;
  /** Difficulty presets on which this map has been conquered. */
  clearedDifficulties: DifficultyId[];
  runs: number;
  wins: number;
  bestWave: number;
  bestGateHp: number;
  bestEssence: number;
  fastestVictorySeconds: number | null;
}

export interface GameSettings {
  sfxVolume: number;
  musicVolume: number;
  shake: boolean;
  damageNumbers: boolean;
  showRangeOnSelect: boolean;
}

export interface Profile {
  version: number;
  essence: number;
  totalEssenceEarned: number;
  skills: Record<string, number>;
  difficultyId: DifficultyId;
  customSliders: DifficultySliders;
  records: Partial<Record<MapId, MapRecord>>;
  settings: GameSettings;
  selectedMapId: MapId;
  /** Spells permanently unlocked in the Codex Grimoire (always includes the 4 starters). */
  unlockedSpells: SpellId[];
  /** The 4 equipped spell slots, in slot 1..4 order. */
  spellSlots: SpellId[];
}

export const DEFAULT_SETTINGS: GameSettings = {
  sfxVolume: 0.7,
  musicVolume: 0.55,
  shake: true,
  damageNumbers: true,
  showRangeOnSelect: true,
};

export function defaultProfile(): Profile {
  return {
    version: PROFILE_VERSION,
    essence: 0,
    totalEssenceEarned: 0,
    skills: {},
    difficultyId: 'normal',
    customSliders: { ...STANDARD_SLIDERS },
    records: {},
    settings: { ...DEFAULT_SETTINGS },
    selectedMapId: 'lantern_hollow',
    unlockedSpells: [...STARTER_SPELLS],
    spellSlots: [...DEFAULT_SPELL_LOADOUT],
  };
}

/**
 * Sanitise a 4-slot loadout: keep only owned, unique spells in their given
 * order, then backfill any empty slots from other owned spells in canonical order.
 */
export function normalizeLoadout(
  slots: readonly SpellId[] | undefined | null,
  unlocked: readonly SpellId[],
): SpellId[] {
  const owned = new Set<SpellId>(unlocked);
  for (const s of STARTER_SPELLS) owned.add(s);
  const out: SpellId[] = [];
  for (const s of slots ?? []) {
    if (owned.has(s) && !out.includes(s) && out.length < SPELL_SLOT_COUNT) out.push(s);
  }
  for (const s of SPELL_ORDER) {
    if (out.length >= SPELL_SLOT_COUNT) break;
    if (owned.has(s) && !out.includes(s)) out.push(s);
  }
  return out;
}

/** True if the spell can be placed in a slot right now (starter or unlocked). */
export function isSpellUnlocked(profile: Profile, spell: SpellId): boolean {
  return STARTER_SPELLS.includes(spell) || profile.unlockedSpells.includes(spell);
}

/** Essence cost to unlock a forbidden spell, or null when it is not purchasable. */
export function spellUnlockCostFor(profile: Profile, spell: SpellId): number | null {
  if (isSpellUnlocked(profile, spell)) return null;
  return SPELL_UNLOCK_COSTS[spell] ?? null;
}

/** Buy a permanent forbidden-spell unlock with Essence. Saves on success. */
export function purchaseSpellUnlock(profile: Profile, spell: SpellId): boolean {
  if (isSpellUnlocked(profile, spell)) return false;
  const cost = SPELL_UNLOCK_COSTS[spell];
  if (!cost || profile.essence < cost) return false;
  profile.essence -= cost;
  if (!profile.unlockedSpells.includes(spell)) profile.unlockedSpells.push(spell);
  profile.unlockedSpells = SPELL_ORDER.filter((s) => profile.unlockedSpells.includes(s));
  saveProfile(profile);
  return true;
}

/**
 * Equip an unlocked spell into one of the 4 slots (0-based). If the spell is
 * already equipped in another slot, the two slots swap contents. The replaced
 * spell stays unlocked in the Grimoire collection. Saves on success.
 */
export function assignSpellSlot(profile: Profile, slotIndex: number, spell: SpellId): boolean {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= SPELL_SLOT_COUNT) return false;
  if (!isSpellUnlocked(profile, spell)) return false;
  const slots = normalizeLoadout(profile.spellSlots, profile.unlockedSpells);
  const existing = slots.indexOf(spell);
  if (existing === slotIndex) return false;
  if (existing >= 0) {
    slots[existing] = slots[slotIndex];
  }
  slots[slotIndex] = spell;
  profile.spellSlots = slots;
  saveProfile(profile);
  return true;
}

/** Effective 4-slot loadout for starting a run. */
export function loadoutForProfile(profile: Profile): SpellId[] {
  return normalizeLoadout(profile.spellSlots, profile.unlockedSpells).slice(0, SPELL_SLOT_COUNT);
}

function emptyRecord(): MapRecord {
  return {
    cleared: false,
    clearedDifficulties: [],
    runs: 0,
    wins: 0,
    bestWave: 0,
    bestGateHp: 0,
    bestEssence: 0,
    fastestVictorySeconds: null,
  };
}

function readLegacyProgress(): Partial<Record<MapId, boolean>> {
  try {
    const raw = window.localStorage.getItem(LEGACY_PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') return parsed as Partial<Record<MapId, boolean>>;
  } catch {
    /* localStorage unavailable */
  }
  return {};
}

/** Load the persistent profile (migrating legacy completion flags if present). */
export function loadProfile(): Profile {
  const base = defaultProfile();
  let parsed: Partial<Profile> | null = null;
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (raw) parsed = JSON.parse(raw) as Partial<Profile>;
  } catch {
    parsed = null;
  }
  if (!parsed || typeof parsed !== 'object') {
    // First run on v2: migrate legacy map completion into records.
    const legacy = readLegacyProgress();
    for (const id of MAP_ORDER) {
      if (legacy[id]) {
        const rec = emptyRecord();
        rec.cleared = true;
        rec.wins = 1;
        rec.runs = 1;
        rec.bestWave = 10;
        rec.clearedDifficulties = ['normal'];
        base.records[id] = rec;
      }
    }
    return base;
  }

  const profile: Profile = {
    version: PROFILE_VERSION,
    essence: Number.isFinite(parsed.essence) ? Math.max(0, Math.floor(parsed.essence as number)) : 0,
    totalEssenceEarned: Number.isFinite(parsed.totalEssenceEarned) ? Math.max(0, Math.floor(parsed.totalEssenceEarned as number)) : 0,
    skills: {},
    difficultyId: parsed.difficultyId ?? 'normal',
    customSliders: clampSliders(parsed.customSliders ?? undefined),
    records: {},
    settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
    selectedMapId: parsed.selectedMapId && MAP_ORDER.includes(parsed.selectedMapId as MapId) ? parsed.selectedMapId : 'lantern_hollow',
    unlockedSpells: [...STARTER_SPELLS],
    spellSlots: [...DEFAULT_SPELL_LOADOUT],
  };

  {
    const owned = new Set<SpellId>(STARTER_SPELLS);
    if (Array.isArray(parsed.unlockedSpells)) {
      for (const s of parsed.unlockedSpells) {
        if (typeof s === 'string' && (SPELL_ORDER as string[]).includes(s)) owned.add(s as SpellId);
      }
    }
    profile.unlockedSpells = SPELL_ORDER.filter((s) => owned.has(s));
    const rawSlots = Array.isArray(parsed.spellSlots)
      ? (parsed.spellSlots as unknown[]).filter((s): s is SpellId => typeof s === 'string' && (SPELL_ORDER as string[]).includes(s))
      : undefined;
    profile.spellSlots = normalizeLoadout(rawSlots, profile.unlockedSpells);
  }

  if (parsed.skills && typeof parsed.skills === 'object') {
    for (const id of Object.keys(parsed.skills)) {
      const def = SKILL_NODE_MAP[id];
      if (!def) continue;
      const rank = Math.max(0, Math.min(def.maxRank, Math.floor(Number(parsed.skills[id]) || 0)));
      if (rank > 0) profile.skills[id] = rank;
    }
  }
  if (parsed.records && typeof parsed.records === 'object') {
    for (const id of MAP_ORDER) {
      const rec = (parsed.records as Partial<Record<MapId, Partial<MapRecord>>>)[id];
      if (!rec) continue;
      profile.records[id] = {
        ...emptyRecord(),
        ...rec,
        clearedDifficulties: Array.isArray(rec.clearedDifficulties) ? rec.clearedDifficulties.filter((d): d is DifficultyId => typeof d === 'string') : [],
      };
    }
  }
  profile.settings.sfxVolume = Math.min(1, Math.max(0, Number(profile.settings.sfxVolume) || 0));
  profile.settings.musicVolume = Math.min(1, Math.max(0, Number(profile.settings.musicVolume) || 0));
  return profile;
}

export function saveProfile(profile: Profile): void {
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    /* persistence may be unavailable */
  }
}

export function resetProfile(): Profile {
  const fresh = defaultProfile();
  saveProfile(fresh);
  return fresh;
}

export function getSkillRank(profile: Profile, nodeId: string): number {
  return skillRank(profile.skills, nodeId);
}

/** Attempt to buy one rank of a skill node. Returns true when purchased. */
export function purchaseSkill(profile: Profile, nodeId: string): boolean {
  const def = SKILL_NODE_MAP[nodeId];
  if (!def) return false;
  const rank = skillRank(profile.skills, nodeId);
  const reason = skillBlockReason(profile.skills, profile.essence, nodeId);
  if (reason) return false;
  const cost = def.costs[rank];
  profile.essence -= cost;
  profile.skills[nodeId] = rank + 1;
  saveProfile(profile);
  return true;
}

export function bonusesForProfile(profile: Profile): MetaBonuses {
  return computeMetaBonuses(profile.skills);
}

export function getMapRecord(profile: Profile, mapId: MapId): MapRecord | undefined {
  return profile.records[mapId];
}

/** Map unlock rules: the first three are always open; later maps need prior clears. */
export function isMapUnlocked(profile: Profile, mapId: MapId): boolean {
  if (mapId === 'lantern_hollow' || mapId === 'sunken_bridge' || mapId === 'moonlit_crossroads') return true;
  const anyCleared = MAP_ORDER.some((id) => profile.records[id]?.cleared);
  if (mapId === 'emberfall_quarry') return anyCleared;
  if (mapId === 'drowned_abbey') return !!profile.records.emberfall_quarry?.cleared;
  return false;
}

export function mapUnlockHint(mapId: MapId): string {
  if (mapId === 'emberfall_quarry') return 'Conquer any earlier battlefield to unlock.';
  if (mapId === 'drowned_abbey') return 'Conquer Emberfall Quarry to unlock.';
  return '';
}

export interface RunRecordInput {
  mapId: MapId;
  result: 'victory' | 'defeat';
  stats: MatchStats;
  gateHp: number;
  difficulty: ResolvedDifficulty;
  essence: number;
}

/** Persist a finished run: awards essence, updates records and saves. */
export function recordRun(profile: Profile, input: RunRecordInput): MapRecord {
  const prev = profile.records[input.mapId] ?? emptyRecord();
  const next: MapRecord = {
    ...prev,
    runs: prev.runs + 1,
    wins: prev.wins + (input.result === 'victory' ? 1 : 0),
    bestWave: Math.max(prev.bestWave, input.stats.wavesCleared),
    bestGateHp: Math.max(prev.bestGateHp, input.result === 'victory' ? Math.round(input.gateHp) : 0),
    bestEssence: Math.max(prev.bestEssence, input.essence),
    cleared: prev.cleared || input.result === 'victory',
    clearedDifficulties: [...prev.clearedDifficulties],
    fastestVictorySeconds: prev.fastestVictorySeconds,
  };
  if (input.result === 'victory') {
    if (!next.clearedDifficulties.includes(input.difficulty.id)) next.clearedDifficulties.push(input.difficulty.id);
    if (next.fastestVictorySeconds === null || input.stats.timePlayed < next.fastestVictorySeconds) {
      next.fastestVictorySeconds = Math.round(input.stats.timePlayed * 10) / 10;
    }
  }
  profile.records[input.mapId] = next;
  profile.essence += input.essence;
  profile.totalEssenceEarned += input.essence;
  profile.selectedMapId = input.mapId;
  saveProfile(profile);
  return next;
}
