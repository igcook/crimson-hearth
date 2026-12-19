import type { DifficultyId, DifficultySliders, ResolvedDifficulty } from '../types';

/** Slider bounds used by the custom difficulty editor & clamping. */
export const SLIDER_BOUNDS = {
  hpMul: { min: 0.55, max: 2.6, step: 0.05, label: 'Enemy Vitality', low: 'Frail', high: 'Colossal' },
  speedMul: { min: 0.8, max: 1.5, step: 0.02, label: 'Enemy March Speed', low: 'Strolling', high: 'Breakneck' },
  densityMul: { min: 0.7, max: 1.7, step: 0.05, label: 'Horde Density', low: 'Sparse', high: 'Endless Tide' },
  armorBonus: { min: -2, max: 8, step: 1, label: 'Bonus Silver Armor', low: 'Padded', high: 'Plated' },
  eliteChance: { min: 0, max: 0.5, step: 0.01, label: 'Elite Champion Chance', low: 'None', high: 'Half the Host' },
  startBloodMul: { min: 0.5, max: 2.0, step: 0.05, label: 'Starting Blood', low: 'Beggarly', high: 'Vast Coffers' },
  gateHpMul: { min: 0.5, max: 1.6, step: 0.05, label: 'Gate Fortitude', low: 'Rotten', high: 'Impenetrable' },
  bloodRewardMul: { min: 0.7, max: 1.5, step: 0.05, label: 'Blood Harvest', low: 'Thin', high: 'Bountiful' },
  prepTime: { min: 5, max: 20, step: 1, label: 'Preparation Time', low: 'Barely a Breath', high: 'Generous' },
} as const;

export type SliderKey = keyof DifficultySliders;
export const SLIDER_ORDER: SliderKey[] = [
  'hpMul',
  'speedMul',
  'densityMul',
  'armorBonus',
  'eliteChance',
  'startBloodMul',
  'gateHpMul',
  'bloodRewardMul',
  'prepTime',
];

export const STANDARD_SLIDERS: DifficultySliders = {
  hpMul: 1,
  speedMul: 1,
  densityMul: 1,
  armorBonus: 0,
  eliteChance: 0.03,
  startBloodMul: 1,
  gateHpMul: 1,
  bloodRewardMul: 1,
  prepTime: 15,
};

export interface DifficultyPresetDef {
  id: Exclude<DifficultyId, 'custom'>;
  name: string;
  tagline: string;
  description: string;
  accent: string;
  rewardMul: number;
  sliders: DifficultySliders;
}

export const DIFFICULTY_PRESETS: Record<Exclude<DifficultyId, 'custom'>, DifficultyPresetDef> = {
  story: {
    id: 'story',
    name: 'Story',
    tagline: 'Cozy candlelit defense',
    description: 'Gentler hordes, a sturdier gate and generous Blood. For enjoying the diorama and the power fantasy.',
    accent: '#FFB347',
    rewardMul: 0.6,
    sliders: {
      hpMul: 0.75,
      speedMul: 0.92,
      densityMul: 0.85,
      armorBonus: -1,
      eliteChance: 0,
      startBloodMul: 1.35,
      gateHpMul: 1.25,
      bloodRewardMul: 1.15,
      prepTime: 18,
    },
  },
  normal: {
    id: 'normal',
    name: 'Nightfall',
    tagline: 'The intended crimson ballet',
    description: 'The tuned Crimson Hearth experience. Smart tower mixes and well-timed spells carry the night.',
    accent: '#FF1E42',
    rewardMul: 1.0,
    sliders: { ...STANDARD_SLIDERS },
  },
  veteran: {
    id: 'veteran',
    name: 'Veteran',
    tagline: 'Grizzled crusaders',
    description: 'Tougher, faster, better-armored humans with elite champions in the ranks. Rewards +60% Essence.',
    accent: '#FFD166',
    rewardMul: 1.6,
    sliders: {
      hpMul: 1.3,
      speedMul: 1.06,
      densityMul: 1.15,
      armorBonus: 1,
      eliteChance: 0.12,
      startBloodMul: 0.95,
      gateHpMul: 0.9,
      bloodRewardMul: 0.95,
      prepTime: 12,
    },
  },
  nightmare: {
    id: 'nightmare',
    name: 'Nightmare',
    tagline: 'They came prepared',
    description: 'A crusade of elites, plated saints and relentless pace. Only mastered covenants survive. Rewards +140% Essence.',
    accent: '#A832FF',
    rewardMul: 2.4,
    sliders: {
      hpMul: 1.7,
      speedMul: 1.12,
      densityMul: 1.32,
      armorBonus: 3,
      eliteChance: 0.25,
      startBloodMul: 0.9,
      gateHpMul: 0.8,
      bloodRewardMul: 0.9,
      prepTime: 10,
    },
  },
};

