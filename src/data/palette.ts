/**
 * Canonical Hades-inspired palette for Crimson Hearth.
 * Ground and architecture stay dark, cool and desaturated so that warm village
 * light and overdriven HDR combat VFX pop violently.
 */
export const PALETTE = {
  // Core values
  void: '#090910',
  ink: '#08070D',
  shadowTint: '#10111C',
  ground: '#232736',
  groundDeep: '#191C29',
  groundMoss: '#232B2C',
  cobble: '#323646',
  cobbleDark: '#262A3A',
  obsidian: '#1B1B26',
  obsidianLight: '#2B2B3C',
  slate: '#3C4256',
  slateRoof: '#343A52',
  slateRoofDark: '#252A3D',

  // Warm village + factions
  villageWarm: '#FFB347',
  villageOrange: '#FF8C24',
  windowGlow: '#FFC46B',
  woodWarm: '#5A3825',
  woodDark: '#2A1D1A',
  woodLight: '#7A5235',

  // Vampire
  crimson: '#FF1E42',
  crimsonDeep: '#A1102C',
  crimsonDark: '#4A1020',
  violet: '#A832FF',
  violetDark: '#35154D',
  tarCore: '#C45BFF',
  gold: '#FFD166',
  goldAntique: '#C9A24D',
  goldDeep: '#8C6A2A',
  bone: '#D8CDB8',

  // Humans / warcamp
  torch: '#FF6A00',
  torchBright: '#FFB03A',
  holy: '#FFF0A8',
  holyGold: '#FFE07A',
  silver: '#D6E2F0',
  silverDark: '#7E8CA3',
  silverShade: '#4B566B',
  canvasTent: '#C8BCA6',
  canvasShade: '#9B8F7B',
  humanRust: '#9B3B27',
  knightBlue: '#37415C',
  hunterCharcoal: '#2B2B38',
  hunterHat: '#1E1E2A',
  peasantBrown: '#5C4333',
  peasantBrownDark: '#3A2A21',
  skin: '#D9B69C',
  skinShade: '#B58D76',
  bom: '#C9B48E',

  // Nature / props
  moss: '#3E5A45',
  mossDark: '#253A2E',
  pine: '#223D3A',
  pineDark: '#152827',
  trunk: '#2C2220',
  trunkLight: '#3D2E28',
  rock: '#383C4E',
  rockLight: '#4A4F66',
  ruin: '#3B3F52',
  abyss: '#070A16',
  abyssGlow: '#3E7BFF',
  abyssGlow2: '#8B4BFF',
  emerald: '#5CFFB0',
  emeraldDeep: '#1F9E6A',
} as const;

/** HDR emissive multipliers — only values > 1.05 enter the bloom pass. */
export const HDR = {
  village: 2.1,
  villageWindow: 1.9,
  crimson: 2.8,
  crimsonBright: 3.3,
  crimsonCore: 4.2,
  violet: 2.4,
  gold: 2.2,
  torch: 2.9,
  torchBright: 3.2,
  holy: 2.3,
  holyRune: 2.0,
  silverRim: 0.85,
  hitFlash: 3.5,
  white: 3.6,
  bloodMist: 1.6,
  emerald: 2.1,
} as const;

export type PaletteKey = keyof typeof PALETTE;
