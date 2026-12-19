import { MAP_ORDER } from '../data/maps';
import { clampSliders, STANDARD_SLIDERS } from '../data/difficulty';
import { SKILL_NODE_MAP, computeMetaBonuses, skillBlockReason, skillRank } from '../data/meta';
import type {
  DifficultyId,
  DifficultySliders,
  MapId,
  MatchStats,
  MetaBonuses,
  ResolvedDifficulty,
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
  };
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
  };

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