export const DIFFICULTY_ORDER: DifficultyId[] = ['story', 'normal', 'veteran', 'nightmare', 'custom'];

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function roundSlider(key: SliderKey, v: number): number {
  const b = SLIDER_BOUNDS[key];
  const snapped = Math.round((v - b.min) / b.step) * b.step + b.min;
  const decimals = b.step < 0.05 ? 2 : b.step < 1 ? 2 : 0;
  return Number(clamp(snapped, b.min, b.max).toFixed(decimals));
}

export function clampSliders(s: Partial<DifficultySliders> | undefined | null): DifficultySliders {
  const merged: DifficultySliders = { ...STANDARD_SLIDERS, ...(s ?? {}) };
  const out = {} as DifficultySliders;
  for (const key of SLIDER_ORDER) {
    const b = SLIDER_BOUNDS[key];
    const raw = Number.isFinite(merged[key]) ? merged[key] : STANDARD_SLIDERS[key];
    out[key] = key === 'prepTime' ? Math.round(clamp(raw, b.min, b.max)) : key === 'armorBonus' ? Math.round(clamp(raw, b.min, b.max)) : clamp(raw, b.min, b.max);
  }
  return out;
}

/** Essence reward multiplier derived from arbitrary slider values. */
export function rewardMultiplierForSliders(s: DifficultySliders): number {
  const c = clampSliders(s);
  const raw =
    Math.pow(c.hpMul, 1.15) *
    Math.pow(c.speedMul, 1.4) *
    Math.pow(c.densityMul, 1.25) *
    (1 + c.armorBonus * 0.05) *
    (1 + c.eliteChance * 1.2) *
    Math.pow(c.gateHpMul, 0.85) *
    Math.pow(1 / c.startBloodMul, 0.4) *
    Math.pow(1 / c.bloodRewardMul, 0.3) *
    Math.pow(15 / c.prepTime, 0.25);
  return Math.round(clamp(raw, 0.3, 4.5) * 100) / 100;
}

export function resolveDifficulty(id: DifficultyId, custom?: Partial<DifficultySliders> | null): ResolvedDifficulty {
  if (id === 'custom') {
    const mods = clampSliders(custom);
    return {
      id: 'custom',
      name: 'Custom Night',
      accent: '#5CFFB0',
      mods,
      rewardMul: rewardMultiplierForSliders(mods),
    };
  }
  const preset = DIFFICULTY_PRESETS[id] ?? DIFFICULTY_PRESETS.normal;
  return {
    id: preset.id,
    name: preset.name,
    accent: preset.accent,
    mods: { ...preset.sliders },
    rewardMul: preset.rewardMul,
  };
}

/** Compact 3-letter rating label for the slider value (UI sugar). */
export function difficultyRating(id: DifficultyId): string {
  switch (id) {
    case 'story':
      return 'Relaxed';
    case 'normal':
      return 'Balanced';
    case 'veteran':
      return 'Hard';
    case 'nightmare':
      return 'Brutal';
    default:
      return 'Custom';
  }
}
